/**
 * 输入工具行不换行（client.composerrow.js）的独立测试：
 *   node test/composerrow.mjs
 * 覆盖：
 *   - 模块注册与导出形（init / CSS）；
 *   - CSS 关键规则：永不折行（nowrap）、横滑兜底（overflow-x + 滚动条
 *     隐藏）、两组 flex:none 防叠压、活动面板 trailingActive 双保险；
 *   - 收纳 cascade：≤640px 片段钮收图标、≤500px 间距收紧一档；
 *   - 选择器契约：只认 [data-composer-card] 官方钩子 + _row 等后缀，
 *     绝不出现编译期哈希类名（抗官方重新打包）；
 *   - init：挂样式 / 开关关 = 样式表禁用 / 订阅即时生效 / 卸载清理。
 */
import assert from 'node:assert/strict'

globalThis.window = globalThis
let moduleDef = null
globalThis.__ModuleLoader__ = { load(def) { moduleDef = def } }

await import(new URL('../client.composerrow.js', import.meta.url).href)
assert.ok(moduleDef !== null, 'client.composerrow.js 必须向 __ModuleLoader__ 注册定义')
const mod = moduleDef.factory()
assert.equal(typeof mod.init, 'function', '导出必须包含 init')
assert.equal(typeof mod.CSS, 'string', '导出必须包含 CSS 字符串')
const css = mod.CSS

/* ── 1. 单行化与兜底 ─────────────────────────────────────────── */
{
  assert.ok(css.includes('[data-composer-card] > [class$="_row"]'), '必须以官方 data-composer-card 钩子定位工具行')
  assert.ok(/\[class\$="_row"\]\s*\{[^}]*flex-wrap:\s*nowrap/.test(css), '工具行必须 flex-wrap: nowrap')
  assert.ok(/\[class\$="_row"\]\s*\{[^}]*overflow-x:\s*auto/.test(css), '放不下必须横滑兜底')
  assert.ok(css.includes('scrollbar-width: none') && css.includes('-webkit-scrollbar'), '兜底滚动条必须隐藏')
  console.log('ok  单行化 + 横滑兜底')
}

/* ── 2. 防叠压与活动面板 ─────────────────────────────────────── */
{
  assert.ok(/\[class\$="_tools"\][\s\S]{0,200}?flex:\s*none/.test(css), '两组必须 flex:none 防芯片叠压')
  assert.ok(/\[class\$="_trailingActive"\][^}]*flex:\s*1/.test(css), '活动面板接管时右组必须恢复伸展')
  console.log('ok  防叠压 + trailingActive 双保险')
}

/* ── 3. 收纳 cascade ────────────────────────────────────────── */
{
  assert.ok(css.includes('@container (width <= 640px)'), '必须有一级收纳（≤640px）')
  assert.ok(/@container \(width <= 640px\) \{[\s\S]*?dsh-ctb-snip-trigger-label\s*\{\s*display:\s*none/.test(css), '一级收纳必须把片段钮收成纯图标')
  assert.ok(css.includes('@container (width <= 500px)'), '必须有二级收纳（≤500px）')
  assert.ok(/@container \(width <= 500px\) \{[\s\S]*?gap:\s*6px/.test(css), '二级收纳必须收紧间距')
  console.log('ok  收纳 cascade（片段图标 / 间距收紧）')
}

/* ── 4. 选择器契约：绝不出现编译期哈希类名 ───────────────────── */
{
  assert.ok(!/\.[A-Za-z0-9]{5,8}_[A-Za-z]/.test(css), '不得引用 CSS modules 哈希类名（抗官方重新打包）')
  for (const suffix of ['_row', '_tools', '_trailing', '_modes']) {
    assert.ok(css.includes('[class$="' + suffix + '"]'), '行结构选择器必须覆盖 ' + suffix)
  }
  console.log('ok  选择器契约（官方钩子 + 后缀匹配，零哈希类名）')
}

/* ── 5. init：挂载 / 开关 / 订阅 / 清理 ──────────────────────── */
{
  const heads = []
  globalThis.document = {
    querySelectorAll: () => [],
    createElement: () => {
      const el = { attrs: {}, textContent: '', disabled: false, removed: false }
      el.setAttribute = (k, v) => { el.attrs[k] = v }
      el.remove = () => { el.removed = true }
      heads.push(el)
      return el
    },
    head: { appendChild: () => {} },
  }
  let enabled = true
  const subs = []
  const settings = {
    isEnabled: (id) => (assert.equal(id, 'composer-row', '只应读 composer-row 开关'), enabled),
    subscribe: (cb) => { subs.push(cb); return () => { subs.length = 0 } },
  }
  const effects = []
  let cleanup = null
  const ctx = { effect: (fn) => { effects.push(fn); cleanup = fn(); return cleanup } }
  mod.init(ctx, settings)
  assert.equal(effects.length, 1, 'init 必须恰好挂一个 effect')
  assert.equal(heads.length, 1, 'init 必须挂一张样式表')
  const styleEl = heads[0]
  assert.equal(styleEl.attrs['data-plugin'], 'dsh-geek-workbench-ui', '样式表必须带插件署名')
  assert.equal(styleEl.attrs['data-ctb-composer-row'], '', '样式表必须带 composer-row 标记（HMR 残根清扫依据）')
  assert.equal(styleEl.textContent, css, '样式表内容必须与导出 CSS 一致')
  assert.equal(styleEl.disabled, false, '默认（开关开）必须启用')
  enabled = false
  for (const cb of subs) cb()
  assert.equal(styleEl.disabled, true, '开关关闭必须禁用样式表（回官方原生换行）')
  enabled = true
  for (const cb of subs) cb()
  assert.equal(styleEl.disabled, false, '开关重开必须恢复启用')
  styleEl.remove = () => { styleEl.removed = true }
  assert.equal(typeof cleanup, 'function', 'effect 必须返回卸载清理函数')
  cleanup()
  assert.equal(styleEl.removed, true, '卸载必须移除样式表')
  console.log('ok  init 挂载 / 开关 / 订阅')
}

console.log('composerrow: all tests passed')