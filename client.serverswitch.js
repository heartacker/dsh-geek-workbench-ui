;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.serverswitch.js',
  factory() {
    /* ============ 服务器切换（「换心不换皮」）客户端半 ============
       - 标题栏 ❤️ 按钮 → 面板：内置「本机」项 + 用户清单（读写宿主半
         /titlebar-tools/server-switcher* 路由），逐行预检徽标，点击即切换；
       - 切换 = location.assign(带 token 的目标 URL)。回程信息走 hash
         （dsh-back=…）：已实测 DSH 认证 303 的 Location='./' 会丢弃查询
         参数，但浏览器规范保证 hash 片段在重定向后保留；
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

    let Ctx = null
    let Settings = null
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
    let onDocPointerDown = null
    let onDocKeyDown = null
    let editingId = null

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
        if (target !== null && target.origin === location.origin) {
          setBadge(itemEl, 'here', L('当前', 'current'))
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

    const navigateTo = async (id) => {
      const resolved = await fetchJson('/titlebar-tools/server-switcher/resolve?id=' + encodeURIComponent(id))
      const target = parseHttpUrl(resolved.url)
      if (target === null) { toast(L('解析跳转地址失败', 'Failed to resolve target URL')); return }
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
        input.placeholder = L('粘贴新 key 或完整分享 URL（http://…/?token=…）', 'Paste new key or full share URL')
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
          const token = extractTokenFromPaste(input.value)
          if (token === null) { toast(L('没识别出 key（43 字符 token 或带 token= 的 URL）', 'No key recognized')); input.focus(); return }
          save.disabled = true
          try {
            const servers = (currentList?.servers ?? []).map(s => (s.id === server.id ? { ...s, token } : s))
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
        force.addEventListener('click', () => { void navigateTo(server.id) })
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
        try { await navigateTo(server.id) } catch (error) { toast(String(error?.message ?? error)) }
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
      const isLog = server?.tokenSource?.type === 'logfile'
      formEl.elements.label.value = server?.label ?? ''
      formEl.elements.url.value = server?.url ?? ''
      formEl.elements.token.value = ''
      formEl.elements.token.placeholder = L(
        server !== undefined && server !== null && server.hasToken === true
          ? '已保存 ' + String(server.tokenPreview ?? '') + ' —— 留空保持不变'
          : '43 字符 token（粘贴分享 URL 自动提取）',
        server !== undefined && server !== null && server.hasToken === true
          ? 'Saved ' + String(server.tokenPreview ?? '') + ' — leave blank to keep'
          : '43-char token (auto-extracted from a share URL)')
      formEl.elements.type.value = isLog ? 'logfile' : 'manual'
      formEl.elements.path.value = server?.tokenSource?.path ?? ''
      formEl.elements.pattern.value = server?.tokenSource?.pattern ?? ''
      syncFormType()
      formEl.hidden = false
      formEl.elements.label.focus()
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
      const urlText = formEl.elements.url.value.trim()
      /* 智能粘贴：地址框里贴完整分享 URL → 顺手提取 key 并清成纯地址。 */
      let token = formEl.elements.token.value.trim()
      const asUrl = parseHttpUrl(urlText.startsWith('http') ? urlText : 'http://' + urlText)
      if (token === '' && asUrl !== null) {
        const fromUrl = asUrl.searchParams.get('token')
        if (typeof fromUrl === 'string' && fromUrl !== '') token = fromUrl
      }
      const entry = {
        label: formEl.elements.label.value.trim(),
        url: urlText.replace(/[?#].*$/, '').replace(/\/+$/, ''),
        tokenSource: { type: formEl.elements.type.value },
      }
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
      const main = document.createElement('button')
      main.type = 'button'
      main.className = 'main'
      const lbl = document.createElement('span')
      lbl.className = 'lbl'
      lbl.textContent = server.label
      const addr = document.createElement('span')
      addr.className = 'addr'
      const host = parseHttpUrl(server.url)?.host ?? server.url
      addr.textContent = host
      const src = document.createElement('span')
      src.className = 'src'
      src.textContent = server.tokenSource?.type === 'logfile' ? 'log'
        : server.tokenSource?.type === 'host' ? 'host'
          : server.hasToken === true ? 'key' : L('无key', 'no key')
      src.title = server.tokenSource?.type === 'logfile'
        ? L('token 取自本机日志文件', 'Token read from a local log file')
        : server.tokenSource?.type === 'host'
          ? L('本宿主进程 token（自动）', 'This host\'s process token (automatic)')
          : server.hasToken === true
            ? L('手动保存的 key', 'Manually saved key')
            : L('尚未保存 key', 'No key saved yet')
      const badge = document.createElement('span')
      badge.className = 'badge'
      badge.dataset.state = 'wait'
      badge.textContent = '…'
      main.append(lbl, addr, src, badge)
      main.addEventListener('click', () => { void attemptSwitch(server, item) })
      item.appendChild(main)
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
        item.appendChild(ops)
      }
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
        '清单与 key 仅存本机 ~/.dsh/server-switcher.json · 切换后对方页面顶部出现「返回」胶囊',
        'List & keys stay in ~/.dsh/server-switcher.json · a return pill appears on the target page')

      /* 表单骨架。 */
      const form = panel.querySelector('form')
      formEl = form
      const field = (forWhat, label, inner) => '<div class="fl" data-for="' + forWhat + '"><label>' + label + '</label>' + inner + '</div>'
      form.innerHTML =
        field('common', L('名称', 'Name'), '<input name="label" type="text" maxlength="60" placeholder="' + L('公司207 / 本机1673', 'Office 207') + '" />')
        + field('common', L('地址', 'Address'), '<input name="url" type="text" placeholder="10.168.1.207:3080" />')
        + field('manual', L('key', 'Key'), '<input name="token" type="text" autocomplete="off" spellcheck="false" placeholder="" />')
        + field('common', L('key 来源', 'Key source'),
          '<select name="type"><option value="manual">' + L('手动粘贴', 'Manual paste') + '</option><option value="logfile">' + L('本机日志文件', 'Local log file') + '</option></select>')
        + field('logfile', L('日志路径', 'Log path'), '<input name="path" type="text" placeholder="~/.dsh/scripts/dsh-web-pgy-last.log" />')
        + field('logfile', L('提取正则', 'Extract regex'), '<input name="pattern" type="text" placeholder="token=([A-Za-z0-9_\\-]+)" />')
        + '<div class="fl row"><button type="submit">' + L('保存', 'Save') + '</button><button type="button" class="cancel">' + L('取消', 'Cancel') + '</button></div>'
      form.addEventListener('submit', (event) => { void saveForm(event) })
      form.querySelector('.cancel').addEventListener('click', () => { form.hidden = true; editingId = null })
      form.elements.type.addEventListener('change', syncFormType)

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
      document.body.appendChild(panel)
    }

    const open = async () => {
      if (Settings !== null && !Settings.isEnabled('switch')) return
      buildPanel()
      if (panelOpen) { close(); return }
      panelOpen = true
      cachedReturn = undefined
      panel.hidden = false
      onDocPointerDown = (event) => {
        if (panelOpen && !panel.contains(event.target) && !(buttonEl !== null && buttonEl.contains(event.target))) close()
      }
      onDocKeyDown = (event) => {
        if (event.key === 'Escape' && panelOpen) { event.stopPropagation(); close() }
      }
      document.addEventListener('pointerdown', onDocPointerDown, true)
      document.addEventListener('keydown', onDocKeyDown, true)
      await reloadList()
      void currentReturnUrl()
    }

    const close = () => {
      if (!panelOpen) return
      panelOpen = false
      listSeq++
      if (onDocPointerDown !== null) { document.removeEventListener('pointerdown', onDocPointerDown, true); onDocPointerDown = null }
      if (onDocKeyDown !== null) { document.removeEventListener('keydown', onDocKeyDown, true); onDocKeyDown = null }
      if (panel !== null) panel.hidden = true
      if (formEl !== null) { formEl.hidden = true }
      editingId = null
    }

    /* ============ 装配 ============ */

    const syncEnabled = () => {
      if (buttonEl !== null) buttonEl.toggleAttribute('data-ctb-feat-off', !(Settings?.isEnabled('switch') ?? true))
      if (Settings?.isEnabled('switch') ?? true) mountPill()
      else unmountPill()
    }

    const init = (ctx, settings) => {
      Ctx = ctx
      Settings = settings
      captureBackParam()
      buttonEl = document.createElement('button')
      buttonEl.type = 'button'
      buttonEl.className = 'dsh-ctb-switch'
      buttonEl.innerHTML = HEART_SVG
      buttonEl.title = L('服务器切换 · 换心不换皮', 'Server switcher')
      buttonEl.addEventListener('click', () => { void open() })
      window.__dshServerSwitch = { open: () => { void open() }, close }
      ctx.effect(() => {
        syncEnabled()
        const stop = settings?.subscribe(() => {
          syncEnabled()
          if (!(settings?.isEnabled('switch') ?? true)) close()
        })
        return () => {
          if (typeof stop === 'function') stop()
          close()
          unmountPill()
          try { panel?.remove() } catch { /* 忽略 */ }
          panel = null
          try { buttonEl?.remove() } catch { /* 忽略 */ }
          delete window.__dshServerSwitch
        }
      }, 'server-switcher: pill + panel + titlebar button')
    }

    return { init, button: () => buttonEl }
  },
})
