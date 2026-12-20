/**
 * 设置模块（client.settings.js）的独立测试（无测试框架，node 直接运行）：
 *   node test/settings.mjs
 * 覆盖：
 *   - 默认全开（defOff 功能除外）+ 未知 id 前向兼容（一律 true）；
 *   - setEnabled / toggle：状态切换、持久化写入、订阅广播与退订；
 *   - 持久化可恢复：同一 localStorage 下新模块实例读到上次的关闭集；
 *   - 脏 JSON / 非法结构回退全默认；关闭集中的未知 id 读取时忽略；
 *   - 旧散键一次性迁移（dsh-ctb-notify / dsh-ctb-wscolor）与新键优先；
 *   - requires 级联（工作区按钮依赖 Tab 条）；
 *   - reset 恢复全默认并清理旧键。
 */
import assert from 'node:assert/strict'

/* ── 浏览器 shim：chunk 顶层立即执行 window.__ModuleLoader__.load ── */
const store = new Map()
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, val) => { store.set(key, String(val)) },
  removeItem: (key) => { store.delete(key) },
}
globalThis.window = globalThis
let moduleDef = null
globalThis.__ModuleLoader__ = { load(def) { moduleDef = def } }

/* 用 query 串隔离模块实例（同一 localStorage shim 跨用例共享）；
   每次装载自增序号——同一 URL 只会命中缓存、不重新执行模块体。 */
let loadSeq = 0
const loadSettings = async () => {
  moduleDef = null
  loadSeq += 1
  await import(new URL('../client.settings.js?case=' + String(loadSeq), import.meta.url).href)
  assert.ok(moduleDef !== null, 'chunk 必须向 __ModuleLoader__ 注册定义')
  return moduleDef.factory()
}

/* ── 1. 默认全开 + 未知 id 前向兼容 ───────────────────────────── */
{
  const api = await loadSettings()
  for (const f of api.FEATURES) {
    assert.equal(api.isEnabled(f.id), f.defOff === true ? false : true,
      f.id + (f.defOff === true ? ' 默认应关闭（defOff）' : ' 默认应开启'))
  }
  assert.equal(api.isEnabled('no-such-feature'), true, '未知 id 一律 true')
  assert.equal(store.has(api.STORAGE_KEY), false, '无改动不落盘')
  console.log('ok  defaults + unknown id')
}

/* ── 1b. defOff（默认关）：动过才生效，reset 回默认 ───────────── */
{
  const api = await loadSettings()
  assert.equal(api.isEnabled('nextlan-yield'), false, 'defOff：未动过 = 关（原始兜底默认）')
  api.setEnabled('nextlan-yield', true)
  assert.equal(api.isEnabled('nextlan-yield'), true, '显式打开后生效')
  assert.equal(api.isEnabled('nextlan-yield'), api.isEnabled('nextlan-yield'), '重复读稳定')
  api.reset()
  assert.equal(api.isEnabled('nextlan-yield'), false, 'reset 回出厂默认关')
  console.log('ok  defOff default-off semantics')
}

/* ── 2. toggle / setEnabled：状态、持久化、订阅广播、退订 ─────── */
{
  const api = await loadSettings()
  const seen = []
  const stop = api.subscribe((id) => seen.push(id))
  api.toggle('outline')
  assert.equal(api.isEnabled('outline'), false)
  assert.deepEqual(seen, ['outline'], '订阅者应收到变更广播')
  const saved = JSON.parse(store.get(api.STORAGE_KEY))
  assert.deepEqual(saved.off, ['outline'], '关闭集应持久化')
  api.setEnabled('outline', true)
  assert.equal(api.isEnabled('outline'), true)
  assert.deepEqual(JSON.parse(store.get(api.STORAGE_KEY)).off, [])
  stop()
  api.toggle('outline')
  assert.deepEqual(seen, ['outline', 'outline'], '退订后不再收到广播')
  api.setEnabled('outline', true)
  /* 同值重复设置不广播、不落盘 */
  const before = store.get(api.STORAGE_KEY)
  api.setEnabled('outline', true)
  assert.equal(store.get(api.STORAGE_KEY), before)
  api.toggle('outline') /* 留在关闭态，交给用例 3 验证持久化 */
  console.log('ok  setEnabled + subscribe')
}

/* ── 3. 持久化可恢复：新实例读到同一关闭集 ────────────────────── */
{
  const api = await loadSettings()
  assert.equal(api.isEnabled('outline'), false, '上一用例关闭的 outline 应被新实例读到')
  api.reset()
  console.log('ok  persistence across instances')
}

/* ── 4. 脏 JSON / 非法结构回退全默认 ──────────────────────────── */
{
  store.set('dsh-ctb-features', '{oops')
  let api = await loadSettings()
  assert.equal(api.isEnabled('outline'), true, '损坏 JSON 应回退全默认')
  store.set('dsh-ctb-features', JSON.stringify({ off: 'not-an-array' }))
  api = await loadSettings()
  assert.equal(api.isEnabled('outline'), true, '非法结构应回退全默认')
  console.log('ok  corrupt storage falls back')
}

/* ── 5. 关闭集中的未知 id 读取时忽略 ──────────────────────────── */
{
  store.set('dsh-ctb-features', JSON.stringify({ off: ['no-such-feature', 'outline'] }))
  const api = await loadSettings()
  assert.equal(api.isEnabled('outline'), false, '已知 id 正常生效')
  assert.equal(api.isEnabled('no-such-feature'), true, '未知 id 忽略')
  api.toggle('notify')
  assert.deepEqual(
    JSON.parse(store.get(api.STORAGE_KEY)).off.sort(),
    ['notify', 'outline'],
    '回写时应过滤未知 id',
  )
  console.log('ok  unknown ids filtered')
}

/* ── 6. 旧散键一次性迁移 + 新键优先 ───────────────────────────── */
{
  store.clear()
  store.set('dsh-ctb-notify', 'off')
  store.set('dsh-ctb-wscolor', 'off')
  let api = await loadSettings()
  assert.equal(api.isEnabled('notify'), false, '旧键 off 应迁移为关闭')
  assert.equal(api.isEnabled('ws-color'), false, '旧键 off 应迁移为关闭')
  assert.ok(store.has(api.STORAGE_KEY), '迁移结果应固化到新键')
  /* 旧键删除后，固化结果仍然成立（新键优先于旧键） */
  store.delete('dsh-ctb-notify')
  api = await loadSettings()
  assert.equal(api.isEnabled('notify'), false, '新键存在时不再看旧键')
  console.log('ok  legacy key migration')
}

/* ── 7. requires 级联：工作区按钮依赖 Tab 条 ──────────────────── */
{
  store.clear()
  const api = await loadSettings()
  api.setEnabled('tabs', false)
  assert.equal(api.isEnabled('tabs'), false)
  assert.equal(api.isEnabled('ws-button'), false, '依赖关闭时应视为关闭')
  api.setEnabled('ws-button', true)
  assert.equal(api.isEnabled('ws-button'), false, '依赖关闭时打开自身无效')
  api.setEnabled('tabs', true)
  assert.equal(api.isEnabled('ws-button'), true, '依赖恢复后自身开关生效')
  api.setEnabled('ws-button', false)
  assert.equal(api.isEnabled('ws-button'), false)
  console.log('ok  requires cascade')
}

/* ── 8. reset：恢复全默认并清理旧键 ───────────────────────────── */
{
  store.clear()
  store.set('dsh-ctb-notify', 'off')
  const api = await loadSettings()
  assert.equal(api.isEnabled('notify'), false)
  let notified = false
  api.subscribe(() => { notified = true })
  api.reset()
  assert.equal(notified, true, 'reset 应广播')
  for (const f of api.FEATURES) {
    assert.equal(api.isEnabled(f.id), f.defOff === true ? false : true,
      f.id + (f.defOff === true ? '（defOff 重置后回默认关）' : ''))
  }
  assert.equal(store.has('dsh-ctb-notify'), false, 'reset 应清理旧键')
  console.log('ok  reset')
}

/* ── 9. reload：外部写入 localStorage 后重读并广播 null ─────────── */
{
  store.clear()
  const api = await loadSettings()
  assert.equal(api.isEnabled('outline'), true)
  const seen = []
  api.subscribe((id) => seen.push(id))
  store.set(api.STORAGE_KEY, JSON.stringify({ off: ['outline', 'chatwidth'] }))
  api.reload()
  assert.equal(api.isEnabled('outline'), false)
  assert.equal(api.isEnabled('chatwidth'), false)
  assert.deepEqual(seen, [null], 'reload 应以 null 广播全量刷新')
  console.log('ok  reload')
}

/* ── 10. 跨端同步：逐键 LWW 合并（fetch stub） ────────────────────── */
{
  store.clear()
  /* 预置本地：outline 关闭（ts=1000）、notify 关闭（ts=1000）。 */
  store.set('dsh-ctb-features', JSON.stringify({
    off: ['outline', 'notify'],
    stamps: { outline: 1000, notify: 1000 },
  }))
  const api = await loadSettings()
  assert.equal(api.isEnabled('outline'), false)
  assert.equal(api.isEnabled('notify'), false)

  /* 远端：outline 开（ts=2000 更新，采纳）、notify 关（ts=500 更旧，
     本地意见保住——并集会复活已关的键，LWW 不会）、chatwidth 关
     （本地无意见 ts=0，远端直接生效）。 */
  const calls = []
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push(String(url) + ' ' + String(init?.method ?? 'GET'))
    return {
      ok: true,
      json: async () => ({
        prefs: {
          outline: { off: false, ts: 2000 },
          notify: { off: true, ts: 500 },
          chatwidth: { off: true, ts: 3000 },
          'no-such-feature': { off: true, ts: 9999 },
        },
      }),
    }
  }
  try {
    const seen = []
    const stop = api.subscribe((id) => seen.push(id))
    await api.resync()
    assert.equal(api.isEnabled('outline'), true, '远端更新的意见（2000>1000）应采纳')
    assert.equal(api.isEnabled('notify'), false, '远端更旧的意见（500<1000）不得改写本地')
    assert.equal(api.isEnabled('chatwidth'), false, '本地从未改过（ts 0）→ 远端意见直接生效')
    assert.equal(api.isEnabled('no-such-feature'), true, '未知 id 忽略')
    assert.deepEqual(seen, [null], '合并应广播 null 全量刷新')
    const saved = JSON.parse(store.get(api.STORAGE_KEY))
    assert.deepEqual(saved.off.sort(), ['chatwidth', 'notify'], '合并结果持久化')
    assert.equal(saved.stamps.outline, 2000, '采纳的意见带走远端 ts')
    assert.equal(saved.stamps.chatwidth, 3000)
    assert.equal(calls.filter(x => x.endsWith('GET')).length, 1, '仅一次 GET')
    stop()
  } finally {
    globalThis.fetch = realFetch
  }
  console.log('ok  cross-device prefs LWW merge')
}

console.log('settings: all tests passed')
