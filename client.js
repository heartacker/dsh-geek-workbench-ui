/**
 * Client half of @heartacker/dsh-geek-workbench-ui — 标题栏工作台。
 *
 * 职责：
 * 1. 控件条：标题栏右侧 [左栏][右栏][手机访问][主题][菜单]，fixed + no-drag，
 *    与 preload 标题菜单同规范。
 * 2. 会话 Tab 条 + 工作区下拉 + 监控面板 + 通知闭环 + Ctrl+Tab 快速切换器 + 输入历史。
 * 3. 下拉菜单：导航（ctx.layout：selectPanel/toggleSidebar）+ 外观（ctx.theme：
 *    浅色/深色/跟随系统）+ 聊天宽度五档 + 通知开关。
 *
 * 扩展：在 sections 数组里加一项即可挂自己的动作。
 */
;window.__ModuleLoader__.load({
  id: '@heartacker/dsh-geek-workbench-ui',
  factory(require) {
    /* 标题守卫：吞掉历史探针遗留 setInterval 的轮播写入（P0/5 …、V3-P…）。
       幽灵闭包无句柄可 clearInterval，HMR 也回收不了——在 setter 层挡掉，
       应用自身的会话标题写入不受影响。 */
    try {
      if (window.__dshCtbTitleGuard !== true) {
        window.__dshCtbTitleGuard = true
        const desc = Object.getOwnPropertyDescriptor(Document.prototype, 'title')
        if (desc !== undefined && typeof desc.set === 'function' && typeof desc.get === 'function') {
          Object.defineProperty(document, 'title', {
            configurable: true,
            get() { return desc.get.call(document) },
            set(value) {
              if (typeof value === 'string' && /^(P|V3-P)\d+\/\d+ /.test(value)) return
              desc.set.call(document, value)
            },
          })
          desc.set.call(document, 'DeepSeek Harness')
        }
      }
    } catch { /* 守卫失败不影响主体 */ }
    /* 模块装配：样式与聊天宽度拆为官方 chunk（client.styles.js / client.chatwidth.js），
       经 require.async 装载（文件名受 CLIENT_CHUNK 约束：扁平、包根、client.*.js）。 */
    return {
      inject: ['theme', 'layout', 'uiWorkspace', 'sessions', 'uiSession', 'sidebarRight', 'slots', 'locale'],
      async apply(ctx) {
        const { CSS } = await require.async('./client.styles.js')
        const chatWidth = await require.async('./client.chatwidth.js')
let PY = null
try { PY = await require.async('./client.pinyin.js') } catch { /* 拼音库缺失：仅原文匹配 */ }
        chatWidth.init(ctx)
        ctx.effect(() => {
          const root = document.documentElement
          if (!root.hasAttribute('data-windows-titlebar')) return undefined
          /* 兜底清理历史版本残留的 < 40px 标题栏高度，避免与 Windows 40px WCO 按钮区产生底部缺口。 */
          const curTbHeight = parseFloat(root.style.getPropertyValue('--dsh-windows-titlebar-height'))
          if (Number.isFinite(curTbHeight) && curTbHeight < 40) {
            root.style.setProperty('--dsh-windows-titlebar-height', '40px')
          }
          const element = document.createElement('style')
          element.setAttribute('data-plugin', '@heartacker/dsh-geek-workbench-ui')
          element.textContent = CSS
          document.head.appendChild(element)

          const bar = document.createElement('div')
          bar.className = 'dsh-ctb-bar'

          /* ---- 顶层按钮：主题 ---- */
          const themeButton = document.createElement('button')
          themeButton.type = 'button'
          themeButton.title = '切换浅色 / 深色主题'
          const syncThemeButton = () => {
            const scheme = ctx.theme.getTheme().active.colorScheme
            themeButton.textContent = scheme === 'dark' ? '☾ 深色' : '☀ 浅色'
            /* 自挂主题标记：深色专属描边校准等 CSS 作用域用。 */
            document.documentElement.dataset.ctbScheme = scheme
            syncMenuChecks()
          }
          themeButton.addEventListener('click', () => {
            const scheme = ctx.theme.getTheme().active.colorScheme
            ctx.theme.setTheme(scheme === 'dark' ? 'light' : 'dark')
          })

          /* ---- 聊天宽度（已收进 ☰ 菜单「宽度」节；dsh-chat-width 集成面）---- */
          const widthCheckItems = []
          const syncWidthButton = () => {
            const api = window.__dshChatWidth
            if (api === undefined) {
              for (const item of widthCheckItems) item.removeAttribute('data-on')
              return
            }
            const mode = api.activeMode()
            for (const item of widthCheckItems) {
              if (item.dataset.value === mode.id) item.setAttribute('data-on', '')
              else item.removeAttribute('data-on')
            }
          }

          /* ---- 顶层按钮：左右侧栏切换（VS Code 风格面板图标）----
             左栏走 ctx.layout.toggleSidebar；右栏走 ctx.sidebarRight.
             toggleExpanded()——与 Ctrl+Alt+B（sidebar.right.toggle）同一路径。
             图标内填充条亮度=栏可见性（暗=收起）。 */
          const PANEL_LEFT_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" stroke-width="1.2"/><rect class="pfill" x="2.4" y="3.4" width="2.6" height="9.2" rx="0.8" fill="currentColor"/><line x1="5.5" y1="2.5" x2="5.5" y2="13.5" stroke="currentColor" stroke-width="1.2"/></svg>'
          const PANEL_RIGHT_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" stroke-width="1.2"/><rect class="pfill" x="11" y="3.4" width="2.6" height="9.2" rx="0.8" fill="currentColor"/><line x1="10.5" y1="2.5" x2="10.5" y2="13.5" stroke="currentColor" stroke-width="1.2"/></svg>'
          const CHEVRON_SVG = '<svg width="9" height="9" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M3.2 1.6 L6.8 5 L3.2 8.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
          const sidebarLeftButton = document.createElement('button')
          sidebarLeftButton.type = 'button'
          sidebarLeftButton.innerHTML = PANEL_LEFT_SVG
          sidebarLeftButton.title = '切换左侧栏'
          sidebarLeftButton.setAttribute('aria-pressed', 'false')
          const sidebarRightButton = document.createElement('button')
          sidebarRightButton.type = 'button'
          sidebarRightButton.innerHTML = PANEL_RIGHT_SVG
          sidebarRightButton.title = '切换右侧栏（Ctrl+Alt+B）'
          sidebarRightButton.setAttribute('aria-pressed', 'false')
          const leftCollapsed = () => document.querySelector('[data-sidebar-collapsed]') !== null
          const syncSidebarButtons = () => {
            sidebarLeftButton.toggleAttribute('data-on', !leftCollapsed())
            sidebarLeftButton.setAttribute('aria-pressed', leftCollapsed() ? 'false' : 'true')
            const rightExpanded = ctx.sidebarRight.isExpanded()
            sidebarRightButton.toggleAttribute('data-on', rightExpanded)
            sidebarRightButton.setAttribute('aria-pressed', rightExpanded ? 'true' : 'false')
          }
          sidebarLeftButton.addEventListener('click', () => ctx.layout.toggleSidebar())
          sidebarRightButton.addEventListener('click', () => {
            if (ctx.sidebarRight.mounted.getSnapshot() === undefined) return
            ctx.sidebarRight.toggleExpanded()
          })
          const layoutObserver = new MutationObserver(() => { syncSidebarButtons(); placeTabsBurst() })
          layoutObserver.observe(document.body, { subtree: true, attributeFilter: ['data-sidebar-collapsed', 'data-rightbar-collapsed'] })
          syncSidebarButtons()

          /* ---- 菜单 ---- */
          const menu = document.createElement('div')
          menu.className = 'dsh-ctb-menu'
          menu.setAttribute('role', 'menu')
          menu.hidden = true
          const menuButton = document.createElement('button')
          menuButton.type = 'button'
          menuButton.textContent = '☰ 菜单'
          menuButton.title = '标题栏菜单'
          menuButton.setAttribute('aria-haspopup', 'menu')
          menuButton.setAttribute('aria-expanded', 'false')

          const closeMenu = () => {
            menu.hidden = true
            menuButton.setAttribute('aria-expanded', 'false')
          }
          const toggleMenu = () => {
            menu.hidden = !menu.hidden
            menuButton.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true')
            if (!menu.hidden) syncWidthButton()
          }
          menuButton.addEventListener('click', toggleMenu)

          /* ---- 顶层按钮：当前工作区（下拉切换本区会话）----
             侧栏隐藏时的常驻定位锚：按钮常显当前工作区名，
             点开下拉即可切换同工作区的会话。 */
          const wsButton = document.createElement('button')
          wsButton.type = 'button'
          wsButton.className = 'dsh-ctb-wsbtn'
          wsButton.title = '当前工作区 · 点击切换本区会话'
          wsButton.setAttribute('aria-haspopup', 'menu')
          /* 固定宽 + 图标：区名长短绝不挤后面的标签（布局内联保底） */
          wsButton.style.cssText = 'width:120px;height:28px;padding:0 8px;margin-right:4px;display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;border:0;background:transparent;font:inherit;font-size:12px;line-height:1;cursor:default;white-space:nowrap;-webkit-app-region:no-drag;'
          const wsIcon = document.createElement('span')
          wsIcon.className = 'dsh-ctb-wsbtn-ic'
          wsIcon.style.cssText = 'flex:0 0 auto;display:inline-flex;'
          wsIcon.innerHTML = '<svg width="12" height="12" viewBox="0 0 16 16" fill="none"><rect x="1" y="1" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.45"/><rect x="9" y="1" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.45"/><rect x="1" y="9" width="6" height="6" rx="1.5" fill="currentColor" opacity="0.45"/><rect x="9" y="9" width="6" height="6" rx="1.5" fill="currentColor"/></svg>'
          wsButton.appendChild(wsIcon)
          const wsName = document.createElement('span')
          wsName.className = 'dsh-ctb-wsname'
          wsName.style.cssText = 'flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;text-align:left;'
          wsName.textContent = '工作区'
          wsButton.appendChild(wsName)
          const wsCaret = document.createElement('span')
          wsCaret.className = 'dsh-ctb-wsbtn-caret'
          wsCaret.style.cssText = 'flex:0 0 auto;font-size:10px;opacity:0.7;'
          wsCaret.textContent = '▾'
          wsButton.appendChild(wsCaret)
          const wsMenu = document.createElement('div')
          wsMenu.className = 'dsh-ctb-wsmenu'
          wsMenu.setAttribute('role', 'menu')
          wsMenu.hidden = true
          const wsCurrentRow = () => {
            try {
              const rows = ctx.get('workspaces')?.list?.getSnapshot?.()?.items ?? []
              const list = ctx.sessions.list.getSnapshot()
              let cur
              for (const id of list.ids) {
                if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) { cur = id; break }
              }
              if (cur !== undefined && list.byId[cur]?.origin === 'subagent') cur = list.byId[cur].parentId ?? cur
              if (cur !== undefined) {
                for (const row of rows) {
                  if (Array.isArray(row?.sessionIds) && row.sessionIds.includes(cur)) return { row, cur }
                }
              }
              let best = null
              for (const row of rows) {
                if (best === null || (row.updatedAt ?? 0) > (best.updatedAt ?? 0)) best = row
              }
              return { row: best, cur }
            } catch { return { row: null, cur: undefined } }
          }
          /* 标题 = 当前会话名（探针幽灵被守卫吞掉后，应用只在切会话时写一次——
             这里随 sessions.list 持续同步，格式与应用原生一致，避免互踩）。 */
          const syncWinTitle = () => {
            try {
              const list = ctx.sessions.list.getSnapshot()
              let cur
              for (const id of list.ids) {
                if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) { cur = id; break }
              }
              if (cur !== undefined && list.byId[cur]?.origin === 'subagent') cur = list.byId[cur].parentId ?? cur
              const name = cur !== undefined ? (list.byId[cur]?.displayTitle ?? '') : ''
              const want = (typeof name === 'string' && name.length > 0 ? name + ' — ' : '') + 'DeepSeek Harness'
              if (document.title !== want) document.title = want
            } catch { /* 忽略 */ }
          }
          const updateWsButton = () => {
            const { row } = wsCurrentRow()
            wsName.textContent = typeof row?.title === 'string' && row.title.length > 0 ? row.title : '工作区'
            wsButton.title = (wsName.textContent ?? '') + ' · 点击切换本区会话'
            renderTabs() /* 区名宽窄变化 → 重排标签条 */
            syncWinTitle() /* 当前会话变了 → 标题跟着变 */
          }
          const closeWsMenu = () => { wsMenu.hidden = true }
          /* 双列级联：左 = 工作区列表，右 = 选中区的会话；打开时双双勾选当前。 */
          let wsMenuFocus = null
          const wsRowKey = (row) => (row === null || row === undefined)
            ? null
            : String(row.id ?? row.path ?? row.title ?? '')
          const renderWsMenu = () => {
            wsMenu.replaceChildren()
            const { row: curRow, cur } = wsCurrentRow()
            const list = ctx.sessions.list.getSnapshot()
            const status = ctx.uiSession.sessionStatus.getSnapshot()
            let rows = []
            try {
              rows = ctx.get('workspaces')?.list?.getSnapshot?.()?.items ?? []
            } catch { /* 服务不可用 */ }
            if (!Array.isArray(rows) || rows.length === 0) rows = curRow !== null ? [curRow] : []
            if (wsMenuFocus === null) wsMenuFocus = wsRowKey(curRow)
            let focusRow = null
            for (const row of rows) {
              if (wsRowKey(row) === wsMenuFocus) { focusRow = row; break }
            }
            if (focusRow === null) focusRow = curRow !== null ? curRow : (rows.length > 0 ? rows[0] : null)
            /* 左列：工作区（✓ 当前区，高亮 = 右列正在展示的区） */
            const cols = document.createElement('div')
            cols.style.cssText = 'display:flex;gap:4px;'
            const left = document.createElement('div')
            left.className = 'wcol-l'
            left.style.cssText = 'flex:0 0 172px;max-height:52vh;overflow-y:auto;border-right:0.5px solid var(--dsw-alias-border-l3);padding-right:4px;margin-right:-2px;'
            const lLabel = document.createElement('div')
            lLabel.className = 'label'
            lLabel.textContent = '工作区'
            left.appendChild(lLabel)
            const curKey = wsRowKey(curRow)
            for (const row of rows) {
              const key = wsRowKey(row)
              const item = document.createElement('button')
              item.type = 'button'
              item.className = 'item' + (key === wsMenuFocus ? ' ws-focus' : '')
              if (key === wsMenuFocus) item.style.background = 'var(--dsw-alias-interactive-bg-hover)'
              if (key === curKey) item.setAttribute('data-on', '')
              const check = document.createElement('span')
              check.className = 'check'
              check.textContent = '✓'
              const txt = document.createElement('span')
              txt.className = 'txt'
              txt.textContent = typeof row.title === 'string' && row.title.length > 0 ? row.title : '（未命名）'
              item.appendChild(check)
              item.appendChild(txt)
              item.addEventListener('click', () => {
                if (wsMenuFocus !== key) { wsMenuFocus = key; renderWsMenu() }
              })
              left.appendChild(item)
            }
            cols.appendChild(left)
            /* 右列：选中区的会话 */
            const right = document.createElement('div')
            right.className = 'wcol-r'
            right.style.cssText = 'flex:1 1 auto;min-width:0;max-height:52vh;overflow-y:auto;'
            const rLabel = document.createElement('div')
            rLabel.className = 'label'
            rLabel.textContent = '会话 · ' + (typeof focusRow?.title === 'string' && focusRow.title.length > 0 ? focusRow.title : '当前工作区')
            right.appendChild(rLabel)
            const ids = Array.isArray(focusRow?.sessionIds) ? focusRow.sessionIds : []
            let shown = 0
            for (const id of ids) {
              const summary = list.byId[id]
              if (summary === undefined || summary.origin === 'subagent') continue
              if (summary.blank === true && id !== cur) continue
              const running = status.get(id)?.running === true || summary.running === true
              const unread = status.get(id)?.completionUnread === true
              const item = document.createElement('button')
              item.type = 'button'
              item.className = 'item'
              if (id === cur) item.setAttribute('data-on', '')
              const check = document.createElement('span')
              check.className = 'check'
              check.textContent = '✓'
              const ic = document.createElement('span')
              ic.className = 'wic ' + (running ? 'run' : unread ? 'dot' : 'none')
              const txt = document.createElement('span')
              txt.className = 'txt'
              txt.textContent = summary.displayTitle ?? id
              item.appendChild(check)
              item.appendChild(ic)
              item.appendChild(txt)
              item.addEventListener('click', () => { closeWsMenu(); ctx.uiWorkspace.openSession(id) })
              right.appendChild(item)
              shown++
            }
            if (shown === 0) {
              const empty = document.createElement('div')
              empty.className = 'label'
              empty.textContent = '（本区暂无会话）'
              right.appendChild(empty)
            }
            cols.appendChild(right)
            wsMenu.appendChild(cols)
            /* 锚定在按钮正下方 */
            const rect = wsButton.getBoundingClientRect()
            wsMenu.style.left = String(Math.max(8, Math.min(rect.left, window.innerWidth - 500))) + 'px'
            wsMenu.style.top = String(rect.bottom + 6) + 'px'
            wsMenu.style.minWidth = '400px'
            wsMenu.style.maxWidth = '490px'
          }
          const toggleWsMenu = () => {
            wsMenu.hidden = !wsMenu.hidden
            if (!wsMenu.hidden) { wsMenuFocus = null; updateWsButton(); renderWsMenu() }
          }
          wsButton.addEventListener('click', toggleWsMenu)

          const checkItems = []
          const notifyCheckItems = []
          let notifyEnabled = true
          try { notifyEnabled = localStorage.getItem('dsh-ctb-notify') !== 'off' } catch { /* 忽略 */ }
          const syncMenuChecks = () => {
            const preference = ctx.theme.getTheme().preference
            for (const item of checkItems) {
              if (item.dataset.value === preference) item.setAttribute('data-on', '')
              else item.removeAttribute('data-on')
            }
            for (const item of notifyCheckItems) {
              if (notifyEnabled) item.setAttribute('data-on', '')
              else item.removeAttribute('data-on')
            }
          }

          /** 菜单分区定义：加自己的动作就在这里加一项。 */
          const sections = [
            { label: '导航', items: [
              { text: '回到对话', run: () => ctx.layout.selectPanel(null) },
              { text: '插件页', run: () => ctx.layout.selectPanel('plugins') },
              { text: '切换左侧栏', run: () => ctx.layout.toggleSidebar() },
              { text: '切换右侧栏（Ctrl+Alt+B）', run: () => {
                if (ctx.sidebarRight.mounted.getSnapshot() === undefined) return
                ctx.sidebarRight.toggleExpanded()
              } },
              { text: '浏览器打开 Web 版', run: async () => {
                /* host 半路由：经 dsh-app 代理转发（自动带会话 cookie）取回
                 * 带进程 token 的登录 URL，交给系统默认浏览器。 */
                try {
                  const response = await fetch('/titlebar-tools/web-url', { cache: 'no-store' })
                  if (!response.ok) throw new Error('HTTP ' + String(response.status))
                  const data = await response.json()
                  if (typeof data.url === 'string' && data.url.length > 0) window.open(data.url, '_blank', 'noopener')
                  else throw new Error('empty url')
                } catch (error) {
                  console.error('titlebar-tools: 打开 Web 版失败', error)
                }
              } },
              { text: '监控面板（运行/待看会话）', run: () => { toggleMonitor() } },
            ] },
            { label: '外观', items: [
              { text: '浅色', theme: 'light' },
              { text: '深色', theme: 'dark' },
              { text: '跟随系统', theme: 'system' },
            ] },
            { label: '宽度', items: [
              { text: '默认', width: 'default' },
              { text: '1080', width: '1080' },
              { text: '1200', width: '1200' },
              { text: '1440', width: '1440' },
              { text: '全宽', width: 'full' },
            ] },
            { label: '通知', items: [
              { text: '任务完成系统通知', notify: true },
            ] },
          ]

          for (const section of sections) {
            const label = document.createElement('div')
            label.className = 'label'
            label.textContent = section.label
            menu.appendChild(label)
            for (const item of section.items) {
              const row = document.createElement('button')
              row.type = 'button'
              row.className = 'item'
              row.setAttribute('role', 'menuitem')
              const check = document.createElement('span')
              check.className = 'check'
              check.textContent = '✓'
              const text = document.createElement('span')
              text.textContent = item.text
              row.append(check, text)
              if (item.theme !== undefined) {
                row.dataset.value = item.theme
                checkItems.push(row)
                row.addEventListener('click', () => { ctx.theme.setTheme(item.theme); closeMenu() })
              } else if (item.width !== undefined) {
                row.dataset.value = item.width
                widthCheckItems.push(row)
                row.addEventListener('click', () => {
                  window.__dshChatWidth?.setMode(item.width)
                  syncWidthButton()
                  closeMenu()
                })
              } else if (item.notify === true) {
                notifyCheckItems.push(row)
                row.addEventListener('click', () => {
                  notifyEnabled = !notifyEnabled
                  try { localStorage.setItem('dsh-ctb-notify', notifyEnabled ? 'on' : 'off') } catch { /* 忽略 */ }
                  syncMenuChecks()
                  closeMenu()
                })
              } else {
                row.addEventListener('click', () => {
                  try { item.run() } catch (error) { console.warn('titlebar-tools:', error) }
                  closeMenu()
                })
              }
              menu.appendChild(row)
            }
          }
          /* ---- 顶层按钮：手机访问 ----
             一个按钮：面板顶部按配置列网络页签（WiFi / 蒲公英 / …），
             点击切换对应二维码；host 半对本宿主自身签发带 token 的 URL
             （手机直连同一宿主，无独立 web 子进程）。 */
          const shareButton = document.createElement('button')
          shareButton.type = 'button'
          shareButton.textContent = '📶'
          shareButton.title = '手机访问'

          const sharePanel = document.createElement('div')
          sharePanel.className = 'dsh-ctb-share'
          sharePanel.setAttribute('role', 'dialog')
          sharePanel.hidden = true
          sharePanel.innerHTML = [
            '<div class="nets"></div>',
            '<div class="title"></div>',
            '<div class="status"></div>',
            '<div class="qr"><img alt="访问二维码" /></div>',
            '<div class="url"></div>',
            '<div class="row">',
            '  <button type="button" class="open">在电脑浏览器打开</button>',
            '  <button type="button" class="stop">关闭</button>',
            '</div>',
          ].join('')
          const shareNets = sharePanel.querySelector('.nets')
          const shareTitle = sharePanel.querySelector('.title')
          const shareStatus = sharePanel.querySelector('.status')
          const shareQr = sharePanel.querySelector('.qr img')
          const shareUrl = sharePanel.querySelector('.url')
          const shareOpen = sharePanel.querySelector('.open')
          const shareStop = sharePanel.querySelector('.stop')
          let shareReqSeq = 0
          const closeShare = () => { shareReqSeq++; sharePanel.hidden = true }
          const loadShare = async (network) => {
            const seq = ++shareReqSeq
            for (const tab of shareNets.querySelectorAll('button')) tab.classList.toggle('active', tab.dataset.network === network)
            shareTitle.textContent = '手机访问'
            shareStatus.textContent = '正在生成访问地址…'
            shareQr.removeAttribute('src')
            shareUrl.textContent = ''
            shareOpen.disabled = true
            shareStop.disabled = true
            try {
              const encoded = encodeURIComponent(network)
              const response = await fetch('/titlebar-tools/web-server?network=' + encoded, { cache: 'no-store' })
              if (seq !== shareReqSeq) return
              if (!response.ok) {
                let errMsg = 'HTTP ' + String(response.status)
                try { const errData = await response.json(); if (errData?.error !== undefined) errMsg = errData.error } catch { /* 非 JSON 错误体 */ }
                throw new Error(errMsg)
              }
              const data = await response.json()
              if (seq !== shareReqSeq) return
              if (data.error !== undefined) throw new Error(data.error)
              shareTitle.textContent = '手机访问 · ' + data.label + '（' + data.ip + '）'
              shareStatus.textContent = '手机扫码打开 · 与桌面同一宿主；认证一次后 30 天内可直接访问 http://' + data.ip + ':' + String(data.port)
              shareUrl.textContent = data.url
              shareQr.src = '/titlebar-tools/web-server?network=' + encoded + '&format=qr'
              shareOpen.disabled = false
              shareStop.disabled = false
              shareOpen.onclick = () => window.open(data.url, '_blank', 'noopener')
              shareStop.onclick = () => { closeShare() }
            } catch (error) {
              if (seq !== shareReqSeq) return
              shareStatus.textContent = '生成失败：' + String(error?.message ?? error)
              shareStop.disabled = false
              shareStop.onclick = () => { closeShare() }
            }
          }
          const showShare = async () => {
            const seq = ++shareReqSeq
            sharePanel.hidden = false
            shareTitle.textContent = '手机访问'
            shareStatus.textContent = '正在获取网络清单…'
            shareQr.removeAttribute('src')
            shareUrl.textContent = ''
            shareOpen.disabled = true
            shareStop.disabled = true
            shareNets.replaceChildren()
            try {
              const response = await fetch('/titlebar-tools/web-server', { cache: 'no-store' })
              if (seq !== shareReqSeq) return
              if (!response.ok) {
                let errMsg = 'HTTP ' + String(response.status)
                try { const errData = await response.json(); if (errData?.error !== undefined) errMsg = errData.error } catch { /* 非 JSON 错误体 */ }
                throw new Error(errMsg)
              }
              const data = await response.json()
              if (seq !== shareReqSeq) return
              if (data.error !== undefined) throw new Error(data.error)
              const networks = Array.isArray(data.networks) ? data.networks : []
              if (networks.length === 0) throw new Error('~/.dsh/titlebar-tools-web.json 未配置 networks')
              shareNets.hidden = networks.length <= 1
              for (const item of networks) {
                const tab = document.createElement('button')
                tab.type = 'button'
                tab.dataset.network = item.network
                tab.textContent = item.label ?? item.network
                tab.addEventListener('click', () => { void loadShare(item.network) })
                shareNets.appendChild(tab)
              }
              await loadShare(networks[0].network)
            } catch (error) {
              if (seq !== shareReqSeq) return
              shareStatus.textContent = '获取网络清单失败：' + String(error?.message ?? error)
              shareStop.disabled = false
              shareStop.onclick = () => { closeShare() }
            }
          }
          shareButton.addEventListener('click', () => { closeMenu(); void showShare() })

          /* ---- 会话 Tab 条：官方菜单右侧，切换运行中/跑完未看的会话 ----
             数据面：ctx.sessions.list（目录+标题+mainView 保留计数）、
             ctx.uiSession.sessionStatus（running / completionUnread）；
             切换走 ctx.uiWorkspace.openSession；当前会话 =
             retainedBy.mainView > 0 的那一行。 */
          const tabsStrip = document.createElement('div')
          tabsStrip.className = 'dsh-ctb-tabs'
          /* 清理旧版残留的自管 style 块；样式已统一收敛到 client.styles.js。 */
          try { window.__dshCtbEdgeStyle?.remove(); window.__dshCtbEdgeStyle = null } catch { /* 无旧节点 */ }
          /* 标签外撇脚皮肤：运行时解析 bg-base 生成固定 9x9 SVG 写入 CSS 变量。 */
          const tabFootSvg = () => {
            try {
              const scheme = ctx.theme.getTheme().active.colorScheme
              const probe = document.createElement('span')
              probe.style.display = 'none'
              probe.style.color = 'var(--dsw-alias-bg-base)'
              document.body.appendChild(probe)
              const raw = getComputedStyle(probe).color
              probe.remove()
              const fill = raw || 'transparent'
              const stroke = scheme === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.08)'
              const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9" viewBox="0 0 9 9">' +
                '<path d="M9 0L9 9L0 9Q8.5 9 8.5 0Z" fill="' + fill + '"/>' +
                '<path d="M0 8.5Q8.5 8.5 8.5 0" fill="none" stroke="' + stroke + '" stroke-width="1"/>' +
                '</svg>'
              return {
                foot: 'url("data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '")',
                stroke,
              }
            } catch { return { foot: 'none', stroke: 'transparent' } }
          }
          const syncTabSkin = () => {
            try {
              const { foot, stroke } = tabFootSvg()
              root.style.setProperty('--dsh-ctb-tab-foot', foot)
              root.style.setProperty('--dsh-ctb-tab-border', stroke)
            } catch { /* 忽略 */ }
          }
          syncTabSkin()
          const tabsListButton = document.createElement('button')
          tabsListButton.type = 'button'
          tabsListButton.className = 'dsh-ctb-tablist'
          tabsListButton.textContent = '⋯'
          tabsListButton.title = '会话'
          tabsListButton.setAttribute('aria-haspopup', 'menu')
          tabsListButton.setAttribute('aria-expanded', 'false')
          tabsStrip.appendChild(wsButton)
          tabsStrip.appendChild(tabsListButton)

          /* ⋯ 下拉：全部会话快速切换（运行中/未读排前，当前打勾）；
             标签条放不下的会话都在这里。 */
          const tabMenu = document.createElement('div')
          tabMenu.className = 'dsh-ctb-tabmenu'
          tabMenu.setAttribute('role', 'menu')
          tabMenu.hidden = true
          const closeTabMenu = () => {
            tabMenu.hidden = true
            tabsListButton.setAttribute('aria-expanded', 'false')
          }
          /* 子代理显示名：持久标题 → 父目录(subagentCatalog 投影)的 label/name
             → displayTitle（cwd 回退名）。目录未加载时后台 refreshProjections
             拉取，列表更新后订阅触发重渲染，真名随之出现。 */
          const refreshedParents = new Set()
          const subagentName = (list, id) => {
            const summary = list.byId[id]
            if (summary?.title !== undefined && summary.title !== '') return summary.title
            const parentId = summary?.parentId
            if (parentId !== undefined && list.byId[parentId] !== undefined) {
              const catalog = list.projectionsBySession[parentId]?.values?.subagentCatalog
              if (Array.isArray(catalog)) {
                const entry = catalog.find(e => e?.id === id)
                const label = typeof entry?.label === 'string' && entry.label !== '' ? entry.label
                  : typeof entry?.name === 'string' && entry.name !== '' ? entry.name : undefined
                if (label !== undefined) return label
              } else if (!refreshedParents.has(parentId)) {
                refreshedParents.add(parentId)
                void ctx.sessions.refreshProjections(parentId).catch(() => {})
              }
            }
            return summary?.displayTitle ?? id
          }
          const expandedParents = new Set()
          /* 归档会话过滤：archivedSessionIds 由 ui-workspaces 服务维护
             （可选依赖——服务不在时不过滤，绝不阻塞插件启动）。 */
          const archivedIdSet = () => {
            try {
              const workspaces = ctx.get('workspaces')
              const snapshot = workspaces?.list?.getSnapshot?.()
              if (Array.isArray(snapshot?.archivedSessionIds)) return new Set(snapshot.archivedSessionIds)
            } catch { /* 服务不可用则不过滤 */ }
            return new Set()
          }
          /* 当前 workspace 行（含当前主会话的区；找不到取最近更新的区）。
             sessions.list 的作用域不可靠（重载后可能是全局列表）——
             成员资格一律以 workspace 行的 sessionIds 为准（侧栏同源）。 */
          const workspaceRows = () => {
            try {
              const snapshot = ctx.get('workspaces')?.list?.getSnapshot?.()
              return Array.isArray(snapshot?.items) ? snapshot.items : []
            } catch { return [] }
          }
          /* 全区模型：成员 = list.ids ∪ 各 workspace 行 sessionIds（作用域漂移免疫），
             并带 sessionId → 工作区标题映射（tooltip 标注归属）。 */
          const allSessionsAndTitles = () => {
            const ids = new Set()
            const titleOf = new Map()
            try {
              for (const row of workspaceRows()) {
                if (!Array.isArray(row.sessionIds)) continue
                for (const id of row.sessionIds) {
                  ids.add(id)
                  if (typeof row.title === 'string' && row.title.length > 0) titleOf.set(id, row.title)
                }
              }
            } catch { /* 服务不可用：仅用 list.ids */ }
            return { ids, titleOf }
          }
          /* 跨 workspace 置顶会话（与官方侧栏同模型：当前区 ∪ 全局置顶）。
             list.byId 装着全部 workspace 的摘要，置顶的是哪区的都能渲染。 */
          const pinnedElsewhereIds = (seen, archived) => {
            const out = []
            try {
              const workspaces = ctx.get('workspaces')
              const snapshot = workspaces?.list?.getSnapshot?.()
              for (const id of snapshot?.pinnedSessionIds ?? []) {
                if (seen.has(id) || archived.has(id)) continue
                out.push(id)
              }
            } catch { /* 服务不可用：无跨区置顶 */ }
            return out
          }
          const renderTabMenu = () => {
            const list = ctx.sessions.list.getSnapshot()
            const status = ctx.uiSession.sessionStatus.getSnapshot()
            let currentId
            for (const id of list.ids) {
              if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) { currentId = id; break }
            }
            const childrenOf = new Map()
            for (const id of list.ids) {
              const summary = list.byId[id]
              if (summary?.origin === 'subagent' && summary.parentId !== undefined
                && list.byId[summary.parentId] !== undefined) {
                const bucket = childrenOf.get(summary.parentId)
                if (bucket === undefined) childrenOf.set(summary.parentId, [id])
                else bucket.push(id)
              }
            }
            const archived = archivedIdSet()
            const { ids: menuIds } = allSessionsAndTitles()
            for (const id of list.ids) menuIds.add(id)
            const mains = [...menuIds].filter(id => {
              const summary = list.byId[id]
              if (summary === undefined || summary.origin === 'subagent' || summary.blank) return false
              if (archived.has(id)) return false
              return true
            })
            tabMenu.replaceChildren()
            const addLabel = (text) => {
              const label = document.createElement('div')
              label.className = 'label'
              label.textContent = text
              tabMenu.appendChild(label)
            }
            addLabel(mains.length === 0 ? '暂无会话' : '会话（' + String(mains.length) + '）')
            const addItemRow = (id, kid) => {
              const summary = list.byId[id]
              const state = status.get(id)
              const kids = childrenOf.get(id) ?? []
              const running = state?.running === true || summary?.running === true
              const kidRunning = !running && kids.some(k => status.get(k)?.running === true || list.byId[k]?.running === true)
              const unread = state?.completionUnread === true || kids.some(k => status.get(k)?.completionUnread === true)
              const row = document.createElement('div')
              row.className = 'itemrow' + (kid === true ? ' child' : '')
              if (!kid && kids.length > 0) {
                const expander = document.createElement('button')
                expander.type = 'button'
                expander.className = 'expander'
                expander.innerHTML = CHEVRON_SVG
                expander.classList.toggle('open', expandedParents.has(id))
                expander.title = '子代理'
                expander.addEventListener('click', () => {
                  if (expandedParents.has(id)) expandedParents.delete(id)
                  else expandedParents.add(id)
                  renderTabMenu()
                })
                row.appendChild(expander)
              } else {
                const spacer = document.createElement('span')
                spacer.className = 'expander spacer'
                row.appendChild(spacer)
              }
              const item = document.createElement('button')
              item.type = 'button'
              item.className = 'item'
              const icon = document.createElement('span')
              icon.className = running ? 'spin' : kidRunning ? 'spin dashed' : unread ? 'dot' : 'dot none'
              const name = document.createElement('span')
              name.className = 'name'
              name.textContent = kid === true ? subagentName(list, id) : (summary?.displayTitle ?? id)
              item.append(icon, name)
              if (id === currentId) {
                const check = document.createElement('span')
                check.className = 'check'
                check.textContent = '✓'
                item.appendChild(check)
              }
              item.addEventListener('click', () => { closeTabMenu(); ctx.uiWorkspace.openSession(id) })
              row.appendChild(item)
              tabMenu.appendChild(row)
              if (!kid && kids.length > 0 && expandedParents.has(id)) {
                for (const child of kids) addItemRow(child, true)
              }
            }
            for (const id of mains) addItemRow(id, false)
            const divider = document.createElement('div')
            divider.className = 'divider'
            tabMenu.appendChild(divider)
            const openList = document.createElement('button')
            openList.type = 'button'
            openList.className = 'item'
            const openIcon = document.createElement('span')
            openIcon.textContent = '❐'
            const openName = document.createElement('span')
            openName.className = 'name'
            openName.textContent = '打开会话列表'
            openList.append(openIcon, openName)
            openList.addEventListener('click', () => {
              closeTabMenu()
              ctx.layout.selectPanel(null)
              if (document.querySelector('[data-sidebar-collapsed]') !== null) ctx.layout.toggleSidebar()
            })
            tabMenu.appendChild(openList)
          }
          const toggleTabMenu = () => {
            if (!tabMenu.hidden) { closeTabMenu(); return }
            renderTabMenu()
            tabMenu.hidden = false
            tabsListButton.setAttribute('aria-expanded', 'true')
            const rect = tabsListButton.getBoundingClientRect()
            const width = tabMenu.getBoundingClientRect().width
            tabMenu.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + 'px'
            tabMenu.style.top = Math.ceil(rect.bottom + 4) + 'px'
          }
          tabsListButton.addEventListener('click', toggleTabMenu)


          /* ▸ 展开钮：列出该主会话的全部子代理会话。 */
          const childMenu = document.createElement('div')
          childMenu.className = 'dsh-ctb-tabmenu'
          childMenu.setAttribute('role', 'menu')
          childMenu.hidden = true
          let childMenuOwner
          let childMenuParentId
          const closeChildMenu = () => {
            childMenu.hidden = true
            childMenuParentId = undefined
            if (childMenuOwner !== undefined) {
              childMenuOwner.classList.remove('open')
              childMenuOwner = undefined
            }
          }
          const renderChildMenu = (parentId) => {
            const list = ctx.sessions.list.getSnapshot()
            const status = ctx.uiSession.sessionStatus.getSnapshot()
            childMenu.replaceChildren()
            const label = document.createElement('div')
            label.className = 'label'
            label.textContent = '子代理 · ' + (list.byId[parentId]?.displayTitle ?? parentId)
            childMenu.appendChild(label)
            const kids = list.ids.filter(id => list.byId[id]?.origin === 'subagent'
              && list.byId[id]?.parentId === parentId)
            if (kids.length === 0) {
              const empty = document.createElement('div')
              empty.className = 'label'
              empty.textContent = '（无）'
              childMenu.appendChild(empty)
              return
            }
            for (const id of kids) {
              const summary = list.byId[id]
              const running = status.get(id)?.running === true || summary?.running === true
              const item = document.createElement('button')
              item.type = 'button'
              item.className = 'item'
              const icon = document.createElement('span')
              icon.className = running ? 'spin' : 'dot none'
              const name = document.createElement('span')
              name.className = 'name'
              name.textContent = subagentName(list, id)
              item.append(icon, name)
              item.addEventListener('click', () => { closeChildMenu(); ctx.uiWorkspace.openSession(id) })
              childMenu.appendChild(item)
            }
          }
          const toggleChildMenu = (chev, parentId) => {
            if (!childMenu.hidden && childMenuOwner === chev) { closeChildMenu(); return }
            closeChildMenu()
            renderChildMenu(parentId)
            childMenu.hidden = false
            childMenuOwner = chev
            childMenuParentId = parentId
            chev.classList.add('open')
            const rect = chev.getBoundingClientRect()
            const width = childMenu.getBoundingClientRect().width
            childMenu.style.left = Math.max(8, Math.min(rect.left - 8, window.innerWidth - width - 8)) + 'px'
            childMenu.style.top = Math.ceil(rect.bottom + 4) + 'px'
          }
          /* 双区队列辅助（localStorage 持久化）+ 上帧显示集。 */
          let lastShownIds = new Set()
          /* ② 完成通知：上一帧状态（判断 running→unread 跃迁）。 */
          let prevCompletion = new Map()
          /* 待交互通知：已通知集合（解决后清除，可再触发）；
             当前会话在窗口失焦/隐藏时也提示（用户看不见它）。 */
          let notifiedPending = new Set()
          /* ① 标签智能截取：去行首装饰、截到首个强分隔符，再按字数截断。 */
          const tabLabelCore = (title) => {
            const raw = String(title ?? '?')
            let t = raw.replace(/^[\s#>*\-–—"'“”‘’「『【(\[·]+/, '')
            const cut = t.search(/[，。：:；;！!？?…·|/\\—]/)
            if (cut > 1) t = t.slice(0, cut)
            t = t.trim()
            return t.length > 0 ? t : raw
          }
          /* 右键重命名：输入框替换标签；重命名期间冻结重渲染（防输入被冲掉）。 */
          let renamingId
          const beginTabRename = (tab, id) => {
            if (renamingId !== undefined) return
            const summary = ctx.sessions.list.getSnapshot().byId[id]
            const original = summary?.displayTitle ?? ''
            const label = tab.querySelector(':scope > span:last-child')
            if (label === null) return
            renamingId = id
            const input = document.createElement('input')
            input.type = 'text'
            input.className = 'dsh-ctb-rename'
            input.value = original
            const commit = async () => {
              if (renamingId !== id) return
              const next = input.value.trim()
              renamingId = undefined
              if (next.length === 0 || next === original) { renderTabs(); return }
              try {
                /* 与侧栏双击重命名同一官方通道（sessions.using → binding.rename）。 */
                const result = await ctx.sessions.using(id, { source: 'workspaceOperation' }, reference =>
                  reference.binding.session.rename(next))
                if (result?.ok !== true) console.warn('geekui: rename rejected', result?.error)
              } catch (error) { console.warn('geekui: rename failed', error) }
              renderTabs()
            }
            const cancel = () => {
              if (renamingId !== id) return
              renamingId = undefined
              renderTabs()
            }
            input.addEventListener('keydown', (event) => {
              event.stopPropagation()
              if (event.key === 'Enter') { event.preventDefault(); commit() }
              else if (event.key === 'Escape') { event.preventDefault(); cancel() }
            })
            input.addEventListener('blur', commit)
            input.addEventListener('contextmenu', (event) => event.stopPropagation())
            label.replaceWith(input)
            input.focus()
            input.select()
          }
          const loadQueue = (key) => {
            try {
              const saved = JSON.parse(localStorage.getItem(key) || '[]')
              if (Array.isArray(saved)) return saved.filter(x => typeof x === 'string')
            } catch { /* 忽略 */ }
            return []
          }
          const saveQueue = (key, ids) => {
            try { localStorage.setItem(key, JSON.stringify(ids)) } catch { /* 忽略 */ }
          }
          const renderTabs = () => {
            if (renamingId !== undefined) return /* 重命名输入中：冻结重渲染 */
            const list = ctx.sessions.list.getSnapshot()
            const status = ctx.uiSession.sessionStatus.getSnapshot()
            let currentId
            for (const id of list.ids) {
              if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) { currentId = id; break }
            }
            let currentTabId = currentId
            if (currentTabId !== undefined && list.byId[currentTabId]?.origin === 'subagent') {
              currentTabId = list.byId[currentTabId].parentId ?? currentTabId
            }
            /* 子代理会话按父分组，tab 条只显示主会话。 */
            const childrenOf = new Map()
            for (const id of list.ids) {
              const summary = list.byId[id]
              if (summary?.origin === 'subagent' && summary.parentId !== undefined
                && list.byId[summary.parentId] !== undefined) {
                const bucket = childrenOf.get(summary.parentId)
                if (bucket === undefined) childrenOf.set(summary.parentId, [id])
                else bucket.push(id)
              }
            }
            const stateOf = (id) => ({
              running: status.get(id)?.running === true || list.byId[id]?.running === true,
              unread: status.get(id)?.completionUnread === true,
            })
            const archived = archivedIdSet()
            /* 全区模型：所有工作区的会话都进条子，容量交给三区 + ⋯ 折叠兜底。 */
            const { ids: allIds, titleOf: wsTitleOf } = allSessionsAndTitles()
            for (const id of list.ids) allIds.add(id)
            const mains = []
            for (const id of allIds) {
              const summary = list.byId[id]
              if (summary === undefined || summary.origin === 'subagent') continue
              if (summary.blank && id !== currentTabId) continue
              /* 归档会话不占 tab（当前正被打开的除外——防御性保留）。 */
              if (archived.has(id) && id !== currentTabId) continue
              mains.push(id)
            }
            const aggregate = (id) => {
              const kids = childrenOf.get(id) ?? []
              return {
                running: stateOf(id).running,
                kidRunning: kids.some(k => stateOf(k).running),
                unread: stateOf(id).unread || kids.some(k => stateOf(k).unread),
                hasKids: kids.length > 0,
              }
            }
            /* 排布契约（三区 v4）：
               tab 条 = [运行区][完成区(未读)][已读区(新→老)][⋯ 折叠区]：
               - 运行区 = 运行中/子代理运行/空白新会话；
                 完成区 = 跑完未读；已读区 = 完成已读（最新入区在前，
                 最老沉向 ⋯ 端，折叠进 ⋯ 下拉）；
               - 状态换区 → 从旧队列移除、追加到新队列末尾（跨区只此一次，
                 可预期）；区内永不重排；切换会话只移动高亮；
               - 新会话 → 所属区末尾；⋯ 打开「当前未显示」的会话 → 挪到
                 所属区末尾（已显示的原地不动）；
               - 当前会话绝不被裁；当前是子代理 → 临时插在其父 tab 右侧；
               - 空间不足：运行+完成区统一缩字 5→1、按「完成区尾→运行区尾」
                 省略；已读区仅在舒适字宽（≥2 字）时补位，从 ⋯ 端裁老。 */
            const zoneOf = (id) => {
              const a = aggregate(id)
              if (a.running || a.kidRunning || list.byId[id]?.blank === true) return 'running'
              if (a.unread) return 'unread'
              return 'read'
            }
            let runningQ = loadQueue('dsh-ctb-zone-running')
            let unreadQ = loadQueue('dsh-ctb-zone-unread')
            let readQ = loadQueue('dsh-ctb-zone-read')
            /* 旧双区数据迁移：active 队列按现状拆进三区。 */
            if (runningQ.length === 0 && unreadQ.length === 0) {
              const legacy = loadQueue('dsh-ctb-zone-active')
              for (const id of legacy) {
                const z = zoneOf(id)
                if (z === 'running') runningQ.push(id)
                else if (z === 'unread') unreadQ.push(id)
                else if (!readQ.includes(id)) readQ.push(id)
              }
            }
            const known = new Set(mains)
            runningQ = runningQ.filter(id => known.has(id) && zoneOf(id) === 'running')
            unreadQ = unreadQ.filter(id => known.has(id) && zoneOf(id) === 'unread')
            readQ = readQ.filter(id => known.has(id) && zoneOf(id) === 'read')
            const placed = new Set([...runningQ, ...unreadQ, ...readQ])
            for (const id of mains) {
              if (placed.has(id)) continue
              const z = zoneOf(id)
              ;(z === 'running' ? runningQ : z === 'unread' ? unreadQ : readQ).push(id)
            }
            /* ⋯ 打开未显示的会话 → 挪到所属区末尾。 */
            if (currentTabId !== undefined && !lastShownIds.has(currentTabId)) {
              runningQ = runningQ.filter(id => id !== currentTabId)
              unreadQ = unreadQ.filter(id => id !== currentTabId)
              readQ = readQ.filter(id => id !== currentTabId)
              const z = zoneOf(currentTabId)
              ;(z === 'running' ? runningQ : z === 'unread' ? unreadQ : readQ).push(currentTabId)
            }
            saveQueue('dsh-ctb-zone-running', runningQ)
            saveQueue('dsh-ctb-zone-unread', unreadQ)
            saveQueue('dsh-ctb-zone-read', readQ)
            const zoneRun = runningQ.slice(0, 19)
            const zoneUnread = unreadQ.slice(0, 10)
            /* 已读区渲染 = 最新入区在前（紧邻完成区），最老在后（⋯ 端）。 */
            const zoneB = readQ.slice().reverse()
            /* Ctrl+Tab 轮换序 = 三区队列拼接（与条子视觉序一致，折叠在列）。 */
            window.__dshCtbCycle = [...runningQ, ...unreadQ, ...zoneB]
            /* 快速切换器条目信息（标题/工作区/状态），与轮换序同源。 */
            const qsInfo = {}
            for (const id of window.__dshCtbCycle) {
              const agg = aggregate(id)
              qsInfo[id] = {
                title: list.byId[id]?.displayTitle ?? id,
                ws: wsTitleOf.get(id),
                running: agg.running, kidRunning: agg.kidRunning, unread: agg.unread,
                current: id === currentTabId,
              }
            }
            window.__dshCtbCycleInfo = qsInfo
            const currentIsKid = currentId !== undefined && currentId !== currentTabId
            /* 当前子代理 → 插到父 tab 右侧（仅当前时可见）。 */
            const insertKids = (ids) => {
              const out = []
              for (const id of ids) {
                out.push(id)
                if (currentIsKid && id === currentTabId) out.push(currentId)
              }
              return out
            }
            /* 自适应排布：放得下 → 全员等长 5 字标签；不够 → 统一缩字到 1 字；
               1 字仍不够 → 从活动区尾部省略，保底 icon+1 字。 */
            const fitZones = (labelLen, runIds, unreadIds, bIds) => {
              if (tabsStrip.clientWidth === 0) return false /* 传感器失效：按溢出处理 */
              tabsStrip.toggleAttribute('data-compact', labelLen < 4)
              for (let node = tabsStrip.firstChild; node !== null;) {
                const next = node.nextSibling
                if (node !== wsButton && node !== tabsListButton) tabsStrip.removeChild(node)
                node = next
              }
              for (const id of insertKids([...runIds, ...unreadIds, ...bIds])) {
                const agg = aggregate(id)
                const summary = list.byId[id]
                const group = document.createElement('div')
                group.className = 'dsh-ctb-tabgroup'
                if (currentIsKid && id === currentId) group.classList.add('is-kid')
                const tab = document.createElement('button')
                tab.type = 'button'
                tab.className = 'dsh-ctb-tab'
                if (id === (currentIsKid ? currentId : currentTabId)) tab.setAttribute('data-current', '')
                const label = document.createElement('span')
                label.textContent = Array.from(tabLabelCore(summary?.displayTitle)).slice(0, labelLen).join('')
                /* 已读无指示：icon 元素整个不渲染，位置让给文字。 */
                if (agg.running || agg.kidRunning || agg.unread) {
                  const icon = document.createElement('span')
                  icon.className = agg.running ? 'spin' : agg.kidRunning ? 'spin dashed' : 'dot'
                  tab.appendChild(icon)
                }
                tab.appendChild(label)
                tab.title = (summary?.displayTitle ?? id)
                  + (agg.running ? ' · 运行中' : agg.kidRunning ? ' · 子代理运行中' : agg.unread ? ' · 已完成，未查看' : '')
                  + (wsTitleOf.get(id) !== undefined ? ' · ' + wsTitleOf.get(id) : '')
                  + ' · 右键重命名'
                tab.addEventListener('click', () => { ctx.uiWorkspace.openSession(id) })
                tab.addEventListener('contextmenu', (event) => {
                  event.preventDefault()
                  event.stopPropagation()
                  beginTabRename(tab, id)
                })
                group.appendChild(tab)
                if (agg.hasKids) {
                  group.classList.add('has-chev')
                  const chev = document.createElement('button')
                  chev.type = 'button'
                  chev.className = 'dsh-ctb-chev'
                  chev.innerHTML = CHEVRON_SVG
                  chev.title = (summary?.displayTitle ?? id) + ' 的子代理'
                  chev.addEventListener('click', () => { toggleChildMenu(chev, id) })
                  group.appendChild(chev)
                }
                tabsStrip.insertBefore(group, tabsListButton)
              }
              return tabsStrip.scrollWidth <= tabsStrip.clientWidth + 4 /* +3px 结构余量：边框/抗锯齿，非真溢出 */
            }
            /* 当前在已读区时保底显示（阶段一就带上，绝不因裁剪消失）。 */
            const currentZone = currentTabId === undefined ? undefined : zoneOf(currentTabId)
            const baseB = currentZone === 'read' ? [currentTabId] : []
            /* 阶段一：运行区+完成区全员（缩字 5→1，仍不够按
               「完成区尾→运行区尾」省略，当前绝不省）。 */
            let runIds = zoneRun
            let unreadIds = zoneUnread
            let labelLen = 6
            while (labelLen > 1 && !fitZones(labelLen, runIds, unreadIds, baseB)) labelLen -= 1
            if (!fitZones(labelLen, runIds, unreadIds, baseB)) {
              const droppable = [...zoneUnread, ...zoneRun].filter(id => id !== currentTabId)
              let lo = 0
              let hi = droppable.length
              while (lo < hi) {
                const mid = Math.ceil((lo + hi) / 2)
                const drop = new Set(droppable.slice(0, mid))
                if (fitZones(1, zoneRun.filter(id => !drop.has(id)), zoneUnread.filter(id => !drop.has(id)), baseB)) lo = mid
                else hi = mid - 1
              }
              const drop = new Set(droppable.slice(0, lo))
              runIds = zoneRun.filter(id => !drop.has(id))
              unreadIds = zoneUnread.filter(id => !drop.has(id))
              fitZones(1, runIds, unreadIds, baseB)
              labelLen = 1
            }
            /* 阶段二：已读区补位——保留最新入区的 k 个（新→老渲染，裁老留新），
               当前若在已读区强制在列。 */
            const headReads = (k) => {
              const shown = new Set(zoneB.slice(0, k))
              if (currentZone === 'read') shown.add(currentTabId)
              return zoneB.filter(id => shown.has(id))
            }
            let bShown = 0
            if (labelLen > 1) {
              let lo = 0
              let hi = zoneB.length
              while (lo < hi) {
                const mid = Math.ceil((lo + hi) / 2)
                if (fitZones(labelLen, runIds, unreadIds, headReads(mid))) lo = mid
                else hi = mid - 1
              }
              bShown = lo
              fitZones(labelLen, runIds, unreadIds, headReads(bShown))
            }
            lastShownIds = new Set([...runIds, ...unreadIds, ...headReads(bShown)])
            const dropped = (zoneRun.length - runIds.length) + (zoneUnread.length - unreadIds.length)
              + (zoneB.length - headReads(bShown).length)
            tabsListButton.title = '会话（共 ' + String(mains.length) + ' 个'
              + (dropped > 0 ? '，已折叠 ' + String(dropped) + ' 个' : '') + '，点击下拉切换）'
            /* 折叠数徽章：常显角标（99+ 封顶），tooltip 保留完整数。 */
            /* ② 通知分层：主 agent 完成/待交互 → 可点击跳转；子代理 → 被动聚合提示。
               待交互（approval/plan-review/question）单独弹窗提醒用户去选。 */
            const pendingKindOf = (id) => {
              const kind = status.get(id)?.pendingInteraction?.kind
              if (kind === 'approval' || kind === 'plan-review' || kind === 'question') return kind
              return undefined
            }
            const notify = (title, body, sessionId) => {
              if (typeof Notification !== 'function') return
              try {
                if (Notification.permission === 'default') void Notification.requestPermission()
                if (Notification.permission === 'denied') return
                const notice = new Notification(title, { body })
                if (sessionId !== undefined) {
                  notice.onclick = () => {
                    try { ctx.uiWorkspace.openSession(sessionId) } catch { /* 忽略 */ }
                    /* 后台时唤起主窗口：dsh://open → 单实例 second-instance →
                       官方 focusPrimaryWindow（restore+show+focus）。 */
                    try {
                      const anchor = document.createElement('a')
                      anchor.href = 'dsh://open'
                      anchor.style.display = 'none'
                      document.body.appendChild(anchor)
                      anchor.click()
                      anchor.remove()
                    } catch { /* 唤不起则只切会话 */ }
                    try { window.focus() } catch { /* 忽略 */ }
                    try { notice.close() } catch { /* 已关 */ }
                  }
                }
                setTimeout(() => { try { notice.close() } catch { /* 已关 */ } }, 10000)
              } catch (_error) { /* 通知不可用 */ }
            }
            const doneMains = []
            const doneKids = []
            const pendingMains = []
            const appHidden = document.visibilityState !== 'visible' || document.hasFocus() === false
            for (const id of list.ids) {
              const summary = list.byId[id]
              if (summary === undefined) continue
              const prev = prevCompletion.get(id)
              const nowUnread = status.get(id)?.completionUnread === true
              if (summary.origin === 'subagent') {
                if (id !== currentId && nowUnread && prev === 'running') doneKids.push(id)
              } else {
                if (id !== currentId && nowUnread && prev === 'running') doneMains.push(id)
                if (pendingKindOf(id) !== undefined) {
                  if (!notifiedPending.has(id) && (id !== currentId || appHidden)) {
                    notifiedPending.add(id)
                    pendingMains.push(id)
                  }
                } else notifiedPending.delete(id) /* 已解决：下次再问可再提示 */
              }
            }
            prevCompletion = new Map()
            for (const id of list.ids) {
              if (pendingKindOf(id) !== undefined) prevCompletion.set(id, 'pending')
              else if (status.get(id)?.running === true) prevCompletion.set(id, 'running')
              else if (status.get(id)?.completionUnread === true) prevCompletion.set(id, 'unread')
              else prevCompletion.set(id, 'idle')
            }
            if (notifyEnabled) {
              for (const id of doneMains) {
                notify('✅ 任务完成 · ' + (list.byId[id]?.displayTitle ?? '会话'), '点击打开会话查看结果', id)
              }
              if (doneKids.length > 0) {
                const names = doneKids.map(id => {
                  const kid = list.byId[id]
                  const parent = kid?.parentId !== undefined ? list.byId[kid.parentId]?.displayTitle : undefined
                  return (kid?.displayTitle ?? '子代理') + (parent !== undefined ? '（' + parent + ' 的）' : '')
                })
                notify('✅ 子代理完成', names.join('、').slice(0, 120))
              }
              for (const id of pendingMains) {
                const kind = pendingKindOf(id)
                const kindText = kind === 'approval' ? '等待批准' : kind === 'plan-review' ? '等待计划审阅' : '等待回答'
                notify('❓ ' + (list.byId[id]?.displayTitle ?? '会话'), kindText + ' — 点击前往选择', id)
              }
            }
            renderMonitor()
            /* 列表/投影更新落地时，打开中的菜单同步重渲染（子代理真名补齐）。 */
            if (!tabMenu.hidden) renderTabMenu()
            if (!childMenu.hidden && childMenuParentId !== undefined) renderChildMenu(childMenuParentId)
          }
          /* ⑦ 监控面板：运行中/待查看会话的悬浮任务台（并排监控的插件层形态）。 */
          const monitorPanel = document.createElement('div')
          monitorPanel.className = 'dsh-ctb-monitor'
          monitorPanel.hidden = true
          monitorPanel.setAttribute('role', 'dialog')
          const toggleMonitor = () => {
            monitorPanel.hidden = !monitorPanel.hidden
            renderMonitor()
          }
          const renderMonitor = () => {
            if (monitorPanel.hidden) return
            const mList = ctx.sessions.list.getSnapshot()
            const mStatus = ctx.uiSession.sessionStatus.getSnapshot()
            const kidsOf = new Map()
            for (const id of mList.ids) {
              const summary = mList.byId[id]
              if (summary?.origin === 'subagent' && summary.parentId !== undefined) {
                const bucket = kidsOf.get(summary.parentId)
                if (bucket === undefined) kidsOf.set(summary.parentId, [id])
                else bucket.push(id)
              }
            }
            let mCurrent
            for (const id of mList.ids) {
              if ((mList.byId[id]?.retainedBy?.mainView ?? 0) > 0) { mCurrent = id; break }
            }
            const archived = archivedIdSet()
            const { ids: monAll } = allSessionsAndTitles()
            for (const id of mList.ids) monAll.add(id)
            const monitorIds = [...monAll]
            const rows = []
            for (const id of monitorIds) {
              const summary = mList.byId[id]
              if (summary === undefined || summary.origin === 'subagent' || summary.blank) continue
              if (archived.has(id)) continue
              const st = mStatus.get(id)
              const kidRun = (kidsOf.get(id) ?? []).some(k => mStatus.get(k)?.running === true)
              const running = st?.running === true || summary.running === true || kidRun
              const unread = st?.completionUnread === true
              const kind = st?.pendingInteraction?.kind
              const pending = kind === 'approval' || kind === 'plan-review' || kind === 'question'
              if (!running && !unread && !pending) continue
              rows.push({ id, title: summary.displayTitle ?? '会话', running, pending, current: id === mCurrent })
            }
            monitorPanel.textContent = ''
            const head = document.createElement('div')
            head.className = 'mhead'
            head.textContent = '监控 · ' + String(rows.length) + ' 个活动会话（点击切换）'
            monitorPanel.appendChild(head)
            rows.sort((a, b) => (Number(b.pending) - Number(a.pending)) || (Number(b.running) - Number(a.running)))
            for (const r of rows) {
              const row = document.createElement('button')
              row.type = 'button'
              row.className = 'mrow' + (r.current ? ' current' : '')
              const icon = document.createElement('span')
              icon.className = r.running && !r.pending ? 'spin' : r.pending ? 'mpend' : 'dot'
              icon.textContent = r.pending ? '❓' : ''
              const name = document.createElement('span')
              name.className = 'mname'
              name.textContent = r.title
              const tag = document.createElement('span')
              tag.className = 'mtag'
              tag.textContent = r.pending ? '待交互' : r.running ? '运行中' : '待查看'
              row.append(icon, name, tag)
              row.addEventListener('click', () => { ctx.uiWorkspace.openSession(r.id) })
              monitorPanel.appendChild(row)
            }
          }
          document.addEventListener('visibilitychange', renderTabs)
          window.addEventListener('blur', renderTabs)
          window.addEventListener('focus', renderTabs)
          let stopTabsWorkspaces
          try {
            const workspaces = ctx.get('workspaces')
            if (workspaces?.list?.subscribe !== undefined) {
              stopTabsWorkspaces = workspaces.list.subscribe(renderTabs)
            }
          } catch { /* workspaces 服务不可用：跳过订阅 */ }
          const stopTabsList = ctx.sessions.list.subscribe(renderTabs)
          const stopWsSync = ctx.sessions.list.subscribe(updateWsButton)
          const stopTitleSync = ctx.uiSession.sessionStatus.subscribe(syncWinTitle)
          const stopTabsStatus = ctx.uiSession.sessionStatus.subscribe(renderTabs)
          renderTabs()

          /* 定位：紧跟官方标题菜单（[data-windows-menu] 宿主）右侧。 */
          const placeTabs = () => {
            const host = document.querySelector('[data-windows-menu]')
            if (host === null) return false
            /* 零延迟跟随：官方菜单 left = var(--dsh-windows-menu-start)，
               侧栏折叠时该变量纯 CSS 翻转。测出「变量 → 菜单右缘」的固定
               偏移，把 tab 条 left 挂到同一变量上——折叠瞬间同帧跟随，
               不再靠 0/150/350ms 的追赶重测。 */
            const rect = host.getBoundingClientRect()
            const raw = getComputedStyle(document.documentElement)
              .getPropertyValue('--dsh-windows-menu-start').trim()
            const base = parseFloat(raw) || 48
            const offset = Math.ceil(rect.right - base + 8)
            tabsStrip.style.left = 'calc(var(--dsh-windows-menu-start, 48px) + ' + offset + 'px)'
            return true
          }
          let tabsRetry
          let tabsRetryStop
          if (!placeTabs()) {
            tabsRetry = setInterval(() => { if (placeTabs()) { clearInterval(tabsRetry); tabsRetry = undefined } }, 400)
            tabsRetryStop = setTimeout(() => { if (tabsRetry !== undefined) { clearInterval(tabsRetry); tabsRetry = undefined }; tabsRetryStop = undefined }, 8000)
          }
          /* 官方菜单随侧边栏开合移动（位置变、尺寸不变，ResizeObserver 捕捉不到）：
             监听 frame 折叠属性 + html 内联变量，短促多次重定位兜住动画。 */
          const burstTimers = new Set()
          const placeTabsBurst = () => {
            for (const delay of [0, 150, 350]) {
              const t = setTimeout(() => { burstTimers.delete(t); placeTabs() }, delay)
              burstTimers.add(t)
            }
          }
          const menuVarObserver = new MutationObserver(placeTabsBurst)
          menuVarObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
          const tabsObserver = new ResizeObserver(() => { placeTabs() })
          const menuHost = document.querySelector('[data-windows-menu]')
          if (menuHost !== null) tabsObserver.observe(menuHost)
          /* 条宽变化（窗口缩放/控件条移动）→ 重新自适应排布。 */
          const tabsStripObserver = new ResizeObserver(() => { renderTabs() })
          tabsStripObserver.observe(tabsStrip)
          document.body.appendChild(tabsStrip)

          bar.append(sidebarLeftButton, sidebarRightButton, shareButton, themeButton, menuButton)

          /* 点外部 / Esc 关闭菜单。 */
          const onPointerDown = (event) => {
            if (!wsMenu.hidden && !wsButton.contains(event.target) && !wsMenu.contains(event.target)) closeWsMenu()
            if (!menu.hidden && !bar.contains(event.target) && !menu.contains(event.target)) closeMenu()
            if (!sharePanel.hidden && !bar.contains(event.target) && !sharePanel.contains(event.target)) closeShare()
            if (!tabMenu.hidden && !tabsStrip.contains(event.target) && !tabMenu.contains(event.target)) closeTabMenu()
            if (!childMenu.hidden && !tabsStrip.contains(event.target) && !childMenu.contains(event.target)) closeChildMenu()
          }
          const onKeyDown = (event) => {
            if (event.key === 'Escape') { closeMenu(); closeShare(); closeTabMenu(); closeChildMenu(); closeWsMenu() }
          }
          document.addEventListener('pointerdown', onPointerDown, true)
          document.addEventListener('keydown', onKeyDown, true)

          document.body.appendChild(bar)
          document.body.appendChild(tabMenu)
          document.body.appendChild(childMenu)
          /* tab 条右界 = 靠右控件条的左缘（窗口/控件条宽度变化时跟随）。 */
          const syncTabsRight = () => {
            if (bar.offsetWidth === 0) {
              /* 控件条在窄窗口隐藏：tab 条（只剩 ⋯）让位到 WCO 按钮前。 */
              tabsStrip.style.right = '150px'
              return
            }
            const rect = bar.getBoundingClientRect()
            tabsStrip.style.right = Math.max(160, Math.ceil(window.innerWidth - rect.left)) + 'px'
          }
          const barResizeObserver = new ResizeObserver(syncTabsRight)
          barResizeObserver.observe(bar)
          window.addEventListener('resize', syncTabsRight)
          syncTabsRight()
          document.body.appendChild(menu)
          document.body.appendChild(wsMenu)
          document.body.appendChild(sharePanel)
          document.body.appendChild(monitorPanel)


          let stopWidthSync
          try { stopWidthSync = window.__dshChatWidth?.subscribe(syncWidthButton) } catch (_error) { /* chat-width 未挂载 */ }
          const stopThemeSync = ctx.on('theme/change', syncThemeButton)
          const stopTabSkinSync = ctx.on('theme/change', syncTabSkin)
          syncThemeButton()
          syncWidthButton()
          updateWsButton()
          const winTitleTimers = [
            setTimeout(syncWinTitle, 1200), /* 水合竞态兜底：列表晚到也能刷对 */
            setTimeout(syncWinTitle, 3000),
          ]
          try { clearInterval(window.__dshCtbProbeTimer) } catch { /* 探针已撤 */ }
          try { clearInterval(window.__oldProbeTimer) } catch { /* 探针已撤 */ }
          return () => {
            if (typeof stopThemeSync === 'function') stopThemeSync()
            if (typeof stopTabSkinSync === 'function') stopTabSkinSync()
            if (typeof stopWidthSync === 'function') stopWidthSync()
            layoutObserver.disconnect()
            if (typeof stopTabsList === 'function') stopTabsList()
            if (typeof stopWsSync === 'function') stopWsSync()
            if (typeof stopTitleSync === 'function') stopTitleSync()
            if (typeof stopTabsWorkspaces === 'function') stopTabsWorkspaces()
            document.removeEventListener('visibilitychange', renderTabs)
            window.removeEventListener('blur', renderTabs)
            window.removeEventListener('focus', renderTabs)
            if (typeof stopTabsStatus === 'function') stopTabsStatus()
            if (tabsRetry !== undefined) clearInterval(tabsRetry)
            if (tabsRetryStop !== undefined) clearTimeout(tabsRetryStop)
            for (const t of burstTimers) clearTimeout(t)
            burstTimers.clear()
            for (const t of winTitleTimers) clearTimeout(t)
            delete root.dataset.ctbScheme
            root.style.removeProperty('--dsh-ctb-tab-foot')
            root.style.removeProperty('--dsh-ctb-tab-border')
            delete window.__dshCtbCycle
            delete window.__dshCtbCycleInfo
            tabsObserver.disconnect()
            menuVarObserver.disconnect()
            tabsStripObserver.disconnect()
            barResizeObserver.disconnect()
            window.removeEventListener('resize', syncTabsRight)
            try { window.__dshCtbEdgeStyle?.remove(); window.__dshCtbEdgeStyle = null } catch { /* 已移除 */ }
            tabsStrip.remove()
            tabMenu.remove()
            childMenu.remove()
            wsMenu.remove()
            document.removeEventListener('pointerdown', onPointerDown, true)
            document.removeEventListener('keydown', onKeyDown, true)
            bar.remove()
            menu.remove()
            sharePanel.remove()
            monitorPanel.remove()
            element.remove()
          }
        }, 'titlebar-tools: caption band + controls + menu')

        /* ============ 输入历史：↑↓ 行内移动优先、边界翻页 ============
           事后验证法：不拦截——官方先移动光标，移动后若光标纵坐标未变
           （被第一行/最后一行挡住），才触发历史翻页。↑ 落行首，↓ 落行尾。
           历史 = 发送捕获（Enter 快照 + 清空确认），每会话 localStorage 50 条。 */
        ctx.effect(() => {
          if (window.__dshCtbInputHistory === true) return /* 幽灵实例去重 */
          window.__dshCtbInputHistory = true
          const state = {
            composer: null, editor: null, sid: undefined,
            pointer: -1, draft: null, stack: [],
            pendingSent: undefined, lastSet: 0, nav: undefined,
            dbg: { nav: 0, blocked: 0, fired: 0, setErr: 0, enter: 0, commit: 0, lastY: 0, navErr: '', setOK: 0, setCall: 0 },
          }
          const histKey = (sid) => 'dsh-ctb-input-hist:' + sid
          const loadStack = (sid) => {
            try {
              const v = JSON.parse(localStorage.getItem(histKey(sid)) || '[]')
              return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []
            } catch { return [] }
          }
          const saveStack = () => {
            try { localStorage.setItem(histKey(state.sid), JSON.stringify(state.stack.slice(0, 50))) } catch { /* 忽略 */ }
          }
          const currentSid = () => {
            const list = ctx.sessions.list.getSnapshot()
            for (const id of list.ids) {
              if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) return id
            }
            return undefined
          }
          const readComposerText = () => {
            try {
              const json = state.editor?.getEditorState().toJSON()
              const paras = json?.root?.children ?? []
              return paras.map(p => (p.children ?? []).map(c => c.text ?? '').join('')).join('\n')
            } catch { return state.composer?.textContent ?? '' }
          }
          /* 光标相对【首行文本顶】的纵向偏移——滚动/动画是公共位移，
             相减后不变；边界判定只看这个不变量。 */
          const firstLineTop = () => {
            const el = state.composer
            if (el === null) return null
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
            let top = Number.POSITIVE_INFINITY
            while (walker.nextNode()) {
              const r = document.createRange()
              r.selectNodeContents(walker.currentNode)
              for (const rect of r.getClientRects()) {
                if (rect.width === 0 && rect.height === 0) continue
                if (rect.top < top) top = rect.top
              }
            }
            return top === Number.POSITIVE_INFINITY ? null : top
          }
          const caretY = () => {
            try {
              /* 空编辑器：无文本节点，firstLineTop 无锚 → 光标必在第一行 */
              if (firstLineTop() === null) return 0
              const sel = window.getSelection()
              if (sel === null || sel.rangeCount === 0) return null
              const r = sel.getRangeAt(0)
              let rect = r.getBoundingClientRect()
              if (rect.height === 0 && rect.top === 0 && rect.left === 0) {
                const r2 = document.createRange()
                if (r.startContainer.nodeType === 3 && r.startOffset > 0) {
                  r2.setStart(r.startContainer, r.startOffset - 1)
                  r2.setEnd(r.startContainer, r.startOffset)
                } else if (r.startContainer.nodeType === 3 && r.startContainer.length > r.startOffset) {
                  r2.setStart(r.startContainer, r.startOffset)
                  r2.setEnd(r.startContainer, r.startOffset + 1)
                } else {
                  const host = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer
                  if (host === null) return null
                  r2.selectNodeContents(host)
                }
                rect = r2.getBoundingClientRect()
              }
              const base = firstLineTop()
              if (base === null) return null
              return rect.top - base
            } catch { return null }
          }
          const setText = (text, caretTo) => {
            const ed = state.editor
            state.dbg.setCall++
            if (ed === null) { state.dbg.navErr = 'editor-null'; return }
            try {
              const json = ed.getEditorState().toJSON()
              const root = json?.root
              if (root && Array.isArray(root.children)) {
                const paras = String(text).split('\n').map(line => ({
                  type: 'paragraph',
                  children: line.length > 0 ? [{ type: 'text', text: line }] : [],
                }))
                root.children = paras.length > 0 ? paras : [{ type: 'paragraph', children: [] }]
                ed.setEditorState(ed.parseEditorState(JSON.stringify(json)))
                state.dbg.setCall++
                state.dbg.setOK++
                state.lastSet = Date.now()
              }
            } catch (e) { state.dbg.setErr++ }
            queueMicrotask(() => {
              try {
                state.composer?.focus()
                const walker = document.createTreeWalker(state.composer, NodeFilter.SHOW_TEXT)
                const nodes = []
                while (walker.nextNode()) nodes.push(walker.currentNode)
                const sel = window.getSelection()
                if (sel === null || nodes.length === 0) return
                const range = document.createRange()
                if (caretTo === 'end') {
                  const last = nodes[nodes.length - 1]
                  range.setStart(last, last.length)
                } else {
                  range.setStart(nodes[0], 0)
                }
                range.collapse(true)
                sel.removeAllRanges()
                sel.addRange(range)
              } catch { /* 光标放置失败：默认即可 */ }
            })
          }
          const navigate = (dir) => {
            state.dbg.fired++
            try {
            if (dir < 0) {
              if (state.pointer === -1) {
                if (state.stack.length === 0) return
                state.draft = readComposerText()
                state.pointer = 0
                setText(state.stack[0], 'start')
                return
              }
              const k = state.pointer + 1
              if (k >= state.stack.length) return
              state.pointer = k
              setText(state.stack[k], 'start')
              return
            }
            if (state.pointer === -1) return
            const k = state.pointer - 1
            if (k < 0) {
              state.pointer = -1
              setText(state.draft ?? '', 'end')
              state.draft = null
              return
            }
            state.pointer = k
            setText(state.stack[k], 'end')
            } catch (e) { state.dbg.navErr = String(e).slice(0, 40) }
          }
          const onKeyDown = (e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            if (e.isComposing || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return
            const y = caretY()
            if (y === null) return
            state.dbg.nav++
            state.dbg.lastY = Math.round(y)
            state.dbg.lastY0 = Math.round(y)
            /* 事后验证：不拦截，官方先走；走完看光标是否真的动了 */
            const token = {}
            state.nav = { dir: e.key === 'ArrowUp' ? -1 : 1, y, token }
            setTimeout(() => {
              state.dbg.tRun = (state.dbg.tRun ?? 0) + 1
              const nav = state.nav
              if (nav === undefined || nav.token !== token) { state.dbg.tSkip = (state.dbg.tSkip ?? 0) + 1; return }
              state.nav = undefined
              const y1 = caretY()
              state.dbg.lastY1 = y1 === null ? -999 : Math.round(y1)
              state.dbg.lastDy = y1 === null ? -999 : Math.round(y1 - nav.y)
              if (y1 !== null && Math.abs(y1 - nav.y) > 1) return /* 官方移动了：不翻页 */
              state.dbg.blocked++
              navigate(nav.dir) /* 光标被边界挡住：翻页 */
            }, 0)
          }
          const onEnter = (e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return
            if (e.isComposing) return
            const txt = readComposerText().trim()
            state.dbg.enter++
            if (txt.length > 0) state.pendingSent = { text: txt, at: Date.now() }
          }
          /* 用户动手改了召回内容 → 立刻脱钩：修改版成为新草稿，
             翻页不再覆盖它；发送时按新条目入史 */
          const onInput = () => {
            try {
              if (state.pointer !== -1 && Date.now() - state.lastSet > 300) {
                state.draft = readComposerText()
                state.pointer = -1
              }
            } catch { /* 忽略 */ }
          }
          const bind = () => {
            const el = document.querySelector('[data-lexical-editor]')
            if (el === state.composer) return
            if (state.composer !== null) {
              state.composer.removeEventListener('keydown', onKeyDown, true)
              state.composer.removeEventListener('keydown', onEnter, true)
              state.composer.removeEventListener('input', onInput, true)
            }
            state.composer = el
            state.editor = el?.__lexicalEditor ?? null
            if (el !== null) {
              el.addEventListener('keydown', onKeyDown, true)
              el.addEventListener('keydown', onEnter, true)
              el.addEventListener('input', onInput, true)
            }
            state.sid = currentSid()
            state.stack = state.sid !== undefined ? loadStack(state.sid) : []
            state.pointer = -1
            state.draft = null
          }
          const poll = setInterval(() => {
            try {
              bind()
              if (state.composer === null) return
              const now = Date.now()
              if (state.pendingSent !== undefined) {
                if (readComposerText().length === 0) {
                  if (now - state.pendingSent.at < 3000 && state.sid !== undefined) {
                    if (state.stack[0] !== state.pendingSent.text) {
                      state.stack.unshift(state.pendingSent.text)
                      state.stack = state.stack.slice(0, 50)
                      saveStack()
                    }
                    state.dbg.commit++
                  }
                  state.pendingSent = undefined
                  state.pointer = -1
                } else if (now - state.pendingSent.at > 3000) {
                  state.pendingSent = undefined
                }
              }
              if (readComposerText().length === 0 && state.pointer !== -1 && now - state.lastSet > 400) {
                state.pointer = -1
              }

            } catch { /* 轮询失败：下轮再试 */ }
          }, 400)
          const listStop = ctx.sessions.list.subscribe(() => {
            const sid = currentSid()
            if (sid !== state.sid) {
              state.sid = sid
              state.stack = sid !== undefined ? loadStack(sid) : []
              state.pointer = -1
              state.draft = null
            }
          })
          return () => {
            clearInterval(poll)
            window.__dshCtbInputHistory = false
            if (typeof listStop === 'function') listStop()
            if (state.composer !== null) {
              state.composer.removeEventListener('keydown', onKeyDown, true)
              state.composer.removeEventListener('keydown', onEnter, true)
              state.composer.removeEventListener('input', onInput, true)
            }
          }
        }, 'input-history: recall with arrow keys')

        /* ============ Ctrl+Tab 快速切换器（浏览器式） ============
           按住 Ctrl 敲 Tab：弹出会话列表（三区序 + 状态图标 + 工作区
           后缀），高亮停在当前会话；再敲 Tab（Shift 反向）或 ↑↓ 移动；
           Enter 立即确认；Esc 取消；松开 Ctrl：动过 → 切走，
           没动过 = 列表留驻继续浏览（绝不误切）。 */
        ctx.effect(() => {
          if (window.__dshCtbQuick === true) return /* 幽灵实例去重 */
          window.__dshCtbQuick = true
          let backdrop = null, panel = null, styleEl = null
          let items = []
          let hi = -1
          let openCur = undefined
          let tabUp = true
          let revealCursor = null
          let view = []          /* 过滤后的可见列表 */
          let query = ''         /* 搜索词（查询输入框驱动，IME 原生支持） */
          let box = null, hintEl = null, searchInput = null
          let entryCache = new Map()
          const CSS = [
            '.dsh-ctb-qs-backdrop{position:fixed;inset:0;z-index:2147483100;background:rgba(0,0,0,0.35);display:flex;align-items:flex-start;justify-content:center;padding-top:12vh;}',
            '.dsh-ctb-qs{width:440px;max-width:86vw;max-height:62vh;display:flex;flex-direction:column;background:rgba(28,30,36,0.98);border:1px solid rgba(255,255,255,0.14);border-radius:10px;box-shadow:0 18px 50px rgba(0,0,0,0.5);overflow:hidden;color:#e8eaed;}',
            '.dsh-ctb-qs-hint{padding:8px 12px;font:11px/1.4 system-ui;color:#9aa0a6;border-bottom:1px solid rgba(255,255,255,0.08);}',
            '.dsh-ctb-qs-list{overflow-y:auto;padding:6px;}',
            '.dsh-ctb-qs-item{display:flex;align-items:center;gap:8px;padding:7px 10px;border-radius:6px;font:13px/1.4 system-ui;cursor:pointer;user-select:none;}',
            '.dsh-ctb-qs-item.hi{background:rgba(88,120,220,0.35);}',
            '.dsh-ctb-qs-item.cur .dsh-ctb-qs-name{font-weight:600;}',
            '.dsh-ctb-qs-ic{width:8px;height:8px;border-radius:50%;flex:0 0 auto;}',
            '.dsh-ctb-qs-ic.run{background:#4da3ff;box-shadow:0 0 6px #4da3ff;}',
            '.dsh-ctb-qs-ic.kid{background:#7bd88f;box-shadow:0 0 6px #7bd88f;}',
            '.dsh-ctb-qs-ic.dot{background:#4caf50;}',
            '.dsh-ctb-qs-ic.none{background:rgba(255,255,255,0.15);}',
            '.dsh-ctb-qs-name{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
            '.dsh-ctb-qs-ws{flex:0 0 auto;font-size:11px;color:#9aa0a6;}',
            '.dsh-ctb-qs-hidecursor,.dsh-ctb-qs-hidecursor *{cursor:none !important;}',
            '.dsh-ctb-qs-hintbar{display:flex;align-items:center;gap:8px;}',
            '.dsh-ctb-qs-status{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
            '.dsh-ctb-qs-btn{flex:0 0 auto;background:none;border:none;color:inherit;font:14px/1 system-ui;cursor:pointer;padding:2px 6px;border-radius:4px;}',
            '.dsh-ctb-qs-btn:hover{background:rgba(127,127,127,0.3);}',
            '.dsh-ctb-qs-input{display:block;margin:8px 12px 0;padding:6px 10px;border-radius:6px;border:1px solid rgba(127,127,127,0.4);background:rgba(127,127,127,0.12);color:inherit;font:13px/1.4 system-ui;outline:none;}',
            '.dsh-ctb-qs-wshead{display:flex;align-items:center;gap:8px;padding:9px 12px 7px;border-bottom:1px solid rgba(255,255,255,0.08);}',
            '.dsh-ctb-qs-wstag{flex:0 0 auto;font:10px/1.4 system-ui;color:#9aa0a6;border:1px solid rgba(127,127,127,0.4);border-radius:3px;padding:1px 4px;}',
            '.dsh-ctb-qs-wstitle{flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:600 13px/1.4 system-ui;}',
          ].join('\n')
          const LIGHT_CSS = CSS + '\n' + [
            '.dsh-ctb-qs-backdrop{background:rgba(0,0,0,0.18);}',
            '.dsh-ctb-qs{background:rgba(252,252,253,0.98);border-color:rgba(0,0,0,0.12);color:#202124;}',
            '.dsh-ctb-qs-hint{color:#5f6368;border-bottom-color:rgba(0,0,0,0.08);}',
            '.dsh-ctb-qs-item.hi{background:rgba(88,120,220,0.18);}',
            '.dsh-ctb-qs-ic.none{background:rgba(0,0,0,0.15);}',
            '.dsh-ctb-qs-ws{color:#5f6368;}',
          ].join('\n')
          const close = (commit) => {
            if (revealCursor !== null) { window.removeEventListener('mousemove', revealCursor, true); revealCursor = null }
            if (backdrop !== null) { backdrop.remove(); backdrop = null }
            if (styleEl !== null) { styleEl.remove(); styleEl = null }
            panel = null
            window.__dshCtbQuickOpen = false
            if (commit === true && view[hi] !== undefined && view[hi] !== openCur) ctx.uiWorkspace.openSession(view[hi])
            query = ''
            entryCache = new Map()
            try { document.querySelector('[data-lexical-editor]')?.focus() } catch { /* 忽略 */ }
          }
          const renderHi = () => {
            if (panel === null) return
            const rows = panel.querySelectorAll('.dsh-ctb-qs-item')
            rows.forEach((r, i) => r.classList.toggle('hi', i === hi))
            if (rows[hi] !== undefined) rows[hi].scrollIntoView({ block: 'nearest' })
          }
          const move = (d) => {
            if (view.length === 0) return
            hi = (hi + d + view.length) % view.length
            renderHi()
          }
          /* 当前工作区名：含当前主会话的区；找不到取最近更新的区兜底。 */
          const currentWsTitle = (cur) => {
            try {
              const rows = ctx.get('workspaces')?.list?.getSnapshot?.()?.items ?? []
              if (cur !== undefined) {
                for (const row of rows) {
                  if (Array.isArray(row?.sessionIds) && row.sessionIds.includes(cur)
                    && typeof row.title === 'string' && row.title.length > 0) return row.title
                }
              }
              let best = null
              for (const row of rows) {
                if (best === null || (row.updatedAt ?? 0) > (best.updatedAt ?? 0)) best = row
              }
              if (best !== null && typeof best.title === 'string' && best.title.length > 0) return best.title
            } catch { /* 服务不可用 */ }
            return undefined
          }
          /* ---------- 即时搜索：原文 / 全拼 / 首字母 模糊匹配 ----------
             「帮我总结一下」可被 zj（首字母子序列）、总结（连续）、
             总下（原文字序列）、zongjie（全拼）命中。 */
          const isSubseq = (hay, needle) => {
            if (needle.length === 0) return true
            let j = 0
            for (let i = 0; i < hay.length && j < needle.length; i++) {
              if (hay[i] === needle[j]) j++
            }
            return j === needle.length
          }
          const entryOf = (id) => {
            let e = entryCache.get(id)
            if (e !== undefined) return e
            const inf = (window.__dshCtbCycleInfo ?? {})[id] ?? {}
            const title = String(inf.title ?? id)
            const ws = typeof inf.ws === 'string' ? inf.ws : ''
            const text = title + ' ' + ws
            let ini = ''
            let py = ''
            for (const ch of text) {
              const cp = ch.codePointAt(0)
              if (PY !== null && cp >= 0x4E00 && cp <= 0x9FFF) {
                const i = cp - 0x4E00
                ini += PY.initials[i] ?? '_'
                const code = PY.full.substring(i * 2, i * 2 + 2)
                py += code === '~~' ? '' : PY.syllables[parseInt(code, 36)]
              } else {
                ini += ch.toLowerCase()
                py += ch.toLowerCase()
              }
            }
            e = { lower: text.toLowerCase(), ini, py }
            entryCache.set(id, e)
            return e
          }
          const matchEntry = (e, q) => {
            if (e.lower.includes(q)) return 4
            if (isSubseq(e.lower, q)) return 3
            if (/^[\x20-\x7e]+$/.test(q)) {
              if (e.py.includes(q)) return 4
              if (isSubseq(e.py, q)) return 3
              if (e.ini.length > 0 && isSubseq(e.ini, q)) return 2
            }
            return -1
          }
          const applyQuery = () => {
            const q = query.trim().toLowerCase()
            if (q === '') {
              view = items.slice()
              const ci = openCur !== undefined ? view.indexOf(openCur) : -1
              hi = ci === -1 ? 0 : ci
            } else {
              view = items.filter(id => matchEntry(entryOf(id), q) >= 0)
              hi = view.length > 0 ? 0 : -1
            }
            renderList()
            updateStatus()
          }
          const renderList = () => {
            if (box === null) return
            while (box.firstChild !== null) box.removeChild(box.firstChild)
            const info = window.__dshCtbCycleInfo ?? {}
            view.forEach((id, i) => {
              const inf = info[id] ?? {}
              const row = document.createElement('div')
              row.className = 'dsh-ctb-qs-item' + (inf.current === true ? ' cur' : '')
              const icon = document.createElement('span')
              icon.className = 'dsh-ctb-qs-ic ' + (inf.running === true ? 'run' : inf.kidRunning === true ? 'kid' : inf.unread === true ? 'dot' : 'none')
              const name = document.createElement('span')
              name.className = 'dsh-ctb-qs-name'
              name.textContent = inf.title ?? id
              row.appendChild(icon)
              row.appendChild(name)
              if (typeof inf.ws === 'string' && inf.ws.length > 0) {
                const ws = document.createElement('span')
                ws.className = 'dsh-ctb-qs-ws'
                ws.textContent = inf.ws
                row.appendChild(ws)
              }
              row.addEventListener('mousedown', (ev) => { ev.preventDefault(); hi = i; close(true) })
              row.addEventListener('mouseenter', () => { if (hi !== i) { hi = i; renderHi() } })
              box.appendChild(row)
            })
            if (view.length === 0) {
              const empty = document.createElement('div')
              empty.className = 'dsh-ctb-qs-item'
              empty.style.opacity = '0.6'
              empty.textContent = '无匹配 —— Backspace 删词'
              box.appendChild(empty)
            }
            renderHi()
          }
          const updateStatus = () => {
            if (hintEl === null) return
            hintEl.textContent = query === ''
              ? '输入即过滤（拼音/首字母/文字） · Tab/↑↓ 移动 · 松开 Ctrl 切走（没动过 = 留驻） · Esc 取消'
              : '搜索 "' + query + '" · ' + String(view.length) + '/' + String(items.length) + ' 项 · Backspace 删词'
          }
          const open = () => {
            const cycle = window.__dshCtbCycle
            const info = window.__dshCtbCycleInfo
            if (!Array.isArray(cycle) || cycle.length < 2 || info === undefined) return
            items = cycle
            const list = ctx.sessions.list.getSnapshot()
            let cur
            for (const id of list.ids) {
              if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) { cur = id; break }
            }
            if (cur !== undefined && list.byId[cur]?.origin === 'subagent') cur = list.byId[cur].parentId ?? cur
            openCur = cur
            tabUp = false
            const ci = cur !== undefined ? items.indexOf(cur) : -1
            hi = ci === -1 ? 0 : ci
            styleEl = document.createElement('style')
            styleEl.textContent = ctx.theme.getTheme().active.colorScheme === 'light' ? LIGHT_CSS : CSS
            document.head.appendChild(styleEl)
            backdrop = document.createElement('div')
            backdrop.className = 'dsh-ctb-qs-backdrop'
            panel = document.createElement('div')
            panel.className = 'dsh-ctb-qs'
            /* 面板头：当前工作区（侧栏隐藏时的定位锚） */
            const wsHead = document.createElement('div')
            wsHead.className = 'dsh-ctb-qs-wshead'
            const wsTag = document.createElement('span')
            wsTag.className = 'dsh-ctb-qs-wstag'
            wsTag.textContent = '工作区'
            const wsTxt = document.createElement('span')
            wsTxt.className = 'dsh-ctb-qs-wstitle'
            /* 严格同源：优先取 qsInfo[cur].ws（= tab tooltip 的区后缀字段） */
            const tipWs = (window.__dshCtbCycleInfo ?? {})[cur]?.ws
            wsTxt.textContent = (typeof tipWs === 'string' && tipWs.length > 0 ? tipWs : currentWsTitle(cur)) ?? '—'
            wsHead.appendChild(wsTag)
            wsHead.appendChild(wsTxt)
            panel.appendChild(wsHead)
            /* 查询输入框：常驻 + 自动聚焦（IME 组合进这里，不再漏进聊天框） */
            searchInput = document.createElement('input')
            searchInput.type = 'text'
            searchInput.className = 'dsh-ctb-qs-input'
            searchInput.placeholder = '输入过滤：拼音 / 首字母 / 文字…'
            searchInput.addEventListener('input', () => { query = searchInput.value; applyQuery() })
            panel.appendChild(searchInput)
            /* 状态行：过滤计数 + 操作提示 */
            const hintBar = document.createElement('div')
            hintBar.className = 'dsh-ctb-qs-hint dsh-ctb-qs-hintbar'
            hintEl = document.createElement('span')
            hintEl.className = 'dsh-ctb-qs-status'
            hintBar.appendChild(hintEl)
            panel.appendChild(hintBar)
            box = document.createElement('div')
            box.className = 'dsh-ctb-qs-list'
            panel.appendChild(box)
            backdrop.appendChild(panel)
            backdrop.addEventListener('mousedown', (ev) => { if (ev.target === backdrop) close(false) })
            document.body.appendChild(backdrop)
            /* 键盘唤出：光标隐身，动鼠标才现身 */
            backdrop.classList.add('dsh-ctb-qs-hidecursor')
            revealCursor = () => { if (backdrop !== null) backdrop.classList.remove('dsh-ctb-qs-hidecursor') }
            window.addEventListener('mousemove', revealCursor, true)
            window.__dshCtbQuickOpen = true
            searchInput.value = ''
            applyQuery()
            searchInput.focus()
          }
          const onKey = (e) => {
            if (e.isComposing) return
            if (window.__dshCtbQuickOpen === true) {
              if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); return }
              if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(true); return }
              if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); move(1); return }
              if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); move(-1); return }
              if (!e.metaKey && !e.altKey && e.key === 'Tab') {
                e.preventDefault(); e.stopPropagation()
                if (e.repeat === true && tabUp === false) return /* 开列表那一下的长按重复：不走位 */
                move(e.shiftKey ? -1 : 1); return
              }
              return
            }
            if (e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Tab') {
              e.preventDefault(); e.stopPropagation()
              open()
            }
          }
          const onKeyUp = (e) => {
            if (window.__dshCtbQuickOpen !== true) return
            if (e.key === 'Tab') { tabUp = true; return }
            if (e.key === 'Control') {
              /* 焦点=当前：不退出，列表留驻继续浏览；动过才切走 */
              if (view[hi] !== undefined && view[hi] !== openCur) close(true)
            }
          }
          const onBlur = () => close(false)
          document.addEventListener('keydown', onKey, true)
          document.addEventListener('keyup', onKeyUp, true)
          window.addEventListener('blur', onBlur)
          return () => {
            document.removeEventListener('keydown', onKey, true)
            document.removeEventListener('keyup', onKeyUp, true)
            window.removeEventListener('blur', onBlur)
            close(false)
            window.__dshCtbQuick = false
          }
        }, 'quick-switcher: ctrl+tab palette')
      },
    }
  },
})
