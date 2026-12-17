/**
 * 客户端模块诊断纯函数（client.modulesdiag.js）的独立测试：
 *   node test/modulesdiag.mjs
 * 覆盖：
 *   - summarize：清单计数、release/rev 截断、failures 过滤与去重、
 *     importErrorOf 补齐引导期失败、全字段容错（缺面不抛）；
 *   - diagnosticText：失败 id / message / release 进文本，无失败标注。
 */
import assert from 'node:assert/strict'

globalThis.window = globalThis
let moduleDef = null
globalThis.__ModuleLoader__ = { load(def) { moduleDef = def } }

await import(new URL('../client.modulesdiag.js', import.meta.url).href)
assert.ok(moduleDef !== null, 'client.modulesdiag.js 必须向 __ModuleLoader__ 注册定义')
const diag = moduleDef.factory()
for (const key of ['init', 'embed', 'open', 'close', 'activate', 'summarize', 'diagnosticText']) {
  assert.equal(typeof diag[key], 'function', `导出必须包含 ${key}`)
}

const MANIFEST = {
  rev: 'abcdef1234567890abcdef',
  release: { version: '0.2.2-rc.5' },
  modules: [{ id: '@deepseek-ai/dsh-api-workspace-files' }, { id: '@deepseek-ai/dsh-client-resources' }, { id: 'dsh-geek-workbench-ui' }],
  plugins: [{ id: '@deepseek-ai/dsh-api-workspace-files' }, { id: '@deepseek-ai/dsh-client-resources' }, { id: 'dsh-geek-workbench-ui' }],
}

/* ── 1. summarize：正常态 ──────────────────────────────────────── */
{
  const s = diag.summarize(MANIFEST, { syncing: false, failures: [] })
  assert.equal(s.total, 3)
  assert.equal(s.entries, 3)
  assert.equal(s.release, '0.2.2-rc.5')
  assert.equal(s.rev, 'abcdef12', 'rev 截断到 8 位')
  assert.equal(s.syncing, false)
  assert.deepEqual(s.failures, [])
  assert.equal(s.allOk, true)
  console.log('ok  summarize 正常态')
}

/* ── 2. summarize：失败列表 + syncing 期间不算就绪 ─────────────── */
{
  const s = diag.summarize(MANIFEST, {
    syncing: false,
    failures: [
      { id: '@deepseek-ai/dsh-api-workspace-files', message: 'client-modules: import failed (see console)' },
      { id: '@deepseek-ai/dsh-api-workspace-files', message: '重复项应去重' },
      null,
      { message: '缺 id 应丢弃' },
      { id: '', message: '空 id 应丢弃' },
      { id: 'x/y', message: 42 },
    ],
  })
  assert.equal(s.failures.length, 2, '去重 + 丢弃畸形项')
  assert.equal(s.failures[0].id, '@deepseek-ai/dsh-api-workspace-files')
  assert.equal(s.failures[0].message, 'client-modules: import failed (see console)')
  assert.equal(s.failures[1].message, '42', '非字符串 message 走 String()')
  assert.equal(s.allOk, false)
  const syncing = diag.summarize(MANIFEST, { syncing: true, failures: [] })
  assert.equal(syncing.syncing, true)
  assert.equal(syncing.allOk, false, '同步中不算就绪')
  console.log('ok  summarize 失败/同步态')
}

/* ── 3. summarize：importErrorOf 补齐引导期失败 ────────────────── */
{
  const importErrorOf = (id) => id === 'dsh-geek-workbench-ui'
    ? Object.assign(new Error('boot-time factory threw'), { message: 'boot-time factory threw' })
    : undefined
  const s = diag.summarize(MANIFEST, { syncing: false, failures: [] }, importErrorOf)
  assert.equal(s.failures.length, 1)
  assert.equal(s.failures[0].id, 'dsh-geek-workbench-ui')
  assert.equal(s.failures[0].message, 'boot-time factory threw')
  /* state.failures 已列出的行不再重复询问 */
  const s2 = diag.summarize(MANIFEST, { syncing: false, failures: [{ id: 'dsh-geek-workbench-ui', message: 'from state' }] }, importErrorOf)
  assert.equal(s2.failures.length, 1)
  assert.equal(s2.failures[0].message, 'from state')
  /* importErrorOf 抛错按无失败处理 */
  const s3 = diag.summarize(MANIFEST, { syncing: false, failures: [] }, () => { throw new Error('boom') })
  assert.deepEqual(s3.failures, [])
  console.log('ok  summarize importErrorOf 补齐')
}

/* ── 4. summarize：全字段容错（宿主面缺席不抛） ────────────────── */
{
  const s1 = diag.summarize(undefined, undefined)
  assert.equal(s1.total, 0)
  assert.deepEqual(s1.failures, [])
  assert.equal(s1.allOk, true)
  assert.equal(s1.release, undefined)
  const s2 = diag.summarize({ modules: 'not-an-array', rev: 7 }, { failures: 'nope', syncing: 'yes' })
  assert.equal(s2.total, 0)
  assert.deepEqual(s2.failures, [])
  assert.equal(s2.syncing, false, '非布尔 syncing 视为 false')
  const s3 = diag.summarize({ modules: [], rev: '' }, { failures: [{ id: 'a' }] })
  assert.equal(s3.rev, undefined, '空 rev 不给')
  console.log('ok  summarize 容错')
}

/* ── 5. diagnosticText：失败 / 就绪两形态 ──────────────────────── */
{
  const bad = diag.diagnosticText(diag.summarize(MANIFEST, {
    syncing: false,
    failures: [{ id: '@deepseek-ai/dsh-api-workspace-files', message: 'client-modules: import failed (see console)' }],
  }))
  assert.match(bad, /DSH client module diagnostics/)
  assert.match(bad, /release: 0\.2\.2-rc\.5 \(rev abcdef12\)/)
  assert.match(bad, /entries: 3, failures: 1/)
  assert.match(bad, /- @deepseek-ai\/dsh-api-workspace-files: client-modules: import failed \(see console\)/)

  const ok = diag.diagnosticText(diag.summarize(MANIFEST, { syncing: false, failures: [] }))
  assert.match(ok, /failures: 0/)
  assert.match(ok, /\(no failures\)/)

  /* compat 快照（第二参数）：三行判定线进诊断文本 */
  const withCompat = diag.diagnosticText(diag.summarize(MANIFEST, { syncing: false, failures: [] }), { viewer: false, official: true, liveshare: false })
  assert.match(withCompat, /compat: viewer=no \/ officialRemoteConnection=yes \/ liveshare=no/)
  const noCompat = diag.diagnosticText(diag.summarize(MANIFEST, { syncing: false, failures: [] }))
  assert.doesNotMatch(noCompat, /compat:/, '未传快照不加行')
  const nullCompat = diag.diagnosticText(diag.summarize(MANIFEST, { syncing: false, failures: [] }), null)
  assert.doesNotMatch(nullCompat, /compat:/, 'null 快照不加行')

  /* undefined 摘要兜底不抛 */
  const bare = diag.diagnosticText(undefined)
  assert.match(bare, /release: unknown/)
  console.log('ok  diagnosticText')
}

console.log('modulesdiag: all tests passed')
