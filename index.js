/**
 * dsh-titlebar-tools 宿主半。
 *
 * 路由 1  GET /titlebar-tools/web-url
 *   「浏览器打开 Web 版」（桌面实例的回环地址）：0.3 起 webServer 路由缺省
 *   required 认证（未认证请求进不了处理器，无需路由内守卫），返回
 *   authenticatedUrl(webApp.getAdvertisedUrl())——0.3 的
 *   connection.authenticatedUrl 已移除，改经 webserver/entry-url 现场收集
 *   进程 token（见 apply 前的助手注释）。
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
 *   - URL = authenticatedUrl(`http://<ip>:<port>`)，带进程 token（0.3 起经
 *     webserver/entry-url 现场收集，connection.authenticatedUrl 已移除）；
 *   - format=qr 返回该 URL 的 QR 码 SVG（qrcode-generator，MIT，本地 vendor）；
 *   - action=stop 为兼容旧客户端保留：同宿主模式下无独立服务可停，直接返回。
 *   - action=rotate 全量重置设备钥匙（旧收藏链接即刻作废）并另发一把，
 *     返回新 stableUrl 与设备清单；
 *   - action=newkey&label= 新增一台设备的钥匙（上限 16 台）；
 *     action=revoke&id= 吊销指定设备（仅该设备的收藏链接失效）；
 *   - device=<id> 指定稳定链接 / 二维码对应哪台设备（缺省 = 最新添加）；
 *     响应 devices 数组 = 设备清单（label / 创建与上次使用时间、上次
 *     IP、各自 stableUrl，无裸 key 字段）；
 *   - open=<会话 id> 为临时 / 稳定链接、设备清单 stableUrl 与二维码追加
 *     #dsh-open= 深链（白名单校验，手机落地后自动打开该会话——见客户端
 *     启动期的 #dsh-open 处理；稳定收藏经跳板 302，fragment 由浏览器
 *     按 RFC 7231 保留，跳板无需改动）；
 *   - mode=stable 时返回 / 二维码渲染「稳定收藏链接」（见路由 2.5）。
 *
 * 路由 2.5  GET /titlebar-tools/mobile-entry?key=<稳定钥匙>
 *   稳定收藏跳板：进程 token 重启即换，手机收藏本链接即可跨重启免重扫。
 *   钥匙持久化于同一配置文件（每设备一条
 *   { id, label, key, createdAt, lastUsedAt, lastIp }，上限 16 台，旧版
 *   单钥匙 mobileKey 首读原地迁移）：桌面壳下以 safeStorage 密文存
 *   mobileKeysEnc 键（非 Electron 宿主退回明文 + 0o600），逐把恒时比较。
 *   闲置 30 天自动失效（每次成功使用自动续期）。命中即节流记账
 *   lastUsedAt / lastIp（同设备同 IP 60 秒至多落盘一次）并 302 到
 *   「当时」的 token 地址——location 用相对路径，手机
 *   浏览器按自己拨打的转发器地址解析，Host 栅栏 / cookie audience 与
 *   直接扫 token 码完全一致。与 manifest 同理不做 connection 认证守卫
 *   （钥匙即凭据，错钥匙 403）；403 / 429 一律回手机友好引导页
 *   （mobileEntryRejectionHtml：固定文案、深浅色自适应、零外部资源，
 *   绝不回显 key / IP 等请求细节）。
 *   认证成功额外种 HttpOnly 凭据 Cookie `dsh-ctb-stable=<key>`（30 天
 *   Max-Age，随钥匙滚动续期）：转发器门禁见有效稳定钥匙（Cookie 或跳板
 *   首跳 ?key=）即豁免——访客「断开」只拦临时访客，不连坐这台设备的
 *   收藏链接；断稳定设备仍走每把钥匙的「吊销」（吊销 / 闲置失效后
 *   Cookie 即废，门禁每请求按当前钥匙状态复核）。
 *
 * 路由 2.6/2.7  GET /titlebar-tools/authz-entry?code=… / authz-poll?code=…
 *   授权接入（临时访客批准制）：本机生成一次性授权码（10 分钟）→ 访客
 *   打开等待页（转发器覆写 XFF，登记真实 ip / ua 供审批展示）→ 本机
 *   「接受」→ 轮询一次性放行当次进程 token 的相对地址（同源跳转，
 *   cookie 与直接扫 token 码完全一致）；「拒绝」回终态页。已授会话默认
 *   4 小时，本机随时断开——转发器 IP 门禁（createForwarderServer 的
 *   gate）对撤销 / 到期访客的 HTTP 与 WS 升级一律 403，活 WS socket 即
 *   断；authz-* 路径为敲门通道，豁免门禁（被断开的访客仍可重新申请）；
 *   持有效稳定收藏钥匙的请求同样豁免（见路由 2.5 的凭据 Cookie）。
 *
 * 另含服务器切换（「换心不换皮」）路由组 /titlebar-tools/server-switcher*：
 *   清单 CRUD / token 解析 / 预检 / 导出，实现与说明见 serverswitch.js。
 */
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, request as httpRequest } from 'node:http'
import { connect as tcpConnect } from 'node:net'
import { homedir, networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import qrcode from './qrcode-vendor.cjs'
import { apply as applyServerSwitcher } from './serverswitch.js'

export const inject = ['webServer', 'connection', 'webApp']

/* ── 静态加密探测：桌面壳（Electron 主进程）下用 safeStorage（Windows
   DPAPI / macOS 钥匙串 / libsecret）加密设备钥匙落盘；非 Electron 宿主
   （web / headless 实例）拿不到该 API，自动退回明文 + 0o600 文件权限。
   require('electron') 在纯 node 进程返回的是可执行文件路径（字符串），
   借此与真 Electron 环境（对象）区分。 ── */
const nodeRequire = createRequire(import.meta.url)
let safeStorageApi = null
try {
  const electronModule = nodeRequire('electron')
  if (electronModule !== null && typeof electronModule === 'object'
    && typeof electronModule.safeStorage?.encryptString === 'function') {
    safeStorageApi = electronModule.safeStorage
  }
} catch { /* 非 Electron 宿主：明文落盘 */ }
const keyEncryptionAvailable = () => {
  try { return safeStorageApi !== null && safeStorageApi.isEncryptionAvailable() === true } catch { return false }
}

/** 白名单化片段数组（片段库同步路由用，纯函数供测试）：畸形项丢弃、
    字段截断封顶、上限 500 条——服务端只做事实存储，宁缺毋滥。 */
export const sanitizeSnippets = (value) => {
  if (!Array.isArray(value)) return null
  const out = []
  for (const item of value) {
    if (item === null || typeof item !== 'object') continue
    const title = typeof item.title === 'string' ? item.title.trim().slice(0, 120) : ''
    const text = typeof item.text === 'string' ? item.text.slice(0, 20000) : ''
    if (title === '' || text.trim() === '') continue
    const rawCat = typeof item.category === 'string' ? item.category.trim().slice(0, 40) : ''
    out.push({ title, text, category: rawCat === '' ? '默认' : rawCat })
    if (out.length >= 500) break
  }
  return out
}

/** 白名单化功能开关意见（跨端同步路由 6 用，纯函数供测试）：
 *  { <功能id>: { off, ts } }——合并语义归端侧（逐键 last-write-wins），
 *  服务端只做事实存储。畸形键丢弃、数量封顶 256（id ≤64 字符、off 布尔、
 *  ts 非负整数，非法 ts 兜底 0）。 */
export const sanitizePrefs = (value) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const out = {}
  let count = 0
  for (const [id, op] of Object.entries(value)) {
    if (typeof id !== 'string' || id.length === 0 || id.length > 64) continue
    if (op === null || typeof op !== 'object' || Array.isArray(op)) continue
    if (typeof op.off !== 'boolean') continue
    const ts = Number(op.ts)
    out[id] = { off: op.off, ts: Number.isFinite(ts) && ts >= 0 ? Math.floor(ts) : 0 }
    count += 1
    if (count >= 256) break
  }
  return out
}

/** 白名单化输入历史（跨端同步路由 7 用，纯函数供测试）：
 *  { <会话id>: [{ t, ts }] }——每会话至多 50 条、条目文本 1–2000 字符、
 *  ts 非负整数；至多 200 个会话（超出整键丢弃，端侧按需重推）。 */
export const sanitizeInputHist = (value) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const out = {}
  let sessions = 0
  for (const [sid, entries] of Object.entries(value)) {
    if (typeof sid !== 'string' || sid.length === 0 || sid.length > 128) continue
    if (!Array.isArray(entries)) continue
    const list = []
    for (const item of entries) {
      if (item === null || typeof item !== 'object') continue
      if (typeof item.t !== 'string' || item.t.length === 0 || item.t.length > 2000) continue
      const ts = Number(item.ts)
      list.push({ t: item.t, ts: Number.isFinite(ts) && ts >= 0 ? Math.floor(ts) : 0 })
      if (list.length >= 50) break
    }
    out[sid] = list
    sessions += 1
    if (sessions >= 200) break
  }
  return out
}

const STATE_FILE = join(homedir(), '.dsh', 'titlebar-tools-web.json')
const DEFAULT_LAN_PORT = 3080

/* PWA 安装图标（icon.svg 的固定色变体：currentColor 在独立图标文件里无宿主可取）。 */
const PWA_ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">'
  + '<rect width="64" height="64" rx="14" fill="#4D6BFE"/>'
  + '<rect x="12" y="14" width="40" height="34" rx="6" stroke="#fff" stroke-width="3"/>'
  + '<path d="M12 24H52" stroke="#fff" stroke-width="2.5"/>'
  + '<rect x="18" y="29" width="10" height="13" rx="2.5" fill="#fff" opacity="0.5"/>'
  + '<rect x="31" y="29" width="15" height="13" rx="2.5" stroke="#fff" stroke-width="2.2"/>'
  + '</svg>'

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

/** 不可直连的地址段：链路本地（APIPA）、TUN fake-ip（Mihomo/Clash 等）。 */
const UNREACHABLE_RANGES = [
  [ipv4ToLong('169.254.0.0'), 16],
  [ipv4ToLong('198.18.0.0'), 15],
]
/** 常见物理局域网（优先排在前面作为默认首项）：排除 VPN 172.16/12 与 CGNAT 100.64/10。 */
const SECONDARY_RANGES = [
  [ipv4ToLong('172.16.0.0'), 12],
  [ipv4ToLong('100.64.0.0'), 10],
]

function isUsableIp(ip) {
  return !UNREACHABLE_RANGES.some(([base, bits]) => inCidr(ip, base, bits))
}

function isPrimaryLanIp(ip) {
  return isUsableIp(ip) && !SECONDARY_RANGES.some(([base, bits]) => inCidr(ip, base, bits))
}

/** 当前全部非内部 IPv4 地址（含适配器名，保持 networkInterfaces 的枚举顺序）。 */
export function currentIpv4s(ifaces) {
  const out = []
  for (const [ifname, infos] of Object.entries(ifaces ?? networkInterfaces())) {
    for (const info of infos ?? []) {
      if (info.family !== 'IPv4' || info.internal) continue
      out.push({ ifname, address: info.address })
    }
  }
  return out
}

/* ───────────────────── 网络清单：按本机实时网卡全量枚举 ───────────────────── */

function readState() {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'))
  } catch {
    return undefined /* 无配置文件或损坏 → 纯自动枚举 */
  }
}

/* ───────────────── 稳定收藏钥匙（mobile-entry 跳板） ───────────────── */

/** 等长恒时比较：不给计时侧信道留缝。 */
function keyMatches(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length === 0 || a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/** 只改一个字段、保留其余配置（networks / port 等）原样写回（仅属主可读写）；
 *  removeFields = 顺带删除的字段（加密迁移时清除明文钥匙字段用）。 */
function writeStateField(field, value, removeFields = []) {
  let loaded = {}
  try { loaded = readState() ?? {} } catch { loaded = {} }
  loaded[field] = value
  for (const stale of removeFields) delete loaded[stale]
  try {
    mkdirSync(dirname(STATE_FILE), { recursive: true })
    writeFileSync(STATE_FILE, JSON.stringify(loaded, null, 2), { encoding: 'utf8', mode: 0o600 })
  } catch { /* 只读环境：钥匙仅存内存，重启后重新生成 */ }
}

/** 轻量内存限流器：防 mobile-entry 错钥匙暴力探测，锁定期满自动解除且总键数有界。 */
export function createRateLimiter({
  maxFailures = 10,
  windowMs = 60_000,
  lockMs = 5 * 60_000,
  maxKeys = 256,
  now = Date.now,
} = {}) {
  const entries = new Map()
  const prune = (ts) => {
    for (const [k, v] of entries) {
      if (v.lockedUntil <= ts && ts - v.firstAt > windowMs) entries.delete(k)
    }
    while (entries.size >= maxKeys) {
      const oldest = entries.keys().next().value
      if (oldest === undefined) break
      entries.delete(oldest)
    }
  }
  const isBlocked = (key) => {
    const k = String(key ?? 'unknown')
    const ts = now()
    const entry = entries.get(k)
    if (entry !== undefined && entry.lockedUntil > ts) {
      return { blocked: true, retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - ts) / 1000)) }
    }
    return { blocked: false, retryAfterSec: 0 }
  }
  const recordFailure = (key) => {
    const k = String(key ?? 'unknown')
    const ts = now()
    let entry = entries.get(k)
    if (entry === undefined) {
      if (entries.size >= maxKeys) prune(ts)
      entry = { count: 0, firstAt: ts, lockedUntil: 0 }
      entries.set(k, entry)
    } else if (entry.lockedUntil > 0 && entry.lockedUntil <= ts) {
      entry.count = 0
      entry.firstAt = ts
      entry.lockedUntil = 0
    } else if (ts - entry.firstAt > windowMs) {
      entry.count = 0
      entry.firstAt = ts
    }
    entry.count += 1
    if (entry.count >= maxFailures) {
      entry.lockedUntil = ts + lockMs
    }
    return isBlocked(k)
  }
  const reset = (key) => { entries.delete(String(key ?? 'unknown')) }
  const size = () => entries.size
  return { isBlocked, recordFailure, reset, size }
}

/** 白名单化设备钥匙数组（纯函数供测试）：畸形项丢弃、字段截断封顶、
 *  上限 16 台——裸 key 只进落盘文件与 stableUrl，绝不进设备清单接口。 */
export const sanitizeMobileKeys = (value) => {
  if (!Array.isArray(value)) return null
  const out = []
  for (const item of value) {
    if (item === null || typeof item !== 'object') continue
    if (typeof item.key !== 'string' || !/^[A-Za-z0-9_-]{20,}$/.test(item.key)) continue
    if (typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(item.id)) continue
    const label = typeof item.label === 'string' && item.label.trim().length > 0 ? item.label.trim().slice(0, 40) : '未命名设备'
    out.push({
      id: item.id,
      label,
      key: item.key,
      createdAt: Number.isFinite(item.createdAt) ? item.createdAt : 0,
      lastUsedAt: Number.isFinite(item.lastUsedAt) ? item.lastUsedAt : 0,
      lastIp: typeof item.lastIp === 'string' ? item.lastIp.slice(0, 64) : '',
    })
    if (out.length >= 16) break
  }
  return out
}

/** 读设备钥匙数组：mobileKeys 键（数组，含空数组）为权威；旧版单钥匙
 *  mobileKey 首读原地迁移为一台设备（旧字段保留不动——降级回旧版插件
 *  时原钥匙仍可用）；全无则空数组——首把钥匙由面板「添加设备」显式
 *  创建，不再隐式生成（吊销到零台 = 全部收藏链接失效，语义诚实）。 */

/** 设备钥匙闲置有效期：每次成功使用自动续期（跳板命中即刷 lastUsedAt）；
 *  闲置满 30 天自动失效——常用设备无感，废弃收藏不再永久悬着。 */
export const MOBILE_KEY_IDLE_MS = 30 * 24 * 60 * 60 * 1000

/** 纯函数供测试：失效时刻 = max(createdAt, lastUsedAt) + 闲置期
 *  （从未用过的钥匙按创建时刻起算）。 */
export const mobileKeyExpiresAt = (entry) =>
  Math.max(Number(entry?.createdAt) || 0, Number(entry?.lastUsedAt) || 0) + MOBILE_KEY_IDLE_MS

/** 纯函数供测试：钥匙当下是否已闲置失效。 */
export const mobileKeyExpired = (entry, now = Date.now()) => mobileKeyExpiresAt(entry) <= now

/* ── 稳定钥匙豁免（访客门禁不连坐）──
   「授权接入」的断开按 IP 拦截，是为了掐断临时访客；但同一台手机可能
   同时持有稳定收藏钥匙（独立信任层：单独吊销、30 天滚动续期）——
   断开访客不应把这台设备的收藏链接一起按死。判定：请求携带有效稳定
   凭据（mobile-entry 首跳的 ?key=，或跳板成功后种下的 Cookie）即豁免
   访客门禁；钥匙吊销 / 闲置失效后豁免即时消失，断稳定设备仍走吊销。 */

/** 稳定凭据 Cookie 名：跳板认证成功后种下（HttpOnly，随钥匙吊销失效）。 */
export const STABLE_COOKIE_NAME = 'dsh-ctb-stable'

/** 纯函数供测试：provided 是否命中一把未失效的设备钥匙（恒时比较）。 */
export const stableKeyValid = (provided, keys, now = Date.now()) => {
  if (typeof provided !== 'string' || provided === '' || Array.isArray(keys) === false) return false
  for (const entry of keys) {
    if (entry === null || typeof entry !== 'object') continue
    if (keyMatches(provided, entry.key) === true) return mobileKeyExpired(entry, now) === false
  }
  return false
}

/** 纯函数供测试：该请求是否凭有效稳定凭据豁免访客门禁——
 *  ① mobile-entry 首跳携带有效 ?key=（处理器随即种 Cookie）；
 *  ② 任意路径携带有效 dsh-ctb-stable Cookie（跳板 302 时种下）。 */
export const stableExemptRequest = (req, keys, now = Date.now()) => {
  try {
    if (req === null || typeof req !== 'object' || Array.isArray(keys) === false || keys.length === 0) return false
    let url
    try { url = new URL(req.url ?? '/', 'http://localhost') } catch { return false }
    if (url.pathname === '/titlebar-tools/mobile-entry') {
      const provided = url.searchParams.get('key') ?? ''
      if (provided !== '' && stableKeyValid(provided, keys, now) === true) return true
    }
    const cookie = req.headers?.cookie
    if (typeof cookie !== 'string' || cookie === '') return false
    for (const part of cookie.split(';')) {
      const eq = part.indexOf('=')
      if (eq <= 0) continue
      if (part.slice(0, eq).trim() !== STABLE_COOKIE_NAME) continue
      let value = ''
      try { value = decodeURIComponent(part.slice(eq + 1).trim()) } catch { return false }
      return value !== '' && stableKeyValid(value, keys, now)
    }
    return false
  } catch { return false }
}

/** 跳板认证成功后的 Set-Cookie 值：随钥匙滚动续期（30 天 Max-Age，
 *  门禁每请求仍按当前钥匙状态复核——吊销 / 失效后 Cookie 即成废纸）。 */
export const stableCookieHeader = (key) =>
  STABLE_COOKIE_NAME + '=' + encodeURIComponent(key) + '; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Strict'

/** 读设备钥匙（解密感知）：桌面壳下 `mobileKeysEnc`（safeStorage 密文）
 *  为权威；明文 `mobileKeys` 存在且加密可用时惰性迁移（密文落盘并清除
 *  明文字段——包括旧单钥匙 `mobileKey`，否则加密形同虚设）；解密失败
 *  （换机 / 换 Windows 用户 / 数据损坏）→ 钥匙视为丢失，重新添加即可。 */
function readMobileKeys() {
  const loaded = readState() ?? {}
  if (typeof loaded.mobileKeysEnc === 'string' && loaded.mobileKeysEnc !== '' && keyEncryptionAvailable()) {
    try {
      const parsed = JSON.parse(safeStorageApi.decryptString(Buffer.from(loaded.mobileKeysEnc, 'base64')))
      if (Array.isArray(parsed)) return sanitizeMobileKeys(parsed)
    } catch { return [] /* 解不开 = 不是这台机器 / 这个用户的密文 */ }
  }
  if (Array.isArray(loaded.mobileKeys)) {
    const keys = sanitizeMobileKeys(loaded.mobileKeys)
    if (keyEncryptionAvailable() && keys.length > 0) writeMobileKeys(keys) /* 惰性迁移：密文落盘、明文清除 */
    return keys
  }
  const legacy = loaded.mobileKey
  if (typeof legacy === 'string' && /^[A-Za-z0-9_-]{20,}$/.test(legacy)) {
    const migrated = [{ id: 'dev-legacy', label: '原有钥匙', key: legacy, createdAt: Date.now(), lastUsedAt: 0, lastIp: '' }]
    writeMobileKeys(migrated)
    return migrated
  }
  return []
}

/** 写设备钥匙：桌面壳下密文落盘（并清除明文字段），否则明文（0o600）。 */
function writeMobileKeys(keys) {
  if (keyEncryptionAvailable()) {
    writeStateField('mobileKeysEnc', safeStorageApi.encryptString(JSON.stringify(keys)).toString('base64'), ['mobileKeys', 'mobileKey'])
  } else {
    writeStateField('mobileKeys', keys)
  }
}

function makeMobileKeyEntry(label) {
  return {
    id: 'dev-' + randomBytes(6).toString('base64url'),
    label: typeof label === 'string' && label.trim().length > 0 ? label.trim().slice(0, 40) : '未命名设备',
    key: randomBytes(32).toString('base64url'),
    createdAt: Date.now(),
    lastUsedAt: 0,
    lastIp: '',
  }
}

/** 设备的对外面（stableUrl 内嵌 key 与旧版 stableUrl 同级暴露；清单接口
 *  不带裸 key 字段）。deepLink = 「在手机打开」后缀（#dsh-open=…）。
 *  expiresAt = 闲置失效时刻（每次使用自动续期，客户端显示剩余天数）。 */
const devicePublic = (entry, baseUrl, deepLink = '') => {
  const { id, label, createdAt, lastUsedAt, lastIp, key } = entry
  return { id, label, createdAt, lastUsedAt, lastIp, expiresAt: mobileKeyExpiresAt(entry), stableUrl: baseUrl + stableEntryPath(key) + deepLink }
}

/* 跳板命中的节流记账：同设备同 IP 60 秒内至多落盘一次 lastUsedAt/lastIp。 */
const keyTouchAt = new Map()
function touchMobileKey(id, key, ip) {
  const now = Date.now()
  const last = keyTouchAt.get(id)
  if (last !== undefined && last.ip === ip && now - last.ts < 60_000) return
  keyTouchAt.set(id, { ts: now, ip })
  const keys = readMobileKeys()
  const hit = keys.find((entry) => entry.id === id && entry.key === key)
  if (hit === undefined) return /* 已被吊销 / 重置：不回写 */
  hit.lastUsedAt = now
  hit.lastIp = ip
  writeMobileKeys(keys) /* 同时把闲置有效期向前滚 30 天 */
}

function stableEntryPath(key) {
  return '/titlebar-tools/mobile-entry?key=' + encodeURIComponent(key)
}

/** open 参数 → 「在手机打开」深链后缀（纯函数供测试）：会话 id 白名单
 *  校验（6–128 位 base64url 字符集），非法值一律空串——绝不把外来字符
 *  拼进 URL fragment。fragment 不随请求发给服务器，但按 RFC 7231 §7.1.2，
 *  302/303 的 Location 无 fragment 时浏览器保留原请求的 fragment（与
 *  官方 #dsh-back= 同款存活路径），稳定收藏跳板因此无需任何改动。 */
export const deepLinkSuffix = (openParam) => {
  if (typeof openParam !== 'string' || !/^[A-Za-z0-9_-]{6,128}$/.test(openParam)) return ''
  return '#dsh-open=' + openParam
}

/** 稳定收藏跳板的拒绝页（手机友好引导，纯函数供测试）。
 *  kind: 'invalid' = 钥匙失效（403）；'expired' = 闲置满 30 天自动失效（403）；
 *  'blocked' = 失败限流锁定（429）。
 *  自包含内联样式、零外部资源；跳板免认证，页面只含固定文案——绝不回显
 *  key / IP 等任何请求细节，也不给「重试」按钮（重试 = 继续撞限流）。 */
export function mobileEntryRejectionHtml(kind, retryAfterSec) {
  const raw = Math.floor(Number(retryAfterSec))
  const total = Number.isFinite(raw) && raw > 0 ? raw : 0
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  const wait = minutes > 0 ? minutes + ' 分' + (seconds > 0 ? ' ' + seconds + ' 秒' : '') : seconds + ' 秒'
  const body = kind === 'blocked'
    ? {
      glyph: '⏳',
      title: '尝试太频繁',
      text: '短时间内用错误钥匙访问太多次，这个入口已临时锁定——这是防暴力探测的保护，稍后自动解除。',
      hint: '请 ' + wait + '后再打开此链接。',
    }
    : kind === 'expired'
      ? {
        glyph: '🗓️',
        title: '链接已闲置失效',
        text: '这是一条「稳定收藏」跳转链接，超过 30 天没有使用，已按闲置策略自动失效（每次成功使用会自动续期）。',
        hint: '向分享者重新生成一条即可恢复访问。',
      }
      : {
        glyph: '🔑',
        title: '链接已失效',
        text: '这是一条「稳定收藏」跳转链接，它的钥匙已失效——分享者可能重置了钥匙，或链接在复制时缺了一截。',
        hint: '向分享者重新扫码 / 复制新链接即可恢复访问。',
      }
  return '<!doctype html>\n<html lang="zh-CN">\n<head>\n'
    + '<meta charset="utf-8">\n'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
    + '<title>手机访问 · DeepSeek Harness</title>\n'
    + '<style>\n'
    + ':root{color-scheme:light dark}\n'
    + 'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;'
    + 'font:15px/1.7 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;'
    + 'background:#f5f6fa;color:#1f2430}\n'
    + '@media(prefers-color-scheme:dark){body{background:#16181f;color:#e7eaf2}}\n'
    + 'main{max-width:420px;margin:24px;padding:32px 28px;border-radius:16px;background:#fff;'
    + 'box-shadow:0 8px 32px rgba(31,36,48,.10)}\n'
    + '@media(prefers-color-scheme:dark){main{background:#20232d;box-shadow:0 8px 32px rgba(0,0,0,.45)}}\n'
    + '.glyph{width:52px;height:52px;border-radius:14px;display:flex;align-items:center;justify-content:center;'
    + 'font-size:26px;background:rgba(77,107,254,.12);margin-bottom:18px}\n'
    + 'h1{margin:0 0 10px;font-size:19px}\n'
    + 'p{margin:0 0 8px}\n'
    + '.hint{color:#4d6bfe;font-weight:600}\n'
    + 'footer{margin-top:22px;padding-top:14px;border-top:1px solid rgba(31,36,48,.08);font-size:12px;opacity:.55}\n'
    + '</style>\n</head>\n<body>\n<main>\n'
    + '<div class="glyph">' + body.glyph + '</div>\n'
    + '<h1>' + body.title + '</h1>\n'
    + '<p>' + body.text + '</p>\n'
    + '<p class="hint">' + body.hint + '</p>\n'
    + '<footer>DeepSeek Harness · 手机访问跳板</footer>\n'
    + '</main>\n</body>\n</html>\n'
}

/**
 * 解析网络清单：按本机当前所有可用 IPv4 网卡实时枚举，有多少显示多少；
 * 仅排除回环、链路本地（169.254/16）和 TUN fake-ip（198.18/15）。
 * 配置文件（~/.dsh/titlebar-tools-web.json）若存在，仅作为匹配网卡的
 * label / port 覆盖项，不再限制或硬编码特定网络。
 * @param state - 仅供测试注入的配置对象；省略时读取 STATE_FILE。
 * @param ifaces - 仅供测试注入的网卡列表（同 os.networkInterfaces() 格式）。
 */
export function resolveNetworks(state, ifaces) {
  const loaded = state ?? readState()
  const configured = loaded !== undefined && loaded.networks !== null && typeof loaded.networks === 'object'
    ? loaded.networks
    : {}
  const defaultPort = Number.isInteger(loaded?.port) && loaded.port > 0 && loaded.port <= 65535
    ? loaded.port
    : DEFAULT_LAN_PORT
  const usable = currentIpv4s(ifaces).filter(info => isUsableIp(info.address))
  /* 物理局域网（WiFi/以太网等）排在前面，虚拟/VPN 网卡紧随其后。 */
  usable.sort((a, b) => Number(isPrimaryLanIp(b.address)) - Number(isPrimaryLanIp(a.address)))
  const configEntries = Object.entries(configured).filter(([, net]) => net !== null && typeof net === 'object')
  const usedConfigKeys = new Set()
  const resolved = {}
  for (const info of usable) {
    /* 优先按 ifname 匹配用户自定义 label/port，其次按 ip 匹配。 */
    let matched = configEntries.find(([k, net]) => !usedConfigKeys.has(k) && net.ifname === info.ifname)
    if (matched === undefined) {
      matched = configEntries.find(([k, net]) => !usedConfigKeys.has(k) && net.ip === info.address)
    }
    let key = info.ifname
    let label = info.ifname
    let port = defaultPort
    if (matched !== undefined) {
      const [cfgKey, net] = matched
      usedConfigKeys.add(cfgKey)
      key = cfgKey
      if (typeof net.label === 'string' && net.label.length > 0) label = net.label
      if (Number.isInteger(net.port) && net.port > 0 && net.port <= 65535) port = net.port
    }
    if (Object.prototype.hasOwnProperty.call(resolved, key)) {
      key = info.ifname + '@' + info.address
    }
    resolved[key] = { label, port, ip: info.address, ifname: info.ifname }
  }
  return resolved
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
 *
 * gate（可选）= 授权接入的 IP 门禁：isBlocked(ip) → 拦截原因或 null；
 * track(ip, socket) 登记 upgrade 长连 socket（撤销时由宿主销毁）。
 * 命中即 403 不再转发——HTTP 与 WS 升级都在门口拦。转发请求统一「覆写」
 * x-forwarded-for 为真实拨号 IP（本转发器是唯一写入方，访客伪造的 XFF
 * 到此被纠正；本机直连回环的请求没有该头，不受影响——宿主半的跳板 /
 * 授权路由据此取来源 IP）。
 */
export function createForwarderServer(targetPort, gate = null) {
  const toAuthority = '127.0.0.1:' + String(targetPort)
  const server = createServer((req, res) => {
    const dialed = dialedAuthorityOf(req.socket)
    if (dialed === undefined) {
      res.destroy()
      return
    }
    const clientIp = normalizeLocalAddress(req.socket.remoteAddress)
    /* 敲门通道豁免：授权入口 / 轮询永远放行——被断开的访客必须还能
       重新申请授权，否则「接受后再断开」就成了死局。 */
    const openDoor = typeof req.url === 'string' && req.url.startsWith('/titlebar-tools/authz-')
    /* 稳定钥匙豁免：持有效设备凭据（Cookie / 跳板首跳）的请求不算访客。 */
    const exempt = openDoor === true
      || (gate !== null && typeof gate.exempt === 'function' && gate.exempt(req) === true)
    if (gate !== null && !exempt && clientIp !== undefined) {
      const reason = gate.isBlocked(clientIp)
      if (reason !== null) {
        res.writeHead(403, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
        res.end(authzBlockedHtml(reason))
        return
      }
    }
    const upstream = httpRequest(
      {
        host: '127.0.0.1',
        port: targetPort,
        method: req.method,
        path: req.url,
        /* 普通请求：逐跳头交由 Node 客户端重新管理（分帧/长度）。 */
        headers: {
          ...stripHeaders(rewriteAuthorityHeaders(req.headers, dialed, toAuthority), REQUEST_HOP_BY_HOP),
          ...(clientIp !== undefined ? { 'x-forwarded-for': clientIp } : {}),
        },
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
    const clientIp = normalizeLocalAddress(req.socket.remoteAddress)
    const exempt = gate !== null && typeof gate.exempt === 'function' && gate.exempt(req) === true
    if (gate !== null && !exempt && clientIp !== undefined) {
      const reason = gate.isBlocked(clientIp)
      if (reason !== null) {
        socket.write('HTTP/1.1 403 Forbidden\r\ncontent-type: text/html; charset=utf-8\r\nconnection: close\r\n\r\n')
        socket.destroy()
        return
      }
    }
    const headers = rewriteAuthorityHeaders(req.headers, dialed, toAuthority)
    let raw = req.method + ' ' + String(req.url) + ' HTTP/1.1\r\n'
    for (const [name, value] of Object.entries(headers)) {
      if (value === undefined) continue
      for (const item of Array.isArray(value) ? value : [value]) raw += name + ': ' + String(item) + '\r\n'
    }
    if (clientIp !== undefined) raw += 'x-forwarded-for: ' + clientIp + '\r\n'
    raw += '\r\n'
    const upstream = tcpConnect({ host: '127.0.0.1', port: targetPort }, () => {
      upstream.write(raw)
      if (head !== undefined && head.length > 0) upstream.write(head)
      upstream.pipe(socket)
      socket.pipe(upstream)
      if (gate !== null && clientIp !== undefined) gate.track(clientIp, socket)
    })
    socket.on('error', () => upstream.destroy())
    upstream.on('error', () => socket.destroy())
  })
  return server
}

function ensureForwarder(ip, port, targetPort, gate = null) {
  const key = ip + ':' + String(port)
  const existing = forwarders.get(key)
  if (existing !== undefined) return existing
  const server = createForwarderServer(targetPort, gate)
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

/* ==================== 授权接入（临时访客批准制） ====================
 * 一次性授权码：本机生成 → 访客打开等待页 → 本机「接受」→ 跳当前 token
 * 地址完成正常认证（cookie 照常签发）；本机可随时断开。中断由转发器
 * IP 门禁执行（见 createForwarderServer 的 gate）：撤销/到期的访客 IP，
 * HTTP 与 WS 升级都在门口 403，已建立的 WS socket 被主动销毁。
 * 门禁语义 = 黑名单：只拦「有会话记录且已撤销/到期」的 IP；本机与其余
 * 局域网设备（无会话记录）一律放行——不误伤 owner 自己。 */

/** 授权码有效期：生成后 10 分钟内打开有效，访客打开即进入等待审批。 */
export const AUTHZ_CODE_TTL_MS = 10 * 60 * 1000

/** 授予会话默认时长：接受后 4 小时，本机可随时断开（撤销立即生效）。 */
export const AUTHZ_SESSION_TTL_MS = 4 * 60 * 60 * 1000

/** 授权码 / 会话清单上限（防堆积，超出淘汰最旧）。 */
const AUTHZ_MAX_CODES = 8
const AUTHZ_MAX_SESSIONS = 8

/** 纯函数供测试：8 位 base64url 授权码（48 bit 随机）。 */
export const makeAuthzCode = () => randomBytes(6).toString('base64url')

const trimAuthzUa = (value) => typeof value === 'string' ? value.trim().slice(0, 120) : ''

/** 纯函数供测试：授权码当下状态（expired 优先——过期即使已批准也不再放行）。 */
export const authzCodeState = (entry, now = Date.now()) => {
  if (entry === null || typeof entry !== 'object') return 'expired'
  if ((Number(entry.expiresAt) || 0) <= now) return 'expired'
  return entry.status === 'approved' ? 'approved'
    : entry.status === 'denied' ? 'denied' : 'pending'
}

/** 授权码白名单化（纯函数供测试）：畸形丢弃、字段收敛、上限封顶。 */
export const sanitizeAuthzCodes = (value) => {
  if (!Array.isArray(value)) return null
  const out = []
  for (const item of value) {
    if (item === null || typeof item !== 'object') continue
    const code = typeof item.code === 'string' ? item.code : ''
    const id = typeof item.id === 'string' ? item.id : ''
    if (!/^[A-Za-z0-9_-]{6,16}$/.test(code) || !/^[A-Za-z0-9_-]{3,32}$/.test(id)) continue
    const status = item.status === 'approved' || item.status === 'denied' ? item.status : 'pending'
    out.push({
      id, code, status,
      createdAt: Number(item.createdAt) || 0,
      expiresAt: Number(item.expiresAt) || 0,
      released: item.released === true,
      ip: typeof item.ip === 'string' ? item.ip.slice(0, 45) : '',
      ua: trimAuthzUa(item.ua),
    })
    if (out.length >= AUTHZ_MAX_CODES) break
  }
  return out
}

/** 授权会话白名单化（纯函数供测试）。 */
export const sanitizeAuthzSessions = (value) => {
  if (!Array.isArray(value)) return null
  const out = []
  for (const item of value) {
    if (item === null || typeof item !== 'object') continue
    const id = typeof item.id === 'string' ? item.id : ''
    const ip = typeof item.ip === 'string' ? item.ip : ''
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(id) || ip === '' || ip.length > 45) continue
    out.push({
      id, ip,
      ua: trimAuthzUa(item.ua),
      approvedAt: Number(item.approvedAt) || 0,
      expiresAt: Number(item.expiresAt) || 0,
      revoked: item.revoked === true,
    })
    if (out.length >= AUTHZ_MAX_SESSIONS) break
  }
  return out
}

/** 纯函数供测试：该 IP 是否被授权门禁拦下（撤销 / 到期 → 原因，否则
 *  null）。黑名单语义——没有会话记录的 IP（本机 / 其他设备）一律放行。
 *  只看该 IP「最新」一条会话：同一设备重新授权时，旧的撤销 / 到期记录
 *  不拖累新会话（否则二次授权会被旧记录永久拦死——实测踩坑）。 */
export const authzBlockReason = (sessions, ip, now = Date.now()) => {
  if (typeof ip !== 'string' || ip === '' || !Array.isArray(sessions)) return null
  let latest = null
  for (const entry of sessions) {
    if (entry.ip !== ip) continue
    if (latest === null || (Number(entry.approvedAt) || 0) >= (Number(latest.approvedAt) || 0)) latest = entry
  }
  if (latest === null) return null
  if (latest.revoked === true) return 'revoked'
  if ((Number(latest.expiresAt) || 0) <= now) return 'expired'
  return null
}

/** 访客来源 IP：转发器覆写的 x-forwarded-for 优先（真实拨号 IP，本转发
 *  器是唯一写入方、覆写而非追加，访客伪造的头到此被纠正）；本机直连回
 *  环的请求没有该头，回退 socket 地址。 */
export function clientIpOf(req) {
  const xff = req.headers?.['x-forwarded-for']
  if (typeof xff === 'string' && xff.trim() !== '') {
    return normalizeLocalAddress(xff.split(',')[0].trim()) ?? 'unknown'
  }
  return normalizeLocalAddress(req.socket?.remoteAddress) ?? 'unknown'
}

function readAuthz() {
  const loaded = readState() ?? {}
  return {
    codes: sanitizeAuthzCodes(loaded.authzCodes) ?? [],
    sessions: sanitizeAuthzSessions(loaded.authzSessions) ?? [],
  }
}

function writeAuthz(next) {
  writeStateField('authzCodes', next.codes)
  writeStateField('authzSessions', next.sessions)
}

/** 手机友好页的公共骨架（自包含内联样式、零外部资源、深浅色自适应、
 *  不回显任何请求细节——与 mobileEntryRejectionHtml 同一家族）。 */
const authzPageShell = (glyph, title, bodyHtml) => `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>
:root { color-scheme: light dark }
body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
  font-family: system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif;
  background: #f6f7f8; color: #1f2329; }
@media (prefers-color-scheme: dark) { body { background: #16181c; color: #e8eaed } }
.card { max-width: 420px; padding: 28px 24px; text-align: center; line-height: 1.7 }
.glyph { font-size: 44px } h1 { font-size: 19px; margin: 10px 0 8px } p { font-size: 14px; margin: 6px 0; opacity: .85 }
.hint { font-size: 12.5px; opacity: .6 }
.spin { display: inline-block; width: 34px; height: 34px; margin-top: 4px; border-radius: 50%;
  border: 3px solid rgba(128,128,128,.25); border-top-color: currentColor; animation: sp 1s linear infinite }
@keyframes sp { to { transform: rotate(360deg) } }
</style></head><body><div class="card">
<div class="glyph">${glyph}</div><h1>${title}</h1>
${bodyHtml}
</div></body></html>`

/** 等待页（访客打开授权链接后看到）：2 秒轮询，批准即整页跳转。 */
export const authzWaitingHtml = (code) => {
  const safeCode = /^[A-Za-z0-9_-]{6,16}$/.test(code) ? code : ''
  return authzPageShell('⏳', '等待对方确认', `
<p>已向对方发送接入请求。</p>
<p>请在对方的电脑上打开「连接中心 → 授权接入」，点击 <b>接受</b>。</p>
<div class="spin"></div>
<p class="hint" id="tip">10 分钟内有效，确认后本页会自动进入…</p>
<script>
(() => {
  const code = ${JSON.stringify(safeCode)}
  const tip = document.getElementById('tip')
  if (code === '') { tip.textContent = '授权码无效，请让对方重新生成链接'; return }
  const stop = (text) => { tip.textContent = text; throw new Error('stop') }
  const poll = () => fetch('/titlebar-tools/authz-poll?code=' + encodeURIComponent(code), { cache: 'no-store' })
    .then((r) => r.json()).then((d) => {
      if (d.status === 'approved' && typeof d.url === 'string' && d.url.startsWith('/?')) {
        tip.innerHTML = '已确认，正在进入…（未跳转时<a id="go" href="' + d.url + '">点此进入</a>）'
        const go = document.getElementById('go')
        if (go !== null) { go.style.color = 'inherit'; go.style.fontWeight = '600' }
        location.replace(d.url)
        return
      }
      if (d.status === 'denied') stop('对方拒绝了这次接入请求')
      if (d.status === 'expired' || d.status === 'gone') stop('授权码已失效，请让对方重新生成一条')
      setTimeout(poll, 2000)
    })
    .catch((error) => { if (error.message === 'stop') return; setTimeout(poll, 3000) })
  poll()
})()
</script>`)
}

/** 门禁拦截页（转发器 403 时回给访客）。 */
export const authzBlockedHtml = (reason) => reason === 'expired'
  ? authzPageShell('⌛', '本次授权已到期', '<p>临时接入时长已用完，访问已自动关闭。</p><p class="hint">如需继续访问，请让对方重新生成一条授权链接。</p>')
  : authzPageShell('🚫', '对方已断开本次授权', '<p>本机的授权接入已被对方手动断开。</p><p class="hint">如需再次访问，请让对方重新生成一条授权链接。</p>')

/** 门禁工厂：转发器每请求/每升级回调 isBlocked（读最新会话状态）；
 *  track 登记 WS 长连 socket，撤销时 destroyIp 立即掐断该访客全部活连。 */
function createAuthzGate() {
  const liveSockets = new Map()
  return {
    isBlocked(ip) { return authzBlockReason(readAuthz().sessions, ip) },
    /* 稳定钥匙豁免：持有效设备钥匙（Cookie 或跳板首跳）的请求不算访客，
       不吃「断开」的 IP 拦截——断稳定设备走每把钥匙的「吊销」。 */
    exempt(req) { return stableExemptRequest(req, readMobileKeys()) },
    track(ip, socket) {
      let set = liveSockets.get(ip)
      if (set === undefined) { set = new Set(); liveSockets.set(ip, set) }
      set.add(socket)
      const drop = () => {
        set.delete(socket)
        if (set.size === 0) liveSockets.delete(ip)
      }
      socket.once('close', drop)
      socket.once('error', drop)
    },
    destroyIp(ip) {
      const set = liveSockets.get(ip)
      if (set === undefined) return
      for (const socket of set) {
        try { socket.destroy() } catch { /* 对端已断开 */ }
      }
      liveSockets.delete(ip)
    },
  }
}

/* ── 0.3 进程 token 取址：0.3 的 connection 服务不再暴露 authenticatedUrl
   （token 签发内化进 dsh-host-authentication-token 的 BrowserAuth）。官方
   remote-connection 的同款做法：现场 emit `webserver/entry-url` 收集入口
   清单——token 提供方会把「带进程 token 的 dsh web 入口」push 进 entries
   ——摘出 token 再挂到目标地址上。取不到时原样返回 base（手机端落到宿主
   401 页，重新复制 / 扫码即可）。 ── */
const processToken = (ctx) => {
  const entries = []
  try { ctx.emit(ctx.webServer, 'webserver/entry-url', ctx.webApp.getAdvertisedUrl(), entries) } catch { return null }
  for (const entry of entries) {
    try {
      const token = new URL(entry.url).searchParams.get('token')
      if (token !== null && token !== '') return token
    } catch { /* 形状不符的条目跳过 */ }
  }
  return null
}
/** connection.authenticatedUrl 的 0.3 替身：进程 token 挂到任意本宿主地址。 */
const authenticatedUrl = (ctx, baseUrl) => {
  const token = processToken(ctx)
  if (token === null) return baseUrl
  try {
    const target = new URL(baseUrl)
    target.searchParams.set('token', token)
    return target.href
  } catch { return baseUrl }
}

/* 通告地址信息：与官方「远程连接」二维码的前置检查同源——回环地址
   （127.0.0.1 / localhost / ::1 / *.localhost）其它设备到不了，官方二维
   码卡会自己隐藏；此时本插件的转发通道是唯一手机通路。随 web-server
   响应下发 advertised 字段，客户端据此执行「官方能力优先」让位策略
   （旧宿主半无此字段 = 客户端判 hostAware=false，自动回到 full 全套）。 */
const advertisedInfo = (ctx) => {
  try {
    const url = new URL(ctx.webApp.getAdvertisedUrl())
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    const loopback = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '::' || host.endsWith('.localhost')
    return { url: url.origin, loopback }
  } catch { return null }
}

export function apply(ctx) {
  const targetPort = ctx.webServer.port
  /* 授权接入门禁：撤销 / 到期的访客 IP 在转发器门口 403，活 WS 即断。 */
  const authzGate = createAuthzGate()

  /* 为每个可解析的网络建立转发（宿主启动即监听，手机可随时直连）。 */
  for (const net of Object.values(resolveNetworks())) {
    if (net.ip !== undefined) ensureForwarder(net.ip, net.port, targetPort, authzGate)
  }
  ctx.effect(() => () => {
    for (const server of forwarders.values()) server.close()
    forwarders.clear()
  })

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/web-url',
    handler: (req, res) => {
      res.statusCode = 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify({ url: authenticatedUrl(ctx, ctx.webApp.getAdvertisedUrl()) }))
    },
  }), 'titlebar-tools: GET /titlebar-tools/web-url')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/web-server',
    handler: async (req, res) => {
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
      const baseUrl = 'http://' + net.ip + ':' + String(net.port)
      /* 「在手机打开」深链：open=<会话 id>（白名单校验，非法值忽略）。 */
      const deepLink = deepLinkSuffix(query.get('open'))
      /* 钥匙管理动作（有地址即可，无需监听转发器）：全部附带设备清单；
         旧客户端（单钥匙时代）只认 stableUrl 字段，形状向后兼容。 */
      if (query.get('action') === 'rotate') {
        /* 全量重置：所有旧收藏链接即刻作废，另发一把新钥匙。 */
        const fresh = makeMobileKeyEntry('手机 1')
        writeMobileKeys([fresh])
        keyTouchAt.clear()
        sendJson(200, { key: fresh.key, stableUrl: baseUrl + stableEntryPath(fresh.key) + deepLink, devices: [devicePublic(fresh, baseUrl, deepLink)] })
        return
      }
      if (query.get('action') === 'newkey') {
        const keys = readMobileKeys()
        if (keys.length >= 16) { sendJson(400, { error: '设备钥匙已达上限（16 台），先吊销不再用的设备' }); return }
        const fresh = makeMobileKeyEntry(query.get('label'))
        keys.push(fresh)
        writeMobileKeys(keys)
        sendJson(200, { device: devicePublic(fresh, baseUrl, deepLink), devices: keys.map((entry) => devicePublic(entry, baseUrl, deepLink)) })
        return
      }
      if (query.get('action') === 'revoke') {
        const id = query.get('id') ?? ''
        const keys = readMobileKeys()
        const next = keys.filter((entry) => entry.id !== id)
        if (next.length === keys.length) { sendJson(400, { error: '没有这台设备（可能已被吊销）' }); return }
        writeMobileKeys(next)
        keyTouchAt.delete(id)
        sendJson(200, { ok: true, devices: next.map((entry) => devicePublic(entry, baseUrl, deepLink)) })
        return
      }
      /* 授权接入（临时访客批准制）：生成一次性授权码 → 访客打开等待页 →
         本机接受后放行；转发器 IP 门禁执行随时中断（见文件头注）。 */
      if (query.get('action') === 'authz-new') {
        const state = readAuthz()
        const now = Date.now()
        const entry = {
          id: 'auth-' + randomBytes(6).toString('base64url'),
          code: makeAuthzCode(),
          status: 'pending',
          createdAt: now,
          expiresAt: now + AUTHZ_CODE_TTL_MS,
          released: false,
          ip: '',
          ua: '',
        }
        state.codes.push(entry)
        writeAuthz({ codes: state.codes.slice(-AUTHZ_MAX_CODES), sessions: state.sessions })
        sendJson(200, {
          code: entry.code,
          expiresAt: entry.expiresAt,
          url: baseUrl + '/titlebar-tools/authz-entry?code=' + entry.code + deepLink,
          codes: state.codes.slice(-AUTHZ_MAX_CODES),
          sessions: state.sessions,
        })
        return
      }
      if (query.get('action') === 'authz-list') {
        const state = readAuthz()
        sendJson(200, { codes: state.codes, sessions: state.sessions })
        return
      }
      if (query.get('action') === 'authz-approve') {
        const id = query.get('id') ?? ''
        const state = readAuthz()
        const entry = state.codes.find((item) => item.id === id)
        if (entry === undefined || authzCodeState(entry) !== 'pending') {
          sendJson(400, { error: '没有这条待审批请求（可能已过期或已处理）' })
          return
        }
        if (entry.ip === '') { sendJson(400, { error: '对方还没打开链接——等 TA 打开后再接受' }); return }
        const now = Date.now()
        entry.status = 'approved'
        const session = {
          id: 'ses-' + randomBytes(6).toString('base64url'),
          ip: entry.ip,
          ua: entry.ua,
          approvedAt: now,
          expiresAt: now + AUTHZ_SESSION_TTL_MS,
          revoked: false,
        }
        state.sessions.push(session)
        writeAuthz({ codes: state.codes, sessions: state.sessions.slice(-AUTHZ_MAX_SESSIONS) })
        sendJson(200, { ok: true, codes: state.codes, sessions: state.sessions })
        return
      }
      if (query.get('action') === 'authz-deny') {
        const id = query.get('id') ?? ''
        const state = readAuthz()
        const entry = state.codes.find((item) => item.id === id)
        if (entry === undefined || authzCodeState(entry) !== 'pending') {
          sendJson(400, { error: '没有这条待审批请求（可能已过期或已处理）' })
          return
        }
        entry.status = 'denied'
        writeAuthz(state)
        sendJson(200, { ok: true, codes: state.codes, sessions: state.sessions })
        return
      }
      if (query.get('action') === 'authz-cancel') {
        const id = query.get('id') ?? ''
        const state = readAuthz()
        const next = state.codes.filter((item) => item.id !== id)
        if (next.length === state.codes.length) { sendJson(400, { error: '没有这条授权码（可能已作废）' }); return }
        writeAuthz({ codes: next, sessions: state.sessions })
        sendJson(200, { ok: true, codes: next, sessions: state.sessions })
        return
      }
      if (query.get('action') === 'authz-revoke') {
        const sid = query.get('sid') ?? ''
        const state = readAuthz()
        const session = state.sessions.find((item) => item.id === sid)
        if (session === undefined) { sendJson(400, { error: '没有这条授权会话（可能已断开）' }); return }
        session.revoked = true
        writeAuthz(state)
        authzGate.destroyIp(session.ip) /* 立即掐断该访客全部活 WS */
        sendJson(200, { ok: true, sessions: state.sessions })
        return
      }
      const server = ensureForwarder(net.ip, net.port, targetPort, authzGate)
      if (!await whenListening(server)) {
        sendJson(503, { error: net.ip + ':' + String(net.port) + ' 监听失败（端口被占用或网络刚变化），请重试' })
        return
      }
      const url = authenticatedUrl(ctx, baseUrl) + deepLink
      const keys = readMobileKeys()
      /* 稳定链接的设备选择：device=<id> 指定，缺省 = 最新添加的一台；
       * devices = 设备清单（各自 stableUrl，无裸 key）；空数组 = 尚无钥匙
       * （首把由面板「添加设备」显式创建，不再隐式生成）。 */
      const wantedId = query.get('device')
      const selected = wantedId !== null && wantedId !== ''
        ? keys.find((entry) => entry.id === wantedId)
        : keys.length > 0 ? keys[keys.length - 1] : undefined
      const stableUrl = selected === undefined ? null : baseUrl + stableEntryPath(selected.key) + deepLink
      if (query.get('format') === 'qr') {
        try {
          if (query.get('mode') === 'stable' && stableUrl === null) {
            sendJson(409, { error: '尚无设备钥匙——先在面板「添加设备」生成收藏链接' })
            return
          }
          const qr = qrcode(0, 'M')
          if (query.get('mode') === 'authz') {
            /* 授权链接二维码：data 指向免认证等待页（对方扫码即敲门）。 */
            const authzCode = query.get('code') ?? ''
            if (!/^[A-Za-z0-9_-]{6,16}$/.test(authzCode)) {
              sendJson(400, { error: '授权码无效' })
              return
            }
            qr.addData(baseUrl + '/titlebar-tools/authz-entry?code=' + authzCode + deepLink)
          } else {
            qr.addData(query.get('mode') === 'stable' ? stableUrl : url)
          }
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
      sendJson(200, {
        network, label: net.label, ip: net.ip, port: net.port, ifname: net.ifname, url, stableUrl,
        secure: keyEncryptionAvailable(), /* 钥匙落盘形态：true = 系统级加密（safeStorage），false = 明文 + 0o600 */
        advertised: advertisedInfo(ctx), /* 官方「远程连接」让位判定数据（url + loopback） */
        devices: keys.map((entry) => devicePublic(entry, baseUrl, deepLink)),
      })
    },
  }), 'titlebar-tools: GET /titlebar-tools/web-server')

  /* 路由 2.5：稳定收藏跳板（免认证——钥匙即凭据，含按来源 IP 失败限流，见文件头注）。 */
  const mobileEntryLimiter = createRateLimiter()
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/mobile-entry',
    auth: 'anonymous', /* 0.3 路由缺省 required——跳板必须免认证（钥匙即凭据） */
    handler: (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; res.end(); return }
      const clientIp = clientIpOf(req) /* 转发器覆写的 XFF 优先 = 真实拨号 IP */
      const gate = mobileEntryLimiter.isBlocked(clientIp)
      if (gate.blocked) {
        res.statusCode = 429
        res.setHeader('retry-after', String(gate.retryAfterSec))
        res.setHeader('content-type', 'text/html; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(mobileEntryRejectionHtml('blocked', gate.retryAfterSec))
        return
      }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams
      const provided = query.get('key') ?? ''
      let matched = null
      for (const entry of readMobileKeys()) {
        if (keyMatches(provided, entry.key)) { matched = entry; break }
      }
      if (matched !== null && mobileKeyExpired(matched)) {
        /* 钥匙对但闲置满 30 天：按闲置策略失效。不算失败次数（不是暴力
           探测），也不续期——重新生成一条即可恢复。 */
        res.statusCode = 403
        res.setHeader('content-type', 'text/html; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(mobileEntryRejectionHtml('expired'))
        return
      }
      if (matched === null) {
        mobileEntryLimiter.recordFailure(clientIp)
        res.statusCode = 403
        res.setHeader('content-type', 'text/html; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(mobileEntryRejectionHtml('invalid'))
        return
      }
      mobileEntryLimiter.reset(clientIp)
      touchMobileKey(matched.id, matched.key, clientIp)
      /* 种稳定凭据 Cookie：此后该设备的请求凭 Cookie 豁免访客门禁——
         「断开」只拦临时访客，不再连坐这台设备的收藏链接（吊销钥匙
         或钥匙闲置失效后 Cookie 即失效，门禁每请求复核）。 */
      res.setHeader('set-cookie', stableCookieHeader(matched.key))
      /* 相对化 302：authenticatedUrl(base) = base + /?token=…，剥掉 base
         让手机浏览器按自己拨打的地址解析——转发器已把 Host 规范化为回环，
         这里无从得知也无需得知手机侧地址。 */
      const dummy = 'http://localhost'
      let location = '/?token='
      try {
        const parsed = new URL(authenticatedUrl(ctx, dummy))
        location = parsed.pathname + parsed.search
      } catch {
        location = authenticatedUrl(ctx, dummy).slice(dummy.length) || location
      }
      res.statusCode = 302
      res.setHeader('location', location)
      res.setHeader('cache-control', 'no-store')
      res.end()
    },
  }), 'titlebar-tools: GET /titlebar-tools/mobile-entry')

  /* 路由 2.6/2.7：授权接入入口 + 轮询（免认证——授权码即敲门砖，同一
     风格的按 IP 失败限流防枚举）。入口页登记访客 ip/ua 供审批展示；
     轮询在批准时「放行一次」：回当次进程 token 的相对地址（同源跳转，
     cookie 落在访客实际拨的转发器 authority 上，与直接扫 token 码一致）。
     一次性：approved 释放后轮询即报 expired，防止 url 被反复取走。 */
  const authzLimiter = createRateLimiter()
  const authzRejectPage = (res, status, html) => {
    res.statusCode = status
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(html)
  }
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/authz-entry',
    auth: 'anonymous', /* 敲门通道豁免认证（授权码即敲门砖） */
    handler: (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; res.end(); return }
      const clientIp = clientIpOf(req)
      const gate = authzLimiter.isBlocked(clientIp)
      if (gate.blocked) {
        authzRejectPage(res, 429, mobileEntryRejectionHtml('blocked', gate.retryAfterSec))
        return
      }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams
      const code = query.get('code') ?? ''
      const state = readAuthz()
      const entry = state.codes.find((item) => item.code === code)
      if (entry === undefined || authzCodeState(entry) === 'expired') {
        authzLimiter.recordFailure(clientIp)
        authzRejectPage(res, 403, authzPageShell('🔗', '授权链接无效', '<p>链接可能已过期、已作废，或复制时缺了一截。</p><p class="hint">请让对方重新生成一条授权链接。</p>'))
        return
      }
      /* 登记访客 ip / ua（首次为准）：本机审批卡片展示「谁在敲门」。
         仅在真的有变化时落盘——无条件回写会与本机的 approve 写入竞态，
         把 approved 覆盖回 pending（实测踩坑）。 */
      let dirty = false
      if (entry.ip === '' && clientIp !== 'unknown') { entry.ip = clientIp; dirty = true }
      if (entry.ua === '' && typeof req.headers['user-agent'] === 'string') { entry.ua = trimAuthzUa(req.headers['user-agent']); dirty = true }
      if (dirty) writeAuthz(state)
      authzLimiter.reset(clientIp)
      authzRejectPage(res, 200, authzWaitingHtml(code))
    },
  }), 'titlebar-tools: GET /titlebar-tools/authz-entry')
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/authz-poll',
    auth: 'anonymous', /* 敲门通道豁免认证（轮询只回状态与放行地址） */
    handler: (req, res) => {
      if (req.method !== 'GET') { res.statusCode = 405; res.end(); return }
      /* sendJson 是各路由处理器内的局部辅助（作用域不跨界）——这里必须有
         自己的一份，否则轮询一进来就 ReferenceError → 分发器 400 空响应。 */
      const sendJson = (status, payload) => {
        res.statusCode = status
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(JSON.stringify(payload))
      }
      const clientIp = clientIpOf(req)
      const gate = authzLimiter.isBlocked(clientIp)
      if (gate.blocked) {
        sendJson(429, { error: '尝试太频繁，请 ' + gate.retryAfterSec + ' 秒后再试' })
        return
      }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams
      const code = query.get('code') ?? ''
      const state = readAuthz()
      const entry = state.codes.find((item) => item.code === code)
      const kind = authzCodeState(entry)
      if (entry === undefined || kind === 'expired') {
        authzLimiter.recordFailure(clientIp)
        sendJson(200, { status: 'expired' })
        return
      }
      if (entry.ip === '' && clientIp !== 'unknown') { entry.ip = clientIp; writeAuthz(state) }
      if (kind === 'pending') { sendJson(200, { status: 'pending' }); return }
      if (kind === 'denied') { sendJson(200, { status: 'denied' }); return }
      /* approved：幂等放行——每次轮询都回当次进程 token 的相对地址，
         页面整页跳转正常认证。不做一次性释放：一次性会让「重开同一链
         接 / 轮询竞态」拿到 expired 而卡死在等待页（实测踩坑）；重复
         取 url 的面由会话 IP 门禁兜住（撤销 / 到期后连人带页一起拦）。 */
      let url = '/'
      try {
        const parsed = new URL(authenticatedUrl(ctx, 'http://localhost'))
        url = parsed.pathname + parsed.search
      } catch { /* 保底 '/'：页面停留在等待态，不会误跳 */ }
      sendJson(200, { status: 'approved', url })
    },
  }), 'titlebar-tools: GET /titlebar-tools/authz-poll')

  /* 路由 3  GET /titlebar-tools/manifest.webmanifest[?start=<站内路径>]
     PWA 安装清单。客户端半在浏览器/PWA 模式下动态注入 <link rel="manifest">，
     浏览器「安装应用 / 创建快捷方式」后以 window-controls-overlay 优先打开：
     安装出的 PWA 窗口把标题栏区域交给页面（env(titlebar-area-*)），极客台
     的控件条/标签条直接落在该区域并可拖拽移动窗口。静态数据无凭据，不做
     connection 认证守卫（清单抓取发生在安装流程，可能不带会话 cookie）。
     start 参数由客户端按当前已认证地址注入（仅接受站内相对路径，拒绝 // 开
     头的协议相对地址），安装后冷启动尽量直达原视图。 */
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/manifest.webmanifest',
    auth: 'anonymous', /* 0.3 缺省 required——清单抓取发生在安装流程，可能不带会话 cookie */
    handler: (req, res) => {
      if (req.method !== 'GET') { res.statusCode = 405; res.end(); return }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams
      let start = '/'
      const wanted = query.get('start') ?? ''
      if (wanted.startsWith('/') && !wanted.startsWith('//') && !wanted.startsWith('/\\')) start = wanted
      res.statusCode = 200
      res.setHeader('content-type', 'application/manifest+json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(JSON.stringify({
        name: 'DeepSeek Harness',
        short_name: 'DSH',
        start_url: start,
        scope: '/',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone'],
        background_color: '#ffffff',
        theme_color: '#4D6BFE',
        icons: [{ src: '/titlebar-tools/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      }))
    },
  }), 'titlebar-tools: GET /titlebar-tools/manifest.webmanifest')

  /* 路由 4  GET /titlebar-tools/icon.svg —— PWA 安装图标（固定色）。 */
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/icon.svg',
    auth: 'anonymous', /* PWA 安装图标与清单同权：安装流程可能不带会话 cookie */
    handler: (req, res) => {
      if (req.method !== 'GET') { res.statusCode = 405; res.end(); return }
      res.statusCode = 200
      res.setHeader('content-type', 'image/svg+xml; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.end(PWA_ICON_SVG)
    },
  }), 'titlebar-tools: GET /titlebar-tools/icon.svg')

  /* 路由 5  GET/POST /titlebar-tools/snippets —— 片段库跨端同步。
     片段原存端侧 localStorage（origin 分区：桌面 127.0.0.1:<port> 与手机
     10.x.x.x:<port> 互不相通，宿主端口重启即变——「同一个服务」的库却
     各端各份）。这里给宿主 web 服务器挂同源路由：桌面直连、手机经转发器
     代理，同一份 JSON 落 ~/.dsh/titlebar-tools-snippets.json（与 mobileKey
     同目录、同 0o600）。GET 回 { snippets: [...] | null }；POST 收
     { snippets: [...] } 白名单化后整库落盘（客户端负责合并，服务端只做
     事实存储）。 */
  const SNIPPETS_FILE = join(homedir(), '.dsh', 'titlebar-tools-snippets.json')
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/snippets',
    handler: (req, res) => {
      const sendJson = (status, payload) => {
        res.statusCode = status
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(JSON.stringify(payload))
      }
      if (req.method === 'GET') {
        let snippets = null
        try { snippets = sanitizeSnippets(JSON.parse(readFileSync(SNIPPETS_FILE, 'utf8'))?.snippets) } catch { /* 无库 / 损坏 = null */ }
        sendJson(200, { snippets })
        return
      }
      if (req.method === 'POST') {
        let body = ''
        let oversized = false
        req.on('data', (chunk) => {
          body += chunk
          if (body.length > 1024 * 1024) { oversized = true; req.destroy() }
        })
        req.on('end', () => {
          if (oversized) { res.statusCode = 413; res.end(); return }
          let snippets
          try { snippets = sanitizeSnippets(JSON.parse(body)?.snippets) } catch { snippets = null }
          if (snippets === null) { sendJson(400, { error: 'bad payload' }); return }
          try {
            mkdirSync(dirname(SNIPPETS_FILE), { recursive: true })
            writeFileSync(SNIPPETS_FILE, JSON.stringify({ snippets }, null, 2), { encoding: 'utf8', mode: 0o600 })
            sendJson(200, { ok: true, count: snippets.length })
          } catch { sendJson(500, { error: 'write failed' }) }
        })
        return
      }
      res.statusCode = 405
      res.end()
    },
  }), 'titlebar-tools: GET|POST /titlebar-tools/snippets')

  /* 路由 6  GET/POST /titlebar-tools/prefs —— 功能开关跨端同步。
     功能开关是「服务级观点」（片段 / 通知…开不开），
     同一服务的两端（桌面 127.0.0.1 / 手机 10.x.x.x，origin 分区各有一份
     localStorage，端口漂移桌面自己都丢）口径应一致。与片段库同构：
     宿主只做白名单化事实存储（~/.dsh/titlebar-tools-prefs.json，0o600），
     合并语义（逐键 last-write-wins）归端侧。GET 回 { prefs | null }；
     POST 收 { prefs } 整包覆盖（客户端推送自己的全量意见）。 */
  const PREFS_FILE = join(homedir(), '.dsh', 'titlebar-tools-prefs.json')
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/prefs',
    handler: (req, res) => {
      const sendJson = (status, payload) => {
        res.statusCode = status
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(JSON.stringify(payload))
      }
      if (req.method === 'GET') {
        let prefs = null
        try { prefs = sanitizePrefs(JSON.parse(readFileSync(PREFS_FILE, 'utf8'))?.prefs) ?? null } catch { /* 无文件 = null */ }
        sendJson(200, { prefs })
        return
      }
      if (req.method === 'POST') {
        let body = ''
        let oversized = false
        req.on('data', (chunk) => {
          body += chunk
          if (body.length > 1024 * 1024) { oversized = true; req.destroy() }
        })
        req.on('end', () => {
          if (oversized) { res.statusCode = 413; res.end(); return }
          let prefs
          try { prefs = sanitizePrefs(JSON.parse(body)?.prefs) } catch { prefs = null }
          if (prefs === null) { sendJson(400, { error: 'bad payload' }); return }
          try {
            mkdirSync(dirname(PREFS_FILE), { recursive: true })
            writeFileSync(PREFS_FILE, JSON.stringify({ prefs }, null, 2), { encoding: 'utf8', mode: 0o600 })
            sendJson(200, { ok: true, count: Object.keys(prefs).length })
          } catch { sendJson(500, { error: 'write failed' }) }
        })
        return
      }
      res.statusCode = 405
      res.end()
    },
  }), 'titlebar-tools: GET|POST /titlebar-tools/prefs')

  /* 路由 7  GET/PUT /titlebar-tools/input-hist —— 输入历史跨端同步。
     输入历史挂在会话上、会话本就同源——桌面打过的命令手机 ↑ 也该翻得到。
     按会话懒拉：GET ?session=<sid> 回 { session, entries | null }（null =
     宿主没有该会话，端侧有则补推）；PUT 收 { session, entries } 只更新
     该会话（读改写整文件，~/.dsh/titlebar-tools-input-hist.json，0o600）；
     会话数超 200 时按各会话最新条目时间淘汰最老。草稿不走这里：
     「正在打字」是端态，两端并发写、LWW 会静默吃掉一边的字。 */
  const INPUT_HIST_FILE = join(homedir(), '.dsh', 'titlebar-tools-input-hist.json')
  const readHistMap = () => {
    try { return sanitizeInputHist(JSON.parse(readFileSync(INPUT_HIST_FILE, 'utf8'))?.hist) ?? {} } catch { return {} }
  }
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/input-hist',
    handler: (req, res) => {
      const sendJson = (status, payload) => {
        res.statusCode = status
        res.setHeader('content-type', 'application/json; charset=utf-8')
        res.setHeader('cache-control', 'no-store')
        res.end(JSON.stringify(payload))
      }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams
      if (req.method === 'GET') {
        const sid = query.get('session') ?? ''
        if (sid === '' || sid.length > 128) { sendJson(400, { error: 'bad session' }); return }
        const map = readHistMap()
        sendJson(200, { session: sid, entries: map[sid] ?? null })
        return
      }
      if (req.method === 'PUT') {
        let body = ''
        let oversized = false
        req.on('data', (chunk) => {
          body += chunk
          if (body.length > 1024 * 1024) { oversized = true; req.destroy() }
        })
        req.on('end', () => {
          if (oversized) { res.statusCode = 413; res.end(); return }
          let sid = ''
          let entries = null
          try {
            const parsed = JSON.parse(body)
            sid = typeof parsed?.session === 'string' ? parsed.session : ''
            entries = parsed?.entries
          } catch { /* 走 400 */ }
          if (sid === '' || sid.length > 128) { sendJson(400, { error: 'bad session' }); return }
          const sanitized = sanitizeInputHist({ [sid]: entries })[sid]
          if (sanitized === undefined) { sendJson(400, { error: 'bad payload' }); return }
          try {
            const map = readHistMap()
            map[sid] = sanitized
            const keys = Object.keys(map)
            if (keys.length > 200) {
              const ranked = keys.map(k => [k, map[k].reduce((m, e) => Math.max(m, e.ts), 0)])
                .sort((a, b) => b[1] - a[1])
              for (const [k] of ranked.slice(200)) delete map[k]
            }
            mkdirSync(dirname(INPUT_HIST_FILE), { recursive: true })
            writeFileSync(INPUT_HIST_FILE, JSON.stringify({ hist: map }, null, 2), { encoding: 'utf8', mode: 0o600 })
            sendJson(200, { ok: true, count: sanitized.length })
          } catch { sendJson(500, { error: 'write failed' }) }
        })
        return
      }
      res.statusCode = 405
      res.end()
    },
  }), 'titlebar-tools: GET|PUT /titlebar-tools/input-hist')

  /* 服务器切换（换心不换皮）：清单 / 预检 / 解析 / 导出路由。 */
  applyServerSwitcher(ctx)
}
