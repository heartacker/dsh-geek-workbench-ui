/**
 * dsh-titlebar-tools 宿主半。
 *
 * 路由 1  GET /titlebar-tools/web-url
 *   「浏览器打开 Web 版」（桌面实例的回环地址）：connection.requestRejection
 *   认证守卫后，返回 connection.authenticatedUrl(webApp.getAdvertisedUrl())。
 *
 * 路由 2  GET /titlebar-tools/web-server[?network=lan|pgy][&format=qr][&action=stop]
 *   「手机访问」面板的数据源：手机直连桌面宿主自身——同一宿主、同一批实时
 *   会话。不带 network 参数时返回网络清单目录（面板顶部的切换页签）。
 *   配套（全部普通用户权限，无需管理员）：
 *   - 网络清单 ~/.dsh/titlebar-tools-web.json 的 networks 键，每项
 *     { label, port, ip?, ifname? }。IP 全自动解析，网络变化无需手工维护：
 *     ① ifname 指定的适配器当前地址；② 配置里的 ip 仍在本机；③ 否则按条目
 *     类别（key/label 含 pgy/vpn/蒲公英，或历史 ip 落在 172.16/12 → VPN 类，
 *     其余 → LAN 类）探测当前地址。解析成功会把 ip/ifname 写回配置文件，
 *     下次启动直接命中，也让文件始终反映真实现状；
 *   - 本插件内建用户态 HTTP 反向代理：监听解析出的地址，转到宿主 webserver
 *     的回环监听（ctx.webServer.port），并把请求头里等于本转发器地址的
 *     Host/Origin 规范化为回环授权。connection 的 Host 栅栏（防 DNS
 *     rebinding）与 cookie audience 都取自 Host 头，两侧一致即天然可信，
 *     profile 的 trustedHosts 不再需要随 IP 变化更新。非本转发器地址的
 *     Host/Origin 原样透传，栅栏语义不变；
 *   - URL = connection.authenticatedUrl(`http://<ip>:<port>`)，带进程 token；
 *   - format=qr 返回该 URL 的 QR 码 SVG（qrcode-generator，MIT，本地 vendor）；
 *   - action=stop 为兼容旧客户端保留：同宿主模式下无独立服务可停，直接返回。
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { connect as tcpConnect } from 'node:net'
import { homedir, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import qrcode from './qrcode-vendor.cjs'

export const inject = ['webServer', 'connection', 'webApp']

const STATE_FILE = join(homedir(), '.dsh', 'titlebar-tools-web.json')
const DEFAULT_LAN_PORT = 3080

/* ───────────────────────── IPv4 地址分类与探测 ───────────────────────── */

function ipv4ToLong(ip) {
  const parts = ip.split('.')
  if (parts.length !== 4) return undefined
  let value = 0
  for (const part of parts) {
    const n = Number(part)
    if (!Number.isInteger(n) || n < 0 || n > 255) return undefined
    value = ((value << 8) | n) >>> 0
  }
  return value
}

function inCidr(ip, baseLong, prefixBits) {
  const ipLong = ipv4ToLong(ip)
  if (ipLong === undefined) return false
  if (prefixBits <= 0) return true
  const mask = prefixBits >= 32 ? 0xffffffff : (~((1 << (32 - prefixBits)) - 1)) >>> 0
  return ((ipLong & mask) >>> 0) === ((baseLong & mask) >>> 0)
}

/** VPN 私网（蒲公英等常用 172.16/12）。 */
const VPN_BASE = ipv4ToLong('172.16.0.0')
/** LAN 探测要排除的地址段：VPN 私网、链路本地、CGNAT、TUN fake-ip（Mihomo 等）。 */
const LAN_EXCLUDED_RANGES = [
  [VPN_BASE, 12],
  [ipv4ToLong('169.254.0.0'), 16],
  [ipv4ToLong('100.64.0.0'), 10],
  [ipv4ToLong('198.18.0.0'), 15],
]

function isVpnRangeIp(ip) {
  return inCidr(ip, VPN_BASE, 12)
}

function isLanCandidateIp(ip) {
  return !LAN_EXCLUDED_RANGES.some(([base, bits]) => inCidr(ip, base, bits))
}

/** 当前全部非内部 IPv4 地址（含适配器名，保持 networkInterfaces 的枚举顺序）。 */
export function currentIpv4s() {
  const out = []
  for (const [ifname, infos] of Object.entries(networkInterfaces())) {
    for (const info of infos ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue
      out.push({ ifname, address: info.address })
    }
  }
  return out
}

/** LAN 类探测：第一个非内部、非 VPN/链路本地/CGNAT/TUN 的 IPv4。 */
export function detectLanIp() {
  for (const info of currentIpv4s()) {
    if (isLanCandidateIp(info.address)) return info.address
  }
  return undefined
}

/** VPN 类探测：第一个 172.16/12 地址；preferIp 给定时优先同 /24 子网。 */
export function detectVpnIp(preferIp) {
  const candidates = currentIpv4s().filter(info => isVpnRangeIp(info.address))
  if (candidates.length === 0) return undefined
  if (preferIp !== undefined) {
    const subnet = preferIp.split('.').slice(0, 3).join('.')
    const preferred = candidates.find(info => info.address.split('.').slice(0, 3).join('.') === subnet)
    if (preferred !== undefined) return preferred.address
  }
  return candidates[0].address
}

/* ───────────────────── 网络清单：读取 + 自动解析 + 写回 ───────────────────── */

function readState() {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return undefined /* 无配置文件或损坏 → 自动探测 */
  }
}

function isVpnEntry(key, net) {
  const text = String(key) + ' ' + String(net.label ?? '')
  if (/pgy|vpn|蒲公英/i.test(text)) return true
  return typeof net.ip === 'string' && net.ip.length > 0 && isVpnRangeIp(net.ip)
}

/**
 * 解析网络清单：每项 { label, port, ip, ifname }。ip 按三级策略自动解析，
 * 全部失败时为 undefined（面板提示稍后重试，不再要求手工改配置）。
 * @param state - 仅供测试注入的配置对象；省略时读取 STATE_FILE，
 *   且仅在该来源下把解析结果写回文件。
 */
export function resolveNetworks(state) {
  const fromDisk = state === undefined
  const loaded = state ?? readState()
  const configured = loaded !== undefined && loaded.networks !== null && typeof loaded.networks === 'object'
    ? loaded.networks
    : undefined
  const source = configured !== undefined
    ? configured
    : (detectLanIp() !== undefined ? { lan: { label: 'WiFi', port: DEFAULT_LAN_PORT } } : {})
  const addresses = currentIpv4s()
  const resolved = {}
  for (const [key, net] of Object.entries(source)) {
    if (net === null || typeof net !== 'object') continue
    const port = net.port
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue
    const entry = { label: typeof net.label === 'string' && net.label.length > 0 ? net.label : key, port }
    let ip
    let ifname = typeof net.ifname === 'string' && net.ifname.length > 0 ? net.ifname : undefined
    /* ① 适配器名跟踪：换 IP 不换适配器时直接命中。 */
    if (ifname !== undefined) {
      const hit = addresses.find(info => info.ifname === ifname)
      if (hit !== undefined) ip = hit.address
    }
    /* ② 配置里的 ip 仍在本机：直接采用并记下适配器名。 */
    if (ip === undefined && typeof net.ip === 'string' && net.ip.length > 0) {
      const hit = addresses.find(info => info.address === net.ip)
      if (hit !== undefined) {
        ip = hit.address
        ifname ??= hit.ifname
      }
    }
    /* ③ 类别探测：按条目类别挑当前地址（VPN 优先同子网）。 */
    if (ip === undefined) {
      const detected = isVpnEntry(key, net)
        ? detectVpnIp(typeof net.ip === 'string' && net.ip.length > 0 ? net.ip : undefined)
        : detectLanIp()
      if (detected !== undefined) {
        ip = detected
        ifname = addresses.find(info => info.address === detected)?.ifname
      }
    }
    entry.ip = ip
    entry.ifname = ifname
    resolved[key] = entry
  }
  if (fromDisk && configured !== undefined) persistResolved(loaded, configured, resolved)
  return resolved
}

/** 把解析出的 ip/ifname 写回配置（仅在变化时），文件始终反映真实现状。 */
function persistResolved(state, configured, resolved) {
  try {
    let changed = false
    const networks = {}
    for (const [key, net] of Object.entries(configured)) {
      const entry = resolved[key]
      if (entry === undefined || net === null || typeof net !== 'object') {
        networks[key] = net
        continue
      }
      const next = { ...net }
      if (entry.ip !== undefined && next.ip !== entry.ip) {
        next.ip = entry.ip
        changed = true
      }
      if (entry.ifname !== undefined && next.ifname !== entry.ifname) {
        next.ifname = entry.ifname
        changed = true
      }
      networks[key] = next
    }
    if (!changed) return
    const document = { ...state, networks }
    const tmp = STATE_FILE + '.tmp'
    writeFileSync(tmp, JSON.stringify(document, null, 2) + '\n', 'utf8')
    renameSync(tmp, STATE_FILE)
  } catch { /* 写回失败不影响本次解析 */ }
}

/* ─────────────── 用户态 HTTP 反向代理（替代 netsh portproxy） ─────────────── */

/** 转发器表：key `${ip}:${port}` → http.Server。失败（如本机已无该 IP 的
 *  EADDRNOTAVAIL）即从表中移除，下次访问重试。 */
const forwarders = new Map()

/** 请求方向的逐跳头，由 Node 客户端自行管理，透传会破坏长度/分帧。 */
const REQUEST_HOP_BY_HOP = [
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'expect',
]
/** 响应方向的逐跳头，同理交由 Node 服务端重新分帧。 */
const RESPONSE_HOP_BY_HOP = [
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]

function stripHeaders(headers, names) {
  const out = { ...headers }
  for (const name of names) delete out[name]
  return out
}

function normalizeLocalAddress(address) {
  if (typeof address !== 'string') return undefined
  if (address.startsWith('::ffff:')) return address.slice(7)
  if (address === '::1') return '127.0.0.1'
  return address
}

/** 客户端实际拨打的授权（本转发器自己的地址），取自 socket 本端地址。 */
function dialedAuthorityOf(socket) {
  const address = normalizeLocalAddress(socket.localAddress)
  if (address === undefined) return undefined
  return address.toLowerCase() + ':' + String(socket.localPort)
}

/**
 * 把等于本转发器地址的 Host/Origin 规范化为回环授权：connection 的 Host
 * 栅栏与 cookie audience 都以 Host 为准，改写后天然可信，profile 的
 * trustedHosts 无需随 IP 维护。其他值（含 DNS rebinding 的外来域名）
 * 原样保留，交给宿主栅栏拒绝，不洗白任何请求。除此之外的头一律原样
 * 保留（WebSocket 升级路径依赖 connection/upgrade 头，不能在这里剥）。
 */
export function rewriteAuthorityHeaders(headers, fromAuthority, toAuthority) {
  const out = { ...headers }
  const fromOrigin = 'http://' + fromAuthority
  const toOrigin = 'http://' + toAuthority
  if (typeof out.host === 'string' && out.host.trim().toLowerCase() === fromAuthority) {
    out.host = toAuthority
  }
  if (typeof out.origin === 'string' && out.origin.trim().toLowerCase() === fromOrigin) {
    out.origin = toOrigin
  }
  return out
}

/**
 * 建一个绑定手机可拨地址的反向代理，转发到宿主 webserver 的回环监听。
 * 普通用户权限即可（netsh portproxy 才需要管理员）。
 */
export function createForwarderServer(targetPort) {
  const toAuthority = '127.0.0.1:' + String(targetPort)
  const server = createServer((req, res) => {
    const dialed = dialedAuthorityOf(req.socket)
    if (dialed === undefined) {
      res.destroy()
      return
    }
    const upstream = httpRequest(
      {
        host: '127.0.0.1',
        port: targetPort,
        method: req.method,
        path: req.url,
        /* 普通请求：逐跳头交由 Node 客户端重新管理（分帧/长度）。 */
        headers: stripHeaders(rewriteAuthorityHeaders(req.headers, dialed, toAuthority), REQUEST_HOP_BY_HOP),
      },
      upstreamRes => {
        res.writeHead(upstreamRes.statusCode ?? 502, stripHeaders(upstreamRes.headers, RESPONSE_HOP_BY_HOP))
        upstreamRes.pipe(res)
      },
    )
    upstream.on('error', () => {
      try { res.destroy() } catch { /* 对端已断开 */ }
    })
    req.pipe(upstream)
  })
  /* WebSocket 等升级请求：改写请求头后按原始字节双向转接。 */
  server.on('upgrade', (req, socket, head) => {
    const dialed = dialedAuthorityOf(req.socket)
    if (dialed === undefined) {
      socket.destroy()
      return
    }
    const headers = rewriteAuthorityHeaders(req.headers, dialed, toAuthority)
    let raw = req.method + ' ' + String(req.url) + ' HTTP/1.1\r\n'
    for (const [name, value] of Object.entries(headers)) {
      if (value === undefined) continue
      for (const item of Array.isArray(value) ? value : [value]) raw += name + ': ' + String(item) + '\r\n'
    }
    raw += '\r\n'
    const upstream = tcpConnect({ host: '127.0.0.1', port: targetPort }, () => {
      upstream.write(raw)
      if (head !== undefined && head.length > 0) upstream.write(head)
      upstream.pipe(socket)
      socket.pipe(upstream)
    })
    socket.on('error', () => upstream.destroy())
    upstream.on('error', () => socket.destroy())
  })
  return server
}

function ensureForwarder(ip, port, targetPort) {
  const key = ip + ':' + String(port)
  const existing = forwarders.get(key)
  if (existing !== undefined) return existing
  const server = createForwarderServer(targetPort)
  server.once('error', () => { forwarders.delete(key) })
  server.listen(port, ip)
  forwarders.set(key, server)
  return server
}

/** 等待 server 进入 listening（或失败/超时），用于面板打开时的自检。 */
function whenListening(server) {
  return new Promise(resolve => {
    if (server.listening) { resolve(true); return }
    const cleanup = () => { clearTimeout(timer); server.off('listening', ok); server.off('error', fail) }
    const ok = () => { cleanup(); resolve(true) }
    const fail = () => { cleanup(); resolve(false) }
    const timer = setTimeout(() => {
      cleanup()
      for (const [k, s] of forwarders) {
        if (s === server) { forwarders.delete(k); break }
      }
      try { server.close() } catch { /* 忽略 */ }
      resolve(false)
    }, 2000)
    server.once('listening', ok)
    server.once('error', fail)
  })
}

export function apply(ctx) {
  const targetPort = ctx.webServer.port

  /* 为每个可解析的网络建立转发（宿主启动即监听，手机可随时直连）。 */
  for (const net of Object.values(resolveNetworks())) {
    if (net.ip !== undefined) ensureForwarder(net.ip, net.port, targetPort)
  }
  ctx.effect(() => () => {
    for (const server of forwarders.values()) server.close()
    forwarders.clear()
  })

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/web-url',
    handler: (req, res) => {
      const rejection = ctx.connection.requestRejection(req)
      if (rejection !== undefined) { res.statusCode = rejection; res.end(); return }
      res.statusCode = 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify({ url: ctx.connection.authenticatedUrl(ctx.webApp.getAdvertisedUrl()) }))
    },
  }), 'titlebar-tools: GET /titlebar-tools/web-url')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/web-server',
    handler: async (req, res) => {
      const rejection = ctx.connection.requestRejection(req)
      if (rejection !== undefined) { res.statusCode = rejection; res.end(); return }
      if (req.method !== 'GET') { res.statusCode = 405; res.end(); return }
      const sendJson = (status, payload) => {
        res.statusCode = status
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(JSON.stringify(payload))
      }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams
      const network = query.get('network') ?? ''
      const nets = resolveNetworks()
      if (network === '') {
        sendJson(200, {
          networks: Object.entries(nets).map(([key, net]) => ({
            network: key,
            label: net.label,
            ip: net.ip,
            port: net.port,
            ifname: net.ifname,
            available: net.ip !== undefined,
          })),
        })
        return
      }
      if (!Object.prototype.hasOwnProperty.call(nets, network)) {
        sendJson(400, { error: '未知网络 ' + network })
        return
      }
      const net = nets[network]
      if (query.get('action') === 'stop') { sendJson(200, { stopped: true }); return }
      if (net.ip === undefined) {
        sendJson(503, { error: '「' + net.label + '」当前无可用地址（适配器未连接或 IP 已变化），联网后自动恢复，无需改配置' })
        return
      }
      const server = ensureForwarder(net.ip, net.port, targetPort)
      if (!await whenListening(server)) {
        sendJson(503, { error: net.ip + ':' + String(net.port) + ' 监听失败（端口被占用或网络刚变化），请重试' })
        return
      }
      const url = ctx.connection.authenticatedUrl('http://' + net.ip + ':' + String(net.port))
      if (query.get('format') === 'qr') {
        try {
          const qr = qrcode(0, 'M')
          qr.addData(url)
          qr.make()
          const svg = qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true })
          res.statusCode = 200
          res.setHeader('content-type', 'image/svg+xml; charset=utf-8')
          res.setHeader('cache-control', 'no-store')
          res.end(svg)
        } catch (error) {
          sendJson(500, { error: '生成二维码失败：' + String(error?.message ?? error) })
        }
        return
      }
      sendJson(200, { network, label: net.label, ip: net.ip, port: net.port, ifname: net.ifname, url })
    },
  }), 'titlebar-tools: GET /titlebar-tools/web-server')
}
