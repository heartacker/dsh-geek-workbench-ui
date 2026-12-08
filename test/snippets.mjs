/**
 * 片段模块（client.snippets.js）的独立测试（无测试框架，node 直接运行）：
 *   node test/snippets.mjs
 * 覆盖（官方斜杠菜单源接线，浏览器 / 官方服务全部走 shim）：
 *   - init 经 ctx.inject 声明 inputTriggers 依赖，服务就绪回调里注册 '/' 源；
 *   - candidates：空 query 全量、关键词过滤（子串回退 + bindMatcher 注入的
 *     拼音匹配器）、localStorage 自定义库、行字段（name/description/value/icon）；
 *   - onPick 返回 { text }（正文走不透明 value 载荷，标题重名不受影响）；
 *   - 功能开关联动：关 = 注销源，开 = 重新注册；清理函数注销；
 *   - 优雅降级：无 ctx.inject / 服务缺 registerSource 不抛错、不注册。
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

/* 极简 React shim：createElement 产出普通对象树，hooks 只需存在签名。 */
const h = (type, props, ...children) => ({ type, props: props ?? {}, children })
const ReactShim = {
  createElement: h,
  useEffect: () => {},
  useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
}

let loadSeq = 0
const loadSnippetsModule = async () => {
  moduleDef = null
  loadSeq += 1
  await import(new URL('../client.snippets.js?case=' + String(loadSeq), import.meta.url).href)
  assert.ok(moduleDef !== null, 'chunk 必须向 __ModuleLoader__ 注册定义')
  return moduleDef.factory((id) => {
    if (id === 'react') return ReactShim
    throw new Error('unexpected require: ' + id)
  })
}

/* ── 官方 inputTriggers 服务 shim：登记 + 可注销 ── */
const makeService = () => {
  const registered = []
  return {
    registered,
    registerSource(src) {
      registered.push(src)
      return () => {
        const at = registered.indexOf(src)
        if (at >= 0) registered.splice(at, 1)
      }
    },
  }
}

/* ── ctx shim：effect / slots.inject / ctx.inject 全部捕获 ── */
const makeCtx = () => {
  const injectCalls = []
  return {
    injectCalls,
    effect(fn) { return () => { try { fn() } catch { /* 忽略 */ } } },
    slots: { inject() { /* 槽位注册不在本测试范围 */ } },
    inject(deps, cb) { injectCalls.push({ deps, cb }) },
  }
}

/* ── settings shim：可控开关 + 手动广播 ── */
const makeSettings = (on = true) => {
  const state = { on, subs: [] }
  return {
    state,
    isEnabled: (id) => (id === 'snippets' ? state.on : true),
    subscribe(cb) {
      state.subs.push(cb)
      return () => { const at = state.subs.indexOf(cb); if (at >= 0) state.subs.splice(at, 1) }
    },
    broadcast() { for (const cb of [...state.subs]) cb() },
  }
}

/* ── 1. 注册接线：init → ctx.inject → 服务回调注册 '/' 源 ─────── */
{
  const mod = await loadSnippetsModule()
  const ctx = makeCtx()
  const settings = makeSettings()
  const svc = makeService()
  mod.init(ctx, settings)
  assert.equal(ctx.injectCalls.length, 1, '应声明一次 inputTriggers 依赖')
  assert.deepEqual(ctx.injectCalls[0].deps, ['inputTriggers'])
  const cleanup = ctx.injectCalls[0].cb({ inputTriggers: svc })
  assert.equal(typeof cleanup, 'function', '服务回调应返回清理函数')
  assert.equal(svc.registered.length, 1, '功能默认开：应注册一个源')
  const src = svc.registered[0]
  assert.equal(src.trigger, '/')
  assert.equal(src.name, '片段')
  assert.equal(src.order, 10)
  assert.equal(typeof src.candidates, 'function')
  assert.equal(typeof src.onPick, 'function')
  assert.equal(src.matchSpace, undefined, '不参与空格仲裁')
  assert.equal(src.matchEnter, undefined, '不参与回车仲裁')
  assert.equal(src.lexicon, undefined, '不参与正文词元装饰')
  console.log('ok  注册接线（init → ctx.inject → registerSource）')
  /* 留给用例 2/3/4 复用同一实例的 src 断言。 */
  globalThis.__snipTest = { mod, ctx, settings, svc, src, cleanup }
}

/* ── 2. candidates：默认库、过滤、行字段 ─────────────────────── */
{
  const { src } = globalThis.__snipTest
  const all = await src.candidates({}, { query: '' })
  assert.equal(all.length, 4, '默认播种 4 条')
  assert.deepEqual(all.map(r => r.name), ['代码审查', '总结变更', '解释报错', '精简回复'])
  for (const row of all) {
    assert.equal(typeof row.description, 'string')
    assert.equal(typeof row.value, 'string')
    assert.equal(typeof row.icon, 'function', '行图标应为组件')
    const el = row.icon({ size: 12 })
    assert.equal(el.type, 'svg')
    assert.equal(el.props.width, 12, 'icon 应尊重 size 属性')
  }
  /* 关键词过滤：子串回退（未注入拼音匹配器）；标题与正文都参与
     匹配（与速选浮层同款：'代码' 命中「代码审查」标题与「精简回复」正文）。 */
  const hit = await src.candidates({}, { query: '代码' })
  assert.deepEqual(hit.map(r => r.name), ['代码审查', '精简回复'])
  const one = await src.candidates({}, { query: '审查' })
  assert.deepEqual(one.map(r => r.name), ['代码审查'])
  const none = await src.candidates({}, { query: 'zzz' })
  assert.equal(none.length, 0)
  console.log('ok  candidates（默认库 / 过滤 / 行字段 / 图标）')
}

/* ── 3. onPick：{ text } 结果走不透明 value 载荷 ──────────────── */
{
  const { src } = globalThis.__snipTest
  assert.deepEqual(src.onPick({ candidate: { name: '代码审查', value: '请帮我审查…' } }), { text: '请帮我审查…' })
  assert.equal(src.onPick({ candidate: {} }), undefined, '缺载荷时返回 undefined')
  console.log('ok  onPick（{ text } 结果 / value 载荷）')
}

/* ── 4. 拼音匹配器注入 + 自定义库 + 开关联动 + 清理注销 ────────── */
{
  const { mod, settings, svc, src, cleanup } = globalThis.__snipTest
  /* bindMatcher 注入的匹配器参与候选过滤（与浮层 / 模态同款）。 */
  mod.bindMatcher((text, q) => text.toLowerCase().includes(q.toLowerCase()) || q === 'dma')
  const py = await src.candidates({}, { query: 'dma' })
  assert.equal(py.length, 4, '注入匹配器全命中时应全量返回')
  /* 自定义库：localStorage 优先于默认播种（含重名标题）。 */
  store.set('dsh-ctb-snippets', JSON.stringify([
    { title: '重名', text: '甲', category: 'A' },
    { title: '重名', text: '乙', category: '' },
    { title: '别的', text: '丙' },
  ]))
  const custom = await src.candidates({}, { query: '' })
  assert.equal(custom.length, 3)
  assert.deepEqual(custom.map(r => r.value), ['甲', '乙', '丙'], '重名标题靠 value 区分载荷')
  /* 功能关：订阅广播后源应注销；再开：重新注册。 */
  settings.state.on = false
  settings.broadcast()
  assert.equal(svc.registered.length, 0, '关功能应注销斜杠源')
  settings.state.on = true
  settings.broadcast()
  assert.equal(svc.registered.length, 1, '开功能应重新注册')
  /* 清理函数（服务重启 / 插件卸载路径）注销源。 */
  cleanup()
  assert.equal(svc.registered.length, 0, '清理函数应注销源')
  console.log('ok  匹配器注入 / 自定义库 / 开关联动 / 清理注销')
}

/* ── 5. 优雅降级：无 ctx.inject、服务缺 registerSource ───────── */
{
  const mod = await loadSnippetsModule()
  /* 无 ctx.inject（老运行时）：init 不抛错。 */
  const ctx = makeCtx()
  delete ctx.inject
  mod.init(ctx, makeSettings())
  console.log('ok  优雅降级（无 ctx.inject 不抛错）')
  /* 服务缺 registerSource：回调返回 undefined，不注册。 */
  const ctx2 = makeCtx()
  const svc2 = makeService()
  delete svc2.registerSource
  mod.init(ctx2, makeSettings())
  const ret = ctx2.injectCalls[0].cb({ inputTriggers: svc2 })
  assert.equal(ret, undefined)
  assert.equal(svc2.registered.length, 0)
  console.log('ok  优雅降级（服务缺 registerSource 不注册）')
}

console.log('snippets: all tests passed')
