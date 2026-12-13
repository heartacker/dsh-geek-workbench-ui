/**
 * 服务器切换（「换心不换皮」）宿主半。
 *
 * 让桌面版窗口一键切换连接任意 DSH 实例：清单持久化于
 * ~/.dsh/server-switcher.json，UI 与导航逻辑全部在客户端半
 * （client.serverswitch.js，标题栏 ❤️ 按钮弹面板）；本文件只负责
 * 清单读写、token 解析与宿主侧连通性预检。
 *
 * 「换心」的实现是窗口整页导航：客户端拿到带 token 的目标 URL 后
 * location.assign 过去（http://<host>:<port>/?token=<token>），并在
 * hash 里附带 dsh-back=<回程认证URL>。已验证（2026-12 实测）：
 * DSH 认证的 303 重定向 Location 为 './'，查询参数会被丢弃，但浏览器
 * 规范保证 hash 片段在重定向后保留——所以回程信息只走 hash。
 * 目标实例同样装本插件时，客户端半读到 hash 显示「返回」胶囊。
 *
 * 路由（0.3 起 webServer 路由缺省 required 认证，未认证请求进不了处理器；
 * JSON 均 no-store）：
 *   GET  /titlebar-tools/server-switcher               清单（token 打码预览）+ 内置「本机」项
 *   PUT  /titlebar-tools/server-switcher               整表保存（token 省略 = 保留原值，null/'' = 清除）
 *   GET  /titlebar-tools/server-switcher/resolve?id=…  解析最终跳转 URL（带 token）
 *   GET  /titlebar-tools/server-switcher/preflight?id=…  宿主侧连通性预检（5s 超时）
 *   GET  /titlebar-tools/server-switcher/export        导出清单文件（附件下载）
 *
 * token 来源（tokenSource.type，仅三种）：
 *   host    本宿主自身进程 token——仅内置「本机」项（id 固定 local），
 *           经 authenticatedUrl(ctx, url) 解析（0.3：connection 上的
 *           authenticatedUrl 已移除，现场 emit webserver/entry-url 摘进程
 *           token），不落盘；
 *   logfile 读本机实例的 stdout 日志文件（如 dsh web 重定向的日志），
 *           按正则取最后一次匹配（日志追加写，最后一次 = 最新 token），
 *           实例重启换 token 后自动读到新值；
 *   manual  清单内直接保存（用户从对方「手机访问」分享 URL 里粘贴）。
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const STATE_FILE = join(homedir(), '.dsh', 'server-switcher.json')
export const PREFLIGHT_TIMEOUT_MS = 5000
/** 清单条目上限：防误导入超大文件。 */
const MAX_SERVERS = 100
/** PUT 请求体上限（字节）。 */
const MAX_BODY_BYTES = 256 * 1024

/* ───────────────────────── 纯函数（供测试直接导入） ───────────────────────── */

/** token 预览：前 6 位 + 长度（N2：任何回显不得输出完整 token）。 */
export function tokenPreview(token) {
  if (typeof token !== 'string' || token.length === 0) return undefined
  return token.slice(0, 6) + '…·' + String(token.length)
}

/** 展开 ~ 前缀（logfile 路径惯用写法）。 */
export function expandHome(path) {
  if (typeof path !== 'string' || path.length === 0) return undefined
  if (path === '~') return homedir()
  if (path.startsWith('~/') || path.startsWith('~\\')) return join(homedir(), path.slice(2))
  return path
}

/**
 * 从文本（stdout 日志 / 粘贴内容）提取 token，取最后一次匹配。
 * pattern 需恰含 1 个捕获组（无组则用整体匹配）；默认 token=… 形式。
 * @returns {string | undefined} 未匹配 / 正则无效 → undefined。
 */
export function extractToken(text, pattern) {
  if (typeof text !== 'string' || text.length === 0) return undefined
  const source = typeof pattern === 'string' && pattern.trim() !== ''
    ? pattern
    : 'token=([A-Za-z0-9_\\-]{20,})'
  let re
  try { re = new RegExp(source, 'g') } catch { return undefined }
  let last
  for (const match of text.matchAll(re)) {
    const value = match.length > 1 ? match[1] : match[0]
    if (typeof value === 'string' && value.length >= 8) last = value
  }
  return last
}

/**
 * 规范化服务器地址：接受 http(s)://host:port 或裸 host[:port]（补 http://）。
 * 剥掉 query/hash，拒绝带凭据（user:pass@）与非 http(s) 协议。
 * @returns {URL | undefined}
 */
export function normalizeBaseUrl(input) {
  if (typeof input !== 'string') return undefined
  const trimmed = input.trim()
  if (trimmed === '') return undefined
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed) ? trimmed : 'http://' + trimmed
  let url
  try { url = new URL(withScheme) } catch { return undefined }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined
  if (url.username !== '' || url.password !== '') return undefined
  if (url.hostname === '') return undefined
  url.search = ''
  url.hash = ''
  return url
}

/** 由地址生成默认标签：host:port（IPv6 自带方括号）。 */
function defaultLabelOf(url) {
  return url.host
}

/** 生成条目 id：ss-<slug>[-<序号>]，仅 [a-z0-9-]。 */
function slugId(url, used) {
  const slug = 'ss-' + url.host.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  let id = slug
  let n = 2
  while (used.has(id)) { id = slug + '-' + String(n); n += 1 }
  used.add(id)
  return id
}

/**
 * 规范化单条清单条目（PUT / 导入共用）。
 * token 保留语义：body 里省略 token 键 = 保留 existing 同 id 条目的 token；
 * 显式 null / 空串 = 清除；非空字符串 = 覆盖。
 * @param {object} raw 调入条目
 * @param {Map<string, object>} existingById 保存前的现存条目（id → 条目）
 * @param {Set<string>} used 已占用的 id（去重）
 * @returns {object | undefined} 非法条目 → undefined（调用方计数并提示）
 */
export function normalizeServerEntry(raw, existingById, used) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const url = normalizeBaseUrl(raw.url)
  if (url === undefined) return undefined
  const source = raw.tokenSource ?? {}
  if (source === null || typeof source !== 'object' || Array.isArray(source)) return undefined
  /* FR1：仅「地址(+端口)」即可建条目——tokenSource 缺省按 manual。 */
  const type = source.type ?? 'manual'
  if (type !== 'manual' && type !== 'logfile' && type !== 'host') return undefined

  /* id：有则沿用（须未被占用），无则新生成。 */
  let id
  if (typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(raw.id) && !used.has(raw.id)) {
    id = raw.id
    used.add(id)
  } else {
    id = slugId(url, used)
  }

  const label = typeof raw.label === 'string' && raw.label.trim() !== ''
    ? raw.label.trim().slice(0, 60)
    : defaultLabelOf(url)

  const entry = { id, label, url: url.origin, tokenSource: { type } }

  /* 稳定收藏 key（v1.19.0 引入）：manual 条目可带 kind:'entry'——key 是对方
     持久化的钥匙，预检 / 跳转都得先打对方 mobile-entry 跳板换「当时」的
     进程 token，绝不能当进程 token 直接拼 ?token=。仅认 'entry' 一个值，
     其余一律剥掉（落盘字段白名单；logfile / host 型不接受 kind）。 */
  if (type === 'manual' && source.kind === 'entry') entry.tokenSource.kind = 'entry'

  if (type === 'logfile') {
    const path = typeof source.path === 'string' ? source.path.trim() : ''
    if (path === '') return undefined /* logfile 必须有路径 */
    entry.tokenSource.path = path.slice(0, 400)
    if (typeof source.pattern === 'string' && source.pattern.trim() !== '') {
      try { new RegExp(source.pattern) } catch { return undefined /* 无效正则 */ }
      entry.tokenSource.pattern = source.pattern.slice(0, 200)
    }
    return entry
  }
  if (type === 'host') {
    /* host 型仅存在于内置「本机」项（由 listServerView 每次合成，不落盘）；
       用户条目 / 导入数据一律拒绝，避免伪造「本机」项误导。 */
    return undefined
  }

  /* manual：token 保留 / 清除 / 覆盖。 */
  const prev = existingById?.get(id)
  if (Object.prototype.hasOwnProperty.call(raw, 'token')) {
    const token = typeof raw.token === 'string' ? raw.token.trim() : ''
    if (token !== '') entry.token = token.slice(0, 200)
  } else if (typeof prev?.token === 'string' && prev.token !== '') {
    entry.token = prev.token
  }
  if (typeof raw.note === 'string' && raw.note.trim() !== '') entry.note = raw.note.trim().slice(0, 200)
  return entry
}

/** 读清单文件；缺失 / 损坏 → 空清单（首次保存前不覆写磁盘）。 */
export function readServerState(file = STATE_FILE) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'))
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { version: 1, servers: Array.isArray(parsed.servers) ? parsed.servers : [] }
    }
  } catch { /* 缺失或损坏 → 空清单 */ }
  return { version: 1, servers: [] }
}

/** 原子写清单（先建目录；写队列串行化并发 PUT）。 */
const writeQueue = { chain: Promise.resolve() }
export function writeServerState(state, file = STATE_FILE) {
  const task = () => {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(state, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
  }
  const run = writeQueue.chain.then(task, task)
  /* 队列自身吞错：失败抛给当次调用方，不阻断后续写入。 */
  writeQueue.chain = run.catch(() => {})
  return run
}

/**
 * 解析条目的 token（不含内置项——那要走 authenticatedUrl）。
 * @returns {{ token: string } | { error: string, reason: string }}
 */
export function resolveStoredToken(entry) {
  if (entry.tokenSource.type === 'manual') {
    if (typeof entry.token !== 'string' || entry.token === '') {
      return { reason: 'no-token', error: '尚未保存 key——请从对方「手机访问」分享 URL 复制粘贴' }
    }
    return { token: entry.token }
  }
  if (entry.tokenSource.type === 'logfile') {
    const path = expandHome(entry.tokenSource.path)
    if (path === undefined) return { reason: 'no-token', error: 'logfile 条目缺少日志路径' }
    let text
    try { text = readFileSync(path, 'utf8') } catch {
      return { reason: 'logfile', error: '读不到日志 ' + entry.tokenSource.path + '（文件不存在或无权限；实例未用重定向启动？）' }
    }
    const token = extractToken(text, entry.tokenSource.pattern)
    if (token === undefined) {
      return { reason: 'logfile', error: '日志里没匹配到 token（实例重启后日志被清空？检查正则 ' + (entry.tokenSource.pattern ?? '默认') + '）' }
    }
    return { token }
  }
  return { reason: 'no-token', error: '该条目不支持此 token 来源' }
}

/**
 * 宿主侧连通性预检：GET 目标 URL（带 token），5s 超时。
 * 分类（与客户端半文案一一对应）：
 *   ok          200 / 3xx（303 = 认证通过跳 /）
 *   auth        401 / 403（key 失效，或目标端 Host 栅栏/trustedHosts 拒绝）
 *   http        其他非 2xx/3xx 状态
 *   unreachable 连接被拒 / 网络不可达 / DNS 失败 / 超时（VPN 断、实例未启动）
 *   bad-url     URL 非法
 * @returns {Promise<{ ok: boolean, reason?: string, status?: number, ms?: number, detail?: string }>}
 */
export function preflightUrl(urlText, timeoutMs = PREFLIGHT_TIMEOUT_MS) {
  return new Promise(resolve => {
    let url
    try { url = new URL(urlText) } catch { resolve({ ok: false, reason: 'bad-url' }); return }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      resolve({ ok: false, reason: 'bad-url' }); return
    }
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest
    const started = Date.now()
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      try { req.destroy() } catch { /* 已结束 */ }
      resolve({ ms: Date.now() - started, ...result })
    }
    const req = send(url, { method: 'GET', agent: false }, res => {
      res.resume()
      const status = res.statusCode ?? 0
      if (status === 200 || (status >= 300 && status < 400)) finish({ ok: true, status })
      else if (status === 401 || status === 403) finish({ ok: false, reason: 'auth', status })
      else finish({ ok: false, reason: 'http', status })
    })
    req.setTimeout(timeoutMs, () => finish({ ok: false, reason: 'timeout' }))
    req.on('error', error => {
      const code = typeof error?.code === 'string' ? error.code : String(error?.message ?? error)
      const unreachable = [
        'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'ETIMEDOUT', 'EAI_AGAIN',
        'ENOTFOUND', 'ECONNRESET', 'ECONNABORTED', 'EPIPE',
      ].includes(code)
      finish({ ok: false, reason: unreachable ? 'unreachable' : 'error', detail: code })
    })
    req.end()
  })
}

/** 预检结果的中文提示（客户端半直接展示）。 */
export function preflightHint(result) {
  if (result.ok) return undefined
  switch (result.reason) {
    case 'no-token': return '先补 key：从对方实例的「手机访问」面板复制分享 URL 粘贴进来'
    case 'auth': return 'key 失效或被目标端拒绝——更新 key 重试；若对方用域名/IP 访问，需把本地址加入其 trustedHosts'
    case 'unreachable': return '网络不通——检查实例是否在跑、VPN / 防火墙（秒回 = 实例没监听；一直转 = 隧道断）'
    case 'timeout': return '预检超时（>5s）——目标无响应，检查 VPN 隧道与实例状态'
    case 'logfile': return 'logfile 取 key 失败——确认实例 stdout 重定向文件还在'
    case 'http': return '目标返回异常状态 ' + String(result.status ?? '?')
    case 'bad-url': return '地址不合法——检查 scheme 与 host:port'
    default: return '预检失败' + (result.detail !== undefined ? '（' + result.detail + '）' : '')
  }
}

/** 预检目标 URL：普通 key → /?token=…；稳定收藏 key（kind 'entry'）→ 对方
 *  免认证跳板 /titlebar-tools/mobile-entry?key=…（302 = 钥匙有效，403 = 被
 *  拒 / 已重置）。稳定钥匙绝不能当进程 token 打 /?token=——必得 401，正
 *  是 v1.19.0 起「导入稳定链接 → 面板预检立马 key 失效」的根因。
 */
export function preflightTargetUrl(entryUrlText, token, isEntry) {
  const url = new URL(entryUrlText)
  if (isEntry) {
    url.pathname = url.pathname.replace(/\/+$/, '') + '/titlebar-tools/mobile-entry'
    url.search = 'key=' + encodeURIComponent(token)
  } else {
    url.search = 'token=' + encodeURIComponent(token)
  }
  return url.href
}

/**
 * 跳板换 token（稳定收藏切走的取址步骤）：GET 一跳，**只认 3xx 的
 * Location 头**，相对路径（/?token=…）按跳板地址解析成绝对地址返回。
 *
 * 绝不能 fetch redirect:'follow' 跟到底——对方认证在 /?token=… 上还会
 * 自己再 303 一跳（Location './'，查询参数被丢弃），跟到底 response.url
 * 就丢了 token，会被误判成「钥匙被拒」：这正是 v1.28.1 前「预检 ✓ 一点
 * 切换就报稳定钥匙被拒」的根因（预检不跟重定向所以恒 ✓，切换跟了所以
 * 恒 ✗）。
 * @returns {Promise<{ url: string } | { error: string }>}
 */
export function exchangeEntryToken(urlText, timeoutMs = PREFLIGHT_TIMEOUT_MS) {
  return new Promise(resolve => {
    let url
    try { url = new URL(urlText) } catch { resolve({ error: '跳板地址不合法' }); return }
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      try { req.destroy() } catch { /* 已结束 */ }
      resolve(result)
    }
    const req = send(url, { method: 'GET', agent: false }, res => {
      res.resume()
      const status = res.statusCode ?? 0
      const location = res.headers.location
      if (status >= 300 && status < 400 && typeof location === 'string' && location !== '') {
        try { finish({ url: new URL(location, url).href }) } catch { finish({ error: '跳板返回了无法解析的跳转地址' }) }
        return
      }
      if (status === 401 || status === 403) finish({ error: '稳定钥匙被对方拒绝（可能已重置）——请重新复制稳定收藏链接' })
      else if (status === 429) finish({ error: '对方跳板限流锁定中——稍等几分钟再点（连续错钥匙触发防暴力探测）' })
      else finish({ error: '跳板返回异常状态 ' + String(status) })
    })
    req.setTimeout(timeoutMs, () => finish({ error: '跳板超时（>5s）——检查对方实例状态' }))
    req.on('error', error => {
      const code = typeof error?.code === 'string' ? error.code : String(error?.message ?? error)
      finish({ error: '跳板不可达：' + code })
    })
    req.end()
  })
}

/* ───────────────────────── 路由装配 ───────────────────────── */

/** 读 JSON 请求体（带上限），失败抛错由调用方兜成 400。 */
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', chunk => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) { reject(new Error('body too large')); req.destroy(); return }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))) } catch { reject(new Error('invalid json')) }
    })
    req.on('error', reject)
  })
}

/** 内置「本机」项：本宿主自身的宣传地址（桌面版 = 回环 3080；web 实例 = 对外地址）。 */
function localEntryOf(ctx) {
  let base
  try { base = ctx.webApp.getAdvertisedUrl() } catch { base = undefined }
  const url = normalizeBaseUrl(base ?? 'http://127.0.0.1:' + String(ctx.webServer.port))
  return {
    id: 'local',
    label: '本机（当前实例）',
    url: url?.origin ?? 'http://127.0.0.1:' + String(ctx.webServer.port),
    tokenSource: { type: 'host' },
    builtin: true,
  }
}

/** GET 清单视图：内置项 + 用户条目（token 只给打码预览）。 */
function listServerView(ctx, file = STATE_FILE) {
  const state = readServerState(file)
  const servers = state.servers
    /* 跳过与内置项撞 id 的存储条目（手改文件才会出现）：内置项永远合成。 */
    .filter(entry => entry?.id !== 'local')
    .map(entry => {
      const view = {
        id: entry.id, label: entry.label, url: entry.url,
        tokenSource: entry.tokenSource, builtin: entry.builtin === true,
      }
      if (entry.tokenSource?.type === 'manual') {
        view.hasToken = typeof entry.token === 'string' && entry.token !== ''
        if (view.hasToken) view.tokenPreview = tokenPreview(entry.token)
      }
      if (typeof entry.note === 'string') view.note = entry.note
      return view
    })
    .filter(view => view !== undefined)
  return { version: 1, local: localEntryOf(ctx), servers }
}

/** 解析最终跳转 URL（带 token）。内置项走 authenticatedUrl。 */
async function resolveTargetUrl(ctx, id, file = STATE_FILE) {
  if (id === 'local') {
    const local = localEntryOf(ctx)
    /* authenticatedUrl 返回 base + /?token=…（进程 token，不落盘）。 */
    return { url: authenticatedUrl(ctx, local.url), label: local.label }
  }
  const entry = readServerState(file).servers.find(s => s.id === id)
  if (entry === undefined) return { error: '未知服务器 ' + id, status: 404 }
  const resolved = resolveStoredToken(entry)
  if (resolved.error !== undefined) return { error: resolved.error, reason: resolved.reason, status: 409 }
  /* 手改 state 文件可能写入非法 URL：此处兜底，不让 async 路由裸抛。 */
  let url
  try { url = new URL(entry.url) } catch { return { error: '服务器地址无效（' + entry.label + '）', reason: 'bad-url', status: 409 } }
  if (entry.tokenSource?.kind === 'entry') {
    /* 稳定收藏钥匙：先打对方跳板换「当时」的进程 token（302 的 Location
       是相对路径，按跳板地址解析出带 token 的目标地址），对方重启也不
       失效；只走一跳——跟到底会撞上对方认证自己的 303（查询参数丢弃，
       token 丢失，误判「钥匙被拒」）。 */
    url.pathname = url.pathname.replace(/\/+$/, '') + '/titlebar-tools/mobile-entry'
    url.search = 'key=' + encodeURIComponent(resolved.token)
    const exchange = await exchangeEntryToken(url.href)
    if (exchange.error !== undefined) return { error: exchange.error, reason: 'entry', status: 409 }
    return { url: exchange.url, label: entry.label }
  }
  url.search = 'token=' + encodeURIComponent(resolved.token)
  return { url: url.href, label: entry.label }
}

/* ── 0.3 进程 token 取址：与 index.js 同款助手在本文件自带一份（互相
   import 会成环，本文件惯例也是各作用域自带辅助）。0.3 的 connection
   服务不再暴露 authenticatedUrl——token 签发内化进
   dsh-host-authentication-token；官方 remote-connection 的做法是现场
   emit webserver/entry-url 收集带 token 入口，摘出再挂到目标地址。 ── */
const authenticatedUrl = (ctx, baseUrl) => {
  const entries = []
  try { ctx.emit(ctx.webServer, 'webserver/entry-url', ctx.webApp.getAdvertisedUrl(), entries) } catch { return baseUrl }
  let token = null
  for (const entry of entries) {
    try {
      const candidate = new URL(entry.url).searchParams.get('token')
      if (candidate !== null && candidate !== '') { token = candidate; break }
    } catch { /* 形状不符的条目跳过 */ }
  }
  if (token === null) return baseUrl
  try {
    const target = new URL(baseUrl)
    target.searchParams.set('token', token)
    return target.href
  } catch { return baseUrl }
}

export function apply(ctx) {
  const sendJson = (res, status, payload) => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json; charset=utf-8')
    res.setHeader('cache-control', 'no-store')
    res.end(JSON.stringify(payload))
  }

  /* 路由 1  GET/PUT /titlebar-tools/server-switcher —— 清单读写。 */
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/server-switcher',
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'PUT') { res.statusCode = 405; res.end(); return }
      if (req.method === 'GET') {
        sendJson(res, 200, listServerView(ctx))
        return
      }
      let body
      try { body = await readJsonBody(req) } catch { sendJson(res, 400, { error: '请求体不是合法 JSON（或超过 256KB）' }); return }
      const incoming = body !== null && typeof body === 'object' && Array.isArray(body.servers)
        ? body.servers.slice(0, MAX_SERVERS)
        : []
      const prev = readServerState()
      const existingById = new Map(prev.servers.map(s => [s.id, s]))
      const used = new Set()
      const servers = []
      let dropped = 0
      for (const raw of incoming) {
        const entry = normalizeServerEntry(raw, existingById, used)
        if (entry === undefined) { dropped += 1; continue }
        servers.push(entry)
      }
      try {
        await writeServerState({ version: 1, servers })
        sendJson(res, 200, { saved: servers.length, dropped })
      } catch (error) {
        sendJson(res, 500, { error: '写清单失败：' + String(error?.message ?? error) })
      }
    },
  }), 'server-switcher: GET/PUT /titlebar-tools/server-switcher')

  /* 路由 2  GET /titlebar-tools/server-switcher/resolve?id=… —— 最终跳转 URL。 */
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/server-switcher/resolve',
    handler: async (req, res) => {
      if (req.method !== 'GET') { res.statusCode = 405; res.end(); return }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams
      const id = query.get('id') ?? ''
      if (id === '') { sendJson(res, 400, { error: '缺少 id 参数' }); return }
      const result = await resolveTargetUrl(ctx, id)
      if (result.error !== undefined) {
        sendJson(res, result.status ?? 409, { error: result.error, reason: result.reason })
        return
      }
      sendJson(res, 200, { url: result.url, label: result.label })
    },
  }), 'server-switcher: GET /titlebar-tools/server-switcher/resolve')

  /* 路由 3  GET /titlebar-tools/server-switcher/preflight?id=… —— 宿主侧预检。 */
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/server-switcher/preflight',
    handler: async (req, res) => {
      if (req.method !== 'GET') { res.statusCode = 405; res.end(); return }
      const query = new URL(req.url ?? '/', 'http://localhost').searchParams
      const id = query.get('id') ?? ''
      if (id === '') { sendJson(res, 400, { error: '缺少 id 参数' }); return }
      if (id === 'local') {
        /* 本宿主自身：进程必然在跑，直接回 ok（省一次自环请求）。 */
        sendJson(res, 200, { ok: true, status: 200, ms: 0, hint: undefined })
        return
      }
      const entry = readServerState().servers.find(s => s.id === id)
      if (entry === undefined) { sendJson(res, 404, { error: '未知服务器 ' + id }); return }
      const resolved = resolveStoredToken(entry)
      if (resolved.error !== undefined) {
        const result = { ok: false, reason: resolved.reason, error: resolved.error }
        sendJson(res, 200, { ...result, hint: preflightHint(result) })
        return
      }
      /* 手改 state 文件可能写入非法 URL：兜底成预检失败而非裸抛。 */
      let url
      try { url = new URL(entry.url) } catch {
        const result = { ok: false, reason: 'bad-url', error: '服务器地址无效' }
        sendJson(res, 200, { ...result, hint: preflightHint(result) })
        return
      }
      /* 稳定收藏 key 走对方免认证跳板（302 即有效；403 = 钥匙被拒 / 已重
         置），普通 key 才当进程 token 打 /?token=。 */
      const isEntry = entry.tokenSource?.kind === 'entry'
      const result = await preflightUrl(preflightTargetUrl(url.href, resolved.token, isEntry))
      const hint = isEntry && result.reason === 'auth'
        ? '稳定钥匙被对方拒绝（可能已重置）——请重新复制稳定收藏链接'
        : preflightHint(result)
      sendJson(res, 200, { ...result, hint })
    },
  }), 'server-switcher: GET /titlebar-tools/server-switcher/preflight')

  /* 路由 4  GET /titlebar-tools/server-switcher/export —— 清单文件导出（FR8）。 */
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: '/titlebar-tools/server-switcher/export',
    handler: (req, res) => {
      if (req.method !== 'GET') { res.statusCode = 405; res.end(); return }
      res.statusCode = 200
      res.setHeader('content-type', 'application/json; charset=utf-8')
      res.setHeader('cache-control', 'no-store')
      res.setHeader('content-disposition', 'attachment; filename="server-switcher.json"')
      res.end(JSON.stringify(readServerState(), null, 2) + '\n')
    },
  }), 'server-switcher: GET /titlebar-tools/server-switcher/export')
}
