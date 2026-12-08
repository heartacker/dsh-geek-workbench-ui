/**
 * 统一偏好 Schema（client.prefs.js）与服务器切换纯函数（client.serverswitch.js）的独立测试：
 *   node test/prefs.mjs
 * 覆盖：
 *   - exportBundle：只导出偏好键与主题，严格排除会话队列 / 草稿 / 输入历史 / 胶囊坐标；
 *   - validateBundle：白名单过滤未知键、拦截损坏 JSON / 非法枚举 / 超限载荷 / 非对象；
 *   - importBundle：replace 语义（清掉 bundle 未包含的偏好键但不触碰会话状态）与主题回调；
 *   - buildInjectScript：隔离的远程 localStorage 沙盒验证首次单向播种、二次跳过（保留远程改动）、
 *     显式覆盖（实时 __dshCtbApplyPrefs 热刷新 & 老版本 needsReload 回退），绝不反向修改本机存储；
 *   - client.serverswitch.js：appendHashParam 与 parseAlertProbe 边界测试。
 */
import assert from 'node:assert/strict'

const makeStorage = () => {
  const map = new Map()
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: (k) => { map.delete(k) },
  }
}

globalThis.window = globalThis
let moduleDef = null
globalThis.__ModuleLoader__ = { load(def) { moduleDef = def } }

const loadChunk = async (relPath) => {
  moduleDef = null
  await import(new URL(relPath + '?t=' + String(Date.now()) + '_' + String(Math.random()), import.meta.url).href)
  assert.ok(moduleDef !== null, relPath + ' 必须向 __ModuleLoader__ 注册定义')
  return moduleDef.factory()
}

const prefsApi = await loadChunk('../client.prefs.js')
const ssApi = await loadChunk('../client.serverswitch.js')

/* ── 1. exportBundle：仅导出偏好键 + 主题，排除会话瞬态键 ──────── */
{
  const local = makeStorage()
  local.setItem('dsh-ctb-features', JSON.stringify({ off: ['outline'] }))
  local.setItem('dsh.chatWidth.mode', '1200')
  local.setItem('dsh-ctb-sound', 'all')
  local.setItem('dsh-ctb-snippets', JSON.stringify([{ title: 'A', text: 'B', category: '工作' }]))
  local.setItem('dsh-ctb-tabs-wsgroup', '1')
  /* 会话类键 / 胶囊坐标：绝对不能进导出包 */
  local.setItem('dsh-ctb-zone-running', '["s1"]')
  local.setItem('dsh-ctb-pinned', '["s1"]')
  local.setItem('dsh-ctb-input-hist:s1', '["hello"]')
  local.setItem('dsh-ctb-draft:s1', 'wip')
  local.setItem('dsh-ss-rpill-pos', '{"left":10,"top":10}')

  const bundle = prefsApi.exportBundle({ storage: local, getTheme: () => 'dark' })
  assert.equal(bundle.version, 1)
  assert.equal(bundle.app, 'dsh-geek-workbench-ui')
  assert.equal(bundle.theme, 'dark')
  assert.equal(bundle.prefs['dsh-ctb-features'], '{"off":["outline"]}')
  assert.equal(bundle.prefs['dsh.chatWidth.mode'], '1200')
  assert.equal(bundle.prefs['dsh-ctb-sound'], 'all')
  assert.equal(bundle.prefs['dsh-ctb-tabs-wsgroup'], '1')
  assert.equal(bundle.prefs['dsh-ctb-zone-running'], undefined)
  assert.equal(bundle.prefs['dsh-ctb-pinned'], undefined)
  assert.equal(bundle.prefs['dsh-ctb-input-hist:s1'], undefined)
  assert.equal(bundle.prefs['dsh-ctb-draft:s1'], undefined)
  assert.equal(bundle.prefs['dsh-ss-rpill-pos'], undefined)
  console.log('ok  exportBundle')
}

/* ── 2. validateBundle：白名单过滤 + 损坏/超限拒绝 ─────────────── */
{
  assert.equal(prefsApi.validateBundle(null), null)
  assert.equal(prefsApi.validateBundle([]), null)
  assert.equal(prefsApi.validateBundle({ app: 'other-plugin', prefs: {} }), null)
  assert.equal(prefsApi.validateBundle({ version: 99, prefs: {} }), null)
  assert.equal(prefsApi.validateBundle({ prefs: { 'dsh.chatWidth.mode': '999999' } }).prefs['dsh.chatWidth.mode'], undefined)
  assert.equal(prefsApi.validateBundle({ prefs: { 'dsh-ctb-features': '{bad' } }).prefs['dsh-ctb-features'], undefined)
  assert.equal(prefsApi.validateBundle({ prefs: { 'dsh-ctb-snippets': '[{"title":1}]' } }).prefs['dsh-ctb-snippets'], undefined)

  const huge = { version: 1, prefs: { 'dsh-ctb-snippets': JSON.stringify([{ title: 'big', text: 'x'.repeat(600 * 1024) }]) } }
  assert.equal(prefsApi.validateBundle(huge), null, '超过 512KB 应被拒绝')

  const valid = prefsApi.validateBundle({
    version: 1,
    theme: 'invalid-theme',
    prefs: {
      'dsh.chatWidth.mode': '1440',
      'unknown-key': 'ignored',
      'dsh-ctb-frontfold': '1',
    },
  })
  assert.equal(valid.theme, undefined)
  assert.equal(valid.prefs['dsh.chatWidth.mode'], '1440')
  assert.equal(valid.prefs['dsh-ctb-frontfold'], '1')
  assert.equal(valid.prefs['unknown-key'], undefined)
  console.log('ok  validateBundle')
}

/* ── 3. importBundle：replace 语义 + 不触碰会话状态 ─────────────── */
{
  const target = makeStorage()
  target.setItem('dsh-ctb-sound', 'off')
  target.setItem('dsh-ctb-tabs-wsgroup', '1')
  target.setItem('dsh-ctb-draft:s1', 'keep-me')
  let appliedTheme = null

  const r1 = prefsApi.importBundle(
    { version: 1, theme: 'light', prefs: { 'dsh.chatWidth.mode': 'full' } },
    { storage: target, replace: false, setTheme: (t) => { appliedTheme = t } },
  )
  assert.equal(r1.ok, true)
  assert.equal(r1.applied, 1)
  assert.equal(r1.cleared, 0)
  assert.equal(appliedTheme, 'light')
  assert.equal(target.getItem('dsh-ctb-sound'), 'off', 'replace:false 应保留未包含键')

  const r2 = prefsApi.importBundle(
    { version: 1, prefs: { 'dsh.chatWidth.mode': '1080' } },
    { storage: target, replace: true },
  )
  assert.equal(r2.ok, true)
  assert.equal(r2.applied, 1)
  assert.equal(r2.cleared, 2, 'replace:true 应清理 bundle 未包含的同步键')
  assert.equal(target.getItem('dsh-ctb-sound'), null)
  assert.equal(target.getItem('dsh-ctb-tabs-wsgroup'), null)
  assert.equal(target.getItem('dsh-ctb-draft:s1'), 'keep-me', '会话草稿绝不被清理')
  console.log('ok  importBundle')
}

/* ── 4. buildInjectScript：单向 Desktop → Remote 沙盒验证 ───────── */
{
  const desktop = makeStorage()
  desktop.setItem('dsh.chatWidth.mode', '1440')
  desktop.setItem('dsh-ctb-sound', 'all')
  const desktopSnapshotBefore = new Map(desktop.map)

  const remote = makeStorage()
  const runInRemote = (script, win) => {
    const fn = new Function('localStorage', 'window', 'return ' + script)
    return fn(remote, win)
  }

  const bundle = prefsApi.exportBundle({ storage: desktop, getTheme: () => 'dark' })

  /* 4a. 首次连接老版本远程（无 __dshCtbApplyPrefs）：落盘 + needsReload=true */
  const res1 = runInRemote(prefsApi.buildInjectScript(bundle, { force: false }), {})
  assert.equal(res1.skipped, false)
  assert.equal(res1.applied, true)
  assert.equal(res1.live, false)
  assert.equal(res1.needsReload, true)
  assert.equal(remote.getItem('dsh.chatWidth.mode'), '1440')
  assert.equal(remote.getItem(prefsApi.SEEDED_FLAG), '1')

  /* 4b. 用户在远程自行改动后再次连接（force=false）：跳过播种，保留远程独立修改 */
  remote.setItem('dsh.chatWidth.mode', 'full')
  const res2 = runInRemote(prefsApi.buildInjectScript(bundle, { force: false }), {})
  assert.equal(res2.skipped, true)
  assert.equal(remote.getItem('dsh.chatWidth.mode'), 'full', '二次连接不应覆盖远程用户的独立修改')

  /* 4c. 显式手动同步（force=true）到新版远程（带 __dshCtbApplyPrefs）：热生效、无需整页刷新 */
  let hotApplied = null
  const remoteWin = {
    __dshCtbApplyPrefs(b) {
      hotApplied = b
      return prefsApi.importBundle(b, { storage: remote, replace: true })
    },
  }
  const res3 = runInRemote(prefsApi.buildInjectScript(bundle, { force: true }), remoteWin)
  assert.equal(res3.skipped, false)
  assert.equal(res3.applied, true)
  assert.equal(res3.live, true)
  assert.equal(res3.needsReload, false)
  assert.equal(hotApplied.prefs['dsh.chatWidth.mode'], '1440')
  assert.equal(remote.getItem('dsh.chatWidth.mode'), '1440')
  assert.deepEqual(desktop.map, desktopSnapshotBefore, '本机 desktop 存储全程绝对只读不写')
  console.log('ok  buildInjectScript (one-way desktop -> remote)')
}

/* ── 5. client.serverswitch.js：appendHashParam & parseAlertProbe ── */
{
  assert.equal(ssApi.appendHashParam('http://10.0.0.2:3080/?token=abc', 'dsh-wco', '1'), 'http://10.0.0.2:3080/?token=abc#dsh-wco=1')
  assert.equal(
    ssApi.appendHashParam('http://10.0.0.2:3080/?token=abc#dsh-back=x&dsh-wco=0', 'dsh-wco', '1'),
    'http://10.0.0.2:3080/?token=abc#dsh-back=x&dsh-wco=1',
  )

  assert.deepEqual(ssApi.parseAlertProbe('2,5,1'), { pending: 2, unread: 5, running: 1 })
  assert.deepEqual(ssApi.parseAlertProbe({ m: 'pending', n: '9+', r: 3 }), { pending: 10, unread: 0, running: 3 })
  assert.deepEqual(ssApi.parseAlertProbe({ m: 'unread', n: '4', r: 0 }), { pending: 0, unread: 4, running: 0 })
  assert.deepEqual(ssApi.parseAlertProbe('bad'), { pending: 0, unread: 0, running: 0 })
  assert.deepEqual(ssApi.parseAlertProbe(null), { pending: 0, unread: 0, running: 0 })
  console.log('ok  serverswitch pure helpers (appendHashParam / parseAlertProbe)')
}

/* ── 6. REMOTE_WCO_ALIGN_SCRIPT：早期空 body 保护 + 远程老插件对齐 ── */
{
  const runAlignScript = (mock) => {
    const fn = new Function(
      'window',
      'document',
      'getComputedStyle',
      'MutationObserver',
      'ResizeObserver',
      'Event',
      'setTimeout',
      'requestAnimationFrame',
      ssApi.REMOTE_WCO_ALIGN_SCRIPT,
    )
    return fn(
      mock.win,
      mock.doc,
      mock.getComputedStyle,
      mock.MutationObserver,
      mock.ResizeObserver,
      mock.Event,
      mock.setTimeout,
      mock.requestAnimationFrame,
    )
  }

  const makeMockDom = ({ hasBody = true, collapsed = false, sidebarRight = 260, wsWidth = 92, foldOffset = 100 } = {}) => {
    const attrs = new Map()
    const moRecords = []
    const listeners = new Map()
    const events = []
    const timeouts = []

    const docEl = {
      setAttribute(k, v) { attrs.set(k, String(v)) },
      getAttribute(k) { return attrs.get(k) ?? null },
    }
    const wsBtn = {
      style: { maxWidth: '' },
      offsetParent: {},
      hasAttribute: () => false,
      getBoundingClientRect: () => ({ left: parseFloat(tabs.style.left) || 56, width: wsWidth }),
    }
    const foldBtn = {
      getBoundingClientRect: () => ({ left: (parseFloat(tabs.style.left) || 56) + foldOffset, width: 24 }),
    }
    const tabs = {
      style: { left: '56px' },
      getBoundingClientRect: () => ({ left: parseFloat(tabs.style.left) || 56, width: 400 }),
      querySelector(sel) {
        if (sel === '.dsh-ctb-wsbtn') return wsBtn
        if (sel === '.dsh-ctb-tabfold:not([hidden])') return foldBtn
        return null
      },
    }
    const sidebar = {
      isConnected: true,
      getBoundingClientRect: () => ({ right: sidebarRight, width: sidebarRight }),
    }

    let bodyRef = hasBody ? {} : null
    let collapsedFlag = collapsed
    const doc = {
      documentElement: docEl,
      get body() { return bodyRef },
      set body(v) { bodyRef = v },
      querySelectorAll(sel) {
        if (sel.includes('sidebarCol')) return [sidebar]
        return []
      },
      querySelector(sel) {
        if (sel === '.dsh-ctb-tabs') return tabs
        if (sel === '[data-sidebar-collapsed]') return collapsedFlag ? {} : null
        return null
      },
    }

    const win = {
      dispatchEvent(ev) { events.push(ev.type) },
      addEventListener(name, cb) { listeners.set(name, cb) },
    }
    class MockMO {
      constructor(cb) { this.cb = cb; this.targets = [] }
      observe(target, opts) { this.targets.push({ target, opts }); moRecords.push(this) }
      disconnect() { this.targets = [] }
    }
    class MockRO {
      constructor(cb) { this.cb = cb; this.observed = new Set() }
      observe(el) { this.observed.add(el) }
      unobserve(el) { this.observed.delete(el) }
    }
    class MockEvent {
      constructor(type) { this.type = type }
    }

    return {
      win,
      doc,
      attrs,
      tabs,
      wsBtn,
      events,
      moRecords,
      timeouts,
      setCollapsed: (v) => { collapsedFlag = v },
      getComputedStyle: () => ({ getPropertyValue: () => '48px' }),
      MutationObserver: MockMO,
      ResizeObserver: MockRO,
      Event: MockEvent,
      setTimeout: (fn, ms) => { timeouts.push({ fn, ms }); return timeouts.length },
      requestAnimationFrame: (fn) => { fn(); return 1 },
    }
  }

  /* 6a. body 尚为空时提前调用不抛错、不锁死 __dshCtbRemoteTabAlign，body 到位后可正常安装 */
  {
    const mock = makeMockDom({ hasBody: false })
    runAlignScript(mock)
    assert.equal(mock.attrs.get('data-ctb-wco-inset'), '1')
    assert.equal(mock.win.__dshCtbRemoteTabAlign, undefined, 'body 未就绪时不得锁死安装标志')

    mock.doc.body = {}
    runAlignScript(mock)
    assert.equal(typeof mock.win.__dshCtbRemoteTabAlign, 'function', 'body 到位后二次调用应成功安装并立即对齐')
    assert.equal(mock.wsBtn.style.maxWidth, '196px')
    assert.equal(mock.tabs.style.left, '160px')
  }

  /* 6b. 展开态对齐老版本远程：foldBtn 左缘落 260（= sidebarRight），且能自愈老客户端覆写 */
  {
    const mock = makeMockDom({ hasBody: true, collapsed: false, sidebarRight: 260, wsWidth: 92, foldOffset: 100 })
    runAlignScript(mock)
    assert.equal(mock.wsBtn.style.maxWidth, '196px')
    assert.equal(mock.tabs.style.left, '160px', 'tabs 左缘应使 foldBtn 左缘落 260、wsBtn 右缘落 252')

    /* 模拟老客户端 placeTabs() 晚些把 tabs.style.left 改歪，tabsMo 触发自愈回调 */
    mock.tabs.style.left = '56px'
    const tabsMo = mock.moRecords.find(m => m.targets.some(t => t.target === mock.tabs))
    assert.ok(tabsMo !== undefined, '应对 tabs 挂载 style 监听以防老客户端覆写')
    tabsMo.cb()
    assert.equal(mock.tabs.style.left, '160px', '老客户端覆写后应自动拉回 160px')

    /* 6c. 折叠态恢复贴左侧菜单 */
    mock.setCollapsed(true)
    mock.win.__dshCtbRemoteTabAlign()
    assert.equal(mock.wsBtn.style.maxWidth, '140px')
    assert.equal(mock.tabs.style.left, '56px')
  }

  /* 6d. 新版远程（存在 __dshCtbPlaceTabs）：直接委派，不额外安装回退钩子 */
  {
    const mock = makeMockDom({ hasBody: true })
    let placed = 0
    mock.win.__dshCtbPlaceTabs = () => { placed += 1 }
    runAlignScript(mock)
    assert.equal(placed, 1)
    assert.equal(mock.win.__dshCtbRemoteTabAlign, undefined)
  }

  console.log('ok  REMOTE_WCO_ALIGN_SCRIPT (body guard + alignment + self-heal)')
}

console.log('prefs: all tests passed')
