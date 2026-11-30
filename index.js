/**
 * dsh-titlebar-tools 宿主半。
 *
 * 路由 1  GET /titlebar-tools/web-url
 *   「浏览器打开 Web 版」（桌面实例的回环地址）：connection.requestRejection
 *   认证守卫后，返回 connection.authenticatedUrl(webApp.getAdvertisedUrl())。
 *
 * 路由 2  GET /titlebar-tools/web-server?network=lan|pgy[&format=qr][&action=stop]
 *   「手机访问」面板的数据源：
 *   - 首次请求时以 detached 子进程拉起 dsh --profile web，绑定对应网络
 *     （复用本进程的 exe + ELECTRON_RUN_AS_NODE，与 dsh.cmd 同构）；
 *   - 子进程 stdout 重定向到日志文件（父进程退出不致 EPIPE），
 *     轮询解析 "dsh web: http://…?token=…" 行得到登录 URL；
 *   - 状态持久化在 ~/.dsh/titlebar-tools-web.json（pid + url），
 *     插件重载后按 pid 存活 + 端口可连判定接管，不重复拉起；
 *   - format=qr 返回该 URL 的 QR 码 SVG（qrcode-generator，MIT，本地 vendor）。
 */
import { spawn } from 'node:child_process'
import { existsSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { connect as tcpConnect } from 'node:net'
import { homedir, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import qrcode from './qrcode-vendor.cjs'

export const inject = ['webServer', 'connection', 'webApp']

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
  const configured = readState().networks
  if (configured !== null && typeof configured === 'object') return configured
  const lanIp = detectLanIp()
  return lanIp === undefined ? {} : { lan: { label: 'WiFi', ip: lanIp, port: 3080 } }
}

const DSH_DIR = join(homedir(), '.dsh')
const STATE_FILE = join(DSH_DIR, 'titlebar-tools-web.json')
const START_TIMEOUT_MS = 60000

function readState() {
  try { return JSON.parse(readFileSync(STATE_FILE, 'utf8')) } catch { return {} }
}
function writeState(state) {
  try { writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)) } catch { /* 状态丢失只影响接管，不影响运行 */ }
}
function pidAlive(pid) {
  try { process.kill(pid, 0); return true } catch (error) { return error.code === 'EPERM' }
}
function killTree(pid) {
  if (process.platform === 'win32') { try { spawn('taskkill', ['/PID', String(pid), '/T', '/F']); return } catch { /* 回退 */ } }
  try { process.kill(pid) } catch { /* 已退出 */ }
}
function portOpen(ip, port) {
  return new Promise(resolve => {
    const socket = tcpConnect({ host: ip, port, timeout: 1500 })
    socket.once('connect', () => { socket.destroy(); resolve(true) })
    socket.once('error', () => resolve(false))
    socket.once('timeout', () => { socket.destroy(); resolve(false) })
  })
}

/** 拉起或接管一个网络的 web 实例，resolve { pid, url } 或 { error }。 */
async function startOrAdopt(network) {
  const net = loadNetworks()[network]
  const state = readState()
  const entry = state[network]
  if (entry !== undefined && entry !== null && pidAlive(entry.pid) && await portOpen(net.ip, net.port)) return entry
  if (entry !== undefined && entry !== null && pidAlive(entry.pid)) killTree(entry.pid)
  if (await portOpen(net.ip, net.port)) return { error: '端口 ' + net.ip + ':' + String(net.port) + ' 已被其他进程占用' }
  const cli = join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js')
  if (!existsSync(cli)) return { error: '找不到 dsh cli：' + cli }
  const logPath = join(DSH_DIR, 'titlebar-tools-web-' + network + '.log')
  const logFd = openSync(logPath, 'w')
  const child = spawn(process.execPath,
    ['--expose-internals', cli, '--profile', 'web', '--host', net.ip, '--port', String(net.port), '--no-open'],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, detached: true, stdio: ['ignore', logFd, logFd] })
  child.unref()
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 250))
    if (!pidAlive(child.pid)) break
    let text = ''
    try { text = readFileSync(logPath, 'utf8') } catch { /* 尚未写入 */ }
    const found = text.match(/dsh web: (https?:\/\/\S+)/)
    if (found !== null) {
      const fresh = { pid: child.pid, url: found[1] }
      const next = readState(); next[network] = fresh; writeState(next)
      return fresh
    }
  }
  return { error: 'Web 服务启动超时，详见 ' + logPath }
}

/** 同一网络的并发请求共享同一次拉起。 */
const pending = new Map()
function getServer(network) {
  if (pending.has(network)) return pending.get(network)
  const promise = startOrAdopt(network).finally(() => pending.delete(network))
  pending.set(network, promise)
  return promise
}

export function apply(ctx) {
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
      const net = loadNetworks()[network]
      if (net === undefined) { sendJson(400, { error: '未知网络 ' + network }); return }
      if (query.get('action') === 'stop') {
        const state = readState()
        const entry = state[network]
        if (entry !== undefined && entry !== null && pidAlive(entry.pid)) killTree(entry.pid)
        state[network] = null
        writeState(state)
        sendJson(200, { stopped: true })
        return
      }
      const entry = await getServer(network)
      if (entry.error !== undefined) { sendJson(503, entry); return }
      if (query.get('format') === 'qr') {
        const qr = qrcode(0, 'M')
        qr.addData(entry.url)
        qr.make()
        res.statusCode = 200
        res.setHeader('content-type', 'image/svg+xml; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true }))
        return
      }
      sendJson(200, { network, label: net.label, ip: net.ip, port: net.port, pid: entry.pid, url: entry.url })
    },
  }), 'titlebar-tools: GET /titlebar-tools/web-server')
}
