/**
 * titlebar-tools 转发器与网络解析的独立测试（无测试框架，node 直接运行）：
 *   node test/forwarder.mjs
 * 覆盖：
 *   - rewriteAuthorityHeaders：等于本转发器地址的 Host/Origin 改写为回环，
 *     其他值原样透传（不洗白 DNS rebinding）；
 *   - createForwarderServer：GET/POST（含大 body 流式）经转发器改写后到达
 *     上游；WebSocket 升级请求头同样被改写，升级后按原始字节转接；
 *   - resolveNetworks：注入配置对象时的三级解析策略（不触碰真实配置文件）；
 *   - mobileEntryRejectionHtml：稳定收藏跳板 403/429 拒绝页（固定文案、
 *     不回显 key / IP，429 显示剩余等待时长）。
 */
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import { connect as tcpConnect } from 'node:net'
import { authzBlockedHtml, authzBlockReason, authzCodeState, authzWaitingHtml, clientIpOf, createForwarderServer, createRateLimiter, currentIpv4s, deepLinkSuffix, makeAuthzCode, mobileEntryRejectionHtml, mobileKeyExpired, mobileKeyExpiresAt, MOBILE_KEY_IDLE_MS, resolveNetworks, rewriteAuthorityHeaders, sanitizeAuthzCodes, sanitizeAuthzSessions, sanitizeInputHist, sanitizeMobileKeys, sanitizePrefs, STABLE_COOKIE_NAME, stableCookieHeader, stableExemptRequest, stableKeyValid } from '../index.js'

const listen = (server, host, port) => new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(port, host, () => resolve())
})

const roundTrip = (port, path, headers, method, body) => new Promise((resolve, reject) => {
  const req = httpRequest({ host: '127.0.0.1', port, path, method, headers }, res => {
    let data = ''
    res.on('data', chunk => { data += chunk })
    res.on('end', () => resolve({ status: res.statusCode, body: data }))
  })
  req.on('error', reject)
  if (body !== undefined) req.end(body)
  else req.end()
})

/* ── 1. 纯函数：Host/Origin 规范化 ─────────────────────────────────── */
{
  const rewritten = rewriteAuthorityHeaders(
    { host: '10.0.0.1:9000', origin: 'http://10.0.0.1:9000', cookie: 'x=1', connection: 'keep-alive' },
    '10.0.0.1:9000',
    '127.0.0.1:3080',
  )
  assert.equal(rewritten.host, '127.0.0.1:3080')
  assert.equal(rewritten.origin, 'http://127.0.0.1:3080')
  assert.equal(rewritten.cookie, 'x=1')
  assert.equal(rewritten.connection, 'keep-alive', '升级路径依赖的 connection 头必须保留')
  const kept = rewriteAuthorityHeaders(
    { host: 'evil.example', origin: 'http://evil.example' },
    '10.0.0.1:9000',
    '127.0.0.1:3080',
  )
  assert.equal(kept.host, 'evil.example', '外来 Host 不得被改写')
  assert.equal(kept.origin, 'http://evil.example', '外来 Origin 不得被改写')
  console.log('ok  rewriteAuthorityHeaders')
}

/* ── 2. 端到端：反向代理 + WebSocket 升级 ──────────────────────────── */
{
  const upstream = createServer((req, res) => {
    let bodyLength = 0
    req.on('data', chunk => { bodyLength += chunk.length })
    req.on('end', () => {
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({
        host: req.headers.host,
        origin: req.headers.origin,
        method: req.method,
        path: req.url,
        bodyLength,
      }))
    })
  })
  upstream.on('upgrade', (req, socket) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n')
    socket.write('host=' + String(req.headers.host) + '\n')
    socket.pipe(socket)
  })
  await listen(upstream, '127.0.0.1', 0)
  const upstreamPort = upstream.address().port

  const forwarder = createForwarderServer(upstreamPort)
  await listen(forwarder, '127.0.0.1', 0)
  const forwarderPort = forwarder.address().port
  const dialed = '127.0.0.1:' + String(forwarderPort)
  const upstreamAuthority = '127.0.0.1:' + String(upstreamPort)

  try {
    /* GET：Host/Origin 均等于转发器地址 → 上游收到回环授权。 */
    const get = JSON.parse((await roundTrip(forwarderPort, '/ping?x=1', { host: dialed, origin: 'http://' + dialed }, 'GET')).body)
    assert.equal(get.host, upstreamAuthority)
    assert.equal(get.origin, 'http://' + upstreamAuthority)
    assert.equal(get.method, 'GET')
    assert.equal(get.path, '/ping?x=1')

    /* POST 大 body：流式转发不截断。 */
    const payload = 'x'.repeat(300000)
    const post = JSON.parse((await roundTrip(forwarderPort, '/submit', { host: dialed, origin: 'http://' + dialed, 'content-length': String(payload.length) }, 'POST', payload)).body)
    assert.equal(post.method, 'POST')
    assert.equal(post.bodyLength, payload.length)
    assert.equal(post.host, upstreamAuthority)

    /* 外来 Host 原样透传（真实宿主里会被 Host 栅栏拒绝）。 */
    const evil = JSON.parse((await roundTrip(forwarderPort, '/evil', { host: 'evil.example' }, 'GET')).body)
    assert.equal(evil.host, 'evil.example')

    /* WebSocket 升级：请求头被改写，升级后原始字节双向转接。 */
    const wsResult = await new Promise((resolve, reject) => {
      const socket = tcpConnect({ host: '127.0.0.1', port: forwarderPort }, () => {
        socket.write(
          'GET /ws HTTP/1.1\r\n' +
          'Host: ' + dialed + '\r\n' +
          'Upgrade: websocket\r\n' +
          'Connection: Upgrade\r\n' +
          'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n' +
          '\r\n',
        )
      })
      let data = ''
      socket.on('data', chunk => {
        data += chunk
        if (data.includes('host=') && data.includes('echo-back')) {
          socket.destroy()
          resolve(data)
        }
      })
      socket.on('error', reject)
      /* 收到 101 后回发一段原始帧，验证双向转接。 */
      const earlyEcho = setInterval(() => {
        if (data.includes('101 Switching Protocols')) {
          socket.write('echo-back')
          clearInterval(earlyEcho)
        }
      }, 10)
      setTimeout(() => { clearInterval(earlyEcho); socket.destroy(); reject(new Error('websocket 测试超时: ' + JSON.stringify(data))) }, 5000)
    })
    assert.match(wsResult, /HTTP\/1\.1 101 Switching Protocols/)
    assert.ok(wsResult.includes('host=' + upstreamAuthority), '升级请求的 Host 应被改写为回环授权')
    assert.ok(wsResult.includes('echo-back'), '升级后应双向转接原始字节')
    console.log('ok  createForwarderServer (GET/POST/upgrade)')
  } finally {
    forwarder.close()
    upstream.close()
    await new Promise(resolve => { forwarder.on('close', resolve); upstream.on('close', resolve) })
  }
}

/* ── 3. 网络解析策略（注入网卡与配置，不触碰真实文件） ──────────────── */
{
  const fakeIfaces = {
    Loopback: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
    Mihomo: [{ address: '198.18.0.1', family: 'IPv4', internal: false }],
    APIPA: [{ address: '169.254.1.2', family: 'IPv4', internal: false }],
    '本地连接 2': [{ address: '172.16.17.39', family: 'IPv4', internal: false }],
    OrayBoxVpnEnt: [{ address: '172.16.2.155', family: 'IPv4', internal: false }],
    WLAN: [{ address: '10.1.1.227', family: 'IPv4', internal: false }],
  }
  /* 无配置：有多少可用网卡就显示多少（排除回环/APIPA/TUN fake-ip），物理局域网排第一。 */
  const auto = resolveNetworks({}, fakeIfaces)
  assert.deepEqual(Object.keys(auto), ['WLAN', '本地连接 2', 'OrayBoxVpnEnt'])
  assert.equal(auto.WLAN.ip, '10.1.1.227')
  assert.equal(auto.WLAN.port, 3080)
  assert.equal(auto['本地连接 2'].ip, '172.16.17.39')
  assert.equal(auto.OrayBoxVpnEnt.ip, '172.16.2.155')

  /* 有配置：仅作匹配网卡的 label/port 覆盖，未配置的网卡仍自动保留；不存在的网卡不硬显示。 */
  const withOverrides = resolveNetworks({
    networks: {
      lan: { label: 'WiFi', ifname: 'WLAN', port: 3080 },
      offline: { label: '已断开', ifname: 'Disconnected', port: 3082 },
    },
  }, fakeIfaces)
  assert.deepEqual(Object.keys(withOverrides), ['lan', '本地连接 2', 'OrayBoxVpnEnt'])
  assert.equal(withOverrides.lan.label, 'WiFi')
  assert.equal(withOverrides.lan.ip, '10.1.1.227')
  assert.equal(withOverrides.offline, undefined)
  console.log('ok  resolveNetworks (全量网卡枚举 + 配置覆盖)')
}

/* ── 4. mobile-entry 限流器 ─────────────────────────────────────────── */
{
  let fakeNow = 1000
  const limiter = createRateLimiter({ maxFailures: 3, windowMs: 1000, lockMs: 5000, maxKeys: 2, now: () => fakeNow })
  assert.equal(limiter.isBlocked('10.0.0.2').blocked, false)
  assert.equal(limiter.recordFailure('10.0.0.2').blocked, false)
  assert.equal(limiter.recordFailure('10.0.0.2').blocked, false)
  const locked = limiter.recordFailure('10.0.0.2')
  assert.equal(locked.blocked, true)
  assert.equal(locked.retryAfterSec, 5)
  assert.equal(limiter.isBlocked('10.0.0.2').blocked, true)

  /* 锁定期满后自动解除，新失败重新从 1 计数 */
  fakeNow += 5001
  assert.equal(limiter.isBlocked('10.0.0.2').blocked, false)
  assert.equal(limiter.recordFailure('10.0.0.2').blocked, false)

  /* 成功命中 reset 清理失败记录 */
  limiter.reset('10.0.0.2')
  assert.equal(limiter.size(), 0)

  /* maxKeys 有界淘汰 */
  limiter.recordFailure('10.0.0.1')
  limiter.recordFailure('10.0.0.2')
  limiter.recordFailure('10.0.0.3')
  assert.ok(limiter.size() <= 2, '限流器键数不得超过 maxKeys')
  console.log('ok  createRateLimiter')
}

/* ── 5. 稳定收藏跳板的拒绝页（纯函数） ──────────────────────────────── */
{
  const invalid = mobileEntryRejectionHtml('invalid')
  assert.ok(invalid.startsWith('<!doctype html>'), '403 页是完整 HTML 文档')
  assert.ok(invalid.includes('链接已失效'), '403 页标题：钥匙失效')
  assert.ok(invalid.includes('重新扫码'), '403 页给出下一步指引')
  assert.ok(invalid.includes('<meta name="viewport"'), '手机优先：viewport meta')
  assert.ok(invalid.includes('charset="utf-8"'), '字符集显式声明')
  assert.ok(!invalid.includes('key='), '拒绝页绝不回显 key')
  assert.ok(!/[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}/.test(invalid), '拒绝页绝不回显 IP')

  const blocked = mobileEntryRejectionHtml('blocked', 125)
  assert.ok(blocked.startsWith('<!doctype html>'), '429 页是完整 HTML 文档')
  assert.ok(blocked.includes('尝试太频繁'), '429 页标题：限流锁定')
  assert.ok(blocked.includes('2 分 5 秒'), '429 页显示剩余等待时长（125 秒 → 2 分 5 秒）')
  assert.ok(!blocked.includes('key='), '拒绝页绝不回显 key')

  const zero = mobileEntryRejectionHtml('blocked', 0)
  assert.ok(zero.includes('0 秒'), '非法 / 零时长兜底为 0 秒')
  assert.notEqual(invalid, blocked, '两种拒绝原因页面不同')

  const expired = mobileEntryRejectionHtml('expired')
  assert.ok(expired.startsWith('<!doctype html>'), '闲置失效页是完整 HTML 文档')
  assert.ok(expired.includes('链接已闲置失效'), '闲置失效页标题')
  assert.ok(expired.includes('30 天'), '页面说明 30 天闲置策略')
  assert.ok(expired.includes('自动续期'), '页面提到使用即续期')
  assert.ok(!expired.includes('key='), '拒绝页绝不回显 key')
  assert.notEqual(expired, invalid, '闲置失效页与钥匙失效页不同')
  console.log('ok  mobileEntryRejectionHtml')
}

/* ── 5.5 设备钥匙闲置有效期（纯函数）：30 天滚动，使用即续期 ────────── */
{
  const now = 1_800_000_000_000
  const entry = (createdAt, lastUsedAt) => ({ id: 'dev-a', key: 'k'.repeat(43), createdAt, lastUsedAt })
  assert.equal(
    mobileKeyExpiresAt(entry(now - 1000, 0)),
    now - 1000 + MOBILE_KEY_IDLE_MS,
    '从未使用：按创建时刻起算 30 天',
  )
  assert.equal(
    mobileKeyExpiresAt(entry(now - 10 * 86400000, now - 86400000)),
    now - 86400000 + MOBILE_KEY_IDLE_MS,
    '滚动续期：lastUsedAt 比 createdAt 新时按最后使用时刻起算',
  )
  assert.equal(mobileKeyExpired(entry(now - MOBILE_KEY_IDLE_MS - 1000, 0), now), true, '闲置满 30 天 → 失效')
  assert.equal(mobileKeyExpired(entry(now - MOBILE_KEY_IDLE_MS + 1000, 0), now), false, '差 1 秒满 30 天 → 仍有效')
  assert.equal(mobileKeyExpired(entry(0, now - 1000), now), false, '刚用过 → 有效（续期）')
  console.log('ok  mobileKeyExpiresAt / mobileKeyExpired')
}

/* ── 6. 设备钥匙数组白名单化（纯函数） ───────────────────────────────── */
{
  assert.equal(sanitizeMobileKeys(undefined), null, '非数组 → null（触发旧字段迁移路径）')
  assert.equal(sanitizeMobileKeys('x'), null)
  assert.equal(sanitizeMobileKeys({}), null)

  const good = 'k'.repeat(43)
  const kept = sanitizeMobileKeys([
    { id: 'dev-a', label: '  我的手机  ', key: good, createdAt: 123, lastUsedAt: 456, lastIp: '10.1.1.5' },
    { id: 'dev-b', label: '', key: good, createdAt: 'x', lastUsedAt: 'y', lastIp: 42 },  // label 缺省 / 字段畸形兜底
    { id: 'bad-key', label: 'x', key: 'short' },          // 钥匙不合格 → 丢弃
    { id: 'bad id!', label: 'x', key: good },             // id 含非法字符 → 丢弃
    null, 'junk',                                          // 非对象 → 丢弃
    { key: good },                                         // 无 id → 丢弃
  ])
  assert.equal(kept.length, 2)
  assert.deepEqual(kept[0], { id: 'dev-a', label: '我的手机', key: good, createdAt: 123, lastUsedAt: 456, lastIp: '10.1.1.5' }, '合法项原样保留（label 去空白）')
  assert.deepEqual(kept[1], { id: 'dev-b', label: '未命名设备', key: good, createdAt: 0, lastUsedAt: 0, lastIp: '' }, '畸形字段兜底为缺省')
  assert.ok(!JSON.stringify(kept).includes('"key": "short"'), '裸 key 不会从畸形项漏进去')

  const many = []
  for (let i = 0; i < 20; i++) many.push({ id: 'dev-' + i, label: 'd' + i, key: good })
  assert.equal(sanitizeMobileKeys(many).length, 16, '上限 16 台')

  const empty = sanitizeMobileKeys([])
  assert.deepEqual(empty, [], '空数组是权威值（吊销到零台不会被迁移复活）')
  console.log('ok  sanitizeMobileKeys')
}

/* ── 7. 「在手机打开」深链后缀（纯函数） ────────────────────────────── */
{
  assert.equal(deepLinkSuffix('ses_abc123XYZ'), '#dsh-open=ses_abc123XYZ', '合法会话 id → 深链后缀')
  assert.equal(deepLinkSuffix('a'.repeat(128)), '#dsh-open=' + 'a'.repeat(128), '128 位上限含边界')
  assert.equal(deepLinkSuffix(undefined), '', '缺省 → 空串')
  assert.equal(deepLinkSuffix(''), '', '空串 → 空串')
  assert.equal(deepLinkSuffix(null), '', 'null → 空串')
  assert.equal(deepLinkSuffix('abc'), '', '过短（<6）拒绝')
  assert.equal(deepLinkSuffix('a'.repeat(129)), '', '过长（>128）拒绝')
  assert.equal(deepLinkSuffix('abc def'), '', '空格拒绝')
  assert.equal(deepLinkSuffix('a#b'), '', '# 拒绝（防再拆 fragment）')
  assert.equal(deepLinkSuffix('../etc'), '', '路径穿越字符拒绝')
  assert.equal(deepLinkSuffix("a'b"), '', '引号拒绝')
  assert.equal(deepLinkSuffix('a&b=c'), '', '查询参数字符拒绝')
  console.log('ok  deepLinkSuffix')
}

/* ── 8. 授权接入：纯函数 ────────────────────────────────────────────── */
{
  const code = makeAuthzCode()
  assert.match(code, /^[A-Za-z0-9_-]{8}$/, '授权码 = 8 位 base64url')
  assert.notEqual(makeAuthzCode(), makeAuthzCode(), '随机不重复')

  assert.equal(sanitizeAuthzCodes('x'), null)
  const codes = sanitizeAuthzCodes([
    { id: 'auth-a', code, status: 'pending', createdAt: 1, expiresAt: 2, ip: '10.0.0.5', ua: ' iPhone · Safari ' },
    { id: 'bad code!', code },
    { id: 'auth-b', code: 'short' },
    null, 'junk',
  ])
  assert.equal(codes.length, 1, '畸形项丢弃')
  assert.deepEqual(codes[0], { id: 'auth-a', code, status: 'pending', createdAt: 1, expiresAt: 2, released: false, ip: '10.0.0.5', ua: 'iPhone · Safari' }, '合法项收敛保留')
  const many = []
  for (let i = 0; i < 12; i++) many.push({ id: 'auth-' + i, code: makeAuthzCode() })
  assert.equal(sanitizeAuthzCodes(many).length, 8, '授权码上限 8 条')

  assert.equal(sanitizeAuthzSessions('x'), null)
  const sessions = sanitizeAuthzSessions([
    { id: 'ses-a', ip: '10.0.0.5', ua: 'Android · Chrome', approvedAt: 5, expiresAt: 6 },
    { id: 'bad ip', ip: '' },
    null,
  ])
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].revoked, false, '缺省未撤销')

  const now = 1_000_000
  const mkCode = (over) => ({ id: 'auth-x', code, status: 'pending', createdAt: 0, expiresAt: now + 1000, ...over })
  assert.equal(authzCodeState(mkCode({}), now), 'pending')
  assert.equal(authzCodeState(mkCode({ status: 'approved' }), now), 'approved')
  assert.equal(authzCodeState(mkCode({ status: 'approved', expiresAt: now - 1 }), now), 'expired', '过期优先于已批准')
  assert.equal(authzCodeState(mkCode({ status: 'denied' }), now), 'denied')
  assert.equal(authzCodeState(null, now), 'expired')

  assert.equal(authzBlockReason([{ id: 's', ip: '10.0.0.5', expiresAt: now + 1000, revoked: false }], '10.0.0.5', now), null, '有效会话放行')
  assert.equal(authzBlockReason([{ id: 's', ip: '10.0.0.5', expiresAt: now + 1000, revoked: true }], '10.0.0.5', now), 'revoked', '撤销 → 拦')
  assert.equal(authzBlockReason([{ id: 's', ip: '10.0.0.5', expiresAt: now - 1, revoked: false }], '10.0.0.5', now), 'expired', '到期 → 拦')
  assert.equal(authzBlockReason([{ id: 's', ip: '10.0.0.5', expiresAt: now + 1000, revoked: false }], '10.0.0.9', now), null, '无记录 IP 放行（不误伤本机 / 其他设备）')
  assert.equal(authzBlockReason([
    { id: 'old', ip: '10.0.0.5', approvedAt: 100, expiresAt: now + 1000, revoked: true },
    { id: 'new', ip: '10.0.0.5', approvedAt: 200, expiresAt: now + 1000, revoked: false },
  ], '10.0.0.5', now), null, '同 IP 重新授权：最新会话生效，旧撤销记录不拖累')
  assert.equal(authzBlockReason([
    { id: 'old', ip: '10.0.0.5', approvedAt: 100, expiresAt: now + 1000, revoked: false },
    { id: 'new', ip: '10.0.0.5', approvedAt: 200, expiresAt: now + 1000, revoked: true },
  ], '10.0.0.5', now), 'revoked', '最新会话被撤销 → 拦（新记录为准，不看成次）')
  assert.equal(authzBlockReason(undefined, '10.0.0.5', now), null)

  assert.equal(clientIpOf({ headers: { 'x-forwarded-for': '10.1.2.3, 10.0.0.1' }, socket: { remoteAddress: '127.0.0.1' } }), '10.1.2.3', 'XFF 首个 = 真实拨号 IP')
  assert.equal(clientIpOf({ headers: {}, socket: { remoteAddress: '::ffff:192.168.1.7' } }), '192.168.1.7', '::ffff: 前缀归一')
  assert.equal(clientIpOf({ headers: {}, socket: { remoteAddress: '::1' } }), '127.0.0.1')
  assert.equal(clientIpOf({ headers: {}, socket: {} }), 'unknown')

  assert.ok(authzWaitingHtml('Ab3xYz09').includes('Ab3xYz09'), '等待页内嵌轮询码')
  assert.ok(authzWaitingHtml('Ab3xYz09').includes('/titlebar-tools/authz-poll'), '等待页轮询授权路由')
  assert.ok(authzWaitingHtml('<script>x</script>').includes('""'), '非法码不入页（防注入）')
  const blockedPage = authzBlockedHtml('revoked')
  assert.ok(blockedPage.includes('断开'), '撤销拦截页文案')
  assert.ok(authzBlockedHtml('expired').includes('到期'), '到期拦截页文案')
  assert.notEqual(blockedPage, authzBlockedHtml('expired'), '两种拦截原因页面不同')
  assert.ok(!/[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}/.test(blockedPage), '拦截页不回显 IP')
  console.log('ok  授权接入纯函数')
}

/* ── 9. 转发器 IP 门禁：命中 403 + 敲门豁免 + XFF 覆写 ──────────────── */
{
  const upstream = createServer((req, res) => {
    req.resume()
    req.on('end', () => res.end(JSON.stringify({ xff: req.headers['x-forwarded-for'] ?? null })))
  })
  await listen(upstream, '127.0.0.1', 0)
  const upstreamPort = upstream.address().port
  /* 本机测试实际拨号 IP = 127.0.0.1，拦它即命中门禁。 */
  const forwarder = createForwarderServer(upstreamPort, {
    isBlocked: (ip) => (ip === '127.0.0.1' ? 'revoked' : null),
    track: () => {},
  })
  await listen(forwarder, '127.0.0.1', 0)
  const port = forwarder.address().port
  try {
    const blocked = await roundTrip(port, '/anything', { host: 'x' }, 'GET')
    assert.equal(blocked.status, 403, '命中门禁 → 403')
    assert.ok(blocked.body.includes('断开'), '拦截回撤销文案页')
    const open = await roundTrip(port, '/titlebar-tools/authz-poll?code=x', { host: 'x' }, 'GET')
    assert.notEqual(open.status, 403, '敲门通道（authz-* 路径）豁免门禁')
    const echo = JSON.parse(open.body)
    assert.equal(echo.xff, '127.0.0.1', '转发请求带覆写的 x-forwarded-for')
  } finally {
    forwarder.close()
    upstream.close()
  }
  console.log('ok  转发器 IP 门禁 + 敲门豁免 + XFF')
}

/* ── 9b. 稳定钥匙豁免：访客「断开」不连坐稳定收藏 ──────────────────── */
{
  const now = 3_000_000_000 /* 拨到正数纪元：30 天前的时间戳为正，能表达「闲置失效」 */
  const keys = [
    { id: 'dev-a', label: '手机', key: 'k-live-aaaaaaaaaaaaaaaaaaaa', createdAt: 0, lastUsedAt: now - 1000, lastIp: '' },
    { id: 'dev-b', label: '旧机', key: 'k-dead-bbbbbbbbbbbbbbbbbbb', createdAt: now - MOBILE_KEY_IDLE_MS - 5000, lastUsedAt: 0, lastIp: '' },
  ]
  /* dev-b 从未使用：expiresAt = createdAt + 30d < now → 闲置失效。 */
  const live = keys[0]
  const dead = keys[1]
  assert.equal(mobileKeyExpired(live, now), false)
  assert.equal(mobileKeyExpired(dead, now), true, 'fixture：dev-b 已闲置失效')

  assert.equal(stableKeyValid('k-live-aaaaaaaaaaaaaaaaaaaa', keys, now), true, '有效钥匙命中')
  assert.equal(stableKeyValid('k-dead-bbbbbbbbbbbbbbbbbbb', keys, now), false, '闲置失效钥匙不算有效')
  assert.equal(stableKeyValid('k-wrong-ccccccccccccccccccc', keys, now), false, '错钥匙不算有效')
  assert.equal(stableKeyValid('', keys, now), false)
  assert.equal(stableKeyValid('k-live-aaaaaaaaaaaaaaaaaaaa', [], now), false, '零钥匙 = 全不豁免')

  assert.equal(stableExemptRequest({ url: '/titlebar-tools/mobile-entry?key=k-live-aaaaaaaaaaaaaaaaaaaa', headers: {} }, keys, now), true, '跳板首跳有效 key 豁免')
  assert.equal(stableExemptRequest({ url: '/titlebar-tools/mobile-entry?key=k-dead-bbbbbbbbbbbbbbbbbbb', headers: {} }, keys, now), false, '失效 key 首跳不豁免')
  assert.equal(stableExemptRequest({ url: '/?token=x', headers: { cookie: STABLE_COOKIE_NAME + '=k-live-aaaaaaaaaaaaaaaaaaaa' } }, keys, now), true, '有效 Cookie 豁免（任意路径）')
  assert.equal(stableExemptRequest({ url: '/?token=x', headers: { cookie: STABLE_COOKIE_NAME + '=k-dead-bbbbbbbbbbbbbbbbbbb' } }, keys, now), false, '失效钥匙的 Cookie 不豁免')
  assert.equal(stableExemptRequest({ url: '/?token=x', headers: { cookie: 'other=1; ' + STABLE_COOKIE_NAME + '=k-live-aaaaaaaaaaaaaaaaaaaa; x=2' } }, keys, now), true, '多段 Cookie 中识别稳定凭据')
  assert.equal(stableExemptRequest({ url: '/?token=x', headers: {} }, keys, now), false, '无凭据不豁免')
  assert.equal(stableExemptRequest({ url: '/titlebar-tools/mobile-entry' }, keys, now), false, '跳板无 key 不豁免')
  assert.equal(stableExemptRequest(null, keys, now), false)
  assert.equal(stableExemptRequest({ url: '/', headers: {} }, null, now), false)
  assert.ok(stableCookieHeader('k-live-aaaaaaaaaaaaaaaaaaaa').startsWith(STABLE_COOKIE_NAME + '=k-live'), 'Cookie 头形态（HttpOnly 同名）')
  assert.ok(stableCookieHeader('k').includes('HttpOnly'), 'Cookie 必须HttpOnly')

  /* 端到端：门禁拦 127.0.0.1，exempt 按稳定 Cookie 放行（复刻 createAuthzGate
     的 exempt 面；isBlocked 命中路径与 §9 相同）。 */
  const upstream = createServer((req, res) => { req.resume(); req.on('end', () => res.end('ok')) })
  await listen(upstream, '127.0.0.1', 0)
  const gate = {
    isBlocked: (ip) => (ip === '127.0.0.1' ? 'revoked' : null),
    exempt: (req) => stableExemptRequest(req, keys, now),
    track: () => {},
  }
  const forwarder = createForwarderServer(upstream.address().port, gate)
  await listen(forwarder, '127.0.0.1', 0)
  try {
    const blocked = await roundTrip(forwarder.address().port, '/?token=x', { host: 'x' }, 'GET')
    assert.equal(blocked.status, 403, '无稳定凭据：断开的访客仍被拦')
    const passed = await roundTrip(forwarder.address().port, '/?token=x', { host: 'x', cookie: STABLE_COOKIE_NAME + '=k-live-aaaaaaaaaaaaaaaaaaaa' }, 'GET')
    assert.equal(passed.status, 200, '持有效稳定钥匙 Cookie：门禁豁免放行')
    const entry = await roundTrip(forwarder.address().port, '/titlebar-tools/mobile-entry?key=k-live-aaaaaaaaaaaaaaaaaaaa', { host: 'x' }, 'GET')
    assert.equal(entry.status, 200, '跳板首跳（有效 key）豁免门禁')
  } finally {
    forwarder.close()
    upstream.close()
  }
  console.log('ok  稳定钥匙豁免（访客断开不连坐）')
}

/* ── 10. 功能开关意见白名单化（纯函数） ────────────────────────────── */
{
  assert.equal(sanitizePrefs(null), null, '非对象 → null')
  assert.equal(sanitizePrefs('x'), null)
  assert.equal(sanitizePrefs([]), null, '数组 → null')
  assert.deepEqual(sanitizePrefs({}), {}, '空对象 = 空意见集（合法）')

  const kept = sanitizePrefs({
    'notify': { off: true, ts: 1700000000000 },
    'snippets': { off: false, ts: 1.9 },
    'bad-off': { off: 'yes', ts: 1 },          // off 非布尔 → 丢弃
    '': { off: true, ts: 1 },                  // 空 id → 丢弃
    junk: 'not-an-object',                     // 值非对象 → 丢弃
    'bad-ts': { off: true, ts: 'abc' },        // ts 非法 → 兜底 0
  })
  assert.deepEqual(kept, {
    'notify': { off: true, ts: 1700000000000 },
    snippets: { off: false, ts: 1 },
    'bad-ts': { off: true, ts: 0 },
  }, '畸形键丢弃、非法 ts 兜底 0、小数 ts 取整')

  const many = {}
  for (let i = 0; i < 300; i++) many['f' + i] = { off: true, ts: i }
  assert.equal(Object.keys(sanitizePrefs(many)).length, 256, '意见数封顶 256')
  console.log('ok  sanitizePrefs')
}

/* ── 11. 输入历史白名单化（纯函数） ────────────────────────────────── */
{
  assert.equal(sanitizeInputHist(null), null, '非对象 → null')
  assert.equal(sanitizeInputHist('x'), null)
  assert.deepEqual(sanitizeInputHist({}), {})

  const kept = sanitizeInputHist({
    'ses-abc123': [
      { t: '继续', ts: 100 },
      { t: '', ts: 1 },                        // 空文本 → 丢弃
      { t: 'x'.repeat(2001), ts: 1 },          // 超长 → 丢弃
      'plain-string',                          // 非对象 → 丢弃
      { ts: 5 },                               // 无 t → 丢弃
      { t: 'ok', ts: 'x' },                    // ts 非法 → 兜底 0
    ],
    '': [{ t: 'a', ts: 1 }],                   // 空 sid → 丢弃
    'not-array': 'junk',                       // 值非数组 → 丢弃
  })
  assert.deepEqual(kept, { 'ses-abc123': [{ t: '继续', ts: 100 }, { t: 'ok', ts: 0 }] })

  const long = []
  for (let i = 0; i < 80; i++) long.push({ t: 'cmd-' + i, ts: i })
  assert.equal(sanitizeInputHist({ s: long }).s.length, 50, '每会话封顶 50 条')

  const manySessions = {}
  for (let i = 0; i < 250; i++) manySessions['s' + i] = [{ t: 'x', ts: i }]
  assert.equal(Object.keys(sanitizeInputHist(manySessions)).length, 200, '会话数封顶 200')
  console.log('ok  sanitizeInputHist')
}

console.log('全部通过')
