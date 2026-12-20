/**
 * 官方能力探测纯函数（client.compat.js）的独立测试：
 *   node test/compat.mjs
 * 覆盖：
 *   - isViewerPage：页面全局缺席 / 在场（中继 carrier 注入形）；
 *   - manifestHasId / officialRemoteConnection：modules/plugins 两列、
 *     对象行 / 字符串行 / 畸形行容错、前缀完整性；
 *   - liveshareActive：Remote 命名空间在场 / 缺席 / cordis 守卫抛错；
 *   - init 运行态：观看页 + 官方模块快照、懒取容错；
 *   - sharePolicy：hide / trim / full 决策矩阵；
 *   - nextLanFromState / nextLanPolicy：内建 LAN 状态裁剪与让位决策。
 */
import assert from 'node:assert/strict'

globalThis.window = globalThis
let moduleDef = null
globalThis.__ModuleLoader__ = { load(def) { moduleDef = def } }

await import(new URL('../client.compat.js', import.meta.url).href)
assert.ok(moduleDef !== null, 'client.compat.js 必须向 __ModuleLoader__ 注册定义')
const compat = moduleDef.factory()
for (const key of ['init', 'isViewerPage', 'isViewer', 'manifestHasId', 'officialRemoteConnection', 'official', 'liveshareActive', 'liveshare', 'sharePolicy', 'nextLanFromState', 'nextLanPolicy', 'summarizeShares']) {
  assert.equal(typeof compat[key], 'function', `导出必须包含 ${key}`)
}
assert.ok(Array.isArray(compat.LS_SHARE_LABELS), '导出必须包含 LS_SHARE_LABELS 数组')

/* ── 1. isViewerPage ─────────────────────────────────────────── */
{
  delete globalThis.__DSH_LIVESHARE_VIEWER__
  assert.equal(compat.isViewerPage(), false, '缺席 = 主人页')
  globalThis.__DSH_LIVESHARE_VIEWER__ = { basePath: '', shareId: 's1', sessionId: 'sess1' }
  assert.equal(compat.isViewerPage(), true, 'carrier 注入形 = 观看页')
  delete globalThis.__DSH_LIVESHARE_VIEWER__
  console.log('ok  isViewerPage 页面全局判定')
}

/* ── 2. manifestHasId / officialRemoteConnection ─────────────── */
{
  assert.equal(compat.manifestHasId(null, 'x'), false)
  assert.equal(compat.manifestHasId(undefined, 'x'), false)
  assert.equal(compat.manifestHasId({}, 'x'), false, '两列都缺 = false')
  const m = {
    modules: [{ id: '@deepseek-ai/dsh-api-workspace-files' }, 'dsh-geek-workbench-ui'],
    plugins: [{ id: '@deepseek-ai/dsh-client-remote-connection/client' }, null, { message: 'no id' }, 42],
  }
  assert.equal(compat.manifestHasId(m, '@deepseek-ai/dsh-client-remote-connection'), true, '对象行 + /client 后缀')
  assert.equal(compat.manifestHasId(m, 'dsh-geek-workbench-ui'), true, '字符串行直用')
  assert.equal(compat.manifestHasId(m, '@deepseek-ai/dsh-client-remote-conn'), false, '前缀必须完整')
  assert.equal(compat.manifestHasId({ modules: [{ id: 'x' }] }, '@deepseek-ai/dsh-client-remote-connection'), false)
  assert.equal(compat.officialRemoteConnection(m), true)
  assert.equal(compat.officialRemoteConnection({ modules: [{ id: 'y' }] }), false)
  console.log('ok  manifestHasId / officialRemoteConnection')
}

/* ── 3. liveshareActive ──────────────────────────────────────── */
{
  assert.equal(compat.liveshareActive({ remote: { liveshareShares: {} } }), true)
  assert.equal(compat.liveshareActive({ remote: {} }), false, '未挂载 = 未启用')
  assert.equal(compat.liveshareActive({}), false)
  assert.equal(compat.liveshareActive(undefined), false)
  const hostile = { get remote() { throw new Error('cordis guard') } }
  assert.equal(compat.liveshareActive(hostile), false, '守卫抛错容错为 false')
  console.log('ok  liveshareActive')
}

/* ── 4. init 运行态 ──────────────────────────────────────────── */
{
  assert.equal(compat.isViewer(), false, 'init 前 viewer=false')
  globalThis.__DSH_LIVESHARE_VIEWER__ = { shareId: 's' }
  const ctx = { modules: { manifest: { modules: [{ id: '@deepseek-ai/dsh-client-remote-connection' }] } } }
  assert.equal(compat.init(ctx), true, 'init 返回 viewer')
  assert.equal(compat.isViewer(), true)
  assert.equal(compat.official(), true, 'manifest 懒取到官方模块')
  delete globalThis.__DSH_LIVESHARE_VIEWER__
  compat.init({})
  assert.equal(compat.isViewer(), false)
  assert.equal(compat.official(), false)
  assert.equal(compat.init(null), false, 'ctx 缺席不炸')
  console.log('ok  init 运行态快照 + 懒取容错')
}

/* ── 5. sharePolicy 决策矩阵 ─────────────────────────────────── */
{
  const p = compat.sharePolicy
  assert.equal(p({ viewer: true }), 'hide')
  assert.equal(p({ viewer: true, official: true, loopback: false, hostAware: true }), 'hide', '观看页优先于一切')
  assert.equal(p({}), 'full')
  assert.equal(p({ official: true, loopback: false, hostAware: true }), 'trim')
  assert.equal(p({ official: true, loopback: false, hostAware: true, officialFirst: false }), 'full', '开关关闭回 full')
  assert.equal(p({ official: true, loopback: true, hostAware: true }), 'full', '回环：官方二维码自身不可用')
  assert.equal(p({ official: true, hostAware: false }), 'full', '旧宿主半无 advertised 字段')
  assert.equal(p({ official: false, loopback: false, hostAware: true }), 'full')
  assert.equal(p({ official: true, loopback: false, hostAware: true, officialFirst: undefined }), 'trim', '缺省开')
  console.log('ok  sharePolicy 决策矩阵')
}

/* ── 6. summarizeShares / LS_SHARE_LABELS ────────────────────── */
{
  assert.deepEqual(compat.summarizeShares(undefined), { total: 0, online: 0, expired: 0, writing: 0 }, '非数组容错')
  const now = Date.parse('2026-12-17T12:00:00Z')
  const shares = [
    { shareId: 'a', online: true, sessionMode: 'view', expiresAt: '2026-12-18T00:00:00Z' },
    { shareId: 'b', online: false, sessionMode: 'write', expiresAt: '2026-12-16T00:00:00Z' },
    { shareId: 'c', sessionMode: 'view' }, /* 无 expiresAt = 永不过期 */
    null, 42, { shareId: 'd', online: true, expiresAt: 'not-a-date' },
  ]
  assert.deepEqual(compat.summarizeShares(shares, now), { total: 6, online: 2, expired: 1, writing: 1 })
  assert.deepEqual(compat.summarizeShares([], now), { total: 0, online: 0, expired: 0, writing: 0 })
  assert.ok(Array.isArray(compat.LS_SHARE_LABELS) && compat.LS_SHARE_LABELS.includes('分享') && compat.LS_SHARE_LABELS.includes('Share'), '八语文案至少含 zh/en')
  console.log('ok  summarizeShares / LS_SHARE_LABELS')
}

/* ── 7. nextLanFromState / nextLanPolicy ─────────────────────── */
{
  const readyState = {
    preferences: { browserAccess: true, networkExposure: 'lan' },
    lan: { state: 'ready', actualPort: 8443, addresses: ['10.0.0.2', '192.168.1.5'], caFingerprint: 'AB:CD' },
  }
  const readyLinks = { localUrl: 'http://127.0.0.1:57773/', lanUrls: ['https://10.0.0.2:8443/', 'https://192.168.1.5:8443/'] }
  const parsed = compat.nextLanFromState(readyState, readyLinks)
  assert.deepEqual(parsed, { ready: true, urls: readyLinks.lanUrls, addresses: ['10.0.0.2', '192.168.1.5'], port: 8443, fingerprint: 'AB:CD' })
  assert.equal(compat.nextLanFromState(null, readyLinks), null, 'state 缺席')
  assert.equal(compat.nextLanFromState({}, readyLinks), null, 'preferences / lan 缺席')
  assert.equal(compat.nextLanFromState({ preferences: {}, lan: {} }, readyLinks), null, '键不全')
  assert.equal(compat.nextLanFromState({ preferences: { browserAccess: true, networkExposure: 'loopback' }, lan: readyState.lan }, readyLinks), null, '未开 LAN 暴露')
  assert.equal(compat.nextLanFromState(readyState, { localUrl: 'http://127.0.0.1:57773/', lanUrls: ['http://10.0.0.2:8443/'] }), null, '非 https 的 lanUrls 不算就绪')
  assert.equal(compat.nextLanFromState(readyState, null), null, 'links 缺席 = 没有 url')
  assert.equal(compat.nextLanFromState({ preferences: { browserAccess: true, networkExposure: 'lan' }, lan: { state: 'inactive', actualPort: 0, addresses: [] } }, readyLinks), null, 'lan 未就绪')
  assert.equal(compat.nextLanFromState({ preferences: { browserAccess: true, networkExposure: 'lan' }, lan: { state: 'failed', actualPort: 8443 } }, readyLinks), null, 'lan 失败态')
  assert.equal(compat.nextLanPolicy({}), 'full', '缺省 = 原始兜底')
  assert.equal(compat.nextLanPolicy({ ready: true }), 'full', '只就绪不让位')
  assert.equal(compat.nextLanPolicy({ yieldOn: true }), 'full', '只开开关没探测到')
  assert.equal(compat.nextLanPolicy({ ready: true, yieldOn: true }), 'guide')
  console.log('ok  nextLanFromState / nextLanPolicy')
}

console.log('compat: 全部通过')
