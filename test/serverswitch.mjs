/**
 * 服务器切换（换心不换皮）宿主半的独立测试（无测试框架，node 直接运行）：
 *   node test/serverswitch.mjs
 * 覆盖：
 *   - extractToken：默认 / 自定义正则、多匹配取最后、无效正则；
 *   - normalizeBaseUrl：裸 host:port 补 scheme、剥 query/hash、拒绝非
 *     http(s) 与带凭据的地址；
 *   - normalizeServerEntry：token 保留 / 清除 / 覆盖三态、logfile 必须有
 *     路径与合法正则、host 型一律拒绝（内置项只合成不落盘）、id 去重、
 *     稳定收藏 kind:'entry' 透传（仅 manual 型、仅认该值）；
 *   - preflightTargetUrl：普通 key → /?token=…；稳定收藏 key → 对方
 *     mobile-entry 免认证跳板（?key=…），绝不把稳定钥匙当进程 token；
 *   - resolveStoredToken：manual 缺 key、logfile 读临时日志文件（含多
 *     token 取最后 = 实例重启后读到新 key）、文件缺失、无匹配；
 *   - preflightUrl：本地起 http 服务验证 200/303/401 分类、超时、
 *     端口关闭（unreachable）；
 *   - readServerState / writeServerState：往返、损坏 JSON 回退空清单；
 *   - tokenPreview 打码。
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  apply, exchangeEntryToken, extractToken, normalizeBaseUrl, normalizeServerEntry, preflightTargetUrl,
  preflightUrl, readServerState, resolveStoredToken, STATE_FILE, tokenPreview, writeServerState,
} from '../serverswitch.js'

const listen = (server, host, port) => new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, host, () => resolve())
})
const close = (server) => new Promise(resolve => server.close(() => resolve()))

/* ── 1. extractToken ──────────────────────────────────────────────── */
{
  const log = [
    'dsh web listening at http://192.0.2.50:1673/?token=' + 'a'.repeat(43),
    'some other line',
    'dsh web listening at http://192.0.2.50:1673/?token=' + 'b'.repeat(43),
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
  assert.equal(normalizeBaseUrl('192.0.2.10:3080')?.href, 'http://192.0.2.10:3080/')
  assert.equal(normalizeBaseUrl('http://example.com:1673/?token=xyz#/x')?.href, 'http://example.com:1673/')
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
  const a = normalizeServerEntry({ label: '测试服务器', url: '192.0.2.10:3080', token: 'k'.repeat(43) }, undefined, used)
  assert.equal(a.url, 'http://192.0.2.10:3080')
  assert.equal(a.label, '测试服务器')
  assert.equal(a.token, 'k'.repeat(43))
  assert.equal(a.tokenSource.type, 'manual')
  assert.ok(/^ss-192-0-2-10-3080/.test(a.id), 'id 由地址生成：' + String(a.id))

  /* token 三态：省略 = 保留；null = 清除；新值 = 覆盖。（used 传空集：
     真实 PUT 流程里 id 由条目自己首先占位，不存在“自己占自己”的情况。） */
  const existing = new Map([[a.id, a]])
  const kept = normalizeServerEntry({ id: a.id, label: '测试服务器', url: a.url, tokenSource: { type: 'manual' } }, existing, new Set())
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

  /* 稳定收藏 kind：manual + 'entry' 透传；不带 / 伪造值 / 其他型一律剥掉
     （v1.25.0 修复：此前 kind 落盘即被剥，稳定钥匙被当进程 token 打）。 */
  const k1 = normalizeServerEntry({ url: 'h:1', token: 'k'.repeat(43), tokenSource: { type: 'manual', kind: 'entry' } }, undefined, new Set())
  assert.equal(k1.tokenSource.kind, 'entry', 'manual + entry → kind 透传')
  const k2 = normalizeServerEntry({ url: 'h:1', token: 'k'.repeat(43), tokenSource: { type: 'manual' } }, undefined, new Set())
  assert.equal(k2.tokenSource.kind, undefined, '不带 kind → 不造字段')
  const k3 = normalizeServerEntry({ url: 'h:1', token: 'k'.repeat(43), tokenSource: { type: 'manual', kind: 'bogus' } }, undefined, new Set())
  assert.equal(k3.tokenSource.kind, undefined, '伪造 kind 值剥掉')
  const k4 = normalizeServerEntry({ url: 'x:1', tokenSource: { type: 'logfile', path: '~/a.log', kind: 'entry' } }, undefined, new Set())
  assert.equal(k4.tokenSource.kind, undefined, 'logfile 不带 kind')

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

/* ── 5.5 preflightTargetUrl：稳定收藏 key 必须走跳板 ──────────────── */
{
  assert.equal(preflightTargetUrl('http://h:3080', 'K', false), 'http://h:3080/?token=K')
  assert.equal(preflightTargetUrl('http://h:3080', 'K', true), 'http://h:3080/titlebar-tools/mobile-entry?key=K')
  assert.equal(preflightTargetUrl('http://h:3080/', 'K', true), 'http://h:3080/titlebar-tools/mobile-entry?key=K', '根路径尾斜杠不叠加')
  assert.equal(preflightTargetUrl('http://h:3080/base/', 'K', true), 'http://h:3080/base/titlebar-tools/mobile-entry?key=K', '带基路径接在路径后')
  assert.equal(preflightTargetUrl('http://h:3080/?token=old', 'K', false), 'http://h:3080/?token=K', '覆盖旧查询')
  console.log('ok  preflightTargetUrl')
}

/* ── 6. 清单读写往返 + 损坏回退 ───────────────────────────────────── */
{
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ss-'))
  try {
    const file = join(dir, 'server-switcher.json')
    const entry = normalizeServerEntry({ label: '测试服务器', url: '192.0.2.10:3080', token: 'k'.repeat(43) }, undefined, new Set())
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
    /* 0.3：connection.requestRejection / connection.authenticatedUrl 均已移除
       ——进程 token 经 webserver/entry-url 现场收集（token 提供方 push 带
       token 的入口），这里按官方形状桩掉。 */
    emit: (target, event, baseUrl, entries) => {
      if (event === 'webserver/entry-url') entries.push({ label: 'dsh web', url: baseUrl + '/?token=fakehosttoken12345678901234567890', open: true })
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
    servers: [{ label: '测试服务器', url: '192.0.2.10:3080', token: 'z'.repeat(43) }],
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
  /* 把该条目临时指到本地服务再预检（经真实文件读写）。 */
  const entry = readServerState().servers[0]
  await writeServerState({ version: 1, servers: [{ ...entry, url: 'http://127.0.0.1:' + String(port) }] })
  const res7 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher/preflight')(fakeReq('GET', '/preflight?id=' + encodeURIComponent(entry.id)), res7)
  const pre = JSON.parse(res7.body)
  assert.equal(pre.ok, true, '303 → ok（预检走真实 HTTP）')
  assert.equal(pre.status, 303)
  await close(server2)

  /* 稳定收藏 key 条目端到端：PUT 落盘（kind 必须透传）→ 预检必须打对方
     免认证跳板 /titlebar-tools/mobile-entry?key=…，绝不能把稳定钥匙当
     进程 token 打 /?token=（v1.19.0–1.24.x「导入即 key 失效」的根因）。 */
  const seen = []
  const server3 = createServer((req, res) => {
    const u = String(req.url ?? '')
    seen.push(u)
    res.statusCode = u.startsWith('/titlebar-tools/mobile-entry?key=') ? 302 : 401
    res.end()
  })
  await listen(server3, '127.0.0.1', 0)
  const res9 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher')(fakeReq('PUT', '/', JSON.stringify({
    servers: [{ label: '稳定收藏机', url: 'http://127.0.0.1:' + String(server3.address().port), token: 'e'.repeat(43), tokenSource: { type: 'manual', kind: 'entry' } }],
  })), res9)
  assert.equal(JSON.parse(res9.body).saved, 1, 'entry 条目保存成功（kind 不再被剥）')
  const res10 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher')(fakeReq('GET', '/'), res10)
  const entView = JSON.parse(res10.body).servers[0]
  assert.equal(entView.tokenSource?.kind, 'entry', 'GET 清单回读 kind 透传')
  const res11 = fakeRes()
  await routes.get('/titlebar-tools/server-switcher/preflight')(fakeReq('GET', '/preflight?id=' + encodeURIComponent(entView.id)), res11)
  const preE = JSON.parse(res11.body)
  assert.equal(preE.ok, true, '稳定钥匙经跳板 302 → ok')
  assert.equal(preE.status, 302)
  assert.equal(seen[0], '/titlebar-tools/mobile-entry?key=' + 'e'.repeat(43), '打的是跳板且携带 key：' + String(seen[0]))
  await close(server3)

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

/* ── 9. exchangeEntryToken：跳板换 token 只走一跳 ───────────────────
   v1.28.1 前切走用 fetch redirect:'follow' 跟到底——对方认证在 /?token=…
   上还会自己 303 './' 一跳（查询参数丢弃），response.url 丢了 token 被
   误判「钥匙被拒」：预检 ✓ 一点切换就 ✗。回归：302 的相对 Location 必须按
   跳板地址解析成带 token 的绝对地址；403 / 429 单独文案。 */
{
  const KEY = 'k'.repeat(43)
  /* 模拟完整链路：跳板 302（相对 Location）→ /?token=… 303 './' → 200。 */
  const chain = createServer((req, res) => {
    const u = String(req.url ?? '')
    if (u.startsWith('/titlebar-tools/mobile-entry?key=')) {
      res.statusCode = 302
      res.setHeader('location', '/?token=' + 't'.repeat(43))
      res.end()
    } else if (u.startsWith('/?token=')) {
      res.statusCode = 303
      res.setHeader('location', './')
      res.end()
    } else { res.statusCode = 200; res.end('app') }
  })
  await listen(chain, '127.0.0.1', 0)
  const base = 'http://127.0.0.1:' + String(chain.address().port)
  const good = await exchangeEntryToken(base + '/titlebar-tools/mobile-entry?key=' + KEY)
  assert.ok(good.url !== undefined, '302 → 解析出带 token 的地址')
  assert.equal(
    good.url,
    base + '/?token=' + 't'.repeat(43),
    '相对 Location 按跳板地址解析，绝不能跟到 303 之后的裸 /',
  )
  await close(chain)

  const reject = createServer((req, res) => { res.statusCode = 403; res.end() })
  await listen(reject, '127.0.0.1', 0)
  const bad = await exchangeEntryToken('http://127.0.0.1:' + String(reject.address().port) + '/titlebar-tools/mobile-entry?key=' + KEY)
  assert.match(bad.error, /稳定钥匙被对方拒绝/, '403 → 钥匙被拒文案')
  await close(reject)

  const limited = createServer((req, res) => { res.statusCode = 429; res.end() })
  await listen(limited, '127.0.0.1', 0)
  const rate = await exchangeEntryToken('http://127.0.0.1:' + String(limited.address().port) + '/titlebar-tools/mobile-entry?key=' + KEY)
  assert.match(rate.error, /限流锁定/, '429 → 限流文案')
  await close(limited)
  console.log('ok  exchangeEntryToken（一跳换 token / 403 / 429）')
}

console.log('serverswitch: all tests passed')
