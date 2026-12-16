/**
 * 手机设置单纯函数（client.mobilesettings.js）的独立测试：
 *   node test/mobilesettings.mjs
 * 覆盖：
 *   - visibleFeatures：hidden 项不出现、畸形项丢弃、非数组容错；
 *   - 模块注册与导出 API 形状（init/toggle/close/visibleFeatures）。
 */
import assert from 'node:assert/strict'

globalThis.window = globalThis
let moduleDef = null
globalThis.__ModuleLoader__ = { load(def) { moduleDef = def } }

await import(new URL('../client.mobilesettings.js', import.meta.url).href)
assert.ok(moduleDef !== null, 'client.mobilesettings.js 必须向 __ModuleLoader__ 注册定义')
/* 工厂签名 factory(require)：测试只需要纯函数，给一个最小 react shim
   （React 仅在槽位组件渲染时才真正用到，测试不会触发）。 */
const shimRequire = (specifier) => {
  if (specifier === 'react') return { createElement: () => null }
  throw new Error('测试 shim 未预期的 require：' + String(specifier))
}
const ms = moduleDef.factory(shimRequire)
for (const key of ['init', 'toggle', 'close', 'visibleFeatures']) {
  assert.equal(typeof ms[key], 'function', `导出必须包含 ${key}`)
}

/* ── 1. visibleFeatures：hidden 剔除 + 畸形丢弃 ────────────────── */
{
  const features = [
    { id: 'mobile', zh: '移动端沉浸阅读', en: 'Immersive reading', descZh: 'x', descEn: 'x' },
    { id: 'ws-color', hidden: true, zh: '色标', en: 'colors', descZh: 'x', descEn: 'x' },
    null,
    'not-an-object',
    { id: '', zh: '空 id', en: 'empty', descZh: 'x', descEn: 'x' },
    { id: 'module-diag', zh: '客户端模块诊断', en: 'Diagnostics', descZh: 'x', descEn: 'x' },
  ]
  const out = ms.visibleFeatures(features)
  assert.deepEqual(out.map(f => f.id), ['mobile', 'module-diag'], 'hidden 与畸形项剔除，其余保序')

  /* 非数组 / undefined 容错 */
  assert.deepEqual(ms.visibleFeatures(undefined), [])
  assert.deepEqual(ms.visibleFeatures('nope'), [])
  assert.deepEqual(ms.visibleFeatures([{ id: 'a' }, 42, { id: 'b' }]), [{ id: 'a' }, { id: 'b' }])
  console.log('ok  visibleFeatures')
}

/* ── 2. 设置注册表联动形状：FEATURES 过滤后含手机关键项 ────────── */
{
  /* 直接吃真实注册表形状（client.settings.js 的 FEATURES 是单一事实源）：
     只验契约——过滤结果里允许出现 module-diag 与 mobile，且都有双语文案。 */
  const sample = [
    { id: 'titlebar', zh: '标题栏控件条', en: 'Titlebar', descZh: 'x', descEn: 'x' },
    { id: 'module-diag', zh: '客户端模块诊断', en: 'Diagnostics', descZh: 'x', descEn: 'x' },
    { id: 'mobile', zh: '移动端沉浸阅读', en: 'Immersive', descZh: 'x', descEn: 'x', instant: false },
  ]
  const out = ms.visibleFeatures(sample)
  assert.equal(out.length, 3)
  assert.ok(out.every(f => typeof f.zh === 'string' && typeof f.en === 'string'))
  const instantOff = out.find(f => f.id === 'mobile')
  assert.equal(instantOff.instant, false, 'instant:false 项保留（渲染层标注「刷新生效」）')
  console.log('ok  注册表联动形状')
}

/* ── 3. displayRows：显示分区行集（全屏 / 主屏安装 / iOS 指引）── */
{
  /* standalone（PWA / 主屏独立窗口）→ 单条状态行，无任何动作行。 */
  const st = ms.displayRows({ standalone: true, fullscreenSupported: true, fullscreenActive: false, installAvailable: true, iosHint: true })
  assert.equal(st.length, 1)
  assert.equal(st[0].kind, 'status')

  /* 常规手机浏览器：全屏进入行。 */
  assert.deepEqual(
    ms.displayRows({ standalone: false, fullscreenSupported: true, fullscreenActive: false, installAvailable: false, iosHint: false }).map(r => r.id),
    ['fullscreen-enter'])

  /* 已全屏 → 退出行。 */
  assert.deepEqual(
    ms.displayRows({ standalone: false, fullscreenSupported: true, fullscreenActive: true, installAvailable: false, iosHint: false }).map(r => r.id),
    ['fullscreen-exit'])

  /* iPhone Safari：无全屏行，iOS 指引兜底。 */
  assert.deepEqual(
    ms.displayRows({ standalone: false, fullscreenSupported: false, fullscreenActive: false, installAvailable: false, iosHint: true }).map(r => r.id),
    ['ios-hint'])

  /* install 可用 → 安装行，优先于 iOS 指引。 */
  assert.deepEqual(
    ms.displayRows({ standalone: false, fullscreenSupported: true, fullscreenActive: false, installAvailable: true, iosHint: true }).map(r => r.id),
    ['fullscreen-enter', 'install'])

  /* 容错：undefined / 畸形输入 → 默认给全屏进入行（探测缺失按宽松）。 */
  assert.deepEqual(ms.displayRows(undefined).map(r => r.id), ['fullscreen-enter'])
  assert.deepEqual(ms.displayRows('nope').map(r => r.id), ['fullscreen-enter'])
  assert.ok(ms.displayRows(undefined).every(r => typeof r.zh === 'string' && typeof r.en === 'string'), '每行都有双语文案')
  console.log('ok  displayRows')
}

console.log('mobilesettings: all tests passed')
