/**
 * dsh-titlebar-tools 宿主半。
 *
 * 路由 1  GET /titlebar-tools/web-url
 *   「浏览器打开 Web 版」（桌面实例的回环地址）：connection.requestRejection
 *   认证守卫后，返回 connection.authenticatedUrl(webApp.getAdvertisedUrl())。
 *
 * 路由 2  GET /titlebar-tools/web-server[?network=lan|pgy][&format=qr][&action=stop]
 *   「手机访问」面板的数据源：手机直连桌面宿主自身——同一宿主、同一批实时
 *   会话，不再拉起独立的 dsh --profile web 子进程（避免会话单写者锁冲突）。
 *   不带 network 参数时返回网络清单目录（面板顶部的切换页签）。
 *   配套（全部普通用户权限，无需管理员）：
 *   - 网络清单 ~/.dsh/titlebar-tools-web.json 的 networks 键，每项
 *     { label, ip, port } 指向手机可拨的本机地址；
 *   - 本插件内建用户态 TCP 转发：普通进程监听该地址，转到宿主 webserver
 *     的回环监听（ctx.webServer.port），替代需要管理员的 netsh portproxy；
 *   - connection 行 trustedHosts 放行该地址的 Host 头（profile patch）。
 *   - URL = connection.authenticatedUrl(`http://<ip>:<port>`)，带进程 token；
 *   - format=qr 返回该 URL 的 QR 码 SVG（qrcode-generator，MIT，本地 vendor）；
 *   - action=stop 为兼容旧客户端保留：同宿主模式下无独立服务可停，直接返回。
 */
import { readFileSync } from 'node:fs'
import { createServer, connect as tcpConnect } from 'node:net'
import { homedir, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import qrcode from './qrcode-vendor.cjs'

export const inject = ['webServer', 'connection', 'webApp']

const STATE_FILE = join(homedir(), '.dsh', 'titlebar-tools-web.json')

/** 手机可访问的网络清单：从 ~/.dsh/titlebar-tools-web.json 的 networks 键读取
 *  （每项 { label, ip, port }）。未配置时自动探测：lan = 第一个非内部、
 *  非 VPN/链路本地的 IPv4，端口 3080。VPN 等特殊网络无法可靠探测，需要时手工写入。 */
function detectLanIp() {
  for (const infos of Object.values(networkInterfaces())) {
    for (const info of infos) {
      if (info.family !== 'IPv4' || info.internal) continue
      if (/^(172\.(1[6-9]|2\d|3[01])\.|169\.254\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(info.address)) continue
      return info.address
    }
  }
  return undefined
}
function loadNetworks() {
  try {
    const configured = JSON.parse(readFileSync(STATE_FILE, 'utf8')).networks
    if (configured !== null && typeof configured === 'object') return configured
  } catch { /* 无配置文件或损坏 → 自动探测 */ }
  const lanIp = detectLanIp()
  return lanIp === undefined ? {} : { lan: { label: 'WiFi', ip: lanIp, port: 3080 } }
}

/** 用户态端口转发表：key `${ip}:${port}` → net.Server。
 *  失败（如本机已无该 IP 的 EADDRNOTAVAIL）即从表中移除，下次访问重试。 */
const forwarders = new Map()

/** 监听手机可拨的本机地址，把 TCP 连接原样转到宿主的回环监听。
 *  普通用户权限即可（netsh portproxy 才需要管理员）。 */
function ensureForwarder(ip, port, targetPort) {
  const key = ip + ':' + String(port)
  const existing = forwarders.get(key)
  if (existing !== undefined) return existing
  const server = createServer(socket => {
    const upstream = tcpConnect({ host: '127.0.0.1', port: targetPort })
    socket.pipe(upstream)
    upstream.pipe(socket)
    socket.on('error', () => upstream.destroy())
    upstream.on('error', () => socket.destroy())
  })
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

  /* 为每个配置的网络建立转发（宿主启动即监听，手机可随时直连）。 */
  for (const net of Object.values(loadNetworks())) {
    if (net !== null && typeof net === 'object' && net.ip !== undefined && net.port !== undefined) {
      ensureForwarder(net.ip, net.port, targetPort)
    }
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
      if (network === '') {
        sendJson(200, { networks: Object.entries(loadNetworks()).map(([key, net]) => ({ network: key, label: net.label, ip: net.ip, port: net.port })) })
        return
      }
      const nets = loadNetworks()
      if (!Object.prototype.hasOwnProperty.call(nets, network) || nets[network] === undefined) {
        sendJson(400, { error: '未知网络 ' + network })
        return
      }
      const net = nets[network]
      if (query.get('action') === 'stop') { sendJson(200, { stopped: true }); return }
      const server = ensureForwarder(net.ip, net.port, targetPort)
      if (!await whenListening(server)) {
        sendJson(503, { error: net.ip + ':' + String(net.port) + ' 监听失败：本机可能已无此 IP（网络变化？），请更新 ~/.dsh/titlebar-tools-web.json 的 networks' })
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
      sendJson(200, { network, label: net.label, ip: net.ip, port: net.port, url })
    },
  }), 'titlebar-tools: GET /titlebar-tools/web-server')
}
