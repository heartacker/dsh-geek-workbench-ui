/**
 * 服务器切换（换心不换皮）宿主半的独立测试（无测试框架，node 直接运行）：
 *   node test/serverswitch.mjs
 * 覆盖：
 *   - extractToken：默认 / 自定义正则、多匹配取最后、无效正则；
 *   - normalizeBaseUrl：裸 host:port 补 scheme、剥 query/hash、拒绝非
 *     http(s) 与带凭据的地址；
 *   - normalizeServerEntry：token 保留 / 清除 / 覆盖三态、logfile 必须有
 *     路径与合法正则、host 型一律拒绝（内置项只合成不落盘）、id 去重；
 *   - resolveStoredToken：manual 缺 key、logfile 读临时日志文件（含多
 *     token 取最后 = 实例重启后读到新 key）、文件缺失、无匹配；
 *   - preflightUrl：本地起 http 服务验证 200/303/401 分类、超时、
 *     端口关闭（unreachable）；
 *   - readServerState / writeServerState：往返、损坏 JSON 回退空清单；
 *   - tokenPreview 打码。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  apply, extractToken, normalizeBaseUrl, normalizeServerEntry, preflightUrl,
  readServerState, resolveStoredToken, STATE_FILE, tokenPreview, writeServerState,
} from '../serverswitch.js'

const listen = (server, host, port) => new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, host, () => resolve())
})
const close = (server) => new Promise(resolve => server.close(() => resolve()))

/* ── 1. extractToken ──────────────────────────────────────────────── */
{
  const log = [
    'dsh web listening at http://172.16.2.155:1673/?token=' + 'a'.repeat(43),
    'some other line',
    'dsh web listening at http://172.16.2.155:1673/?token=' + 'b'.repeat(43),
  ].join('\n')
  assert.equal(extractToken(log), 'b'.repeat(43), '多匹配取最后一次（实例重启后日志里最新 token）')
  assert.equal(extractToken('nothing here'), undefined)
  assert.equal(extractToken(''), undefined)
  assert.equal(extractToken('tok abcd1234', 'tok ([a-z0-9]+)'), 'abcd1234', '自定义正则捕获组')
  assert.equal(extractToken('tok abc', 'tok ([a-c]+'), undefined, '无效正则 → undefined')
  assert.equal(extractToken(log, 'token=([A-Za-z0-9_\\-]+)'), 'b'.repeat(43))
  console.log('ok  extractToken')
}

/* ── 2. normalizeBaseUrl ──────────────────────────────────────────── */
{
  assert.equal(normalizeBaseUrl('10.168.1.207:3080')?.href, 'http://10.168.1.207:3080/')
  assert.equal(normalizeBaseUrl('http://dixon.liuding.xin:1673/?token=xyz#/x')?.href, 'http://dixon.liuding.xin:1673/')
  assert.equal(normalizeBaseUrl('https://example.com')?.href, 'https://example.com/', '无端口的裸地址按默认端口接受')
  assert.equal(normalizeBaseUrl('ftp://x/'), undefined, '非 http(s) 拒绝')
  assert.equal(normalizeBaseUrl('http://u:p@h/'), undefined, '带凭据拒绝')
  assert.equal(normalizeBaseUrl('   '), undefined)
  assert.equal(normalizeBaseUrl('http://'), undefined)
  console.log('ok  normalizeBaseUrl')
}

/* ── 3. normalizeServerEntry ──────────────────────────────────────── */
{
  const used = new Set()
  const a = normalizeServerEntry({ label: '公司207', url: '10.168.1.207:3080', token: 'k'.repeat(43) }, undefined, used)
  assert.equal(a.url, 'http://10.168.1.207:3080')
  assert.equal(a.label, '公司207')
  assert.equal(a.token, 'k'.repeat(43))
  assert.equal(a.tokenSource.type, 'manual')
  assert.ok(/^ss-10-168-1-207-3080/.test(a.id), 'id 由地址生成：' + String(a.id))

  /* token 三态：省略 = 保留；null = 清除；新值 = 覆盖。（used 传空集：
     真实 PUT 流程里 id 由条目自己首先占位，不存在“自己占自己”的情况。） */
  const existing = new Map([[a.id, a]])
  const kept = normalizeServerEntry({ id: a.id, label: '公司207', url: a.url, tokenSource: { type: 'manual' } }, existing, new Set())
  assert.equal(kept.token, 'k'.repeat(43), '省略 token 键 → 保留')
  const cleared = normalizeServerEntry({ id: a.id, url: a.url, tokenSource: { type: 'manual' }, token: null }, existing, new Set())
  assert.equal(cleared.token, undefined, '显式 null → 清除')
  const replaced = normalizeServerEntry({ id: a.id, url: a.url, tokenSource: { type: 'manual' }, token: 'n'.repeat(43) }, existing, new Set())
  assert.equal(replaced.token, 'n'.repeat(43), '新值 → 覆盖')

  /* logfile：必须路径 + 合法正则。 */
  const log1 = normalizeServerEntry({ url: 'x:1', tokenSource: { type: 'logfile' } }, undefined, new Set())
  assert.equal(log1, undefined, 'logfile 缺路径拒绝')
  const log2 = normalizeServerEntry({ url: 'x:1', tokenSource: { type: 'logfile', path: '~/a.log', pattern: '(' } }, undefined, new Set())
  assert.equal(log2, undefined, 'logfile 无效正则拒绝')
  const log3 = normalizeServerEntry({ url: 'x:1', tokenSource: { type: 'logfile', path: '~/a.log' } }, undefined, new Set())
  assert.equal(log3.tokenSource.path, '~/a.log')

  /* host 型一律拒绝（内置「本机」项只由宿主合成，不进清单）。 */
  assert.equal(normalizeServerEntry({ id: 'local', url: 'x:1', tokenSource: { type: 'host' } }, undefined, new Set()), undefined)

  /* id 去重：同地址两条 → 生成不同 id。 */
  const used2 = new Set()
  const e1 = normalizeServerEntry({ url: 'dup:3080' }, undefined, used2)
  const e2 = normalizeServerEntry({ url: 'dup:3080' }, undefined, used2)
  assert.notEqual(e1.id, e2.id)

  /* 非法条目。 */
  assert.equal(normalizeServerEntry('not an object', undefined, new Set()), undefined)
  assert.equal(normalizeServerEntry({ url: '://bad' }, undefined, new Set()), undefined)
  assert.equal(normalizeServerEntry({ url: 'x:1', tokenSource: { type: 'weird' } }, undefined, new Set()), undefined)
  console.log('ok  normalizeServerEntry')
}

/* ── 4. resolveStoredToken（logfile 用临时文件） ──────────────────── */
{
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ss-'))
  try {
    const manual = resolveStoredToken({ tokenSource: { type: 'manual' } })
    assert.equal(manual.reason, 'no-token')

    const logPath = join(dir, 'web.log')
    writeFileSync(logPath, 'start\nurl http://h:1/?token=' + 'o'.repeat(43) + '\nrestart\nurl http://h:1/?token=' + 'p'.repeat(43) + '\n', 'utf8')
    const good = resolveStoredToken({ tokenSource: { type: 'logfile', path: logPath } })
    assert.equal(good.token, 'p'.repeat(43), '日志多 token 取最后（重启后新 key）')

    const missing = resolveStoredToken({ tokenSource: { type: 'logfile', path: join(dir, 'nope.log') } })
    assert.equal(missing.reason, 'logfile')

    writeFileSync(join(dir, 'empty.log'), 'no tokens at all\n', 'utf8')
    const noMatch = resolveStoredToken({ tokenSource: { type: 'logfile', path: join(dir, 'empty.log') } })
    assert.equal(noMatch.reason, 'logfile')
    console.log('ok  resolveStoredToken')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/* ── 5. preflightUrl（本地 http 服务） ────────────────────────────── */
{
  const statuses = { '/ok': 200, '/auth': 401, '/redirect': 303, '/teapot': 418 }
  const server = createServer((req, res) => {
    const path = String(req.url ?? '/').split('?')[0]
    if (path === '/slow') { setTimeout(() => { res.statusCode = 200; res.end() }, 1500); return }
    res.statusCode = statuses[path] ?? 200
    res.end('x')
  })
  await listen(server, '127.0.0.1', 0)
  const base = 'http://127.0.0.1:' + String(server.address().port)
  try {
    assert.equal((await preflightUrl(base + '/ok?token=x')).ok, true, '200 → ok')
    assert.equal((await preflightUrl(base + '/redirect?token=x')).ok, true, '303（认证跳转）→ ok')
    const auth = await preflightUrl(base + '/auth?token=x')
    assert.equal(auth.ok, false)
    assert.equal(auth.reason, 'auth', '401 → auth')
    const teapot = await preflightUrl(base + '/teapot')
    assert.equal(teapot.reason, 'http', '418 → http')
    const slow = await preflightUrl(base + '/slow', 300)
    assert.equal(slow.reason, 'timeout', '超时 → timeout')
    const refused = await preflightUrl('http://127.0.0.1:1/x', 1000)
    assert.equal(refused.reason, 'unreachable', '连接拒绝 → unreachable')
    assert.equal((await preflightUrl('ftp://x/')).reason, 'bad-url')
    console.log('ok  preflightUrl')
  } finally {
    await close(server)
  }
}

/* ── 6. 清单读写往返 + 损坏回退 ───────────────────────────────────── */
{
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ss-'))
  try {
    const file = join(dir, 'server-switcher.json')
    const entry = normalizeServerEntry({ label: '公司207', url: '10.168.1.207:3080', token: 'k'.repeat(43) }, undefined, new Set())
    await writeServerState({ version: 1, servers: [entry] }, file)
    assert.deepEqual(readServerState(file).servers, [entry], '写后读回一致')
    writeFileSync(file, '{ corrupted', 'utf8')
    assert.deepEqual(readServerState(file), { version: 1, servers: [] }, '损坏 JSON → 空清单')
    console.log('ok  readServerState / writeServerState')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/* ── 7. tokenPreview 打码（N2） ───────────────────────────────────── */
{
  assert.equal(tokenPreview('abcdef'.padEnd(43, 'g')), 'abcdef…·43')
  assert.equal(tokenPreview(''), undefined)
  assert.equal(tokenPreview(undefined), undefined)
  console.log('ok  tokenPreview')
}

/* ── 8. apply() 路由装配冒烟：fake ctx 驱动 GET 清单 / PUT / 预检 ──
   注意：路由处理器写的是真实 STATE_FILE（~/.dsh/server-switcher.json）。
   本节先备份用户清单（存在时），结束后原样还原 / 清掉测试产物，
   绝不弄丢用户数据。 */
let backup = null
let hadFile = false
try { backup = readFileSync(STATE_FILE, 'utf8'); hadFile = true } catch { /* 尚无清单 */ }
try {
  /* 从已知空状态开始（此前若有测试残留也一并清掉）。 */
  await writeServerState({ version: 1, servers: [] })
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ss-'))
  const routes = new Map()
  const disposers = []
  const fakeCtx = {
    webServer: { port: 39999, register: route => { routes.set(route.path, route.handler); return () => routes.delete(route.path) } },
    connection: {
      requestRejection: () => undefined,
      authenticatedUrl: base => base + '/?token=fakehosttoken12345678901234567890',
    },
    webApp: { getAdvertisedUrl: () => 'http://127.0.0.1:39999' },
    effect: fn => { disposers.push(fn()); return () => {} },
  }
  apply(fakeCtx)
  assert.equal(routes.size, 4, '四条路由注册：清单 / resolve / preflight / export')
  assert.ok(routes.has('/titlebar-tools/server-switcher'))
  assert.ok(routes.has('/titlebar-tools/server-switcher/resolve'))
  assert.ok(routes.has('/titlebar-tools/server-switcher/preflight'))
  assert.ok(routes.has('/titlebar-tools/server-switcher/export'))

  /* 请求 / 响应桩：请求桩是「注册即回放」的同步 emitter（data → end）。 */
  const fakeReq = (method, url, body) => {
    const chunks = body === undefined ? [] : [Buffer.from(body)]
    const req = {
      method, url, headers: {},
      on(event, cb) {
        if (event === 'data') { for (const chunk of chunks) cb(chunk) }
        else if (event === 'end') cb()
        return req
      },
      destroy() {},
    }
    return req
  }
  const fakeRes = () => {
    const res = { statusCode: 0, headers: {}, body: '' }
    res.setHeader = (k, v) => { res.headers[k.toLowerCase()] = v }
    res.end = data => { if (data !== undefined) res.body += data; res.done = true }
    return res
  }

  /* GET 清单：内置本机项 + 空用户清单。 */
  const res1 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher')(fakeReq('GET', '/'), res1)
  const list = JSON.parse(res1.body)
  assert.equal(res1.statusCode, 200)
  assert.equal(list.local.id, 'local')
  assert.equal(list.local.url, 'http://127.0.0.1:39999')
  assert.equal(list.local.tokenSource.type, 'host')
  assert.deepEqual(list.servers, [])

  /* PUT 保存一条 manual 条目 → GET 回读（打码预览）。 */
  const res2 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher')(fakeReq('PUT', '/', JSON.stringify({
    servers: [{ label: '公司207', url: '10.168.1.207:3080', token: 'z'.repeat(43) }],
  })), res2)
  assert.equal(JSON.parse(res2.body).saved, 1)
  const res3 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher')(fakeReq('GET', '/'), res3)
  const saved = JSON.parse(res3.body).servers
  assert.equal(saved.length, 1)
  assert.equal(saved[0].hasToken, true)
  assert.equal(saved[0].token, undefined, '清单视图不含原始 token')
  assert.equal(saved[0].tokenPreview, 'zzzzzz…·43')

  /* resolve：本机项带 fake token；未知 id 404。 */
  const res4 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher/resolve')(fakeReq('GET', '/resolve?id=local'), res4)
  assert.equal(JSON.parse(res4.body).url, 'http://127.0.0.1:39999/?token=fakehosttoken12345678901234567890')
  const res5 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher/resolve')(fakeReq('GET', '/resolve?id=nope'), res5)
  assert.equal(res5.statusCode, 404)

  /* preflight：本机项直接 ok；远端条目打到本地测试服务。 */
  const server2 = createServer((req, res) => { res.statusCode = req.url?.startsWith('/?token=') ? 303 : 401; res.end() })
  await listen(server2, '127.0.0.1', 0)
  const port = server2.address().port
  const res6 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher/preflight')(fakeReq('GET', '/preflight?id=local'), res6)
  assert.equal(JSON.parse(res6.body).ok, true)
  /* 把 207 条目临时指到本地服务再预检（经真实文件读写）。 */
  const entry = readServerState().servers[0]
  await writeServerState({ version: 1, servers: [{ ...entry, url: 'http://127.0.0.1:' + String(port) }] })
  const res7 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher/preflight')(fakeReq('GET', '/preflight?id=' + encodeURIComponent(entry.id)), res7)
  const pre = JSON.parse(res7.body)
  assert.equal(pre.ok, true, '303 → ok（预检走真实 HTTP）')
  assert.equal(pre.status, 303)
  await close(server2)

  /* export：附件头 + 合法 JSON。 */
  const res8 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher/export')(fakeReq('GET', '/export'), res8)
  assert.equal(res8.headers['content-disposition'], 'attachment; filename="server-switcher.json"')
  assert.ok(Array.isArray(JSON.parse(res8.body).servers))
  console.log('ok  apply() 路由冒烟')
  rmSync(dir, { recursive: true, force: true })
} finally {
  /* 还原用户清单：原有则写回，原本没有则清掉测试产物。 */
  if (hadFile) writeFileSync(STATE_FILE, backup, 'utf8')
  else { try { rmSync(STATE_FILE, { force: true }) } catch { /* 忽略 */ } }
}

console.log('serverswitch: all tests passed')
