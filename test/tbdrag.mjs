/**
 * 标题栏空白区拖拽（client.styles.js CSS + 开关接线）的独立测试：
 *   node test/tbdrag.mjs
 * 覆盖：
 *   - 默认（tb-drag 关）态保底：控件条 / Tab 条本身仍 no-drag，
 *     官方 40px 顶带是唯一拖拽区（关 = 官方原状）；
 *   - tb-drag 开：条整条升 drag、交互子元素逐个减除、官方
 *     data-window-drag 契约扩到 Windows / wco（drag 行 + recall/exclude +
 *     portal 浮层 + base.css 同款交互清单）；
 *   - 开关门：全部新规则挂在 html:not([data-ctb-no-tb-drag]) 下；
 *   - 旧 WCO 专属规则已升为全模式（不再有 mode 门版本）；
 *   - 接线：client.settings.js 注册 tb-drag、client.js 中央应用器落标；
 *   - 选择器契约：新规则块零编译期哈希类名。
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

globalThis.window = globalThis
let moduleDef = null
globalThis.__ModuleLoader__ = { load(def) { moduleDef = def } }
await import(new URL('../client.styles.js', import.meta.url).href)
assert.ok(moduleDef !== null, 'client.styles.js 必须向 __ModuleLoader__ 注册定义')
const css = moduleDef.factory().CSS

const GATE = 'html:not([data-ctb-no-tb-drag])'
const WIN_GATE = GATE + ':is([data-windows-titlebar], [data-ctb-mode=\'wco\'])'

/* ── 1. 默认（关）态保底：条本身仍 no-drag ───────────────────── */
{
  const barBlock = css.match(/\.dsh-ctb-bar \{[\s\S]*?\}/)[0]
  assert.ok(barBlock.includes('-webkit-app-region: no-drag'), 'ctb-bar 默认必须 no-drag（tb-drag 关 = 官方原状）')
  assert.ok(!barBlock.includes('-webkit-app-region: drag'), 'ctb-bar 默认块内不得出现 drag')
  const tabsBlock = css.match(/\.dsh-ctb-tabs \{[\s\S]*?\}/)[0]
  assert.ok(tabsBlock.includes('-webkit-app-region: no-drag'), 'ctb-tabs 默认必须 no-drag')
  assert.ok(!tabsBlock.includes('-webkit-app-region: drag'), 'ctb-tabs 默认块内不得出现 drag')
  console.log('ok  默认态保底（条 no-drag，40px 顶带是唯一拖拽区）')
}

/* ── 2. tb-drag 开：条升 drag + 交互子元素减除 ────────────────── */
{
  assert.ok(css.includes(GATE + ' .dsh-ctb-bar,\n' + GATE + ' .dsh-ctb-tabs {'), 'tb-drag 必须把控件条与 Tab 条整条升为 drag')
  assert.ok(css.includes('html:not([data-ctb-no-tb-drag]) .dsh-ctb-tabs {\n  -webkit-app-region: drag;'), '升 drag 规则必须真实存在')
  for (const child of ['.dsh-ctb-bar button', '.dsh-ctb-tabs .dsh-ctb-wsbtn', '.dsh-ctb-tabs .dsh-ctb-tabgroup', '.dsh-ctb-tabs .dsh-ctb-tabfold', '.dsh-ctb-tabs .dsh-ctb-tablist']) {
    assert.ok(css.includes(GATE + ' ' + child), '交互子元素必须逐个减除：' + child)
  }
  assert.ok(!css.includes("html[data-ctb-mode='wco'] .dsh-ctb-bar,") && !css.includes("html[data-ctb-mode='wco'] .dsh-ctb-bar button,"), '旧 WCO 拖拽/减除规则必须升为全模式（不得残留 mode 门版本；mode 门只留定位规则）')
  console.log('ok  条升 drag + 子元素减除（原 WCO 规则升全模式）')
}

/* ── 3. 官方 data-window-drag 契约扩到 Windows / wco ──────────── */
{
  assert.ok(css.includes(WIN_GATE + ' [data-window-drag] {'), '必须把 [data-window-drag] 升为 drag（Windows / wco）')
  assert.ok(css.includes(WIN_GATE + ' [data-window-drag-recall],'), '必须减除 data-window-drag-recall')
  assert.ok(css.includes(WIN_GATE + ' [data-window-drag-exclude] {'), '必须减除 data-window-drag-exclude')
  assert.ok(css.includes(WIN_GATE + ' :where(body > :not(#root), body > [data-document-portal] > *)'), 'portal 浮层必须整层 no-drag（防浮层点击被拖拽吞掉）')
  for (const role of ['button', 'link', 'tab', 'menuitem', 'checkbox', 'radio', 'switch', 'slider', 'combobox', 'textbox', 'menu', 'listbox', 'option', 'dialog']) {
    assert.ok(css.includes('[role=' + role + ']'), '交互清单必须覆盖 role=' + role)
  }
  assert.ok(css.includes('[contenteditable="true"]') && css.includes('[tabindex]'), '交互清单必须覆盖 contenteditable / tabindex')
  assert.ok(/:where\(\[data-window-drag\], \[data-window-drag-controls\]\) :is\(/.test(css), '交互清单必须挂在 drag 行（与官方 base.css 同构）')
  console.log('ok  data-window-drag 契约（drag 行 + recall/exclude + portal + 交互清单）')
}

/* ── 4. 接线：注册表 + 中央应用器落标 ─────────────────────────── */
{
  const settingsSrc = readFileSync(new URL('../client.settings.js', import.meta.url), 'utf8')
  assert.ok(settingsSrc.includes("id: 'tb-drag'"), 'client.settings.js 必须注册 tb-drag 功能')
  assert.ok(/id: 'tb-drag',[\s\S]{0,200}?group: 'ui'/.test(settingsSrc), 'tb-drag 必须归入界面组')
  const clientSrc = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  assert.ok(clientSrc.includes("root.toggleAttribute('data-ctb-no-tb-drag', off('tb-drag'))"), '中央应用器必须把 tb-drag 落标为 html[data-ctb-no-tb-drag]')
  assert.ok(clientSrc.includes("window.addEventListener('wheel', () => { commit() }, { capture: true, passive: true, once: true })"), '重命名输入必须挂「滚轮即收笔」守卫（wheel 不触发 blur，慢加载期间输入框会挂死在顶带上）')
  console.log('ok  接线（注册表 tb-drag + applier 落标 + 重命名滚轮收笔）')
}

/* ── 5. 选择器契约：新规则块零编译期哈希类名 ──────────────────── */
{
  const start = css.indexOf(WIN_GATE + ' :where(body > :not(#root)')
  assert.ok(start > 0, '必须存在空白区拖拽契约规则块（portal 减除是块首）')
  const block = css.slice(start, start + 6000)
  assert.ok(!/\.[A-Za-z0-9]{5,8}_[A-Za-z]/.test(block), '空白区拖拽块不得引用 CSS modules 哈希类名（抗官方重新打包）')
  /* ── 6. 整页防滚：桌面禁掉文档级滚动（右栏空白滚动会拖动全页） ── */
  assert.ok(css.includes('html[data-windows-titlebar], html[data-windows-titlebar] body {\n  overflow: hidden;'), '桌面必须禁掉文档级滚动（overflow: hidden），防右栏空白滚轮拖动全页')
  console.log('ok  整页防滚（桌面文档滚动禁用）')
  console.log('ok  选择器契约（零哈希类名）')
}

