;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.serverswitch.js',
  factory() {
    /* ============ 服务器切换（「换心不换皮」）客户端半 ============
       - 标题栏 ❤️ 按钮 → 面板：内置「本机」项 + 用户清单（读写宿主半
         /titlebar-tools/server-switcher* 路由），逐行预检徽标，点击即切换；
       - 桌面壳（Electron）：整页导航被主进程 will-navigate 守卫拦截并外抛
         系统浏览器——改走官方「侧栏浏览器」同款 webview 租约同窗内嵌
         （dshDesktop.browser.acquire → <webview> → loadURL），
         「返回本机」= 关层，外层本机页面全程存活（见「桌面壳内嵌」节），
         回程胶囊可按住拖拽换位、位置记忆（见 makePillDraggable 节）；
       - 浏览器 / PWA：功能不提供（桌面壳专属）——整页导航在浏览器里只是
         普通跳页，撑不起「同一窗口换心」的承诺；navigateTo 的
         location.assign 分支仅作无桥环境兜底保留；hash 回程（dsh-back）
         捕获逻辑保留兼容旧会话，正常不再触发；
       - 目标实例同样装本插件时，启动期从 hash 捕获回程信息 → sessionStorage
         → 顶部「返回」胶囊（❤ 已连接 xxx · 点击返回）。回程 URL 带本机
         token（SameSite=Strict 的 cookie 跨站导航不带，纯 cookie 回不去），
         只经 URL 片段与 sessionStorage 传递，不进任何服务端日志；
       - key 补录（FR7/AC4/AC8）：预检 auth 失败 → 行内输入框，支持粘贴
         完整分享 URL 自动提取 token，保存后自动重试切换；
       - 日志型条目（logfile）每次预检由宿主半重读日志，实例重启换 token
         后自动拿到新值（AC5），无需手工更新。 */
    const BACK_KEY = 'dsh-ss-back'
    const HEART_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 13.7C8 13.7 2.3 10.3 2.3 6.5C2.3 4.5 3.8 3.1 5.5 3.1C6.5 3.1 7.5 3.7 8 4.6C8.5 3.7 9.5 3.1 10.5 3.1C12.2 3.1 13.7 4.5 13.7 6.5C13.7 10.3 8 13.7 8 13.7Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>'
    const SWAP_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M12.8 5.4H4.4l2.2-2.2M3.2 10.6h8.4l-2.2 2.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'

    let Ctx = null
    let Settings = null
    let Prefs = null
    let buttonEl = null
    let panel = null
    let listEl = null
    let formEl = null
    let fileEl = null
    let listSeq = 0
    let currentList = null
    let cachedReturn = undefined
    let pillEl = null
    let panelOpen = false
    let embedded = false /* 嵌入连接中心：面板挂进宿主容器，开合交给宿主管 */
    let mountEl = null
    let onShow = null
    let onHide = null
    let onDocPointerDown = null
    let onDocKeyDown = null
    let editingId = null
    let formKeyKind = 'token' /* 表单当前 key 类型：粘贴稳定收藏链接置 entry，collectFormEntry 消费后复位 */
    let remoteHost = null /* 桌面壳内嵌层宿主（单实例叠放多 webview，见「桌面壳内嵌」节） */
    const remoteSessions = new Map() /* origin -> { origin, url, label, bridge, lease, pane, web, busy, err, unsubscribe, lastPingMs } */
    let activeOrigin = null /* 当前前景会话的 origin（null = 已缩小到后台或在本机） */
    let lastActiveOrigin = null /* 最近一次前景会话 origin，供最小化恢复用 */
    const pendingOrigins = new Set() /* 防并发重复 acquire 同一 origin */
    let remoteDeckSeq = 0 /* 全清代次：acquire 异步期间若 closeAllRemotes 则让位 */
    let backdropEl = null /* 面板模态背板：内嵌层之上、面板之下 */

    const isRemoteVisible = () => remoteHost !== null && activeOrigin !== null && remoteHost.visible === true

    /* ---- i18n：沿用 settings 模块的尽力判定 ---- */
    const lang = () => {
      try {
        if (typeof Settings?.lang === 'function') return Settings.lang()
      } catch { /* 忽略 */ }
      const tag = typeof navigator === 'object' && navigator !== null ? navigator.language : ''
      return typeof tag === 'string' && tag !== '' && !tag.toLowerCase().startsWith('zh') ? 'en' : 'zh'
    }
    const L = (zh, en) => (lang() === 'en' ? en : zh)

    /* ---- 小工具 ---- */
    const parseHttpUrl = (text) => {
      try {
        const url = new URL(String(text))
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
        if (url.username !== '' || url.password !== '') return null
        return url
      } catch { return null }
    }
    const appendHashParam = (urlText, key, value) => {
      try {
        const url = new URL(String(urlText))
        const raw = url.hash.startsWith('#') ? url.hash.slice(1) : ''
        const params = new URLSearchParams(raw)
        params.set(key, value)
        url.hash = params.toString()
        return url.href
      } catch { return urlText }
    }
    const parseAlertProbe = (raw) => {
      const zero = { pending: 0, unread: 0, running: 0 }
      const clamp = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0)
      if (typeof raw === 'string') {
        const parts = raw.split(',')
        if (parts.length !== 3) return zero
        const p = Number(parts[0])
        const u = Number(parts[1])
        const r = Number(parts[2])
        if (!Number.isFinite(p) || !Number.isFinite(u) || !Number.isFinite(r)) return zero
        return { pending: clamp(p), unread: clamp(u), running: clamp(r) }
      }
      if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
        const m = raw.m
        const n = raw.n === '9+' ? 10 : Number(raw.n)
        const r = Number(raw.r)
        const count = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
        return {
          pending: m === 'pending' ? count : 0,
          unread: m === 'unread' ? count : 0,
          running: clamp(r),
        }
      }
      return zero
    }
    const toast = (msg) => {
      const el = document.createElement('div')
      el.className = 'dsh-ctb-toast'
      el.textContent = msg
      document.body.appendChild(el)
      setTimeout(() => { el.remove() }, 2600)
    }
    const fetchJson = async (url, init) => {
      const response = await fetch(url, { cache: 'no-store', ...init })
      let data = null
      try { data = await response.json() } catch { /* 非 JSON 错误体 */ }
      if (!response.ok || data?.error !== undefined) {
        throw new Error(data?.error ?? 'HTTP ' + String(response.status))
      }
      return data
    }
    /** 从粘贴内容提取 token：完整分享 URL（…/?token=x）或裸 token。 */
    const extractTokenFromPaste = (text) => {
      const value = typeof text === 'string' ? text.trim() : ''
      if (value === '') return null
      const asUrl = parseHttpUrl(value)
      if (asUrl !== null) {
        const token = asUrl.searchParams.get('token')
        if (typeof token === 'string' && token !== '') return token
        return null
      }
      return /^[A-Za-z0-9_\-]{20,64}$/.test(value) ? value : null
    }

    /** 粘贴内容 → { key, kind }：kind 'token'（?token= URL / 裸键）或
        'entry'（稳定收藏链接 …/mobile-entry?key=…——key 是对方持久化的
        钥匙，连接时宿主半先打跳板换「当时」的 token，对方重启不失效）。 */
    const extractKeyInfoFromPaste = (text) => {
      const value = typeof text === 'string' ? text.trim() : ''
      if (value === '') return null
      const asUrl = parseHttpUrl(value)
      if (asUrl !== null) {
        const token = asUrl.searchParams.get('token')
        if (typeof token === 'string' && token !== '') return { key: token, kind: 'token' }
        if (asUrl.pathname.includes('/titlebar-tools/mobile-entry')) {
          const key = asUrl.searchParams.get('key')
          if (typeof key === 'string' && key !== '') return { key, kind: 'entry' }
        }
        return null
      }
      return /^[A-Za-z0-9_\-]{20,64}$/.test(value) ? { key: value, kind: 'token' } : null
    }

    /** 智能识别区：从一大段文字里拆出 { addr, token }——优先完整 URL，
        其次裸 IPv4/主机名:端口（含全角冒号）；token 从 URL 查询、正文
        token=… 或裸 43 字符键提取。识别不出返回 null（调用方不拦截）。 */
    const extractServerFromText = (text) => {
      const value = typeof text === 'string' ? text.trim() : ''
      if (value === '') return null
      let addr = null
      let token = null
      let kind = 'token'
      let residue = value
      const urlMatch = value.match(/https?:\/\/[^\s<>"'`)\]]+/i)
      if (urlMatch !== null) {
        /* 去掉粘进来的尾随标点（中英文句读都不属于 URL）。 */
        const candidate = urlMatch[0].replace(/[.,;!?，。；！？）】」』]+$/, '')
        const parsed = parseHttpUrl(candidate)
        if (parsed !== null) {
          /* 稳定收藏链接：路径是跳板，地址只取 host，key 记 entry 类型。 */
          const isEntry = parsed.pathname.includes('/titlebar-tools/mobile-entry')
          addr = isEntry ? parsed.host : parsed.host + parsed.pathname.replace(/\/+$/, '')
          const t = parsed.searchParams.get(isEntry ? 'key' : 'token')
          if (typeof t === 'string' && t !== '') { token = t; if (isEntry) kind = 'entry' }
          residue = value.replace(candidate, ' ')
        }
      }
      if (addr === null) {
        const hostPort = residue.match(/\b((?:\d{1,3}\.){3}\d{1,3}|[a-zA-Z][a-zA-Z0-9.-]{2,})\s*[:：]\s*(\d{2,5})/)
        if (hostPort !== null) addr = hostPort[1] + ':' + hostPort[2]
      }
      if (token === null) {
        const kv = residue.match(/token\s*[=:：]\s*([A-Za-z0-9_-]{20,64})/i)
        if (kv !== null) token = kv[1]
        else {
          const bare = residue.match(/(?:^|[^A-Za-z0-9_-])([A-Za-z0-9_-]{40,64})(?:$|[^A-Za-z0-9_-])/)
          if (bare !== null) token = bare[1]
        }
      }
      if (addr === null && token === null) return null
      return { addr, token, kind }
    }

    /* ============ 回程胶囊（在目标实例上运行） ============ */

    const backTarget = () => {
      try {
        const raw = sessionStorage.getItem(BACK_KEY)
        if (raw === null) return null
        const parsed = JSON.parse(raw)
        const url = parseHttpUrl(parsed?.url ?? '')
        if (url === null) { sessionStorage.removeItem(BACK_KEY); return null }
        return { url: url.href, label: typeof parsed.label === 'string' && parsed.label !== '' ? parsed.label : url.host }
      } catch { return null }
    }

    /** 启动期捕获 hash 里的回程信息（303 会丢查询参数，hash 会保留）。 */
    const captureBackParam = () => {
      try {
        let url = null
        let label = null
        if (location.hash.length > 1) {
          const params = new URLSearchParams(location.hash.slice(1))
          url = params.get('dsh-back')
          label = params.get('dsh-back-label')
        }
        if (url === null && location.search.length > 1) {
          const params = new URLSearchParams(location.search)
          url = params.get('dsh-back')
          label = params.get('dsh-back-label')
        }
        if (typeof url === 'string' && url !== '') {
          const parsed = parseHttpUrl(url)
          if (parsed !== null) {
            sessionStorage.setItem(BACK_KEY, JSON.stringify({
              url: parsed.href,
              label: typeof label === 'string' && label !== '' ? label : parsed.host,
            }))
          }
          /* 清掉 hash：避免刷新 / 分享时重复携带；search 由 303 丢弃，到不了这里。 */
          if (location.hash.length > 1) history.replaceState(null, '', location.pathname + location.search)
        }
      } catch { /* 无 sessionStorage / history 权限 → 忽略 */ }
    }

    const unmountPill = () => {
      try { pillEl?.remove() } catch { /* 忽略 */ }
      pillEl = null
      if (buttonEl !== null) delete buttonEl.dataset.remote
    }

    const mountPill = () => {
      const back = backTarget()
      if (back === null) { unmountPill(); return }
      /* 回程目标就是当前站（已回来）→ 不再显示。 */
      if (parseHttpUrl(back.url)?.origin === location.origin) { unmountPill(); return }
      if (pillEl !== null) return
      const el = document.createElement('div')
      el.className = 'dsh-ss-pill'
      el.setAttribute('role', 'status')
      const go = document.createElement('button')
      go.type = 'button'
      go.className = 'go'
      go.textContent = L('❤ 已连接 ' + location.host + ' · 返回 ' + back.label,
        '❤ On ' + location.host + ' · back to ' + back.label)
      go.title = L('回到发起切换的实例（带回程 key，免重新认证）', 'Return to the instance that initiated the switch')
      go.addEventListener('click', () => { location.assign(back.url) })
      const closeBtn = document.createElement('button')
      closeBtn.type = 'button'
      closeBtn.className = 'x'
      closeBtn.textContent = '✕'
      closeBtn.title = L('关闭提示（不再显示返回入口）', 'Dismiss the return pill')
      closeBtn.addEventListener('click', () => {
        try { sessionStorage.removeItem(BACK_KEY) } catch { /* 忽略 */ }
        unmountPill()
      })
      el.append(go, closeBtn)
      document.body.appendChild(el)
      pillEl = el
      if (buttonEl !== null) buttonEl.dataset.remote = '1'
    }

    /* ============ 面板 ============ */

    const setBadge = (itemEl, state, text) => {
      const badge = itemEl?.querySelector('.badge')
      if (badge === null || badge === undefined) return
      badge.dataset.state = state
      badge.textContent = text
      badge.title = text
    }
    const stateText = (result) => {
      if (result.ok) return '✓ ' + String(result.ms ?? '?') + 'ms'
      switch (result.reason) {
        case 'auth': return L('✗ key 失效', '✗ bad key')
        case 'no-token': return L('✗ 缺 key', '✗ no key')
        case 'unreachable': return L('✗ 网络不通', '✗ unreachable')
        case 'timeout': return L('✗ 超时', '✗ timeout')
        case 'logfile': return L('✗ 日志取 key 失败', '✗ log read failed')
        case 'http': return '✗ HTTP ' + String(result.status ?? '?')
        default: return L('✗ 失败', '✗ failed')
      }
    }
    const stateOf = (result) => (result.ok ? 'ok' : result.reason ?? 'error')

    /** 面板打开时的并行预检（只刷徽标，不切换）。 */
    const preflightBadge = async (server, itemEl) => {
      if (server.builtin === true) {
        const target = parseHttpUrl(server.url)
        /* 桌面壳页面源是 dsh-app://app，与 http 回环源永不相等（原比较
           失真）；内置行在这里语义是「回家」：内嵌中点击 = 关层返回。 */
        if (desktopBridge() !== null) {
          setBadge(itemEl, 'here', isRemoteVisible() ? L('返回本机', 'return home') : L('当前', 'current'))
          return
        }
        if (target !== null && target.origin === location.origin) {
          setBadge(itemEl, 'here', L('当前', 'current'))
          return
        }
      }
      if (desktopBridge() !== null) {
        const origin = parseHttpUrl(server.url)?.origin
        if (origin !== undefined && remoteSessions.has(origin)) {
          setBadge(itemEl, 'ok', L('● 已连接', '● connected'))
          return
        }
      }
      setBadge(itemEl, 'wait', '…')
      try {
        const seq = listSeq
        const result = await fetchJson('/titlebar-tools/server-switcher/preflight?id=' + encodeURIComponent(server.id))
        if (seq !== listSeq || !panelOpen) return
        setBadge(itemEl, stateOf(result), stateText(result))
      } catch (error) {
        if (!panelOpen) return
        setBadge(itemEl, 'error', '✗ ' + String(error?.message ?? error).slice(0, 40))
      }
    }

    /** 当前实例的认证 URL（回程用；token 取自宿主半 web-url 路由）。 */
    const currentReturnUrl = async () => {
      if (cachedReturn !== undefined) return cachedReturn
      try {
        const data = await fetchJson('/titlebar-tools/web-url')
        const parsed = parseHttpUrl(data.url)
        const token = parsed?.searchParams.get('token')
        if (typeof token === 'string' && token !== '') {
          /* 回程地址用 location.origin：面板从哪个地址打开，就能从哪个地址回去
             （桌面窗口 = 回环；手机/转发器地址 = 原样回）。 */
          cachedReturn = { url: location.origin + '/?token=' + encodeURIComponent(token), label: location.host }
          return cachedReturn
        }
      } catch { /* 拿不到就裸跳（无返回胶囊） */ }
      cachedReturn = null
      return cachedReturn
    }

    /* ============ 桌面壳内嵌（真·换心不换皮） ============
       桌面壳主进程给主窗口挂了 will-navigate 守卫：非 dsh-app: 协议且
       非同源 http 的整页导航一律 preventDefault + shell.openExternal 外抛
       给系统浏览器——location.assign 在桌面窗口永远到不了目标实例（连
       「本机」行也会弹浏览器，因为页面源是 dsh-app://app）。
       通道改走官方「侧栏浏览器」同款 webview 租约（主窗口 webviewTag 已
       开，DesktopBrowserGuests 校验租约后放行）：
       1. dshDesktop.browser.acquire(workspace) 拿 { lease, partition }；
       2. <webview name=lease partition=… allowpopups src="about:blank#lease">；
       3. dom-ready 后 loadURL(带 token 的目标 URL)，租约引导页不入历史；
       4. 关层 = bridge.release(lease)，外层本机页面全程存活——回家零成本。
       目标实例在 webview 里原生运行（自己的 WS / cookie / 插件全套，
       分区按 workspace 键在本进程内复用，远程互切 cookie 不丢）；远程页
       window.open 经 onOpenRequested 转发到外层窗口外抛系统浏览器。
       浏览器 / PWA 没有 dshDesktop 桥，继续走 location.assign（原行为）。 */

    const desktopBridge = () => {
      try {
        const carrier = window.dshDesktop
        if (carrier !== undefined && carrier !== null && carrier.protocolVersion === 1
          && carrier.browser !== undefined && carrier.browser !== null
          && typeof carrier.browser.acquire === 'function'
          && typeof carrier.browser.release === 'function') return carrier.browser
      } catch { /* 桥不可用（浏览器 / PWA） */ }
      return null
    }

    const REMOTE_WORKSPACE = 'dsh-geek-workbench-ui/server-switcher'
    const PILL_POS_KEY = 'dsh-ss-rpill-pos' /* 回程胶囊拖拽落位（视口 px） */

    /* 面板开在内嵌层之上时补一块模态背板：webview 会吃掉页面点击，
       没有背板，点远程内容无法触发「面板外点击关闭」。 */
    const syncPanelBackdrop = () => {
      const need = panelOpen && isRemoteVisible()
      if (need && backdropEl === null) {
        backdropEl = document.createElement('div')
        backdropEl.className = 'dsh-ss-rbackdrop'
        backdropEl.style.position = 'fixed'
        backdropEl.style.top = '0'
        backdropEl.style.left = '0'
        backdropEl.style.width = '100vw'
        backdropEl.style.height = '100vh'
        backdropEl.style.zIndex = '1149'
        document.body.appendChild(backdropEl)
      } else if (!need && backdropEl !== null) {
        try { backdropEl.remove() } catch { /* 忽略 */ }
        backdropEl = null
      }
    }

    const showRemoteError = (session, detail) => {
      session.busy.hidden = true
      session.err.hidden = false
      session.err.querySelector('.d').textContent = detail
    }

    const isOuterWindowsWco = () => {
      try {
        const root = document.documentElement
        return root.dataset.ctbMode === 'desktop' || root.hasAttribute('data-windows-titlebar')
      } catch { return false }
    }

    const REMOTE_WCO_ALIGN_SCRIPT = [
      '(function(){',
      '  try {',
      '    if (!document.documentElement) return;',
      '    document.documentElement.setAttribute("data-ctb-wco-inset", "1");',
      '    window.dispatchEvent(new Event("resize"));',
      '    setTimeout(function(){ window.dispatchEvent(new Event("resize")); }, 600);',
      '    if (typeof window.__dshCtbPlaceTabs === "function") {',
      '      window.__dshCtbPlaceTabs();',
      '      setTimeout(function(){ try { window.__dshCtbPlaceTabs && window.__dshCtbPlaceTabs(); } catch(e){} }, 600);',
      '      return;',
      '    }',
      '    if (!document.body) return;',
      '    if (!window.__dshCtbRemoteTabAlign) {',
      '      var lastSide = null, lastWs = null, lastTabs = null, queued = false;',
      '      var findSide = function(){',
      '        var list = [];',
      '        var a = document.querySelectorAll("[class*=\'sidebarCol\']");',
      '        for (var i = 0; i < a.length; i++) list.push(a[i]);',
      '        var b = document.querySelectorAll("aside");',
      '        for (var j = 0; j < b.length; j++) list.push(b[j]);',
      '        var logo = document.querySelector("[class*=\'logoRow\']");',
      '        if (logo && logo.parentElement) list.push(logo.parentElement);',
      '        var fb = null;',
      '        for (var k = 0; k < list.length; k++) {',
      '          var el = list[k];',
      '          if (!el || !el.isConnected) continue;',
      '          if (!fb) fb = el;',
      '          if (el.getBoundingClientRect().width > 0) return el;',
      '        }',
      '        return fb;',
      '      };',
      '      var align = function(){',
      '        if (typeof window.__dshCtbPlaceTabs === "function") {',
      '          window.__dshCtbPlaceTabs();',
      '          return;',
      '        }',
      '        var tabs = document.querySelector(".dsh-ctb-tabs");',
      '        if (!tabs) return;',
      '        if (lastTabs !== tabs) {',
      '          lastTabs = tabs;',
      '          if (tabsMo) { tabsMo.disconnect(); tabsMo.observe(tabs, { attributes: true, attributeFilter: ["style"] }); }',
      '          window.dispatchEvent(new Event("resize"));',
      '        }',
      '        var wsBtn = tabs.querySelector(".dsh-ctb-wsbtn");',
      '        if (wsBtn && ro && lastWs !== wsBtn) {',
      '          if (lastWs) try { ro.unobserve(lastWs); } catch(e){}',
      '          ro.observe(wsBtn); lastWs = wsBtn;',
      '        }',
      '        var raw = getComputedStyle(document.documentElement).getPropertyValue("--dsh-windows-menu-start").trim();',
      '        var menuLeft = (parseFloat(raw) || 48) + 8;',
      '        if (document.querySelector("[data-sidebar-collapsed]") !== null) {',
      '          if (wsBtn && wsBtn.style.maxWidth !== "140px") wsBtn.style.maxWidth = "140px";',
      '          var wantCollapsed = menuLeft + "px";',
      '          if (tabs.style.left !== wantCollapsed) tabs.style.left = wantCollapsed;',
      '          return;',
      '        }',
      '        var side = findSide();',
      '        if (!side) return;',
      '        if (ro && lastSide !== side) {',
      '          if (lastSide) try { ro.unobserve(lastSide); } catch(e){}',
      '          ro.observe(side); lastSide = side;',
      '        }',
      '        var sRect = side.getBoundingClientRect();',
      '        if (sRect.width <= 0) return;',
      '        var sidebarRight = Math.round(sRect.right);',
      '        var wsVis = !!(wsBtn && !wsBtn.hasAttribute("data-ctb-feat-off") && wsBtn.offsetParent !== null);',
      '        if (wsVis) {',
      '          var wantMax = Math.max(80, sidebarRight - menuLeft - 8) + "px";',
      '          if (wsBtn.style.maxWidth !== wantMax) wsBtn.style.maxWidth = wantMax;',
      '        }',
      '        var anchor = tabs.querySelector(".dsh-ctb-tabfold:not([hidden])") || tabs.querySelector(".dsh-ctb-tabvp");',
      '        var anchorOffset;',
      '        if (anchor && anchor.getBoundingClientRect().width > 0) {',
      '          anchorOffset = Math.max(0, Math.round(anchor.getBoundingClientRect().left - tabs.getBoundingClientRect().left));',
      '        } else if (wsVis) {',
      '          var wsW = wsBtn.getBoundingClientRect().width;',
      '          if (wsW <= 0) return;',
      '          anchorOffset = Math.ceil(wsW) + 8;',
      '        } else {',
      '          anchorOffset = 0;',
      '        }',
      '        var wantLeft = Math.max(menuLeft, sidebarRight - anchorOffset) + "px";',
      '        if (tabs.style.left !== wantLeft) tabs.style.left = wantLeft;',
      '      };',
      '      var schedule = function(){',
      '        if (queued) return;',
      '        queued = true;',
      '        var raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : function(fn){ return setTimeout(fn, 0); };',
      '        raf(function(){ queued = false; align(); });',
      '      };',
      '      var ro = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;',
      '      var tabsMo = typeof MutationObserver === "function" ? new MutationObserver(schedule) : null;',
      '      var mo = new MutationObserver(schedule);',
      '      mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-sidebar-collapsed"] });',
      '      window.addEventListener("resize", schedule);',
      '      window.__dshCtbRemoteTabAlign = function(){',
      '        align();',
      '        var ticks = [120, 400, 1000, 2200];',
      '        for (var i = 0; i < ticks.length; i++) setTimeout(align, ticks[i]);',
      '      };',
      '    }',
      '    window.__dshCtbRemoteTabAlign();',
      '  } catch(e) {}',
      '})()',
    ].join('\n')

    const injectRemoteWcoInset = (session) => {
      if (!isOuterWindowsWco()) return
      let current = ''
      try { current = session.web.getURL() } catch { return }
      if (current === '' || current.startsWith('about:blank#')) return
      if (session.wcoCssUrl !== current) {
        session.wcoCssUrl = current
        if (typeof session.web.insertCSS === 'function') {
          session.web.insertCSS("html[data-ctb-mode='web'] .dsh-ctb-bar { right: 148px !important; }").catch(() => {})
        }
      }
      if (typeof session.web.executeJavaScript === 'function') {
        session.web.executeJavaScript(REMOTE_WCO_ALIGN_SCRIPT).catch(() => {})
      }
    }

    const getLocalPrefsBundle = () => {
      try {
        if (typeof window.__dshCtbExportPrefs === 'function') return window.__dshCtbExportPrefs()
        if (Prefs !== null && typeof Prefs.exportBundle === 'function') return Prefs.exportBundle()
      } catch { /* 忽略 */ }
      return null
    }

    const syncPrefsToSession = async (session, { force = false } = {}) => {
      if (Prefs === null || session === undefined || session === null) return null
      if (typeof session.web?.executeJavaScript !== 'function') return null
      const bundle = getLocalPrefsBundle()
      if (bundle === null) return null
      const script = Prefs.buildInjectScript(bundle, { force })
      const res = await session.web.executeJavaScript(script)
      if (res?.applied === true && res?.needsReload === true && typeof session.web.reload === 'function') {
        session.wcoCssUrl = ''
        try { session.web.reload() } catch { /* 忽略 */ }
      }
      return res
    }

    const syncRemoteButtonBadge = () => {
      if (buttonEl === null) return
      if (remoteSessions.size > 0) buttonEl.dataset.remote = '1'
      else delete buttonEl.dataset.remote
      let hasPending = false
      let hasUnread = false
      for (const s of remoteSessions.values()) {
        if ((s.alert?.pending ?? 0) > 0) hasPending = true
        else if ((s.alert?.unread ?? 0) > 0) hasUnread = true
      }
      if (hasPending) buttonEl.dataset.remoteAlert = 'pending'
      else if (hasUnread) buttonEl.dataset.remoteAlert = 'unread'
      else delete buttonEl.dataset.remoteAlert
    }

    /* ---- 回程胶囊拖拽：盖满全窗的 webview 上它是唯一的回家入口，
       挡到远程页内容时按住拖走。位置（视口 px）记 localStorage，
       记忆让落位跨重建沿用。 ---- */

    const readPillPos = () => {
      try {
        const parsed = JSON.parse(localStorage.getItem(PILL_POS_KEY) ?? '')
        if (typeof parsed?.left !== 'number' || typeof parsed?.top !== 'number') return null
        return { left: parsed.left, top: parsed.top }
      } catch { /* 隐私模式等读不到：回默认位 */ }
      return null
    }

    const writePillPos = (pos) => {
      try { localStorage.setItem(PILL_POS_KEY, JSON.stringify(pos)) } catch { /* 忽略 */ }
    }

    /** 钳制：整颗胶囊留在视口内，四边各留 4px。 */
    const clampPillPos = (left, top, width, height) => ({
      left: Math.min(Math.max(left, 4), Math.max(4, window.innerWidth - width - 4)),
      top: Math.min(Math.max(top, 4), Math.max(4, window.innerHeight - height - 4)),
    })

    /** 落位：null = 默认顶部居中；有坐标则显式 left/top 并摘掉居中
        transform（层 fixed 全屏，胶囊 absolute 于层内 = 视口坐标，直接可用）。 */
    const placePill = (pill, pos) => {
      if (pos === null) {
        pill.style.left = '50%'
        pill.style.top = '7px'
        pill.style.transform = 'translateX(-50%)'
        return
      }
      const rect = pill.getBoundingClientRect()
      const fixed = clampPillPos(pos.left, pos.top, rect.width, rect.height)
      pill.style.left = Math.round(fixed.left) + 'px'
      pill.style.top = Math.round(fixed.top) + 'px'
      pill.style.transform = 'none'
    }

    /** 展开 / 增减标签页后宽度改变：把显式落位的胶囊重新钳进视口，防止超出右边缘。 */
    const reclampPill = (pill) => {
      if (pill === null || !pill.isConnected) return
      if (readPillPos() === null && pill.style.transform !== 'none') return
      const rect = pill.getBoundingClientRect()
      placePill(pill, { left: rect.left, top: rect.top })
    }

    /** 胶囊可拖拽：pointer 捕获 + 4px 位移阈值区分「点按」与「拖动」——
        阈值内松手照常触发按钮 click；拖动后松手把那次 click 吞在捕获段，
        不误触工具条按钮。拖完落位写 localStorage。 */
    const makePillDraggable = (pill) => {
      pill.style.touchAction = 'none' /* 触屏：拖动期间不给页面滚动手势 */
      pill.style.userSelect = 'none'
      let active = false
      let moved = false
      let suppressClick = false
      let startX = 0
      let startY = 0
      let baseLeft = 0
      let baseTop = 0
      /* 点按路径保持原生：pointerdown 不抓捕获、不 preventDefault——
         否则 Chromium 会把随后的 click 重定向到胶囊本身（内部按钮收不到）。
         捕获只在真正越过 4px 阈值、确认是拖动后才启用，届时点按早已不成立。 */
      pill.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return
        active = true
        moved = false
        suppressClick = false
        startX = event.clientX
        startY = event.clientY
        /* 起步基准 = 当前视觉位置（默认态带 translateX(-50%) 也成立）。 */
        const rect = pill.getBoundingClientRect()
        baseLeft = rect.left
        baseTop = rect.top
      })
      pill.addEventListener('pointermove', (event) => {
        if (!active) return
        const dx = event.clientX - startX
        const dy = event.clientY - startY
        if (!moved) {
          if (dx * dx + dy * dy < 16) return /* 4px 内仍当点按 */
          moved = true
          if (typeof remoteHost?.closeQmenu === 'function') {
            try { remoteHost.closeQmenu() } catch { /* 忽略 */ }
          }
          /* 越阈 = 确认拖动：此刻才抓捕获（拖出胶囊范围也跟手）。 */
          try { pill.setPointerCapture(event.pointerId) } catch { /* 忽略 */ }
          pill.style.transform = 'none' /* 首次越阈：摘居中，换显式坐标拖 */
        }
        const rect = pill.getBoundingClientRect()
        const fixed = clampPillPos(baseLeft + dx, baseTop + dy, rect.width, rect.height)
        pill.style.left = Math.round(fixed.left) + 'px'
        pill.style.top = Math.round(fixed.top) + 'px'
      })
      const endDrag = (event) => {
        if (!active) return
        active = false
        if (!moved) return /* 纯点按：原生 click 原样放行 */
        try { pill.releasePointerCapture(event.pointerId) } catch { /* 指针已释放 */ }
        suppressClick = true
        const rect = pill.getBoundingClientRect()
        writePillPos({ left: rect.left, top: rect.top })
      }
      pill.addEventListener('pointerup', endDrag)
      pill.addEventListener('pointercancel', endDrag)
      /* 拖完松手的那次 click 吞在捕获段；下次 pointerdown 也会复位标志，双保险不卡死。 */
      pill.addEventListener('click', (event) => {
        if (!suppressClick) return
        suppressClick = false
        event.stopImmediatePropagation()
        event.preventDefault()
      }, true)
      /* 窗口缩放后把记忆位收回视口；胶囊随层销毁时自清理。 */
      const onResize = () => {
        if (!pill.isConnected) { window.removeEventListener('resize', onResize); return }
        const pos = readPillPos()
        if (pos !== null) placePill(pill, pos)
      }
      window.addEventListener('resize', onResize)
    }

    /* ---- 延迟与信号等级：外层页面直接 HEAD 当前激活远程源（no-cors 只量往返不读内容）。
       约每 5s 一轮；分级：≤60ms 4格绿 / ≤120ms 3格绿 / ≤250ms 2格黄 / >250ms 1格红 / 失败 0格红✕。 ---- */

    const pingMeta = (ms) => {
      if (ms < 0) return { lvl: 0, cls: 'bad', text: '✕' }
      if (ms <= 60) return { lvl: 4, cls: 'ok', text: String(ms) + 'ms' }
      if (ms <= 120) return { lvl: 3, cls: 'ok', text: String(ms) + 'ms' }
      if (ms <= 250) return { lvl: 2, cls: 'mid', text: String(ms) + 'ms' }
      return { lvl: 1, cls: 'bad', text: String(ms) + 'ms' }
    }

    const renderPing = (session) => {
      if (remoteHost === null) return
      const chip = remoteHost.pingEl
      if (session === undefined || session === null || session.lastPingMs === null || session.lastPingMs === undefined) {
        chip.hidden = true
        return
      }
      const wasHidden = chip.hidden
      const { lvl, cls, text } = pingMeta(session.lastPingMs)
      const host = parseHttpUrl(session.url)?.host ?? session.origin
      chip.hidden = false
      chip.dataset.lvl = String(lvl)
      chip.className = 'ping ' + cls
      chip.querySelector('.ms').textContent = text
      chip.title = lvl === 0
        ? L('连不上 ' + host + '（信号 0/4）', 'Cannot reach ' + host + ' (signal 0/4)')
        : L('到 ' + host + ' 延迟 ' + text + ' · 信号 ' + String(lvl) + '/4（约每 5 秒重测）',
          'Latency to ' + host + ': ' + text + ' · signal ' + String(lvl) + '/4 (every ~5s)')
      if (wasHidden) reclampPill(remoteHost.pill)
    }

    const syncActivePing = () => {
      if (remoteHost === null) return
      if (typeof remoteHost.stopPing === 'function') {
        try { remoteHost.stopPing() } catch { /* 忽略 */ }
        remoteHost.stopPing = null
      }
      if (!isRemoteVisible()) return
      const session = remoteSessions.get(activeOrigin)
      if (session === undefined) return
      renderPing(session)
      const target = parseHttpUrl(session.url)
      if (target === null) return
      const origin = target.origin
      let alive = true
      let timer = null
      let activeCtl = null
      remoteHost.stopPing = () => {
        alive = false
        if (timer !== null) { clearTimeout(timer); timer = null }
        if (activeCtl !== null) { try { activeCtl.abort() } catch { /* 忽略 */ }; activeCtl = null }
      }
      const round = async () => {
        if (!alive || !isRemoteVisible() || activeOrigin !== session.origin) return
        const ctl = new AbortController()
        activeCtl = ctl
        const kill = setTimeout(() => { ctl.abort() }, 4000)
        const t0 = performance.now()
        try {
          await fetch(origin + '/', { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal: ctl.signal })
          if (alive) {
            session.lastPingMs = Math.round(performance.now() - t0)
            if (isRemoteVisible() && activeOrigin === session.origin) renderPing(session)
          }
        } catch {
          if (alive) {
            session.lastPingMs = -1
            if (isRemoteVisible() && activeOrigin === session.origin) renderPing(session)
          }
        }
        clearTimeout(kill)
        if (activeCtl === ctl) activeCtl = null
        if (alive && isRemoteVisible() && activeOrigin === session.origin) {
          timer = setTimeout(round, 5000)
        }
      }
      void round()
    }

    const minimizeRemote = () => {
      if (remoteHost === null) return
      if (typeof remoteHost.closeQmenu === 'function') {
        try { remoteHost.closeQmenu() } catch { /* 忽略 */ }
      }
      if (typeof remoteHost.stopPing === 'function') {
        try { remoteHost.stopPing() } catch { /* 忽略 */ }
        remoteHost.stopPing = null
      }
      if (activeOrigin !== null) lastActiveOrigin = activeOrigin
      activeOrigin = null
      remoteHost.visible = false
      remoteHost.pingEl.hidden = true
      for (const s of remoteSessions.values()) {
        s.pane.style.left = '-200vw'
        s.pane.style.visibility = 'hidden'
        s.pane.style.pointerEvents = 'none'
        s.pane.style.zIndex = '0'
      }
      remoteHost.layer.style.left = '-200vw'
      remoteHost.layer.style.visibility = 'hidden'
      remoteHost.layer.style.pointerEvents = 'none'
      remoteHost.pill.setAttribute('data-minimized', '1')
      renderRemoteTabs()
      syncRemoteButtonBadge()
      syncPanelBackdrop()
    }

    const destroyRemoteHost = () => {
      const host = remoteHost
      remoteHost = null
      activeOrigin = null
      lastActiveOrigin = null
      if (host !== null) {
        if (typeof host.closeQmenu === 'function') {
          try { host.closeQmenu() } catch { /* 忽略 */ }
        }
        if (typeof host.stopPing === 'function') {
          try { host.stopPing() } catch { /* 忽略 */ }
        }
        if (host.alertTimer !== null && host.alertTimer !== undefined) {
          clearInterval(host.alertTimer)
          host.alertTimer = null
        }
        try { host.layer.remove() } catch { /* 忽略 */ }
        try { host.pill.remove() } catch { /* 忽略 */ }
      }
      syncRemoteButtonBadge()
      syncPanelBackdrop()
    }

    const appendAlertIndicator = (parentEl, alert) => {
      const pending = alert?.pending ?? 0
      const unread = alert?.unread ?? 0
      const running = alert?.running ?? 0
      if (pending > 0) {
        const b = document.createElement('span')
        b.className = 'rbadge pending'
        b.textContent = pending > 9 ? '9+' : String(pending)
        parentEl.appendChild(b)
      } else if (unread > 0) {
        const b = document.createElement('span')
        b.className = 'rbadge unread'
        b.textContent = unread > 9 ? '9+' : String(unread)
        parentEl.appendChild(b)
      } else if (running > 0) {
        const d = document.createElement('span')
        d.className = 'rdot run'
        parentEl.appendChild(d)
      }
    }

    const alertTitleSuffix = (alert) => {
      const parts = []
      if ((alert?.pending ?? 0) > 0) parts.push(L('待交互 ' + String(alert.pending), String(alert.pending) + ' pending'))
      if ((alert?.unread ?? 0) > 0) parts.push(L('未读 ' + String(alert.unread), String(alert.unread) + ' unread'))
      if ((alert?.running ?? 0) > 0) parts.push(L('运行中 ' + String(alert.running), String(alert.running) + ' running'))
      return parts.length > 0 ? ' · ' + parts.join(' / ') : ''
    }

    const ALERT_PROBE_SCRIPT = "(function(){try{var d=document.documentElement;if(d&&d.dataset&&d.dataset.ctbAlert)return d.dataset.ctbAlert;var b=document.querySelector('.dsh-ctb-bell');if(!b)return '';var bg=b.querySelector('.badge');var n=(bg&&!bg.hidden)?(bg.textContent||'').trim():'0';var rm=(b.title||'').match(/(\\d+)\\s*个运行中/);return{m:b.dataset?(b.dataset.alert||''):'',n:n,r:rm?Number(rm[1]):0}}catch(e){return ''}})()"

    const notifyBackgroundAlert = (session, prev, next) => {
      if (session.origin === activeOrigin) return
      if (Settings !== null && !Settings.isEnabled('notify')) return
      if (typeof Notification !== 'function' || Notification.permission !== 'granted') return
      let title = ''
      let body = ''
      if (next.pending > prev.pending) {
        title = '❤ ' + session.label + L(' · 待交互', ' · Pending')
        body = L(String(next.pending) + ' 个会话等待确认或回答（点击切换）', String(next.pending) + ' session(s) awaiting attention (click to switch)')
      } else if (next.unread > prev.unread && next.pending === 0) {
        title = '❤ ' + session.label + L(' · 任务完成', ' · Completed')
        body = L(String(next.unread) + ' 个会话有新完成结果（点击切换）', String(next.unread) + ' session(s) completed (click to switch)')
      } else {
        return
      }
      try {
        const notice = new Notification(title, { body })
        notice.onclick = () => {
          try { activateSession(session.origin) } catch { /* 忽略 */ }
          try { window.focus() } catch { /* 忽略 */ }
          try { notice.close() } catch { /* 已关 */ }
        }
        setTimeout(() => { try { notice.close() } catch { /* 已关 */ } }, 10000)
      } catch { /* 忽略 */ }
    }

    const sampleAlerts = async () => {
      const host = remoteHost
      if (host === null || remoteSessions.size === 0) return
      const sessions = [...remoteSessions.values()]
      let changed = false
      await Promise.allSettled(sessions.map(async (session) => {
        if (remoteSessions.get(session.origin) !== session) return
        if (!session.busy.hidden || !session.err.hidden) return
        if (typeof session.web?.executeJavaScript !== 'function') return
        let raw
        try { raw = await session.web.executeJavaScript(ALERT_PROBE_SCRIPT) } catch { return }
        if (remoteSessions.get(session.origin) !== session) return
        const prev = session.alert ?? { pending: 0, unread: 0, running: 0 }
        const next = parseAlertProbe(raw)
        if (next.pending !== prev.pending || next.unread !== prev.unread || next.running !== prev.running) {
          session.alert = next
          changed = true
          notifyBackgroundAlert(session, prev, next)
        }
      }))
      if (changed && remoteHost === host) {
        renderRemoteTabs()
        syncRemoteButtonBadge()
      }
    }

    const renderRemoteTabs = () => {
      if (remoteHost === null) return
      const { tabsEl, pill } = remoteHost
      tabsEl.replaceChildren()
      /* 首位固定「本机」段：点它 = 回本机（远程全部后台保活）——当前
         视图是谁一目了然，不再需要独立的最小化 / 返回按钮。 */
      const localTab = document.createElement('div')
      localTab.className = 'tab local'
      if (activeOrigin === null) localTab.dataset.active = '1'
      const localBtn = document.createElement('button')
      localBtn.type = 'button'
      localBtn.className = 'tabbtn'
      localBtn.textContent = L('🏠 本机', '🏠 Local')
      localBtn.title = L('回到本机实例——远程会话后台保活，随时点远程段切回', 'Back to the local instance; remotes keep running')
      localBtn.addEventListener('click', () => { if (activeOrigin !== null) minimizeRemote() })
      localTab.appendChild(localBtn)
      tabsEl.appendChild(localTab)
      const single = remoteSessions.size === 1
      for (const s of remoteSessions.values()) {
        const tab = document.createElement('div')
        tab.className = 'tab'
        if (s.origin === activeOrigin) tab.dataset.active = '1'
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'tabbtn'
        btn.textContent = single ? '❤ ' + s.label : s.label
        btn.title = s.origin + alertTitleSuffix(s.alert) + (s.origin === activeOrigin ? '' : L(' · 点击切换', ' · click to switch'))
        btn.addEventListener('click', () => { activateSession(s.origin) })
        const closeBtn = document.createElement('button')
        closeBtn.type = 'button'
        closeBtn.className = 'tabx'
        closeBtn.textContent = '×'
        closeBtn.title = L('断开 ' + s.label, 'Disconnect ' + s.label)
        closeBtn.addEventListener('click', (event) => {
          event.stopPropagation()
          closeSession(s.origin)
        })
        tab.appendChild(btn)
        appendAlertIndicator(tab, s.alert)
        tab.appendChild(closeBtn)
        tabsEl.appendChild(tab)
      }
      reclampPill(pill)
    }

    const activateSession = (origin) => {
      const session = remoteSessions.get(origin)
      if (session === undefined || remoteHost === null) return
      if (typeof remoteHost.closeQmenu === 'function') {
        try { remoteHost.closeQmenu() } catch { /* 忽略 */ }
      }
      activeOrigin = origin
      lastActiveOrigin = origin
      remoteHost.visible = true
      remoteHost.layer.style.left = '0'
      remoteHost.layer.style.visibility = 'visible'
      remoteHost.layer.style.pointerEvents = 'auto'
      for (const s of remoteSessions.values()) {
        const on = s.origin === origin
        s.pane.style.left = on ? '0' : '-200vw'
        s.pane.style.visibility = on ? 'visible' : 'hidden'
        s.pane.style.pointerEvents = on ? 'auto' : 'none'
        s.pane.style.zIndex = on ? '1' : '0'
      }
      remoteHost.pill.removeAttribute('data-minimized')
      renderRemoteTabs()
      syncRemoteButtonBadge()
      syncPanelBackdrop()
      syncActivePing()
      try { session.web.focus() } catch { /* 忽略 */ }
    }

    const releaseSessionResources = (session) => {
      if (typeof session.unsubscribe === 'function') {
        try { session.unsubscribe() } catch { /* 忽略 */ }
      }
      try { session.pane.remove() } catch { /* 忽略 */ }
      if (session.lease !== undefined && session.lease !== null) {
        session.bridge.release(session.lease).catch(() => { /* 释放失败不阻塞 */ })
      }
    }

    const closeSession = (origin) => {
      const session = remoteSessions.get(origin)
      if (session === undefined) return
      remoteSessions.delete(origin)
      if (lastActiveOrigin === origin) lastActiveOrigin = null
      releaseSessionResources(session)
      if (remoteSessions.size === 0) {
        destroyRemoteHost()
        return
      }
      if (activeOrigin === origin) {
        const next = Array.from(remoteSessions.keys()).pop()
        if (next !== undefined) activateSession(next)
      } else {
        if (typeof remoteHost?.closeQmenu === 'function') {
          try { remoteHost.closeQmenu() } catch { /* 忽略 */ }
        }
        renderRemoteTabs()
        syncRemoteButtonBadge()
      }
    }

    const closeAllRemotes = () => {
      remoteDeckSeq++
      pendingOrigins.clear()
      for (const session of remoteSessions.values()) {
        releaseSessionResources(session)
      }
      remoteSessions.clear()
      destroyRemoteHost()
    }

    const closeRemote = () => { closeAllRemotes() }

    /* ---- ⇄ 快切菜单：已连接保活切换 + 其他服务器新开，免回面板。webview 区域
       的点击进不了宿主 DOM——垫一层 z:1 薄纱（veil）接住即关；Esc 同。 ---- */
    const toggleQmenu = (anchor) => {
      if (remoteHost === null) return
      if (typeof remoteHost.closeQmenu === 'function') { remoteHost.closeQmenu(); return }
      const host = remoteHost
      const veil = document.createElement('div')
      veil.className = 'dsh-ss-qveil'
      veil.style.position = 'fixed'
      veil.style.top = '0'
      veil.style.left = '0'
      veil.style.right = '0'
      veil.style.bottom = '0'
      veil.style.zIndex = '1147'
      const menu = document.createElement('div')
      menu.className = 'dsh-ss-qmenu'
      menu.setAttribute('role', 'menu')
      menu.style.position = 'fixed'
      menu.style.zIndex = '1148'
      const close = () => {
        veil.remove(); menu.remove()
        document.removeEventListener('keydown', onKey, true)
        if (remoteHost === host && host.closeQmenu === close) host.closeQmenu = null
      }
      const onKey = (event) => { if (event.key === 'Escape') { event.stopPropagation(); close() } }
      veil.addEventListener('click', close)
      document.addEventListener('keydown', onKey, true)
      host.closeQmenu = close

      if (remoteSessions.size > 0) {
        const liveHead = document.createElement('div')
        liveHead.className = 'qhead'
        liveHead.textContent = L('已连接（保活中）', 'Connected (live)')
        menu.appendChild(liveHead)
        for (const s of remoteSessions.values()) {
          const wrap = document.createElement('div')
          wrap.className = 'qrow-wrap'
          const row = document.createElement('button')
          row.type = 'button'
          row.className = 'qrow'
          if (s.origin === activeOrigin) row.dataset.active = '1'
          const dot = document.createElement('span')
          dot.className = 'dot'
          dot.textContent = '●'
          const lbl = document.createElement('span')
          lbl.className = 'l'
          lbl.textContent = s.label
          const addr = document.createElement('span')
          addr.className = 'a'
          addr.textContent = parseHttpUrl(s.url)?.host ?? s.origin
          row.append(dot, lbl)
          appendAlertIndicator(row, s.alert)
          row.append(addr)
          row.addEventListener('click', () => { close(); activateSession(s.origin) })
          const qx = document.createElement('button')
          qx.type = 'button'
          qx.className = 'qx'
          qx.textContent = '×'
          qx.title = L('断开 ' + s.label, 'Disconnect ' + s.label)
          qx.addEventListener('click', (event) => {
            event.stopPropagation()
            close()
            closeSession(s.origin)
          })
          wrap.append(row, qx)
          menu.appendChild(wrap)
        }
      }

      const head = document.createElement('div')
      head.className = 'qhead'
      head.textContent = L('载入中…', 'Loading…')
      menu.appendChild(head)

      let anchorFoot = null
      if (activeOrigin !== null && remoteSessions.has(activeOrigin) && Prefs !== null) {
        const pushPrefsBtn = document.createElement('button')
        pushPrefsBtn.type = 'button'
        pushPrefsBtn.className = 'qrow qfoot'
        pushPrefsBtn.textContent = L('⚙ 同步本机设置到此远程', '⚙ Push local settings to this remote')
        pushPrefsBtn.addEventListener('click', () => {
          const targetSession = remoteSessions.get(activeOrigin)
          close()
          if (targetSession === undefined) return
          void syncPrefsToSession(targetSession, { force: true })
            .then((res) => {
              if (res?.applied) {
                toast(res.needsReload
                  ? L('已同步本机设置，正在刷新远程页…', 'Settings pushed; reloading remote…')
                  : L('已将本机设置单向同步到此远程', 'Local settings pushed to this remote'))
              } else {
                toast(L('同步设置失败', 'Failed to push settings'))
              }
            })
            .catch((error) => { toast(L('同步设置失败：', 'Failed to push settings: ') + String(error?.message ?? error)) })
        })
        menu.appendChild(pushPrefsBtn)
        anchorFoot = pushPrefsBtn
      }
      if (remoteSessions.size > 0) {
        const closeAllBtn = document.createElement('button')
        closeAllBtn.type = 'button'
        closeAllBtn.className = 'qrow' + (anchorFoot === null ? ' qfoot' : '')
        closeAllBtn.textContent = L('断开全部远程', 'Disconnect all remotes')
        closeAllBtn.addEventListener('click', () => { close(); closeAllRemotes() })
        menu.appendChild(closeAllBtn)
        if (anchorFoot === null) anchorFoot = closeAllBtn
      }

      const foot = document.createElement('button')
      foot.type = 'button'
      foot.className = 'qrow' + (anchorFoot === null ? ' qfoot' : '')
      foot.textContent = L('❤ 打开服务器面板…', '❤ Open the server panel…')
      foot.addEventListener('click', () => { close(); void open() })
      menu.appendChild(foot)
      if (anchorFoot === null) anchorFoot = foot

      const place = () => {
        const pr = anchor.getBoundingClientRect()
        const mr = menu.getBoundingClientRect()
        const left = Math.min(Math.max(4, Math.round(pr.right - mr.width)), Math.max(4, window.innerWidth - mr.width - 4))
        const fitsBelow = pr.bottom + 6 + mr.height <= window.innerHeight - 4
        const top = fitsBelow
          ? Math.max(4, Math.round(pr.bottom) + 6)
          : Math.max(4, Math.round(pr.top) - mr.height - 6)
        menu.style.top = top + 'px'
        menu.style.left = left + 'px'
      }
      document.body.append(veil, menu)
      place()
      void (async () => {
        let list = currentList
        if (list === null) {
          try { list = await fetchJson('/titlebar-tools/server-switcher') } catch { list = null }
        }
        if (host.closeQmenu !== close) return
        if (list !== null && currentList === null) currentList = list
        const others = (list?.servers ?? []).filter((s) => {
          const o = parseHttpUrl(s.url)?.origin ?? ''
          return o !== '' && !remoteSessions.has(o)
        })
        head.textContent = others.length > 0
          ? L('打开其他服务器', 'Connect another server')
          : L('没有其他未连接的服务器', 'No other disconnected servers')
        for (const server of others) {
          const row = document.createElement('button')
          row.type = 'button'
          row.className = 'qrow'
          const lbl = document.createElement('span')
          lbl.className = 'l'
          lbl.textContent = server.label
          const addr = document.createElement('span')
          addr.className = 'a'
          addr.textContent = parseHttpUrl(server.url)?.host ?? server.url
          row.append(lbl, addr)
          row.addEventListener('click', () => {
            close()
            navigateTo(server.id, server.label).catch((error) => { toast(String(error?.message ?? error)) })
          })
          menu.insertBefore(row, anchorFoot)
        }
        place()
      })()
    }

    const ensureRemoteHost = () => {
      if (remoteHost !== null) return remoteHost
      const layer = document.createElement('div')
      layer.className = 'dsh-ss-remote'
      /* 关键布局全部内联：不依赖 styles chunk——层 100vw/100vh 视口显式尺寸，
         deck 吃满剩余高度，每个会话的 pane 在 deck 内绝对叠放。 */
      layer.style.position = 'fixed'
      layer.style.top = '0'
      layer.style.left = '-200vw'
      layer.style.width = '100vw'
      layer.style.height = '100vh'
      layer.style.zIndex = '1145'
      layer.style.background = 'var(--dsw-alias-bg-base, #fff)'
      layer.style.display = 'flex'
      layer.style.flexDirection = 'column'
      layer.style.visibility = 'hidden'
      layer.style.pointerEvents = 'none'

      const deck = document.createElement('div')
      deck.className = 'dsh-ss-deck'
      deck.style.position = 'relative'
      deck.style.flex = '1 1 auto'
      deck.style.minWidth = '0'
      deck.style.minHeight = '0'
      deck.style.width = '100%'
      deck.style.height = '100%'

      /* 顶部 5px 拖拽条：webview 盖满全窗口后外层页面不再有拖拽区，补一条透明 drag 条。 */
      const drag = document.createElement('div')
      drag.className = 'drag'
      drag.style.position = 'absolute'
      drag.style.top = '0'
      drag.style.left = '0'
      drag.style.right = '0'
      drag.style.height = '5px'
      drag.style.zIndex = '1'
      drag.style.setProperty('-webkit-app-region', 'drag')

      /* 共享悬浮工具条（挂在 body 上）：缩小 webview 后仍留在桌面上，随时一点恢复或切换。 */
      const pill = document.createElement('div')
      pill.className = 'dsh-ss-rpill'
      pill.setAttribute('role', 'status')
      pill.style.position = 'fixed'
      pill.style.top = '7px'
      pill.style.left = '50%'
      pill.style.transform = 'translateX(-50%)'
      pill.style.zIndex = '1146'

      const grip = document.createElement('span')
      grip.className = 'grip'
      grip.textContent = '⠿'
      grip.title = L('按住胶囊可拖动换位', 'Hold and drag to reposition')

      const pingEl = document.createElement('span')
      pingEl.className = 'ping'
      pingEl.hidden = true
      pingEl.setAttribute('aria-hidden', 'true')
      pingEl.dataset.lvl = '0'
      pingEl.innerHTML = '<span class="sig"><i></i><i></i><i></i><i></i></span><span class="ms"></span>'

      const tabsEl = document.createElement('div')
      tabsEl.className = 'tabs'

      const swapBtn = document.createElement('button')
      swapBtn.type = 'button'
      swapBtn.className = 'swap'
      swapBtn.innerHTML = SWAP_SVG
      swapBtn.title = L('快速切换 / 管理连接', 'Quick-switch / manage connections')

      pill.append(grip, pingEl, tabsEl, swapBtn)
      layer.append(deck, drag)
      document.body.append(layer, pill)

      makePillDraggable(pill)
      placePill(pill, readPillPos())

      const host = {
        layer, deck, pill, pingEl, tabsEl, swapBtn,
        visible: false, closeQmenu: null, stopPing: null,
        alertTimer: setInterval(() => { void sampleAlerts() }, 3500),
      }
      remoteHost = host

      swapBtn.addEventListener('click', () => { toggleQmenu(swapBtn) })
      return host
    }

    const openRemote = async (bridge, url, label) => {
      const origin = parseHttpUrl(url)?.origin ?? url
      /* 已打开的远程会话：直接切到前景，保留其内存态（滚动 / 草稿 / 折叠）。 */
      if (remoteSessions.has(origin)) {
        activateSession(origin)
        return
      }
      if (pendingOrigins.has(origin)) return
      pendingOrigins.add(origin)
      const seq = remoteDeckSeq
      let reservation
      try {
        reservation = await bridge.acquire(REMOTE_WORKSPACE)
      } catch (error) {
        if (seq === remoteDeckSeq) toast(L('申请内嵌浏览器租约失败：', 'Failed to acquire embedded-browser lease: ') + String(error?.message ?? error))
        return
      } finally {
        pendingOrigins.delete(origin)
      }
      if (seq !== remoteDeckSeq || remoteSessions.has(origin)) {
        /* await 期间已全清或同源已被打开：租约立即归还。 */
        bridge.release(reservation.lease).catch(() => { /* 忽略 */ })
        if (remoteSessions.has(origin)) activateSession(origin)
        return
      }

      const host = ensureRemoteHost()
      const pane = document.createElement('div')
      pane.className = 'dsh-ss-pane'
      pane.style.position = 'absolute'
      pane.style.top = '0'
      pane.style.left = '-200vw'
      pane.style.width = '100%'
      pane.style.height = '100%'
      pane.style.display = 'flex'
      pane.style.flexDirection = 'column'
      pane.style.visibility = 'hidden'
      pane.style.pointerEvents = 'none'
      pane.style.zIndex = '0'

      const web = document.createElement('webview')
      web.setAttribute('name', reservation.lease)
      web.setAttribute('partition', reservation.partition)
      web.setAttribute('allowpopups', '')
      web.setAttribute('src', 'about:blank#' + reservation.lease)
      web.dataset.sidebarBrowserFrame = 'webview'
      web.setAttribute('aria-label', label)
      web.style.display = 'flex'
      web.style.flex = '1 1 auto'
      web.style.minWidth = '0'
      web.style.minHeight = '0'
      web.style.width = '100%'
      web.style.height = '100%'
      web.style.border = '0'
      web.style.setProperty('-webkit-app-region', 'no-drag')

      const busy = document.createElement('div')
      busy.className = 'busy'
      busy.style.position = 'absolute'
      busy.style.top = '50%'
      busy.style.left = '50%'
      busy.style.transform = 'translate(-50%, -50%)'
      const busyText = document.createElement('span')
      busyText.textContent = L('连接 ' + label + ' …', 'Connecting to ' + label + '…')
      busy.appendChild(busyText)

      const err = document.createElement('div')
      err.className = 'err'
      err.hidden = true
      err.style.position = 'absolute'
      err.style.top = '50%'
      err.style.left = '50%'
      err.style.transform = 'translate(-50%, -50%)'
      err.innerHTML = '<div class="t"></div><div class="d"></div><div class="row"></div>'
      err.querySelector('.t').textContent = L('连接失败', 'Connection failed')
      const retry = document.createElement('button')
      retry.type = 'button'
      retry.textContent = L('重试', 'Retry')
      const giveUp = document.createElement('button')
      giveUp.type = 'button'
      giveUp.className = 'ghost'
      giveUp.textContent = L('关闭此连接', 'Close connection')
      err.querySelector('.row').append(retry, giveUp)

      pane.append(web, busy, err)
      host.deck.appendChild(pane)

      const session = {
        origin, url, label, bridge, lease: reservation.lease,
        pane, web, busy, err, unsubscribe: null, lastPingMs: null,
        wcoCssUrl: '', prefsSeedChecked: false,
        alert: { pending: 0, unread: 0, running: 0 },
      }
      const loadUrl = isOuterWindowsWco() ? appendHashParam(url, 'dsh-wco', '1') : url
      remoteSessions.set(origin, session)

      const unsubscribe = typeof bridge.onOpenRequested === 'function'
        ? bridge.onOpenRequested(reservation.lease, (target) => {
          /* 远程页 window.open：主进程 allowedNavigation 已限定 http/https、
             无凭据、非本机宿主——经外层窗口外抛给系统浏览器。 */
          try { window.open(target, '_blank', 'noopener') } catch { /* 忽略 */ }
        })
        : undefined
      if (typeof unsubscribe === 'function') session.unsubscribe = unsubscribe

      retry.addEventListener('click', () => {
        closeSession(origin)
        void openRemote(bridge, url, label)
      })
      giveUp.addEventListener('click', () => { closeSession(origin) })

      web.addEventListener('dom-ready', () => {
        if (remoteSessions.get(origin) !== session) return
        /* dom-ready 每个文档都发：只在租约引导页（about:blank#lease）上装载一次，防无限重载；
           真实目标页在 dom-ready（document.body 已就绪）和 did-finish-load 两次确保注入对齐。 */
        const current = web.getURL()
        if (current.startsWith('about:blank#')) {
          try { web.clearHistory() } catch { /* 忽略 */ }
          web.loadURL(loadUrl).catch((error) => {
            if (remoteSessions.get(origin) !== session) return
            showRemoteError(session, String(error?.message ?? error))
          })
          return
        }
        injectRemoteWcoInset(session)
      })
      web.addEventListener('did-start-loading', () => {
        if (remoteSessions.get(origin) === session) session.wcoCssUrl = ''
      })
      web.addEventListener('did-navigate', () => {
        if (remoteSessions.get(origin) !== session) return
        const current = web.getURL()
        if (current.startsWith('about:blank#')) return
        session.busy.hidden = true
        session.err.hidden = true
        /* 远程实例内部再跳走时同步标签，避免误导。 */
        const now = parseHttpUrl(current)
        const want = parseHttpUrl(url)
        if (now !== null && want !== null && now.origin !== want.origin) {
          session.label = now.host
          web.setAttribute('aria-label', now.host)
          renderRemoteTabs()
        }
        if (isRemoteVisible() && activeOrigin === origin) {
          try { web.focus() } catch { /* 忽略 */ }
        }
      })
      web.addEventListener('did-finish-load', () => {
        if (remoteSessions.get(origin) !== session) return
        const current = web.getURL()
        if (current.startsWith('about:blank#')) return
        injectRemoteWcoInset(session)
        if (!session.prefsSeedChecked) {
          session.prefsSeedChecked = true
          void syncPrefsToSession(session, { force: false }).catch(() => {})
        }
        void sampleAlerts()
      })
      web.addEventListener('did-navigate-in-page', (event) => {
        if (remoteSessions.get(origin) !== session || event.isMainFrame === false) return
        session.busy.hidden = true
      })
      web.addEventListener('did-fail-load', (event) => {
        if (remoteSessions.get(origin) !== session || event.isMainFrame === false || event.errorCode === -3) return
        showRemoteError(session, String(event.errorDescription ?? '') + ' (' + String(event.errorCode) + ')')
      })
      /* webview 偶发把中途帧长时间当末帧呈现：实测整页 ~20% 压灰（内容
         255→200、标题栏带 249→199），反推 = 「暗色引导底(#151517) + 浅色
         UI 淡入」的主题过渡帧被冻结，外层胶囊 / OS 标题栏不受影响，一次
         交互即自愈。did-finish-load 后轻推 embedder 重呈现两次，过渡帧
         不再有机会挂住。 */
      const nudgePresent = () => {
        try {
          web.style.transform = 'translateZ(0)'
          requestAnimationFrame(() => {
            try { if (web.isConnected) web.style.transform = '' } catch { /* 忽略 */ }
          })
        } catch { /* 忽略 */ }
      }
      for (const name of ['render-process-gone', 'destroyed']) {
        web.addEventListener(name, () => {
          if (remoteSessions.get(origin) !== session) return
          const lostLabel = session.label
          closeSession(origin)
          toast(L('内嵌视图已断开：', 'The embedded view was closed: ') + lostLabel)
        })
      }
      web.addEventListener('did-finish-load', () => {
        if (remoteSessions.get(origin) !== session) return
        nudgePresent()
        setTimeout(nudgePresent, 600)
      })

      activateSession(origin)
    }

    const navigateTo = async (id, label) => {
      const resolved = await fetchJson('/titlebar-tools/server-switcher/resolve?id=' + encodeURIComponent(id))
      const target = parseHttpUrl(resolved.url)
      if (target === null) { toast(L('解析跳转地址失败', 'Failed to resolve target URL')); return }
      const name = typeof label === 'string' && label !== '' ? label : target.host
      const bridge = desktopBridge()
      if (bridge !== null) {
        /* 桌面壳：整页导航被主进程守卫外抛给系统浏览器——改走官方 webview
           租约同窗内嵌；回程 = 关层（外层页面没动过），不走 hash 回家。 */
        closeHost()
        await openRemote(bridge, target.href, name)
        return
      }
      const back = await currentReturnUrl()
      if (back !== null && back !== undefined) {
        target.hash = 'dsh-back=' + encodeURIComponent(back.url) + '&dsh-back-label=' + encodeURIComponent(back.label)
      }
      location.assign(target.href)
    }

    /** 行内 key 补录（仅 manual 型；logfile 型宿主半自动重读日志）。 */
    const showKeyBox = (server, itemEl, message, allowForce) => {
      let box = itemEl.querySelector('.dsh-ss-key')
      if (box === null) {
        box = document.createElement('div')
        box.className = 'dsh-ss-key'
        const msg = document.createElement('div')
        msg.className = 'msg'
        const row = document.createElement('div')
        row.className = 'row'
        const input = document.createElement('input')
        input.type = 'text'
        input.placeholder = L('粘贴新 key、完整分享 URL 或稳定收藏链接（…/mobile-entry?key=…）', 'Paste a key, share URL, or stable link')
        input.autocomplete = 'off'
        input.spellcheck = false
        const save = document.createElement('button')
        save.type = 'button'
        save.className = 'save'
        save.textContent = L('保存并连接', 'Save & connect')
        const force = document.createElement('button')
        force.type = 'button'
        force.className = 'force'
        force.textContent = L('仍然前往', 'Go anyway')
        force.title = L('已有会话 cookie 时可跳过预检直接前往', 'Skip preflight and go (works with an existing session cookie)')
        row.append(input, save, force)
        box.append(msg, row)
        itemEl.appendChild(box)
        save.addEventListener('click', async () => {
          const info = extractKeyInfoFromPaste(input.value)
          if (info === null) { toast(L('没识别出 key（token、带 token= 的 URL 或稳定收藏链接）', 'No key recognized (token, share URL, or stable link)')); input.focus(); return }
          /* 同 saveForm：清单未加载时整表 PUT 会清掉全部条目。 */
          if (currentList === null) {
            toast(L('清单尚未加载成功，稍后再试', 'The list has not loaded; try again shortly'))
            return
          }
          save.disabled = true
          try {
            const servers = (currentList?.servers ?? []).map(s => (s.id === server.id
              ? { ...s, token: info.key, tokenSource: { type: 'manual', ...(info.kind === 'entry' ? { kind: 'entry' } : {}) } }
              : s))
            await fetchJson('/titlebar-tools/server-switcher', {
              method: 'PUT',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ servers }),
            })
            /* 闭包里的 server 是保存前的视图：标记 hasToken，避免重试时
               再次命中「缺 key」早退分支。 */
            server.hasToken = true
            await attemptSwitch(server, itemEl)
          } catch (error) {
            toast(L('保存失败：', 'Save failed: ') + String(error?.message ?? error))
          } finally { save.disabled = false }
        })
        force.addEventListener('click', () => { void navigateTo(server.id, server.label) })
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') { event.preventDefault(); save.click() }
        })
      }
      box.querySelector('.msg').textContent = message
      box.querySelector('.force').style.display = allowForce === true ? '' : 'none'
      box.hidden = false
      const input = box.querySelector('input')
      if (input !== null) input.focus()
    }

    const isLoopbackHost = (hostname) =>
      hostname === 'localhost' || hostname === '::1' || hostname.startsWith('127.')

    const attemptSwitch = async (server, itemEl) => {
      if (server.builtin === true) {
        const target = parseHttpUrl(server.url)
        if (desktopBridge() !== null) {
          /* 桌面壳：「本机」行语义 = 回家——内嵌中点击切回本机（远程会话后台保活），
             否则提示已在本机。 */
          if (isRemoteVisible()) { minimizeRemote(); closeHost(); return }
          toast(L('已在本机（当前实例）', 'Already on this instance'))
          return
        }
        if (target !== null && target.origin === location.origin) {
          toast(L('已在本机（当前实例）', 'Already on this instance'))
          return
        }
        /* 防呆：从手机 / 转发器地址打开面板时，「本机」的回环地址在该设备
           不可达（127.0.0.1 指向手机自己）——提示而不是白屏。 */
        if (target !== null && isLoopbackHost(target.hostname) && !isLoopbackHost(location.hostname)) {
          toast(L('「本机」是回环地址，从当前设备（' + location.host + '）不可达——请直接用当前地址访问',
            'The local entry is a loopback address, unreachable from ' + location.host))
          return
        }
      }
      if (desktopBridge() !== null) {
        const origin = parseHttpUrl(server.url)?.origin
        if (origin !== undefined && remoteSessions.has(origin)) {
          closeHost()
          activateSession(origin)
          return
        }
      }
      if (server.tokenSource?.type === 'manual' && server.hasToken !== true && !server.builtin) {
        /* 从没存过 key：直接弹补录框，省一次注定失败的预检。 */
        setBadge(itemEl, 'no-token', stateText({ reason: 'no-token' }))
        showKeyBox(server, itemEl, L('先粘贴该实例的 key（从对方「手机访问」分享 URL 复制）', 'Paste this instance\'s key first (from its phone-access share URL)'), false)
        return
      }
      setBadge(itemEl, 'wait', '…')
      const seq = listSeq
      let result
      try {
        result = await fetchJson('/titlebar-tools/server-switcher/preflight?id=' + encodeURIComponent(server.id))
      } catch (error) {
        setBadge(itemEl, 'error', '✗')
        toast(String(error?.message ?? error))
        return
      }
      if (seq !== listSeq) return
      setBadge(itemEl, stateOf(result), stateText(result))
      if (result.ok === true) {
        try { await navigateTo(server.id, server.label) } catch (error) { toast(String(error?.message ?? error)) }
        return
      }
      const hint = result.hint ?? result.error ?? L('预检失败', 'Preflight failed')
      if (server.tokenSource?.type === 'manual' && (result.reason === 'auth' || result.reason === 'no-token')) {
        showKeyBox(server, itemEl, hint, result.reason === 'auth')
      } else {
        toast(hint)
      }
    }

    /* ---- 新增 / 编辑表单 ---- */
    const showForm = (server) => {
      editingId = server?.id ?? null
      formKeyKind = 'token'
      const isLog = server?.tokenSource?.type === 'logfile'
      formEl.elements.label.value = server?.label ?? ''
      formEl.elements.url.value = server?.url ?? ''
      formEl.elements.token.value = ''
      formEl.elements.token.placeholder = L(
        server !== undefined && server !== null && server.hasToken === true
          ? '已保存 ' + String(server.tokenPreview ?? '') + ' —— 留空保持不变'
          : '43 字符 token / 稳定收藏 key（粘贴链接自动提取）',
        server !== undefined && server !== null && server.hasToken === true
          ? 'Saved ' + String(server.tokenPreview ?? '') + ' — leave blank to keep'
          : '43-char token or stable key (auto-extracted)')
      formEl.elements.type.value = isLog ? 'logfile' : 'manual'
      formEl.elements.path.value = server?.tokenSource?.path ?? ''
      formEl.elements.pattern.value = server?.tokenSource?.pattern ?? ''
      formEl.elements.smart.value = ''
      syncFormType()
      formEl.hidden = false
      /* 新增：焦点给智能识别区（贴一段就能开填）；编辑：焦点给名称。 */
      if (server === undefined || server === null) formEl.elements.smart.focus()
      else formEl.elements.label.focus()
    }
    const syncFormType = () => {
      const isLog = formEl.elements.type.value === 'logfile'
      /* common 恒显；manual（key 输入框）仅手动型显示；logfile 两行仅日志型显示。 */
      for (const row of formEl.querySelectorAll('[data-for]')) {
        const kind = row.dataset.for
        const show = kind === 'common' ? true : kind === 'logfile' ? isLog : !isLog
        row.style.display = show ? '' : 'none'
      }
    }

    const collectFormEntry = () => {
      let urlText = formEl.elements.url.value.trim()
      /* 智能粘贴：地址框里贴完整分享 URL → 顺手提取 key 并清成纯地址；
         稳定收藏链接（…/mobile-entry?key=…）→ 地址剥回 host、key 记为
         entry 类型（连接时先打对方跳板换当时 token）。 */
      /* key 框兜底：手工键入 / 早期粘进的完整分享 URL 也剥成纯 token。 */
      let token = extractTokenFromPaste(formEl.elements.token.value) ?? formEl.elements.token.value.trim()
      const asUrl = parseHttpUrl(urlText.startsWith('http') ? urlText : 'http://' + urlText)
      if (token === '' && asUrl !== null) {
        const isEntryUrl = asUrl.pathname.includes('/titlebar-tools/mobile-entry')
        const fromUrl = asUrl.searchParams.get(isEntryUrl ? 'key' : 'token')
        if (typeof fromUrl === 'string' && fromUrl !== '') {
          token = fromUrl
          if (isEntryUrl) formKeyKind = 'entry'
        }
      }
      /* 地址里粘进整条链接的兜底：剥掉跳板路径，只留 host[:port]。 */
      urlText = urlText.replace(/\/titlebar-tools\/mobile-entry.*$/i, '')
      /* 稳定收藏 kind 去留：① 本次粘贴过稳定链接（formKeyKind）→ entry；
         ② 编辑既有 entry 条目且 key 留空（留空 = 保持已存 key，kind 随之
         保持）；键入 / 粘贴普通 token → 不带 kind，落盘即降级回进程
         token（宿主半按显式值生效，省略 = 剥掉）。 */
      const stored = editingId !== null ? (currentList?.servers ?? []).find(s => s.id === editingId) : undefined
      const keepEntryKind = formKeyKind === 'entry'
        || (token === '' && stored?.tokenSource?.kind === 'entry')
      const entry = {
        label: formEl.elements.label.value.trim(),
        url: urlText.replace(/[?#].*$/, '').replace(/\/+$/, ''),
        tokenSource: { type: formEl.elements.type.value, ...(keepEntryKind ? { kind: 'entry' } : {}) },
      }
      formKeyKind = 'token'
      if (entry.tokenSource.type === 'logfile') {
        entry.tokenSource.path = formEl.elements.path.value.trim()
        const pattern = formEl.elements.pattern.value.trim()
        if (pattern !== '') entry.tokenSource.pattern = pattern
      } else if (token !== '') {
        entry.token = token
      }
      if (editingId !== null) entry.id = editingId
      return entry
    }

    const saveForm = async (event) => {
      event.preventDefault()
      const entry = collectFormEntry()
      if (entry.url === '') { toast(L('地址不能为空', 'Address is required')); return }
      if (entry.tokenSource.type === 'logfile' && entry.tokenSource.path === '') {
        toast(L('logfile 需要日志路径', 'Log path is required for logfile type'))
        return
      }
      /* 清单没加载成功时拒绝保存：保存是整表 PUT，空基底会把已存条目
         全部清掉（「加一条丢全部」的隐形坑）。 */
      if (currentList === null) {
        toast(L('清单尚未加载成功——先关掉面板重新打开再保存，否则会清掉已存条目',
          'The list has not loaded; reopen the panel before saving'))
        return
      }
      const servers = (currentList?.servers ?? []).filter(s => s.id !== editingId).map(s => ({ ...s }))
      servers.push(entry)
      try {
        const result = await fetchJson('/titlebar-tools/server-switcher', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ servers }),
        })
        if (result.dropped > 0) toast(L('有 ' + String(result.dropped) + ' 条非法条目被跳过', result.dropped + ' invalid entries skipped'))
        formEl.hidden = true
        editingId = null
        await reloadList()
      } catch (error) {
        toast(L('保存失败：', 'Save failed: ') + String(error?.message ?? error))
      }
    }

    const deleteServer = async (server) => {
      if (!window.confirm(L('删除服务器「' + server.label + '」？', 'Delete server "' + server.label + '"?'))) return
      /* 同 saveForm：清单未加载时整表 PUT 会清掉全部条目。 */
      if (currentList === null) {
        toast(L('清单尚未加载成功，无法删除', 'The list has not loaded; cannot delete'))
        return
      }
      const servers = (currentList?.servers ?? []).filter(s => s.id !== server.id).map(s => ({ ...s }))
      try {
        await fetchJson('/titlebar-tools/server-switcher', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ servers }),
        })
        await reloadList()
      } catch (error) {
        toast(L('删除失败：', 'Delete failed: ') + String(error?.message ?? error))
      }
    }

    /* ---- 清单渲染 ---- */
    const renderItem = (server) => {
      const item = document.createElement('div')
      item.className = 'dsh-ss-item' + (server.builtin === true ? ' builtin' : '')
      item.dataset.id = server.id
      /* 行容器：主行与操作按钮同住一行（按钮常驻占位、悬浮淡入），
         避免 hover 时按钮从下方弹出把整列列表顶得晃动。 */
      const rowEl = document.createElement('div')
      rowEl.className = 'dsh-ss-row'
      const main = document.createElement('button')
      main.type = 'button'
      main.className = 'main'
      const lbl = document.createElement('span')
      lbl.className = 'lbl'
      lbl.textContent = server.label
      /* 行首类型 icon：📄 日志 / 🏠 本机 / ⭐ 稳定收藏 / 🔑 手动 key / 🔒 无 key。 */
      const ico = document.createElement('span')
      ico.className = 'ico'
      ico.textContent = server.tokenSource?.type === 'logfile' ? '📄'
        : server.tokenSource?.type === 'host' ? '🏠'
          : server.tokenSource?.kind === 'entry' && server.hasToken === true ? '⭐'
            : server.hasToken === true ? '🔑' : '🔒'
      const addr = document.createElement('span')
      addr.className = 'addr'
      const host = parseHttpUrl(server.url)?.host ?? server.url
      addr.textContent = host
      const src = document.createElement('span')
      src.className = 'src'
      src.textContent = server.tokenSource?.type === 'logfile' ? 'log'
        : server.tokenSource?.type === 'host' ? 'host'
          : server.tokenSource?.kind === 'entry' && server.hasToken === true ? '⭐'
            : server.hasToken === true ? 'key' : L('无key', 'no key')
      const srcTitle = server.tokenSource?.type === 'logfile'
        ? L('token 取自本机日志文件', 'Token read from a local log file')
        : server.tokenSource?.type === 'host'
          ? L('本宿主进程 token（自动）', 'This host\'s process token (automatic)')
          : server.tokenSource?.kind === 'entry' && server.hasToken === true
            ? L('稳定收藏 key：预检 / 连接先打对方跳板换当时 token，对方重启不失效', 'Stable favorite key: preflight/connect exchange it via the target trampoline; survives restarts')
            : server.hasToken === true
              ? L('手动保存的 key', 'Manually saved key')
              : L('尚未保存 key', 'No key saved yet')
      src.title = srcTitle
      ico.title = srcTitle
      const badge = document.createElement('span')
      badge.className = 'badge'
      badge.dataset.state = 'wait'
      badge.textContent = '…'
      main.append(ico, lbl, addr, src, badge)
      main.addEventListener('click', () => { void attemptSwitch(server, item) })
      rowEl.appendChild(main)
      if (server.builtin !== true) {
        const ops = document.createElement('span')
        ops.className = 'ops'
        const edit = document.createElement('button')
        edit.type = 'button'
        edit.className = 'edit'
        edit.textContent = '✎'
        edit.title = L('编辑', 'Edit')
        edit.addEventListener('click', () => {
          for (const other of listEl.querySelectorAll('.dsh-ss-key')) other.hidden = true
          showForm(server)
        })
        const del = document.createElement('button')
        del.type = 'button'
        del.className = 'del'
        del.textContent = '✕'
        del.title = L('删除', 'Delete')
        del.addEventListener('click', () => { void deleteServer(server) })
        ops.append(edit, del)
        rowEl.appendChild(ops)
      }
      item.appendChild(rowEl)
      return item
    }

    const renderList = () => {
      listEl.replaceChildren()
      if (currentList === null) return
      const all = [currentList.local, ...(currentList.servers ?? [])]
      for (const server of all) {
        const item = renderItem(server)
        listEl.appendChild(item)
        void preflightBadge(server, item)
      }
    }

    const reloadList = async () => {
      const seq = ++listSeq
      try {
        const data = await fetchJson('/titlebar-tools/server-switcher')
        if (seq !== listSeq) return
        currentList = data
        renderList()
      } catch (error) {
        if (seq !== listSeq) return
        const item = document.createElement('div')
        item.className = 'dsh-ss-empty'
        item.textContent = L('清单读取失败：', 'Failed to load list: ') + String(error?.message ?? error)
        listEl.replaceChildren(item)
      }
    }

    /* ---- 面板骨架（首次打开时构建） ---- */
    const buildPanel = () => {
      if (panel !== null) return
      panel = document.createElement('div')
      panel.className = 'dsh-ss-panel'
      panel.setAttribute('role', 'dialog')
      panel.setAttribute('aria-label', L('服务器切换', 'Server switcher'))
      panel.hidden = true
      panel.innerHTML = [
        '<div class="dsh-ss-head">',
        '  <div class="t"></div>',
        '  <div class="s"></div>',
        '  <button type="button" class="x">✕</button>',
        '</div>',
        '<div class="dsh-ss-list"></div>',
        '<div class="dsh-ss-tools">',
        '  <button type="button" class="add"></button>',
        '  <button type="button" class="import"></button>',
        '  <button type="button" class="export"></button>',
        '  <input type="file" accept=".json,application/json" hidden />',
        '</div>',
        '<form class="dsh-ss-form" hidden></form>',
        '<div class="dsh-ss-foot"></div>',
      ].join('')
      panel.querySelector('.t').textContent = L('❤ 服务器切换', '❤ Server switcher')
      panel.querySelector('.s').textContent = L('换心不换皮 · 同一窗口连接其他 DSH 实例', 'Same window, different DSH instance')
      panel.querySelector('.x').title = L('关闭', 'Close')
      listEl = panel.querySelector('.dsh-ss-list')
      fileEl = panel.querySelector('input[type=file]')
      const addBtn = panel.querySelector('.add')
      addBtn.textContent = L('＋ 新增', '＋ Add')
      const importBtn = panel.querySelector('.import')
      importBtn.textContent = L('导入', 'Import')
      const exportBtn = panel.querySelector('.export')
      exportBtn.textContent = L('导出', 'Export')
      panel.querySelector('.dsh-ss-foot').textContent = L(
        '清单与 key 仅存本机 ~/.dsh/server-switcher.json · 本功能仅桌面版 · 返回 = 顶部胶囊关层',
        'List & keys stay in ~/.dsh/server-switcher.json · desktop only · return via the top pill')

      /* 表单骨架。 */
      const form = panel.querySelector('form')
      formEl = form
      const field = (forWhat, label, inner) => '<div class="fl" data-for="' + forWhat + '"><label>' + label + '</label>' + inner + '</div>'
      form.innerHTML =
        field('common', L('智能识别', 'Smart paste'), '<textarea name="smart" rows="2" placeholder="'
          + L('整段粘到这里：分享 URL / 稳定收藏链接（…/mobile-entry?key=…）/ 官方「远程连接」登录链接（…?token=…），或包含 IP / 端口 / key 的任意文字——自动拆填下方各项',
            'Paste a whole blob here: a share URL, stable link, the official Remote connection login link (?token=…), or any text containing host / port / key — fields below fill automatically')
          + '"></textarea>')
        + field('common', L('名称', 'Name'), '<input name="label" type="text" maxlength="60" placeholder="' + L('如：办公室服务器', 'e.g. Office server') + '" />')
        + field('common', L('地址', 'Address'), '<input name="url" type="text" placeholder="192.168.1.10:3080" />')
        + field('manual', L('key', 'Key'), '<input name="token" type="text" autocomplete="off" spellcheck="false" placeholder="" />')
        + field('common', L('key 来源', 'Key source'),
          '<select name="type"><option value="manual">' + L('手动粘贴', 'Manual paste') + '</option><option value="logfile">' + L('本机日志文件', 'Local log file') + '</option></select>')
        + field('logfile', L('日志路径', 'Log path'), '<input name="path" type="text" placeholder="~/.dsh/scripts/dsh-web-xxx.log" />')
        + field('logfile', L('提取正则', 'Extract regex'), '<input name="pattern" type="text" placeholder="token=([A-Za-z0-9_\\-]+)" />')
        + '<div class="fl row"><button type="submit">' + L('保存', 'Save') + '</button><button type="button" class="cancel">' + L('取消', 'Cancel') + '</button></div>'
      form.addEventListener('submit', (event) => { void saveForm(event) })
      form.querySelector('.cancel').addEventListener('click', () => { form.hidden = true; editingId = null })
      form.elements.type.addEventListener('change', syncFormType)

      /* 智能粘贴——地址框：贴完整分享 URL（http://192.0.2.10:3080/?token=…）
         一发全拆：地址归一成 host:port（去协议 / 查询 / 尾斜杠，与占位示例
         同形）、key 即时回填进 key 框（保存前可见可改）、名称空着时用 host
         预填；识别不了的文本不拦截，原样落下。 */
      form.elements.url.addEventListener('paste', (event) => {
        const text = event.clipboardData?.getData('text')
        const value = typeof text === 'string' ? text.trim() : ''
        if (value === '') return
        const parsed = parseHttpUrl(value.startsWith('http') ? value : 'http://' + value)
        if (parsed === null) return
        event.preventDefault()
        /* 稳定收藏链接：路径是跳板，地址只取 host，key 记 entry 类型。 */
        const isEntry = parsed.pathname.includes('/titlebar-tools/mobile-entry')
        let base = isEntry ? parsed.host : parsed.host + parsed.pathname.replace(/\/+$/, '')
        if (base === '') base = parsed.host
        formEl.elements.url.value = base
        const token = parsed.searchParams.get(isEntry ? 'key' : 'token')
        if (typeof token === 'string' && token !== '') {
          formEl.elements.token.value = token
          formKeyKind = isEntry ? 'entry' : 'token'
          toast(isEntry
            ? L('已识别稳定收藏链接：' + base + '（key 重启不失效）', 'Recognized stable link: ' + base)
            : L('已提取地址 ' + base + ' 与 key', 'Extracted ' + base + ' and the key'))
        } else {
          toast(L('已识别地址：' + base, 'Recognized: ' + base))
        }
        if (formEl.elements.label.value.trim() === '') formEl.elements.label.value = parsed.host
      })
      /* 智能粘贴——key 框：贴完整分享 URL 自动剥出纯 token，
         避免整条 URL 被当 key 存进去（与清单行内补录同规则）。 */
      form.elements.token.addEventListener('paste', (event) => {
        const text = event.clipboardData?.getData('text')
        const info = extractKeyInfoFromPaste(typeof text === 'string' ? text : '')
        if (info === null) return
        event.preventDefault()
        formEl.elements.token.value = info.key
        formKeyKind = info.kind
      })
      /* 智能识别区：独立的大段文字入口——粘贴内容原样落进框里（可复查、
        可改、可再识别），解析结果只落下方字段，不清原文；回车 = 确认
        拆解并把焦点交给名称框（再回车即保存）；失焦也补一次拆解。
        识别不了的内容原样保留，等修改。 */
      const smartEl = form.elements.smart
      const applySmartResult = (found) => {
        if (found.addr !== null) {
          formEl.elements.url.value = found.addr
          if (formEl.elements.label.value.trim() === '') formEl.elements.label.value = found.addr
        }
        if (found.token !== null) {
          formEl.elements.token.value = found.token
          if (found.kind === 'entry') formKeyKind = 'entry'
        }
        const parts = []
        if (found.addr !== null) parts.push(found.addr)
        if (found.token !== null) parts.push(found.kind === 'entry' ? L('稳定收藏 key ✓', 'stable key ✓') : L('key ✓', 'key ✓'))
        toast(L('已识别：' + parts.join(' · '), 'Recognized: ' + parts.join(' · ')))
      }
      const trySmart = (text) => {
        const found = extractServerFromText(text)
        if (found === null) return false
        applySmartResult(found)
        return true
      }
      smartEl.addEventListener('paste', (event) => {
        /* 不 preventDefault：原文落进识别区，解析结果填下方字段。 */
        const text = event.clipboardData?.getData('text')
        const found = extractServerFromText(typeof text === 'string' ? text : '')
        if (found === null) return
        applySmartResult(found)
      })
      smartEl.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          if (trySmart(smartEl.value)) formEl.elements.label.focus()
        }
      })
      smartEl.addEventListener('blur', () => { trySmart(smartEl.value) })

      panel.querySelector('.x').addEventListener('click', close)
      addBtn.addEventListener('click', () => {
        for (const other of listEl.querySelectorAll('.dsh-ss-key')) other.hidden = true
        showForm(undefined)
      })
      exportBtn.addEventListener('click', () => {
        const a = document.createElement('a')
        a.href = '/titlebar-tools/server-switcher/export'
        a.download = 'server-switcher.json'
        document.body.appendChild(a)
        a.click()
        a.remove()
      })
      importBtn.addEventListener('click', () => { fileEl.value = ''; fileEl.click() })
      fileEl.addEventListener('change', async () => {
        const file = fileEl.files?.[0]
        if (file === undefined || file === null) return
        try {
          const parsed = JSON.parse(await file.text())
          const servers = Array.isArray(parsed?.servers) ? parsed.servers : []
          if (servers.length === 0) { toast(L('文件里没有 servers 数组', 'No servers array in file')); return }
          const current = currentList?.servers?.length ?? 0
          if (!window.confirm(L('导入 ' + String(servers.length) + ' 条，覆盖现有 ' + String(current) + ' 条？', 'Import ' + String(servers.length) + ' entries, replacing ' + String(current) + '?'))) return
          await fetchJson('/titlebar-tools/server-switcher', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ servers }),
          })
          await reloadList()
          toast(L('已导入', 'Imported'))
        } catch (error) {
          toast(L('导入失败：', 'Import failed: ') + String(error?.message ?? error))
        }
      })
      if (mountEl !== null) {
        /* 嵌入连接中心：静态化挂在宿主分区里，定位 / 关闭都归宿主壳层。 */
        panel.classList.add('dsh-ss-embed')
        mountEl.appendChild(panel)
      } else {
        document.body.appendChild(panel)
      }
    }

    const open = async () => {
      if (desktopBridge() === null) return
      if (Settings !== null && !Settings.isEnabled('switch')) return
      /* 嵌入模式：外部入口（远程胶囊 / 命令面板 / 菜单）只请求宿主打开
         整个连接中心，模块自身不再独立开面板。 */
      if (embedded) { if (onShow !== null) onShow(); return }
      buildPanel()
      if (panelOpen) { close(); return }
      await activate()
    }

    /** 激活：刷新清单 + 并行预检 + 回程 URL。嵌入模式下由宿主（连接
        中心）在分区可见时调用；独立模式下由 open() 内部调用。 */
    const activate = async () => {
      if (desktopBridge() === null) return
      if (Settings !== null && !Settings.isEnabled('switch')) return
      buildPanel()
      panelOpen = true
      cachedReturn = undefined
      panel.hidden = false
      syncPanelBackdrop()
      if (!embedded) {
        onDocPointerDown = (event) => {
          if (panelOpen && !panel.contains(event.target) && !(buttonEl !== null && buttonEl.contains(event.target))) close()
        }
        onDocKeyDown = (event) => {
          if (event.key === 'Escape' && panelOpen) { event.stopPropagation(); close() }
        }
        document.addEventListener('pointerdown', onDocPointerDown, true)
        document.addEventListener('keydown', onDocKeyDown, true)
      }
      await reloadList()
      void currentReturnUrl()
    }

    const close = () => {
      if (!panelOpen) return
      panelOpen = false
      syncPanelBackdrop()
      listSeq++
      if (onDocPointerDown !== null) { document.removeEventListener('pointerdown', onDocPointerDown, true); onDocPointerDown = null }
      if (onDocKeyDown !== null) { document.removeEventListener('keydown', onDocKeyDown, true); onDocKeyDown = null }
      if (panel !== null) panel.hidden = true
      if (formEl !== null) { formEl.hidden = true }
      editingId = null
    }

    /** 嵌入模式的整体关闭：服务器分区只是宿主连接中心的下半，模块
        close() 只藏自己的面板——宿主的手机访问（二维码）分区仍开着，
        且 z:1150 压在内嵌层（z:1145）之上。切走 / 「本机」行返回前请求
        宿主把整个连接中心关掉；非嵌入模式退回自身 close()。 */
    const closeHost = () => {
      if (embedded && onHide !== null) { try { onHide() } catch { /* 忽略 */ } return }
      close()
    }

    /* ============ 装配 ============ */

    const syncEnabled = () => {
      const enabled = Settings?.isEnabled('switch') ?? true
      /* 嵌入模式：连接按钮还承载手机访问，功能关闭只藏宿主的服务器分区，
         不藏按钮本身。 */
      if (!embedded && buttonEl !== null) buttonEl.toggleAttribute('data-ctb-feat-off', !enabled)
      if (enabled) mountPill()
      else { unmountPill(); closeRemote() }
    }

    const init = (ctx, settings, prefs) => {
      Ctx = ctx
      Settings = settings
      Prefs = prefs ?? null
      captureBackParam()
      /* 换心不换皮 = 桌面壳专属：web / PWA 不提供（整页导航在浏览器里只是
         普通跳页，撑不起「同一窗口换心」的产品承诺；内嵌 guest 里也不
         出现，避免套娃切换）。按钮 / 面板 / 菜单与命令面板入口全部不挂。 */
      if (desktopBridge() === null) return
      buttonEl = document.createElement('button')
      buttonEl.type = 'button'
      buttonEl.className = 'dsh-ctb-switch'
      buttonEl.innerHTML = HEART_SVG
      buttonEl.title = L('服务器切换 · 换心不换皮', 'Server switcher')
      buttonEl.addEventListener('click', () => { void open() })
      window.__dshServerSwitch = { open: () => { void open() }, close, closeRemote }
      ctx.effect(() => {
        syncEnabled()
        const stop = settings?.subscribe(() => {
          syncEnabled()
          if (!(settings?.isEnabled('switch') ?? true)) close()
        })
        return () => {
          if (typeof stop === 'function') stop()
          close()
          closeRemote()
          unmountPill()
          try { panel?.remove() } catch { /* 忽略 */ }
          panel = null
          try { buttonEl?.remove() } catch { /* 忽略 */ }
          delete window.__dshServerSwitch
        }
      }, 'server-switcher: pill + panel + titlebar button')
    }

    /** 嵌入连接中心：宿主提供按钮（远程态 ↩ 角标挂它身上）与分区容器，
        并约定 onShow——此后外部 open()（菜单 / 命令面板 / 远程胶囊）
        一律经 onShow 请求宿主打开整个连接中心。 */
    const embed = (opts) => {
      try { buttonEl?.remove() } catch { /* 忽略 */ }
      buttonEl = opts?.button ?? null
      mountEl = opts?.mount ?? null
      onShow = typeof opts?.onShow === 'function' ? opts.onShow : null
      onHide = typeof opts?.onHide === 'function' ? opts.onHide : null
      embedded = true
      if (panel !== null && mountEl !== null) {
        panel.classList.add('dsh-ss-embed')
        mountEl.appendChild(panel)
      }
    }

    return { init, embed, activate, close, supported: () => desktopBridge() !== null, parseAlertProbe, appendHashParam, REMOTE_WCO_ALIGN_SCRIPT }
  },
})
