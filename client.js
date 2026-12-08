/**
 * Client half of dsh-geek-workbench-ui — 标题栏工作台。
 *
 * 职责：
 * 1. 控件条：标题栏右侧 [左栏][右栏][手机访问][主题][菜单][⚙设置]，fixed + no-drag，
 *    与 preload 标题菜单同规范。
 * 2. 会话 Tab 条 + 工作区下拉 + 监控面板 + 通知闭环 + Ctrl+Tab 快速切换器 + 输入历史。
 * 3. 下拉菜单：导航与一次性动作（设置类偏好开关收进 ⚙ 设置中心，菜单不再改偏好）。
 * 4. 设置中心：偏好（主题 / 聊天宽度 / 提示音）+ 功能开关 + 标题栏控件显隐排序。
 *
 * 扩展：在 sections 数组里加一项即可挂自己的动作。
 */
;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui',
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
    /* 模块装配：样式、聊天宽度与快速切换器拆为官方 chunk（client.styles.js / client.chatwidth.js / client.quickswitch.js），
       经 require.async 装载（文件名受 CLIENT_CHUNK 约束：扁平、包根、client.*.js）。 */
    return {
      inject: ['theme', 'layout', 'uiWorkspace', 'sessions', 'uiSession', 'sidebarRight', 'slots', 'locale'],
      async apply(ctx) {
        /* 设置模块最先装载：所有功能开关的单一事实源（注册表 + 持久化 +
           订阅广播），client.js 与各 chunk 按 isEnabled 守卫 / 联动。 */
        const settings = await require.async('./client.settings.js')
        const { CSS } = await require.async('./client.styles.js')
        const chatWidth = await require.async('./client.chatwidth.js')
        const quickSwitch = await require.async('./client.quickswitch.js')
        const mobileShell = await require.async('./client.mobile.js')
        const chatFold = await require.async('./client.chatfold.js')
        const transcript = await require.async('./client.transcript.js')
        const serverSwitch = await require.async('./client.serverswitch.js')
        /* 片段库：composer 工具行内嵌触发（conversation.input.right 槽位，
           模型选择器左边）+ 锚定速选浮层 + 管理模态（原 client.js 平移）。 */
        const snippets = await require.async('./client.snippets.js')
        snippets.init(ctx, settings)
        let PY = null
        try { PY = await require.async('./client.pinyin.js') } catch { /* 拼音库缺失：仅原文匹配 */ }
        chatWidth.init(ctx, settings)
        quickSwitch.init(ctx, PY, settings)
        /* 移动端沉浸只在启动期判定（instant: false）：关 = 完全不挂载。 */
        if (settings.isEnabled('mobile')) mobileShell.init(ctx)
        chatFold.init(ctx, settings, transcript)
        /* 服务器切换（换心不换皮）：入驻连接中心下半分区（面板 + 远程侧「返回」胶囊）。
           按钮元素由模块创建（stripControls 引用），面板/胶囊/捕获 dsh-back 均在模块内；
           桌面壳（dshDesktop 桥可用）经官方 webview 租约同窗内嵌目标实例
           （dom-ready 仅在租约引导页装载一次，防无限重载），
           浏览器 / PWA 维持 location.assign 整页导航。 */
        serverSwitch.init(ctx, settings)
        ctx.effect(() => {
          const root = document.documentElement
          /* ── 运行模式判定 ──
             desktop：Windows 桌面壳（preload 注入 data-windows-titlebar，原行为不变）；
             wco：PWA 桌面窗口（window-controls-overlay，浏览器把标题栏区域交给页面）；
             web：普通浏览器标签页——自建 title 栏（官方布局按 Windows 标题栏语义
                  让出 40px 顶带，控件条/标签条/工作区按钮全部落位）。
             macOS 桌面壳（data-platform=darwin）与窄屏/触屏（手机，交给 mobileShell）
             维持原状不接管。 */
          const desktopTitlebar = root.hasAttribute('data-windows-titlebar')
          let mode = 'web'
          if (desktopTitlebar) {
            mode = 'desktop'
          } else if (root.getAttribute('data-platform') === 'darwin') {
            return undefined
          } else {
            try {
              const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
              const narrow = typeof matchMedia === 'function' && matchMedia('(max-width: 700px)').matches
              if (coarse || narrow) return undefined
              const wco = navigator.windowControlsOverlay
              const wcoQuery = typeof matchMedia === 'function' && matchMedia('(display-mode: window-controls-overlay)').matches
              if ((typeof wco === 'object' && wco !== null && wco.visible === true) || wcoQuery) mode = 'wco'
            } catch { /* 检测失败按 web 处理 */ }
          }
          root.dataset.ctbMode = mode
          window.__dshCtbMode = mode
          /* 浏览器/PWA：把「标题栏存在」的官方语义补上（官方布局据此让出顶带、
             侧栏开关上移入顶带），高度对齐桌面壳的 40px；WCO 用浏览器实际高度。
             HMR/卸载时在清理函数里还原。 */
          const selfTitlebar = mode !== 'desktop'
          if (selfTitlebar) {
            root.setAttribute('data-windows-titlebar', '')
            root.style.setProperty('--dsh-windows-titlebar-height',
              mode === 'wco' ? 'env(titlebar-area-height, 40px)' : '40px')
          }
          /* ---- 幽灵实例清扫（自愈）----
             HMR 窗口期若某次装载在 effect 中途抛错（尚未返回清理函数），
             已挂载的 DOM 会永久滞留、无人回收——代码改到一半的中间态最
             易触发，表现为标题栏 / Tab 条整条重复叠放。挂载前把所有插件
             根元素连根拔掉：正常 HMR 的旧实例先经清理函数退场（此处扫
             不到任何东西），只有残根会被清掉，坏重载不再叠加。 */
          for (const ghost of document.querySelectorAll(
            '.dsh-ctb-bar, .dsh-ctb-tabs, .dsh-ctb-menu, .dsh-ctb-wsmenu, .dsh-ctb-share, '
            + '.dsh-ctb-connect, .dsh-ctb-settings, .dsh-ctb-tabmenu, .dsh-ctb-monitor, .dsh-ctb-outline-rail, '
            + '.dsh-ctb-outline-panel, .dsh-ss-panel, style[data-plugin="dsh-geek-workbench-ui"]',
          )) ghost.remove()
          const element = document.createElement('style')
          element.setAttribute('data-plugin', 'dsh-geek-workbench-ui')
          element.textContent = CSS
          document.head.appendChild(element)

          /* PWA 接入：页面没有 manifest 时补一个（宿主半提供
             /titlebar-tools/manifest.webmanifest）。浏览器「安装应用 / 创建
             快捷方式」后，PWA 窗口优先以 window-controls-overlay 打开——
             标题栏区域交给页面，控件条/标签条落在该区域且可拖拽移动窗口。 */
          let manifestLink = null
          if (selfTitlebar && document.querySelector('link[rel="manifest"]') === null) {
            try {
              manifestLink = document.createElement('link')
              manifestLink.rel = 'manifest'
              manifestLink.href = '/titlebar-tools/manifest.webmanifest?start='
                + encodeURIComponent(location.pathname + location.search)
              document.head.appendChild(manifestLink)
            } catch { /* 忽略 */ }
          }

          const bar = document.createElement('div')
          bar.className = 'dsh-ctb-bar'

          /* ---- 顶层按钮：主题（纯单色图标，无文字）---- */
          const THEME_SUN_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M12.6 3.4l-1.1 1.1M4.5 11.5l-1.1 1.1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'
          const THEME_MOON_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13.2 9.9A5.5 5.5 0 0 1 6.1 2.8a5.5 5.5 0 1 0 7.1 7.1Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>'
          const MENU_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4.2h11M2.5 8h11M2.5 11.8h11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'
          const BELL_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2.2a3.8 3.8 0 0 0-3.8 3.8v2.2c0 .9-.4 1.7-1.1 2.2l-.3.3h10.4l-.3-.3c-.7-.5-1.1-1.3-1.1-2.2V6A3.8 3.8 0 0 0 8 2.2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M6.4 12.2a1.7 1.7 0 0 0 3.2 0" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'
          const themeButton = document.createElement('button')
          themeButton.type = 'button'
          themeButton.title = '切换浅色 / 深色主题'
          const syncThemeButton = () => {
            const scheme = ctx.theme.getTheme().active.colorScheme
            themeButton.innerHTML = scheme === 'dark' ? THEME_MOON_SVG : THEME_SUN_SVG
            themeButton.title = scheme === 'dark' ? '当前深色 · 点击切换浅色' : '当前浅色 · 点击切换深色'
            /* 自挂主题标记：深色专属描边校准等 CSS 作用域用。 */
            document.documentElement.dataset.ctbScheme = scheme
            syncPrefChecks() /* 设置中心偏好行同步复勾 */
          }
          themeButton.addEventListener('click', () => {
            const scheme = ctx.theme.getTheme().active.colorScheme
            ctx.theme.setTheme(scheme === 'dark' ? 'light' : 'dark')
          })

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
          menuButton.innerHTML = MENU_SVG
          menuButton.title = '菜单'
          menuButton.setAttribute('aria-haspopup', 'menu')
          menuButton.setAttribute('aria-expanded', 'false')

          /* ---- 顶层按钮：通知中心（菜单右侧）---- */
          const bellButton = document.createElement('button')
          bellButton.type = 'button'
          bellButton.className = 'dsh-ctb-bell'
          bellButton.innerHTML = BELL_SVG
          bellButton.title = '通知中心'
          bellButton.setAttribute('aria-haspopup', 'dialog')
          bellButton.setAttribute('aria-expanded', 'false')
          const bellBadge = document.createElement('span')
          bellBadge.className = 'badge'
          bellBadge.hidden = true
          bellButton.appendChild(bellBadge)

          const closeMenu = () => {
            menu.hidden = true
            menuButton.setAttribute('aria-expanded', 'false')
          }
          const toggleMenu = () => {
            menu.hidden = !menu.hidden
            menuButton.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true')
            if (!menu.hidden) {
              const rect = menuButton.getBoundingClientRect()
              const width = menu.getBoundingClientRect().width
              menu.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + 'px'
              menu.style.top = Math.ceil(rect.bottom + 4) + 'px'
            }
          }
          menuButton.addEventListener('click', toggleMenu)
          /* 浏览器里申请通知权限需要用户手势：首次点开菜单时顺手申请
             （桌面 Electron 自动授予，此调用无感）。 */
          if (mode !== 'desktop') {
            menuButton.addEventListener('click', () => {
              try {
                if (typeof Notification === 'function' && Notification.permission === 'default') {
                  void Notification.requestPermission()
                }
              } catch { /* 忽略 */ }
            })
          }

          /* ---- 顶层按钮：当前工作区（下拉切换本区会话）----
             侧栏隐藏时的常驻定位锚：按钮常显当前工作区名，
             点开下拉即可切换同工作区的会话。 */
          const wsButton = document.createElement('button')
          wsButton.type = 'button'
          wsButton.className = 'dsh-ctb-wsbtn'
          wsButton.title = '当前工作区 · 点击切换本区会话'
          wsButton.setAttribute('aria-haspopup', 'menu')
          /* 自适应宽 + 图标：最大宽随侧栏可用空间动态调整，尽量不截断区名 */
          wsButton.style.cssText = 'width:auto;max-width:140px;height:calc(100% - 8px);padding:0 8px;margin-right:4px;display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;border:0;background:transparent;font:inherit;font-size:12px;line-height:1;cursor:default;white-space:nowrap;-webkit-app-region:no-drag;'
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
            if (!settings.isEnabled('win-title')) return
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
            const nextTitle = typeof row?.title === 'string' && row.title.length > 0 ? row.title : '工作区'
            if (wsName.textContent !== nextTitle) {
              wsName.textContent = nextTitle
              wsButton.title = nextTitle + ' · 点击切换本区会话'
              placeTabs() /* 区名宽窄变化 → 重算右对齐位置 */
              scheduleRenderTabs() /* 区名宽窄变化 → 重排标签条 */
            }
            syncWinTitle() /* 当前会话变了 → 标题跟着变 */
          }
          const closeWsMenu = () => { wsMenu.hidden = true }
          /* 双列级联：左 = 工作区列表，右 = 选中区的会话；打开时双双勾选当前。 */
          let wsMenuFocus = null
          /* 按工作区分组（显示层开关，默认关）：开 = 运行区与未读区内部按
             工作区列表顺序分组（同区同工作区保持原相对序，稳定排序）；
             已读区与三区队列存储一律不动——「区内永不重排」契约保留在
             队列层，关掉开关即还原原顺序。开关项在工作区下拉左列底部。 */
          let tabsWsGroup = false
          try { tabsWsGroup = localStorage.getItem('dsh-ctb-tabs-wsgroup') === '1' } catch { /* 忽略 */ }
          const setTabsWsGroup = (on) => {
            tabsWsGroup = on === true
            try { localStorage.setItem('dsh-ctb-tabs-wsgroup', tabsWsGroup ? '1' : '0') } catch { /* 忽略 */ }
            renderTabs()
          }
          /* 分区显示开关（显示层，默认全开）：关 = 对应区非固定成员不进
             条子；固定标签恒显（「永不折叠」承诺优先），当前会话所在区被
             关时经 baseR/baseU/baseB 保底单显（当前绝不裁）。隐藏的会话
             不消失——⋯ 下拉与 Ctrl+Tab 快速切换器仍全量可切，三区队列
             存储一律不动，开回来即还原。开关项在工作区下拉「设置」组。 */
          let tabsShowRun = true
          let tabsShowUnread = true
          let tabsShowRead = true
          try {
            if (localStorage.getItem('dsh-ctb-tabs-showrun') === '0') tabsShowRun = false
            if (localStorage.getItem('dsh-ctb-tabs-showunread') === '0') tabsShowUnread = false
            if (localStorage.getItem('dsh-ctb-tabs-showread') === '0') tabsShowRead = false
            /* 旧「隐藏已读」键一次性迁移为「显示已读的」（迁移后删旧键，避免重启反复覆盖新值）。 */
            const legacyHideRead = localStorage.getItem('dsh-ctb-tabs-hideread')
            if (legacyHideRead !== null) {
              if (legacyHideRead === '1') tabsShowRead = false
              localStorage.setItem('dsh-ctb-tabs-showread', tabsShowRead ? '1' : '0')
              localStorage.removeItem('dsh-ctb-tabs-hideread')
            }
          } catch { /* 忽略 */ }
          const setTabsZoneShow = (zone, on) => {
            const want = on === true
            if (zone === 'run') tabsShowRun = want
            else if (zone === 'unread') tabsShowUnread = want
            else tabsShowRead = want
            try {
              localStorage.setItem(zone === 'run' ? 'dsh-ctb-tabs-showrun' : zone === 'unread' ? 'dsh-ctb-tabs-showunread' : 'dsh-ctb-tabs-showread', want ? '1' : '0')
            } catch { /* 忽略 */ }
            lastLayoutKey = '' /* 布局指纹不含开关本身：强制重排一次 */
            renderTabs()
          }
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
            /* 左列：工作区（✓ 当前区，高亮 = 右列正在展示的区）。
               两列必须直接挂在 wsMenu 上（它自身就是 display:flex + gap），
               不能再包一层 flex 容器：包装层的自动最小宽会把 nowrap 的长会话名
               整根传导成 min-content ≈ max-content，flex-shrink 压不下去，
               右列连同滚动条会一起溢出菜单右边界（实测溢出约 457px）。 */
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
            /* 左列底部：标签条显示开关组（按工作区分组 / 隐藏已读 Tab，
               切换不关菜单，勾选态即时回显）——分隔线带「设置」小节标签，
               与顶部「工作区」标签对仗。 */
            const grpSep = document.createElement('div')
            grpSep.className = 'label'
            grpSep.textContent = '设置'
            grpSep.style.cssText = 'margin-top:5px;border-top:0.5px solid var(--dsw-alias-border-l3);padding-top:7px;'
            left.appendChild(grpSep)
            const grpBtn = document.createElement('button')
            grpBtn.type = 'button'
            grpBtn.className = 'item'
            if (tabsWsGroup) grpBtn.setAttribute('data-on', '')
            const grpCheck = document.createElement('span')
            grpCheck.className = 'check'
            grpCheck.textContent = '✓'
            const grpTxt = document.createElement('span')
            grpTxt.className = 'txt'
            grpTxt.textContent = '按工作区分组'
            grpBtn.appendChild(grpCheck)
            grpBtn.appendChild(grpTxt)
            grpBtn.title = '运行区与未读区内部按工作区分组排列（已读区不动；关闭即还原原顺序）'
            grpBtn.addEventListener('click', () => {
              setTabsWsGroup(!tabsWsGroup)
              renderWsMenu()
            })
            left.appendChild(grpBtn)
            /* 分区显示开关（设置组）：三区按条子顺序排列，切换不关菜单，勾选态即时回显。 */
            const zoneRow = (text, isOn, title, onClick) => {
              const btn = document.createElement('button')
              btn.type = 'button'
              btn.className = 'item'
              if (isOn) btn.setAttribute('data-on', '')
              const check = document.createElement('span')
              check.className = 'check'
              check.textContent = '✓'
              const txt = document.createElement('span')
              txt.className = 'txt'
              txt.textContent = text
              btn.append(check, txt)
              btn.title = title
              btn.addEventListener('click', onClick)
              left.appendChild(btn)
            }
            zoneRow('显示正在运行的', tabsShowRun,
              '运行区（运行中 / 子代理运行 / 空白新会话）进条子；固定标签与当前会话保底显示',
              () => { setTabsZoneShow('run', !tabsShowRun); renderWsMenu() })
            zoneRow('显示未读的', tabsShowUnread,
              '完成区（跑完未读）进条子；当前会话保底显示',
              () => { setTabsZoneShow('unread', !tabsShowUnread); renderWsMenu() })
            zoneRow('显示已读的', tabsShowRead,
              '已读区（完成已读）进条子；当前会话保底显示，⋯ 与 Ctrl+Tab 仍可切换全部',
              () => { setTabsZoneShow('read', !tabsShowRead); renderWsMenu() })
            /* 工作区色标（彩色的）：从设置中心功能页迁来的标签栏细节开关，
               注册表机制照旧（settings.toggle + 订阅广播即时重渲染）。 */
            zoneRow('工作区色标', wsColorOn(),
              '按工作区给标签分配低饱和顶条色，一眼区分多项目',
              () => { toggleWsColor(); renderWsMenu() })
            wsMenu.appendChild(left)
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
            wsMenu.appendChild(right)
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

          /* 通知开关与标签色标已收编进设置模块（旧散键 dsh-ctb-notify /
             dsh-ctb-wscolor 由 settings 一次性迁移），读取一律走 isEnabled。 */
          const notifyOn = () => settings.isEnabled('notify')
          const wsColorOn = () => settings.isEnabled('ws-color')
          const toggleWsColor = () => {
            settings.toggle('ws-color')
            lastLayoutKey = ''
            renderTabs()
          }
          /* 提示音三档：'pending'（仅待交互）/ 'all'（待交互+完成）/ 'off'（静音） */
          let soundMode = 'pending'
          try {
            const savedSound = localStorage.getItem('dsh-ctb-sound')
            if (savedSound === 'pending' || savedSound === 'all' || savedSound === 'off') soundMode = savedSound
          } catch { /* 忽略 */ }
          const setSoundMode = (next) => {
            soundMode = next
            try { localStorage.setItem('dsh-ctb-sound', next) } catch { /* 忽略 */ }
            renderMonitor()
            syncPrefChecks() /* 设置中心偏好行同步复勾 */
          }
          const cycleSoundMode = () => {
            setSoundMode(soundMode === 'pending' ? 'all' : soundMode === 'all' ? 'off' : 'pending')
          }
          const soundLabel = () => (soundMode === 'pending' ? '🔔 仅待交互响' : soundMode === 'all' ? '🔔 全部响' : '🔕 静音')
          const playAlertTone = (kind) => {
            if (soundMode === 'off') return
            if (soundMode === 'pending' && kind !== 'pending') return
            try {
              const AudioCtx = window.AudioContext || window.webkitAudioContext
              if (typeof AudioCtx !== 'function') return
              const ac = new AudioCtx()
              const play = (freq, start, dur, gainVal) => {
                const osc = ac.createOscillator()
                const gain = ac.createGain()
                osc.type = 'sine'
                osc.frequency.setValueAtTime(freq, ac.currentTime + start)
                gain.gain.setValueAtTime(0.0001, ac.currentTime + start)
                gain.gain.exponentialRampToValueAtTime(gainVal, ac.currentTime + start + 0.015)
                gain.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + start + dur)
                osc.connect(gain)
                gain.connect(ac.destination)
                osc.start(ac.currentTime + start)
                osc.stop(ac.currentTime + start + dur + 0.02)
              }
              if (kind === 'pending') {
                play(660, 0, 0.14, 0.06)
                play(880, 0.12, 0.18, 0.06)
              } else {
                play(784, 0, 0.14, 0.045)
              }
              setTimeout(() => { try { void ac.close() } catch { /* 忽略 */ } }, 600)
            } catch { /* 音频不可用 */ }
          }
          /** 菜单分区定义：加自己的动作就在这里加一项；feat 指向所属功能
              开关（settings 注册表 id），功能关闭时入口一起消失。
              菜单只放导航与一次性动作——设置类偏好（主题 / 宽度 / 提示音）
              统一收进 ⚙ 设置中心「偏好」分区，就地快捷按钮照旧。 */
          const sections = [
            { label: '导航', col: 'l', items: [
              { text: '命令面板（Ctrl+Shift+P）', run: () => { openCommandPalette() } },
              { text: '快速切换器（Ctrl+Tab）', feat: 'quickswitch', run: () => { window.__dshCtbQuickSwitch?.open() } },
              { text: '对话大纲（Ctrl+Shift+O）', feat: 'outline', run: () => { toggleOutline() } },
              { text: 'Prompt 片段库（Ctrl+Shift+K）', feat: 'snippets', run: () => { snippets.openModal() } },
              { text: '下一待交互 / 未读（Alt+N）', feat: 'notify', run: () => { jumpNextAttention() } },
            ] },
            { label: '页面 · 面板', col: 'r', items: [
              { text: '设置中心', run: () => { toggleSettings() } },
              { text: '回到对话', run: () => ctx.layout.selectPanel(null) },
              { text: '插件页', run: () => ctx.layout.selectPanel('plugins') },
              { text: '切换左侧栏', run: () => ctx.layout.toggleSidebar() },
              { text: '切换右侧栏（Ctrl+Alt+B）', run: () => {
                if (ctx.sidebarRight.mounted.getSnapshot() === undefined) return
                ctx.sidebarRight.toggleExpanded()
              } },
              { text: '连接中心（手机访问 / 换心不换皮）', run: () => { openConnect() } },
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
            ] },
            { label: '会话', col: 'r', items: [
              { text: '导出当前对话为 Markdown', feat: 'export', run: () => { exportConversationMarkdown() } },
              { text: '复制最后一条完整回答', feat: 'export', run: () => { copyLastReply() } },
            ] },
            { label: '问答折叠', col: 'l', feat: 'chat-fold', items: [
              { text: '全部折叠（轮次概览）', run: () => {
                const api = window.__dshChatFold
                if (api === undefined) { showToast('问答折叠模块未就绪'); return }
                const n = api.collapseAll()
                showToast(n > 0 ? '已折叠 ' + String(n) + ' 轮（点预览行展开单轮）'
                  : '当前会话没有可折叠的轮次')
              } },
              { text: '全部展开', run: () => {
                const api = window.__dshChatFold
                if (api === undefined) { showToast('问答折叠模块未就绪'); return }
                const n = api.expandAll()
                showToast(n > 0 ? '已展开 ' + String(n) + ' 轮' : '当前没有已折叠的轮次')
              } },
            ] },
          ]

          /* 双列分区：与工作区切换下拉（wsMenu）同款布局——左列 = 导航 +
             问答折叠，右列 = 页面·面板 + 会话，中间竖分隔线、各自滚动；
             通知中心固定跳到最后，整行跨双列。 */
          const renderMenu = () => {
            menu.replaceChildren()
            const cols = { l: document.createElement('div'), r: document.createElement('div') }
            cols.l.className = 'mcol mcol-l'
            cols.r.className = 'mcol mcol-r'
            for (const section of sections) {
              if (section.feat !== undefined && !settings.isEnabled(section.feat)) continue
              const host = cols[section.col ?? 'r']
              const label = document.createElement('div')
              label.className = 'label'
              label.textContent = section.label
              host.appendChild(label)
              for (const item of section.items) {
                if (item.feat !== undefined && !settings.isEnabled(item.feat)) continue
                const row = document.createElement('button')
                row.type = 'button'
                row.className = 'item'
                row.setAttribute('role', 'menuitem')
                row.textContent = item.text
                row.addEventListener('click', () => {
                  try { item.run() } catch (error) { console.warn('titlebar-tools:', error) }
                  closeMenu()
                })
                host.appendChild(row)
              }
            }
            if (cols.l.childElementCount > 0) menu.appendChild(cols.l)
            if (cols.r.childElementCount > 0) menu.appendChild(cols.r)
            /* 通知中心：固定最后一行，跨双列整行。 */
            if (settings.isEnabled('notify')) {
              const row = document.createElement('button')
              row.type = 'button'
              row.className = 'item wide'
              row.setAttribute('role', 'menuitem')
              row.textContent = '通知中心（监控 / 问答）'
              row.addEventListener('click', () => {
                try { toggleMonitor() } catch (error) { console.warn('titlebar-tools:', error) }
                closeMenu()
              })
              menu.appendChild(row)
            }
          }
          renderMenu()
          /* ---- 顶层按钮：连接中心（手机访问 + 服务器切换合一）----
             一个 🌐 按钮、一个堆叠面板：上半「手机访问」（网络页签 +
             二维码 + URL），下半「服务器 · 换心不换皮」（清单 + 预检 +
             智能识别表单，仅桌面壳且功能开启时出现）——两者同为「连接」
             语义：把本实例分享给手机 / 把本窗口连到其他实例。host 半对
             本宿主自身签发带 token 的 URL（手机直连同一宿主，无独立
             web 子进程）。 */
          const GLOBE_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6" stroke="currentColor" stroke-width="1.3"/><ellipse cx="8" cy="8" rx="2.8" ry="6" stroke="currentColor" stroke-width="1.3"/><path d="M2 8h12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>'
          const connectButton = document.createElement('button')
          connectButton.type = 'button'
          /* 注意：按钮类名 dsh-ctb-connectbtn ≠ 面板类名 dsh-ctb-connect
             （面板样式 460px 定宽 / fixed 定位，绝不能落到按钮上）。 */
          connectButton.className = 'dsh-ctb-connectbtn'
          connectButton.innerHTML = GLOBE_SVG
          connectButton.title = '连接中心（手机访问 / 切换服务器）'

          const connectPanel = document.createElement('div')
          connectPanel.className = 'dsh-ctb-connect'
          connectPanel.setAttribute('role', 'dialog')
          connectPanel.setAttribute('aria-label', '连接中心')
          connectPanel.hidden = true
          connectPanel.innerHTML = [
            '<div class="chead">',
            '  <div class="t">连接中心</div>',
            '  <button type="button" class="x">✕</button>',
            '</div>',
            '<div class="cpane cshare"></div>',
            '<div class="cpane cserver"></div>',
          ].join('')
          connectPanel.querySelector('.x').title = '关闭'

          /* 手机访问分区：左二维码右信息列的紧凑横排，挂进连接中心上半区。 */
          const sharePanel = document.createElement('div')
          sharePanel.className = 'dsh-ctb-share'
          sharePanel.innerHTML = [
            '<div class="nets"></div>',
            '<div class="modes"></div>',
            '<div class="body">',
            '  <div class="qr"><img alt="访问二维码" /></div>',
            '  <div class="info">',
            '    <div class="title"></div>',
            '    <div class="status"></div>',
            '    <div class="url"></div>',
            '    <div class="row">',
            '      <button type="button" class="copy">复制链接</button>',
            '      <button type="button" class="open">浏览器打开</button>',
            '      <button type="button" class="reset" hidden>重置钥匙</button>',
            '    </div>',
            '  </div>',
            '</div>',
          ].join('')
          const shareNets = sharePanel.querySelector('.nets')
          const shareTitle = sharePanel.querySelector('.title')
          const shareStatus = sharePanel.querySelector('.status')
          const shareQr = sharePanel.querySelector('.qr img')
          const shareUrl = sharePanel.querySelector('.url')
          const shareCopy = sharePanel.querySelector('.copy')
          const shareOpen = sharePanel.querySelector('.open')
          const shareModes = sharePanel.querySelector('.modes')
          const shareReset = sharePanel.querySelector('.reset')
          connectPanel.querySelector('.cshare').appendChild(sharePanel)
          let shareReqSeq = 0
          /* 令牌掩码：完整 URL 只进剪贴板不上屏，防投屏 / 旁窥泄密。 */
          const maskShareUrl = (url) => url.replace(/([?&](?:token|key)=)[^&]+/i, '$1••••••')
          /* 复制含令牌完整链接：clipboard API 优先；非安全上下文（LAN
             http 打开的 web 版没有 clipboard API）走 execCommand 兜底。 */
          const copyShareUrl = async (url) => {
            try { await navigator.clipboard.writeText(url); return true } catch { /* 走兜底 */ }
            try {
              const helper = document.createElement('textarea')
              helper.value = url
              helper.setAttribute('readonly', '')
              helper.style.position = 'fixed'
              helper.style.opacity = '0'
              document.body.appendChild(helper)
              helper.select()
              const ok = document.execCommand('copy')
              helper.remove()
              return ok
            } catch { return false }
          }
          /* 链接模式：stable = 稳定收藏（mobile-entry 跳板，重启不失效）；
             temp = 临时 token（重启即失效，适合临时分享）。 */
          let shareMode = 'stable'
          let shareData = null
          let shareNetwork = ''
          const renderShare = () => {
            if (shareData === null) return
            const wantStable = shareMode === 'stable'
            const stable = wantStable && typeof shareData.stableUrl === 'string'
            const link = stable ? shareData.stableUrl : shareData.url
            shareTitle.textContent = '手机访问 · ' + shareData.label + '（' + shareData.ip + '）'
            if (wantStable && !stable) {
              shareStatus.textContent = '宿主半未提供稳定链接（更新插件并重启软件后可用），已显示临时链接'
            } else if (stable) {
              shareStatus.textContent = '手机收藏此链接 · 软件重启后依然有效（认证一次 30 天免登录；钥匙可随时重置作废）'
            } else {
              /* token 是进程级的：软件重启即换新，旧链接 / 旧码失效。 */
              shareStatus.textContent = '手机扫码直连本机宿主 · 认证一次 30 天免登录（软件重启后 token 换新，届时重新扫码 / 复制）'
            }
            shareUrl.textContent = maskShareUrl(link)
            shareQr.src = '/titlebar-tools/web-server?network=' + encodeURIComponent(shareNetwork) + '&format=qr' + (stable ? '&mode=stable' : '')
            shareOpen.disabled = false
            shareCopy.disabled = false
            shareReset.hidden = !stable
            shareOpen.onclick = () => window.open(link, '_blank', 'noopener')
            shareCopy.title = stable
              ? '复制稳定收藏链接（重启不失效；可在本面板重置钥匙使其作废）'
              : '复制含 token 的完整链接（token 在软件重启后失效）'
            shareCopy.onclick = async () => {
              if (await copyShareUrl(link)) {
                shareCopy.textContent = '已复制 ✓'
                window.setTimeout(() => { shareCopy.textContent = '复制链接' }, 1500)
                showToast(stable
                  ? '稳定链接已复制——收藏到手机即可，软件重启后依然有效'
                  : '链接已复制——token 在软件重启后失效，届时请重新复制或扫码')
              } else shareStatus.textContent = '复制失败——请改用手机扫码'
            }
          }
          const setShareMode = (mode) => {
            shareMode = mode
            for (const btn of shareModes.querySelectorAll('button')) btn.classList.toggle('active', btn.dataset.mode === mode)
            renderShare()
          }
          for (const [mode, text] of [['stable', '⭐ 稳定收藏'], ['temp', '⏱ 临时 token']]) {
            const btn = document.createElement('button')
            btn.type = 'button'
            btn.dataset.mode = mode
            btn.textContent = text
            btn.classList.toggle('active', mode === shareMode)
            btn.addEventListener('click', () => { setShareMode(mode) })
            shareModes.appendChild(btn)
          }
          shareReset.title = '重置稳定钥匙：旧收藏链接立即失效，生成新的（进程 token 不受影响）'
          shareReset.onclick = async () => {
            if (shareData === null || shareReset.disabled) return
            shareReset.disabled = true
            try {
              const response = await fetch('/titlebar-tools/web-server?network=' + encodeURIComponent(shareNetwork) + '&action=rotate', { cache: 'no-store' })
              const data = await response.json().catch(() => ({}))
              if (!response.ok || data.error !== undefined) throw new Error(data?.error ?? 'HTTP ' + String(response.status))
              shareData = { ...shareData, stableUrl: data.stableUrl }
              renderShare()
              showToast('钥匙已重置——旧收藏链接即刻失效，请重新复制 / 扫码')
            } catch (error) {
              showToast('重置失败：' + String(error?.message ?? error))
            } finally {
              shareReset.disabled = false
            }
          }
                    const loadShare = async (network) => {
            const seq = ++shareReqSeq
            for (const tab of shareNets.querySelectorAll('button')) tab.classList.toggle('active', tab.dataset.network === network)
            shareTitle.textContent = '手机访问'
            shareStatus.textContent = '正在生成访问地址…'
            shareQr.removeAttribute('src')
            shareUrl.textContent = ''
            shareOpen.disabled = true
            shareCopy.disabled = true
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
              shareData = data
              shareNetwork = network
              renderShare()
            } catch (error) {
              if (seq !== shareReqSeq) return
              shareStatus.textContent = '生成失败：' + String(error?.message ?? error)
            }
          }
          const showShare = async () => {
            const seq = ++shareReqSeq
            shareTitle.textContent = '手机访问'
            shareStatus.textContent = '正在获取网络清单…'
            shareQr.removeAttribute('src')
            shareUrl.textContent = ''
            shareOpen.disabled = true
            shareCopy.disabled = true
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
            }
          }
          /* 开合：连接中心一开两个分区各自就绪——手机访问拉网络清单，
             服务器分区（桌面壳且功能开）由模块 activate 刷新清单与预检；
             再点按钮或点壳层 ✕ / Esc / 点外部即整体关闭。 */
          const connectServerReady = () => serverSwitch.supported() && settings.isEnabled('switch')
          const openConnect = () => {
            closeMenu(); closeMonitor(); closeSettings(); closeTabMenu(); closeChildMenu(); closeWsMenu(); closeTabCtxMenu()
            connectPanel.querySelector('.cserver').hidden = !connectServerReady()
            connectPanel.hidden = false
            void showShare()
            if (connectServerReady()) void serverSwitch.activate()
          }
          const closeConnect = () => {
            shareReqSeq++
            connectPanel.hidden = true
            serverSwitch.close()
          }
          connectButton.addEventListener('click', () => { closeMenu(); if (connectPanel.hidden) openConnect(); else closeConnect() })
          connectPanel.querySelector('.x').addEventListener('click', closeConnect)
          /* 服务器切换模块入驻下半分区：面板改嵌入式，远程态 ↩ 角标挂
             到连接按钮；外部 open()（远程胶囊 / 命令面板）经 onShow 打开
             整个连接中心。 */
          serverSwitch.embed({
            button: connectButton,
            mount: connectPanel.querySelector('.cserver'),
            onShow: () => { openConnect() },
            /* 模块请求整体关闭（切走远程 / 「本机」行返回）：只藏服务器
               分区的话，二维码分区会浮在远程内嵌层上点不掉。 */
            onHide: () => { closeConnect() },
          })

          /* ---- 会话 Tab 条：官方菜单右侧，切换运行中/跑完未看的会话 ----
             数据面：ctx.sessions.list（目录+标题+mainView 保留计数）、
             ctx.uiSession.sessionStatus（running / completionUnread）；
             切换走 ctx.uiWorkspace.openSession；当前会话 =
             retainedBy.mainView > 0 的那一行。 */
          const tabsStrip = document.createElement('div')
          tabsStrip.className = 'dsh-ctb-tabs'
          /* 滚动视口：条子本体不再滚动——[折叠开关][tab 视口(滚动)][工作区▾][⋯]。
             多 tab 溢出只滚走 tab 区，工作区 / ⋯ 恒贴可视右缘（此前整条滚动，
             溢出时 margin-left:auto 的工作区按钮被滚出可视区——「不见了」）。 */
          const tabsViewport = document.createElement('div')
          tabsViewport.className = 'dsh-ctb-tabvp'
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
          /* 前排折叠开关（工作区右侧双箭头）：一键收起 / 展开优先组——
             有固定折固定、没固定折运行中、再没有折未读（按此优先级取
             第一个非空组；组是否被显示开关关着不影响规则，折起只是
             不进条子）。与分区显示开关正交：⋯ 下拉 / Ctrl+Tab 快切
             全量可切，当前会话保底恒显（「永不折叠」承诺同款）。
             状态持久化，重启保持。 */
          let frontFoldOn = false
          try { frontFoldOn = localStorage.getItem('dsh-ctb-frontfold') === '1' } catch { /* 忽略 */ }
          const foldButton = document.createElement('button')
          foldButton.type = 'button'
          foldButton.className = 'dsh-ctb-tabfold'
          /* 图标用同款 stroke 风 SVG 双箭头（字形 «/» 观感像书名号，弃用）。 */
          const FOLD_SVG_LEFT = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M7.5 4L3.5 8L7.5 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.5 4L8.5 8L12.5 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
          const FOLD_SVG_RIGHT = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8.5 4L12.5 8L8.5 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M3.5 4L7.5 8L3.5 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
          const foldChev = document.createElement('span')
          foldChev.className = 'chev'
          foldChev.innerHTML = FOLD_SVG_LEFT
          const foldCountEl = document.createElement('span')
          foldCountEl.className = 'n'
          foldButton.append(foldChev, foldCountEl)
          foldButton.hidden = true
          foldButton.addEventListener('click', () => {
            frontFoldOn = !frontFoldOn
            try { localStorage.setItem('dsh-ctb-frontfold', frontFoldOn ? '1' : '0') } catch { /* 忽略 */ }
            lastLayoutKey = '' /* 布局指纹不含折叠态：强制重排一次 */
            renderTabs()
          })
          /* 条内排列 = [工作区▾][折叠开关][tab 滚动视口][⋯]：工作区居条首
             （右缘贴侧栏右缘），折叠开关夹在工作区与首个 tab 之间（左缘对齐
             侧栏右缘），⋯ 恒贴可视右缘。此前把工作区误挪条尾——多 tab 溢出
             时被滚出可视区（「不见了」的根因），回到条首即恒显。 */
          tabsStrip.appendChild(wsButton)
          tabsStrip.appendChild(foldButton)
          tabsStrip.appendChild(tabsViewport)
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
              if (next.length === 0 || next === original) { lastLayoutKey = ''; renderTabs(); return }
              try {
                /* 与侧栏双击重命名同一官方通道（sessions.using → binding.rename）。 */
                const result = await ctx.sessions.using(id, { source: 'workspaceOperation' }, reference =>
                  reference.binding.session.rename(next))
                if (result?.ok !== true) console.warn('geekui: rename rejected', result?.error)
              } catch (error) { console.warn('geekui: rename failed', error) }
              lastLayoutKey = ''
              renderTabs()
            }
            const cancel = () => {
              if (renamingId !== id) return
              renamingId = undefined
              lastLayoutKey = ''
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
            const next = JSON.stringify(ids)
            try {
              if (localStorage.getItem(key) !== next) localStorage.setItem(key, next)
            } catch { /* 忽略 */ }
          }
          /* Tab 右键菜单（固定 / 重命名）+ 固定集合持久化 */
          const tabCtxMenu = document.createElement('div')
          tabCtxMenu.className = 'dsh-ctb-tabmenu'
          tabCtxMenu.setAttribute('role', 'menu')
          tabCtxMenu.hidden = true
          const closeTabCtxMenu = () => { tabCtxMenu.hidden = true }
          let pinnedSet = new Set(loadQueue('dsh-ctb-pinned'))
          const togglePinTab = (id) => {
            if (pinnedSet.has(id)) pinnedSet.delete(id)
            else pinnedSet.add(id)
            saveQueue('dsh-ctb-pinned', [...pinnedSet])
            lastLayoutKey = ''
            renderTabs()
          }
          /* 存档：走官方 workspaces 服务 archiveSession(sessionId, { stopActivity })。
             运行中的会话不带 stopActivity 会被官方以 workspace/session-active 拒绝，
             菜单据此加一项「停止运行并存档」；存档成功后标签条按归档过滤自动消失
             （订阅驱动重渲染，这里再补一次兜底），并顺手清掉本插件的固定标记。 */
          const archiveTabSession = async (id, stopActivity) => {
            try {
              await ctx.get('workspaces')?.archiveSession?.(id, stopActivity === true ? { stopActivity: true } : {})
              if (pinnedSet.has(id)) {
                pinnedSet.delete(id)
                saveQueue('dsh-ctb-pinned', [...pinnedSet])
              }
              lastLayoutKey = ''
              renderTabs()
            } catch (error) {
              const rpc = error?.rpcError ?? error ?? {}
              const code = typeof rpc?.code === 'string' ? rpc.code : ''
              if (code === 'workspace/session-active') {
                showToast('该会话仍有工作在跑：换用「停止运行并存档」，或先等它跑完')
              } else {
                showToast('存档失败：' + String(error?.message ?? error))
              }
            }
          }
          const openTabCtxMenu = (event, tab, id) => {
            event.preventDefault()
            event.stopPropagation()
            tabCtxMenu.replaceChildren()
            const addAction = (text, fn) => {
              const btn = document.createElement('button')
              btn.type = 'button'
              btn.className = 'item'
              btn.textContent = text
              btn.addEventListener('click', () => { closeTabCtxMenu(); fn() })
              tabCtxMenu.appendChild(btn)
            }
            addAction(pinnedSet.has(id) ? '取消固定标签' : '固定到最前 📌', () => togglePinTab(id))
            addAction('重命名会话（或双击）', () => beginTabRename(tab, id))
            addAction('存档会话', () => { void archiveTabSession(id, false) })
            let tabRunning = false
            try {
              const st = ctx.uiSession.sessionStatus.getSnapshot().get(id)
              tabRunning = st?.running === true || ctx.sessions.list.getSnapshot().byId[id]?.running === true
            } catch { /* 状态不可读时只给普通存档 */ }
            if (tabRunning) addAction('停止运行并存档', () => { void archiveTabSession(id, true) })
            tabCtxMenu.hidden = false
            const menuRect = tabCtxMenu.getBoundingClientRect()
            tabCtxMenu.style.left = Math.max(8, Math.min(event.clientX, window.innerWidth - menuRect.width - 8)) + 'px'
            tabCtxMenu.style.top = Math.min(event.clientY + 4, window.innerHeight - menuRect.height - 8) + 'px'
          }
          /* Alt+N：一键跳到下一个「待交互（优先）→ 未读」会话 */
          const jumpNextAttention = () => {
            const list = ctx.sessions.list.getSnapshot()
            const status = ctx.uiSession.sessionStatus.getSnapshot()
            let cur
            for (const id of list.ids) {
              if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) { cur = id; break }
            }
            const archived = archivedIdSet()
            const pending = []
            const unread = []
            for (const id of list.ids) {
              const s = list.byId[id]
              if (s === undefined || s.origin === 'subagent' || s.blank || archived.has(id)) continue
              const st = status.get(id)
              const kind = st?.pendingInteraction?.kind
              if (kind === 'approval' || kind === 'plan-review' || kind === 'question') pending.push(id)
              else if (st?.completionUnread === true) unread.push(id)
            }
            const pool = pending.length > 0 ? pending : unread
            if (pool.length === 0) return
            const idx = pool.indexOf(cur)
            const target = pool[(idx + 1) % pool.length]
            if (target !== undefined) ctx.uiWorkspace.openSession(target)
          }
          /* 工作区低饱和色标（按工作区名哈希，克制区分多项目）+ 任务运行计时器 */
          const WS_PALETTE = ['#60a5fa', '#34d399', '#fbbf24', '#a78bfa', '#2dd4bf', '#f87171', '#818cf8', '#a3e635']
          const wsColorOf = (title) => {
            if (typeof title !== 'string' || title.length === 0) return undefined
            let h = 0
            for (let i = 0; i < title.length; i++) h = ((h << 5) - h + title.charCodeAt(i)) | 0
            return WS_PALETTE[Math.abs(h) % WS_PALETTE.length]
          }
          const runStartAt = new Map()
          const fmtElapsed = (ms) => {
            const sec = Math.max(0, Math.floor(ms / 1000))
            const m = Math.floor(sec / 60)
            const s = sec % 60
            return m > 0 ? String(m) + 'm' + String(s).padStart(2, '0') + 's' : String(s) + 's'
          }
          const showToast = (msg) => {
            const el = document.createElement('div')
            el.className = 'dsh-ctb-toast'
            el.textContent = msg
            document.body.appendChild(el)
            setTimeout(() => { el.remove() }, 1800)
          }
          /* 标签 DOM 复用池 + 布局指纹：避免高频状态推送重建节点（导致旋转动画归零抖动、点击丢失、反复重排卡顿）。 */
          const tabNodes = new Map()
          let lastLayoutKey = ''
          let renderTabsRaf = 0
          const scheduleRenderTabs = () => {
            if (renderTabsRaf !== 0) return
            renderTabsRaf = requestAnimationFrame(() => {
              renderTabsRaf = 0
              renderTabs()
            })
          }
          const ensureTabNode = (id, summary, agg, labelLen, isCurrent, isKid, wsTitle) => {
            let entry = tabNodes.get(id)
            if (entry === undefined) {
              const group = document.createElement('div')
              group.className = 'dsh-ctb-tabgroup'
              const tab = document.createElement('button')
              tab.type = 'button'
              tab.className = 'dsh-ctb-tab'
              const label = document.createElement('span')
              tab.appendChild(label)
              tab.addEventListener('click', () => { ctx.uiWorkspace.openSession(id) })
              tab.addEventListener('dblclick', (event) => {
                event.preventDefault()
                event.stopPropagation()
                beginTabRename(tab, id)
              })
              tab.addEventListener('contextmenu', (event) => {
                openTabCtxMenu(event, tab, id)
              })
              group.appendChild(tab)
              entry = { group, tab, icon: null, label, chev: null }
              tabNodes.set(id, entry)
            }
            entry.group.classList.toggle('is-kid', isKid)
            entry.group.classList.toggle('is-pinned', pinnedSet.has(id))
            const wsColor = wsColorOn() ? wsColorOf(wsTitle) : undefined
            if (wsColor !== undefined) {
              entry.group.style.setProperty('--dsh-ws-color', wsColor)
              entry.group.setAttribute('data-ws-color', '')
            } else {
              entry.group.style.removeProperty('--dsh-ws-color')
              entry.group.removeAttribute('data-ws-color')
            }
            entry.tab.toggleAttribute('data-current', isCurrent)
            /* 重命名结束后恢复 label 节点 */
            if (entry.label.parentNode !== entry.tab) {
              entry.tab.querySelector('input.dsh-ctb-rename')?.remove()
              entry.tab.appendChild(entry.label)
            }
            const nextText = Array.from(tabLabelCore(summary?.displayTitle)).slice(0, labelLen).join('')
            if (entry.label.textContent !== nextText) entry.label.textContent = nextText
            /* 已读无指示：icon 元素整个不渲染，位置让给文字；运行中复用同一节点不重置动画。 */
            const wantIcon = agg.running ? 'spin' : agg.kidRunning ? 'spin dashed' : agg.unread ? 'dot' : ''
            if (wantIcon === '') {
              if (entry.icon !== null) {
                entry.icon.remove()
                entry.icon = null
              }
            } else {
              if (entry.icon === null) {
                entry.icon = document.createElement('span')
                entry.icon.className = wantIcon
                entry.tab.insertBefore(entry.icon, entry.label)
              } else if (entry.icon.className !== wantIcon) {
                entry.icon.className = wantIcon
              }
            }
            const runElapsed = (agg.running || agg.kidRunning) && runStartAt.has(id)
              ? '（已运行 ' + fmtElapsed(Date.now() - runStartAt.get(id)) + '）'
              : ''
            const nextTitle = (summary?.displayTitle ?? id)
              + (pinnedSet.has(id) ? ' · 已固定' : '')
              + (agg.running ? ' · 运行中' + runElapsed : agg.kidRunning ? ' · 子代理运行中' + runElapsed : agg.unread ? ' · 已完成，未查看' : '')
              + (wsTitle !== undefined ? ' · ' + wsTitle : '')
              + ' · 双击重命名 / 右键菜单'
            if (entry.tab.title !== nextTitle) entry.tab.title = nextTitle
            if (agg.hasKids) {
              entry.group.classList.add('has-chev')
              if (entry.chev === null) {
                const chev = document.createElement('button')
                chev.type = 'button'
                chev.className = 'dsh-ctb-chev'
                chev.innerHTML = CHEVRON_SVG
                chev.addEventListener('click', () => { toggleChildMenu(chev, id) })
                entry.chev = chev
                entry.group.appendChild(chev)
              }
              const nextChevTitle = (summary?.displayTitle ?? id) + ' 的子代理'
              if (entry.chev.title !== nextChevTitle) entry.chev.title = nextChevTitle
            } else {
              entry.group.classList.remove('has-chev')
              if (entry.chev !== null) {
                entry.chev.remove()
                entry.chev = null
              }
            }
            return entry.group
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
               tab 条 = [工作区▾][折叠开关][运行区][完成区(未读)][已读区(新→老)][⋯]：
               - 运行区 = 运行中/子代理运行/空白新会话；
                 完成区 = 跑完未读；已读区 = 完成已读（最新入区在前，
                 最老沉向 ⋯ 端，折叠进 ⋯ 下拉）；
               - 状态换区 → 从旧队列移除、追加到新队列末尾（跨区只此一次，
                 可预期）；区内永不重排；切换会话只移动高亮；
               - 新会话 → 所属区末尾；⋯ 打开「当前未显示」的会话 → 挪到
                 所属区末尾（已显示的原地不动）；
               - 当前会话绝不被裁；当前是子代理 → 临时插在其父 tab 右侧；
               - 空间不足：运行+完成区统一缩字 5→1、按「完成区尾→运行区尾」
                 省略；已读区仅在舒适字宽（≥2 字）时补位，从 ⋯ 端裁老；
               - 分区显示开关（工作区下拉「设置」组）：关 = 对应区非固定
                 成员不进条子，当前所在区经 baseR/baseU/baseB 保底单显，
                 固定恒显；⋯ / 快速切换器不受影响；
               - 前排折叠开关（工作区右侧双箭头）：折起优先组——固定 →
                 运行中 → 未读取第一个有可折成员的组（嵌套规则：固定 ×
                 运行中 / 未读不折）；当前保底恒显，⋯ / 快切不受影响。 */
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
            /* ⋯ 打开未显示的会话 → 挪到所属区末尾（首帧未测量完时不误触）。 */
            if (currentTabId !== undefined && lastShownIds.size > 0 && !lastShownIds.has(currentTabId)) {
              runningQ = runningQ.filter(id => id !== currentTabId)
              unreadQ = unreadQ.filter(id => id !== currentTabId)
              readQ = readQ.filter(id => id !== currentTabId)
              const z = zoneOf(currentTabId)
              ;(z === 'running' ? runningQ : z === 'unread' ? unreadQ : readQ).push(currentTabId)
            }
            saveQueue('dsh-ctb-zone-running', runningQ)
            saveQueue('dsh-ctb-zone-unread', unreadQ)
            saveQueue('dsh-ctb-zone-read', readQ)
            /* 按工作区分组（显示层，不动上面的队列存储）：运行 / 未读两区
               内部按工作区列表顺序稳定排序（同工作区保持原相对序，不在任何
               工作区的排最后）；已读区不动。Ctrl+Tab 轮换序与视觉序同源，
               一并走显示序。 */
            let runDisplay = runningQ
            let unreadDisplay = unreadQ
            if (tabsWsGroup) {
              const wsOrder = new Map()
              let wsIdx = 0
              for (const row of workspaceRows()) {
                if (Array.isArray(row?.sessionIds)) {
                  for (const sid of row.sessionIds) if (!wsOrder.has(sid)) wsOrder.set(sid, wsIdx)
                }
                wsIdx += 1
              }
              if (wsOrder.size > 0) {
                const stableByWs = (q) => q
                  .map((id, i) => ({ id, i }))
                  .sort((a, b) => (wsOrder.get(a.id) ?? Infinity) - (wsOrder.get(b.id) ?? Infinity) || a.i - b.i)
                  .map((e) => e.id)
                runDisplay = stableByWs(runningQ)
                unreadDisplay = stableByWs(unreadQ)
              }
            }
            const pinnedIds = [...pinnedSet].filter(id => known.has(id))
            const pinFilter = id => !pinnedSet.has(id)
            const zoneRun = [...pinnedIds, ...runDisplay.filter(pinFilter).slice(0, 19)]
            const zoneUnread = unreadDisplay.filter(pinFilter).slice(0, 10)
            /* 已读区渲染 = 最新入区在前（紧邻完成区），最老在后（⋯ 端）。 */
            const zoneB = readQ.filter(pinFilter).slice().reverse()
            /* 前排折叠目标（优先级固定，不受显示开关影响）：固定 → 运行中 →
               未读取第一个「有可折成员」的组；全空 = 无可折，开关整体隐藏。
               嵌套规则：固定 × 活跃（运行中 / 未读）不折——折固定只收
               「安静的固定」；折运行 / 未读时固定恒显不折；当前恒显。
               开关本体（箭头 / 计数 / tooltip）每帧随状态与组员更新。 */
            const pinnedActive = (id) => {
              const a = aggregate(id)
              return a.running || a.kidRunning || a.unread
            }
            const foldableOf = (target) => {
              if (target === 'pinned') return pinnedIds.filter(id => id !== currentTabId && !pinnedActive(id))
              if (target === 'running') return runDisplay.filter(id => id !== currentTabId && !pinnedSet.has(id))
              if (target === 'unread') return unreadDisplay.filter(id => id !== currentTabId && !pinnedSet.has(id))
              return []
            }
            const foldTarget = foldableOf('pinned').length > 0 ? 'pinned'
              : foldableOf('running').length > 0 ? 'running'
                : foldableOf('unread').length > 0 ? 'unread' : undefined
            const foldName = foldTarget === 'pinned' ? '固定'
              : foldTarget === 'running' ? '运行中' : foldTarget === 'unread' ? '未读' : ''
            const foldedCount = foldableOf(foldTarget).length
            foldButton.hidden = foldTarget === undefined
            if (foldTarget !== undefined) {
              foldChev.innerHTML = frontFoldOn ? FOLD_SVG_RIGHT : FOLD_SVG_LEFT
              foldCountEl.textContent = frontFoldOn && foldedCount > 0 ? String(foldedCount) : ''
              foldButton.setAttribute('aria-expanded', frontFoldOn ? 'false' : 'true')
              foldButton.toggleAttribute('data-on', frontFoldOn)
              foldButton.title = (frontFoldOn ? '展开' : '收起') + foldName + '标签（' + String(foldedCount)
                + ' 个）——有固定折固定（运行中 / 未读的不折），没固定折运行中，再没有折未读'
            }
            /* Ctrl+Tab 轮换序 = 三区队列拼接（与条子视觉序一致，折叠在列）；
               分组模式下运行/未读走显示序，轮换序与视觉序保持同源。 */
            window.__dshCtbCycle = [...pinnedIds, ...runDisplay.filter(pinFilter), ...unreadDisplay.filter(pinFilter), ...zoneB]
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
              if (tabsViewport.clientWidth === 0) return false /* 传感器失效：按溢出处理 */
              tabsStrip.toggleAttribute('data-compact', labelLen < 4)
              /* 去重：固定 + 当前保底可能让同一 id 进两份列表（如固定在
                 运行区、又作为当前已读进 baseB）——节点只排一次，对齐
                 循环不再反复挪动它。 */
              const orderedIds = [...new Set(insertKids([...runIds, ...unreadIds, ...bIds]))]
              const wantedGroups = orderedIds.map(id => {
                const agg = aggregate(id)
                const summary = list.byId[id]
                const isKid = currentIsKid && id === currentId
                const isCurrent = id === (currentIsKid ? currentId : currentTabId)
                return ensureTabNode(id, summary, agg, labelLen, isCurrent, isKid, wsTitleOf.get(id))
              })
              const wantedSet = new Set(wantedGroups)
              /* tab 节点只住在滚动视口里（折叠开关 / 工作区 / ⋯ 是条子直接
                 子级，不进视口）——移除不在本轮的即可，无需豁免名单。 */
              for (let node = tabsViewport.firstChild; node !== null;) {
                const next = node.nextSibling
                if (!wantedSet.has(node)) tabsViewport.removeChild(node)
                node = next
              }
              /* 原位对齐顺序：已在正确位置的节点绝不移动（防 Chromium 重置 CSS 旋转动画）。 */
              let cursor = tabsViewport.firstChild
              for (const group of wantedGroups) {
                if (cursor === group) {
                  cursor = group.nextSibling
                } else {
                  tabsViewport.insertBefore(group, cursor ?? null)
                }
              }
              return tabsViewport.scrollWidth <= tabsViewport.clientWidth + 4 /* +3px 结构余量：边框/抗锯齿，非真溢出 */
            }
            /* 布局指纹：宽度、当前项、三区队列与各条目展示态未变时跳过重排与 DOM 测量。 */
            const activeTabId = currentIsKid ? currentId : currentTabId
            const keyParts = [
              String(tabsViewport.clientWidth),
              String(activeTabId ?? ''),
              String(currentIsKid ? 1 : 0),
              String(mains.length),
              'fold' + (frontFoldOn ? '1' : '0') + String(foldTarget ?? '-'),
            ]
            for (const id of [...zoneRun, ...zoneUnread, ...zoneB]) {
              const agg = aggregate(id)
              keyParts.push(
                id + '\x1f' + String(list.byId[id]?.displayTitle ?? '')
                + '\x1f' + (agg.running ? '1' : '0') + (agg.kidRunning ? '1' : '0')
                + (agg.unread ? '1' : '0') + (agg.hasKids ? '1' : '0')
                + '\x1f' + String(wsTitleOf.get(id) ?? ''),
              )
            }
            const layoutKey = keyParts.join('\x1e')
            if (tabsViewport.clientWidth > 0 && layoutKey !== lastLayoutKey) {
              lastLayoutKey = layoutKey
              /* 当前会话所在区被显示开关关掉时保底单显（阶段一就带上，绝不因裁剪消失）。 */
              const currentZone = currentTabId === undefined ? undefined : zoneOf(currentTabId)
              const baseR = currentZone === 'running' ? [currentTabId] : []
              const baseU = currentZone === 'unread' ? [currentTabId] : []
              const baseB = currentZone === 'read' ? [currentTabId] : []
              /* 阶段一：运行区+完成区全员（缩字 5→1，仍不够按
                 「完成区尾→运行区尾」省略，当前绝不省）。分区显示开关：
                 关 = 该区非固定成员不进条子（固定恒显，当前经 base* 兜底）。 */
              let runIds = tabsShowRun ? zoneRun : [...new Set([...pinnedIds, ...baseR])]
              let unreadIds = tabsShowUnread ? zoneUnread : baseU
              /* 前排折起（双箭头开关，嵌套规则）：固定 → 只收「安静的固定」
                 （固定 × 运行中 / 未读 / 当前 恒显不折）；运行中 → 整区收起
                 但固定恒显（当前 baseR 保底）；未读 → 同理 baseU。当前会话
                 绝不被折（与「永不折叠」承诺一致）。 */
              if (frontFoldOn && foldTarget === 'pinned') {
                runIds = runIds.filter(id => id === currentTabId || !pinnedSet.has(id) || pinnedActive(id))
              } else if (frontFoldOn && foldTarget === 'running') {
                runIds = [...new Set([...pinnedIds, ...baseR])]
              } else if (frontFoldOn && foldTarget === 'unread') {
                unreadIds = baseU
              }
              let labelLen = 6
              while (labelLen > 1 && !fitZones(labelLen, runIds, unreadIds, baseB)) labelLen -= 1
              if (!fitZones(labelLen, runIds, unreadIds, baseB)) {
                const droppable = [...unreadIds.slice().reverse(), ...runIds.slice().reverse()]
                  .filter(id => id !== currentTabId && !pinnedSet.has(id))
                let lo = 0
                let hi = droppable.length
                while (lo < hi) {
                  const mid = Math.floor((lo + hi) / 2)
                  const drop = new Set(droppable.slice(0, mid))
                  if (fitZones(1, runIds.filter(id => !drop.has(id)), unreadIds.filter(id => !drop.has(id)), baseB)) hi = mid
                  else lo = mid + 1
                }
                const drop = new Set(droppable.slice(0, lo))
                runIds = runIds.filter(id => !drop.has(id))
                unreadIds = unreadIds.filter(id => !drop.has(id))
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
              /* 显示已读的关：整段跳过补位——当前在已读区时 baseB 已保底
                 单显，headReads(0) 同样含当前，lastShownIds 不误判「未显示」。 */
              if (labelLen > 1 && tabsShowRead) {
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
              /* 清理已不存在于会话列表的旧 DOM 缓存 */
              for (const cachedId of tabNodes.keys()) {
                if (list.byId[cachedId] === undefined) tabNodes.delete(cachedId)
              }
              const dropped = (zoneRun.length - runIds.length) + (zoneUnread.length - unreadIds.length)
                + (zoneB.length - headReads(bShown).length)
              tabsListButton.title = '会话（共 ' + String(mains.length) + ' 个'
                + (dropped > 0 ? '，已折叠 ' + String(dropped) + ' 个' : '') + '，点击下拉切换）'
            }
            /* 折叠数徽章：常显角标（99+ 封顶），tooltip 保留完整数。 */
            /* ② 通知分层：主 agent 完成/待交互 → 可点击跳转；子代理 → 被动聚合提示。
               待交互（approval/plan-review/question）单独弹窗提醒用户去选。 */
            const pendingKindOf = (id) => {
              const kind = status.get(id)?.pendingInteraction?.kind
              if (kind === 'approval' || kind === 'plan-review' || kind === 'question') return kind
              return undefined
            }
            const notify = (title, body, sessionId) => {
              /* 记入通知中心历史，弹窗超时消失后仍可回看并直达会话。 */
              const now = new Date()
              const hh = String(now.getHours()).padStart(2, '0')
              const mm = String(now.getMinutes()).padStart(2, '0')
              notifyLog.unshift({ title, body, sessionId, time: hh + ':' + mm })
              if (notifyLog.length > 20) notifyLog.length = 20
              if (typeof Notification !== 'function') return
              try {
                if (Notification.permission === 'default') void Notification.requestPermission()
                if (Notification.permission === 'denied') return
                const notice = new Notification(title, { body })
                if (sessionId !== undefined) {
                  notice.onclick = () => {
                    try { ctx.uiWorkspace.openSession(sessionId) } catch { /* 忽略 */ }
                    /* 后台时唤起主窗口：dsh://open → 单实例 second-instance →
                       官方 focusPrimaryWindow（restore+show+focus）。
                       仅桌面模式（dsh:// 协议注册在桌面 App）；浏览器/PWA 内
                       点击通知只做页内切会话 + window.focus，不抢桌面窗口。 */
                    try {
                      if (window.__dshCtbMode === 'desktop') {
                        const anchor = document.createElement('a')
                        anchor.href = 'dsh://open'
                        anchor.style.display = 'none'
                        document.body.appendChild(anchor)
                        anchor.click()
                        anchor.remove()
                      }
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
            const nowTs = Date.now()
            for (const id of list.ids) {
              const isRun = status.get(id)?.running === true || list.byId[id]?.running === true
              if (isRun) {
                if (!runStartAt.has(id)) runStartAt.set(id, nowTs)
              } else if (doneMains.includes(id) || doneKids.includes(id)) {
                /* 保留给下面 notify 读耗时，读完清理 */
              } else {
                runStartAt.delete(id)
              }
              if (pendingKindOf(id) !== undefined) prevCompletion.set(id, 'pending')
              else if (status.get(id)?.running === true) prevCompletion.set(id, 'running')
              else if (status.get(id)?.completionUnread === true) prevCompletion.set(id, 'unread')
              else prevCompletion.set(id, 'idle')
            }
            if (notifyOn()) {
              if (doneMains.length > 0 || doneKids.length > 0) playAlertTone('done')
              if (pendingMains.length > 0) playAlertTone('pending')
              for (const id of doneMains) {
                const dur = runStartAt.has(id) ? '（耗时 ' + fmtElapsed(nowTs - runStartAt.get(id)) + '）' : ''
                runStartAt.delete(id)
                notify('✅ 任务完成 · ' + (list.byId[id]?.displayTitle ?? '会话') + dur, '点击打开会话查看结果', id)
              }
              if (doneKids.length > 0) {
                for (const id of doneKids) runStartAt.delete(id)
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
          /* ⑦ 通知中心：升级自监控面板，聚合待交互（问答/审批）、运行中、待查看与最近通知。 */
          const notifyLog = []
          const monitorPanel = document.createElement('div')
          monitorPanel.className = 'dsh-ctb-monitor'
          monitorPanel.hidden = true
          monitorPanel.setAttribute('role', 'dialog')
          const closeMonitor = () => {
            monitorPanel.hidden = true
            bellButton.setAttribute('aria-expanded', 'false')
          }
          const toggleMonitor = () => {
            if (!monitorPanel.hidden) { closeMonitor(); return }
            closeMenu()
            monitorPanel.hidden = false
            bellButton.setAttribute('aria-expanded', 'true')
            renderMonitor()
            const rect = bellButton.getBoundingClientRect()
            const width = monitorPanel.getBoundingClientRect().width
            monitorPanel.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + 'px'
            monitorPanel.style.top = Math.ceil(rect.bottom + 4) + 'px'
          }
          bellButton.addEventListener('click', toggleMonitor)
          const renderMonitor = () => {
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
            let pendingCount = 0
            let runningCount = 0
            let unreadCount = 0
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
              if (pending) pendingCount++
              else if (running) runningCount++
              else if (unread) unreadCount++
              if (!running && !unread && !pending) continue
              rows.push({ id, title: summary.displayTitle ?? '会话', running, pending, kind, current: id === mCurrent })
            }
            /* 更新右上角通知铃铛角标 */
            if (pendingCount > 0) {
              bellButton.dataset.alert = 'pending'
              bellBadge.textContent = pendingCount > 9 ? '9+' : String(pendingCount)
              bellBadge.hidden = false
              bellButton.title = '通知中心 · ' + String(pendingCount) + ' 个待交互'
            } else if (unreadCount > 0) {
              bellButton.dataset.alert = 'unread'
              bellBadge.textContent = unreadCount > 9 ? '9+' : String(unreadCount)
              bellBadge.hidden = false
              bellButton.title = '通知中心 · ' + String(unreadCount) + ' 个待查看'
            } else {
              delete bellButton.dataset.alert
              bellBadge.hidden = true
              bellButton.title = runningCount > 0 ? '通知中心 · ' + String(runningCount) + ' 个运行中' : '通知中心'
            }
            if (monitorPanel.hidden) return
            monitorPanel.textContent = ''
            const head = document.createElement('div')
            head.className = 'mhead'
            const headTitle = document.createElement('span')
            const parts = []
            if (pendingCount > 0) parts.push('待交互 ' + String(pendingCount))
            if (runningCount > 0) parts.push('运行中 ' + String(runningCount))
            if (unreadCount > 0) parts.push('待查看 ' + String(unreadCount))
            headTitle.textContent = '通知中心' + (parts.length > 0 ? ' · ' + parts.join(' / ') : '')
            const headActs = document.createElement('span')
            headActs.className = 'macts'
            const soundBtn = document.createElement('button')
            soundBtn.type = 'button'
            soundBtn.className = 'mclear'
            soundBtn.textContent = soundLabel()
            soundBtn.title = '点击切换提示音模式（仅待交互 / 全部 / 静音）'
            soundBtn.addEventListener('click', () => { cycleSoundMode() })
            headActs.appendChild(soundBtn)
            if (unreadCount > 0) {
              const markBtn = document.createElement('button')
              markBtn.type = 'button'
              markBtn.className = 'mclear'
              markBtn.textContent = '全标已读'
              markBtn.title = '将全部待查看会话标为已读'
              markBtn.addEventListener('click', () => {
                for (const r of rows) {
                  if (!r.pending && !r.running) {
                    try { ctx.uiSession.markCompletionRead?.(r.id) } catch { /* 忽略 */ }
                  }
                }
                scheduleRenderTabs()
              })
              headActs.appendChild(markBtn)
            }
            head.append(headTitle, headActs)
            monitorPanel.appendChild(head)
            rows.sort((a, b) => (Number(b.pending) - Number(a.pending)) || (Number(b.running) - Number(a.running)))
            if (rows.length === 0 && notifyLog.length === 0) {
              const empty = document.createElement('div')
              empty.className = 'mempty'
              empty.textContent = '暂无活动会话或未读通知'
              monitorPanel.appendChild(empty)
              return
            }
            for (const r of rows) {
              const row = document.createElement('button')
              row.type = 'button'
              row.className = 'mrow' + (r.current ? ' current' : '') + (r.pending ? ' is-pending' : '')
              const icon = document.createElement('span')
              icon.className = r.pending ? 'mpend' : r.running ? 'spin' : 'dot'
              icon.textContent = r.pending ? '❓' : ''
              const name = document.createElement('span')
              name.className = 'mname'
              name.textContent = r.title
              const tag = document.createElement('span')
              tag.className = 'mtag'
              tag.textContent = r.pending
                ? (r.kind === 'approval' ? '等待批准' : r.kind === 'plan-review' ? '等待审阅' : '等待回答')
                : r.running ? ('运行中' + (runStartAt.has(r.id) ? ' ' + fmtElapsed(Date.now() - runStartAt.get(r.id)) : '')) : '待查看'
              row.append(icon, name, tag)
              row.addEventListener('click', () => { closeMonitor(); ctx.uiWorkspace.openSession(r.id) })
              monitorPanel.appendChild(row)
            }
            if (notifyLog.length > 0) {
              const sec = document.createElement('div')
              sec.className = 'msec'
              const secTitle = document.createElement('span')
              secTitle.textContent = '最近通知'
              const clearBtn = document.createElement('button')
              clearBtn.type = 'button'
              clearBtn.className = 'mclear'
              clearBtn.textContent = '清空'
              clearBtn.addEventListener('click', () => { notifyLog.length = 0; renderMonitor() })
              sec.append(secTitle, clearBtn)
              monitorPanel.appendChild(sec)
              for (const item of notifyLog) {
                const row = document.createElement('button')
                row.type = 'button'
                row.className = 'mrow'
                const name = document.createElement('span')
                name.className = 'mname'
                name.textContent = item.title
                name.title = item.body
                const tag = document.createElement('span')
                tag.className = 'mtag'
                tag.textContent = item.time
                row.append(name, tag)
                if (item.sessionId !== undefined) {
                  row.addEventListener('click', () => { closeMonitor(); ctx.uiWorkspace.openSession(item.sessionId) })
                }
                monitorPanel.appendChild(row)
              }
            }
          }
          /* 浏览器下官方 DocumentTitle 组件可能在面板态覆写 document.title
             （只留产品名）；回到窗口/标签页时顺手重同步，任务栏标题与
             当前会话保持一致（桌面壳行为）。 */
          const onWinFocusTabs = () => { scheduleRenderTabs(); syncWinTitle() }
          document.addEventListener('visibilitychange', onWinFocusTabs)
          window.addEventListener('blur', scheduleRenderTabs)
          window.addEventListener('focus', onWinFocusTabs)
          let stopTabsWorkspaces
          try {
            const workspaces = ctx.get('workspaces')
            if (workspaces?.list?.subscribe !== undefined) {
              stopTabsWorkspaces = workspaces.list.subscribe(scheduleRenderTabs)
            }
          } catch { /* workspaces 服务不可用：跳过订阅 */ }
          const stopTabsList = ctx.sessions.list.subscribe(scheduleRenderTabs)
          const stopWsSync = ctx.sessions.list.subscribe(updateWsButton)
          const stopTitleSync = ctx.uiSession.sessionStatus.subscribe(syncWinTitle)
          const stopTabsStatus = ctx.uiSession.sessionStatus.subscribe(scheduleRenderTabs)
          renderTabs()

          /* 定位：工作区切换居条首——右缘贴侧栏右缘（按左侧余量动态放宽
             区名宽度）；折叠开关紧随其后（左缘对齐侧栏右缘 = 内容区左界）；
             tab 视口接续排布，⋯ 恒贴可视右缘；侧栏折叠或过窄时整条紧跟
             官方标题菜单右侧。 */
          let observedSidebar = null
          const findSidebarEl = () => {
            /* 官方侧栏列：哈希前缀 + 语义后缀 sidebarCol（本插件既有的
               logoRow 同款策略），aside / logoRow 父级作旧版兜底。 */
            const col = document.querySelector('[class*="sidebarCol"]')
            if (col !== null) return col
            const aside = document.querySelector('aside')
            if (aside !== null) return aside
            const logo = document.querySelector('[class*="logoRow"]')
            return logo?.parentElement ?? null
          }
          const sidebarResizeObserver = new ResizeObserver(() => { placeTabs() })
          const placeTabs = () => {
            if (mode !== 'desktop') {
              /* 浏览器 / PWA：无官方 Windows 菜单锚点。对齐策略与桌面版一致：
                 侧栏展开 → 首个 tab 左缘贴主内容区左缘（越过卡片圆角 +16），
                 wsButton 右缘紧贴侧栏右缘（随侧栏宽度联动滑动）；侧栏折叠 →
                 贴官方 --dsh-windows-menu-start 让位侧栏开关/新建按钮。
                 侧栏尚未渲染时返回 false 交给重试循环（400ms × 8s），
                 避免 SPA 首帧拿到 null 就把标签条钉死在初始位置。 */
              let menuLeft = 56
              try {
                const raw = getComputedStyle(document.documentElement)
                  .getPropertyValue('--dsh-windows-menu-start').trim()
                menuLeft = (parseFloat(raw) || 48) + 8
              } catch { /* 忽略 */ }
              if (!leftCollapsed()) {
                const sidebarEl = findSidebarEl()
                if (sidebarEl === null) return false /* 未渲染 → 重试 */
                if (observedSidebar !== sidebarEl) {
                  if (observedSidebar !== null) sidebarResizeObserver.unobserve(observedSidebar)
                  sidebarResizeObserver.observe(sidebarEl)
                  observedSidebar = sidebarEl
                }
                const sRect = sidebarEl.getBoundingClientRect()
                if (sRect.width > 0) {
                  /* 工作区右缘贴侧栏右缘（垫在侧栏顶带，按左侧余量动态放宽
                     区名宽度）；折叠开关左缘对齐侧栏右缘；tab 视口接续。 */
                  const sidebarRight = Math.round(sRect.right)
                  const availWs = Math.max(80, sidebarRight - menuLeft - 8)
                  wsButton.style.maxWidth = availWs + 'px'
                  const wsSpan = (wsButton.offsetWidth || 120) + 8
                  tabsStrip.style.left = Math.max(menuLeft, sidebarRight - wsSpan) + 'px'
                  return true
                }
              }
              wsButton.style.maxWidth = '140px'
              tabsStrip.style.left = menuLeft + 'px'
              return true
            }
            const host = document.querySelector('[data-windows-menu]')
            if (host === null) return false
            const rect = host.getBoundingClientRect()
            const raw = getComputedStyle(document.documentElement)
              .getPropertyValue('--dsh-windows-menu-start').trim()
            const base = parseFloat(raw) || 48
            const offset = Math.ceil(rect.right - base + 8)
            const menuLeft = Math.ceil(rect.right + 8)
            if (!leftCollapsed()) {
              const sidebarEl = findSidebarEl()
              if (sidebarEl !== null) {
                if (observedSidebar !== sidebarEl) {
                  if (observedSidebar !== null) sidebarResizeObserver.unobserve(observedSidebar)
                  sidebarResizeObserver.observe(sidebarEl)
                  observedSidebar = sidebarEl
                }
                const sRect = sidebarEl.getBoundingClientRect()
                if (sRect.width > 0) {
                  /* 工作区右缘贴侧栏右缘（垫在侧栏顶带，按左侧余量放宽）；
                     折叠开关左缘对齐侧栏右缘；tab 视口接续排布。 */
                  const sidebarRight = Math.round(sRect.right)
                  const availWs = Math.max(80, sidebarRight - menuLeft - 8)
                  wsButton.style.maxWidth = availWs + 'px'
                  const wsSpan = (wsButton.offsetWidth || 120) + 8
                  tabsStrip.style.left = Math.max(menuLeft, sidebarRight - wsSpan) + 'px'
                  return true
                }
              }
            }
            wsButton.style.maxWidth = '140px'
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
          /* 视口宽变化（窗口缩放/控件条移动/折叠开关显隐）→ 重新自适应排布。 */
          const tabsStripObserver = new ResizeObserver(() => { scheduleRenderTabs() })
          tabsStripObserver.observe(tabsViewport)
          /* 滚轮横滑 tab 视口 */
          const onTabsWheel = (event) => {
            if (event.deltaY === 0 || tabsViewport.scrollWidth <= tabsViewport.clientWidth) return
            event.preventDefault()
            tabsViewport.scrollLeft += event.deltaY
          }
          tabsViewport.addEventListener('wheel', onTabsWheel, { passive: false })
          document.body.appendChild(tabsStrip)
          document.body.appendChild(tabCtxMenu)

          /* ---- 命令面板（Ctrl+Shift+P）& Prompt 片段库（Ctrl+Shift+K）---- */
          const matchQuery = (text, q) => {
            const needle = q.trim().toLowerCase()
            if (needle === '') return true
            const raw = String(text ?? '').toLowerCase()
            if (raw.includes(needle)) return true
            if (PY !== null && typeof PY.match === 'function') {
              try { return PY.match(raw, needle) } catch { /* 忽略 */ }
            }
            return false
          }
          let modalBackdrop = null
          const closeModal = () => {
            if (modalBackdrop !== null) {
              modalBackdrop.remove()
              modalBackdrop = null
            }
          }
          /* 片段库宿主接线：拼音匹配器 + 模态收口（openModal 内部调用）+
             兄弟浮层关闭（模态打开时收掉菜单/监控/连接中心等，原
             client.js 实现同款行为）。 */
          snippets.bindMatcher(matchQuery)
          snippets.bindHost({
            closeModal,
            adoptModal: (el) => { modalBackdrop = el },
            closeOthers: () => {
              closeMenu(); closeMonitor(); closeConnect(); closeSettings()
              closeTabMenu(); closeChildMenu(); closeWsMenu(); closeTabCtxMenu()
            },
          })
          const openCommandPalette = () => {
            closeModal()
            closeMenu(); closeMonitor(); closeTabMenu(); closeChildMenu(); closeWsMenu(); closeTabCtxMenu()
            /* 快速切换器 / 片段速选浮层在 modalBackdrop 单槽体系之外：
               命令面板打开时一并收掉，避免叠层（快速切换器松 Ctrl 还会
               误切会话）。 */
            try { window.__dshCtbQuickSwitch?.close?.(false) } catch { /* 忽略 */ }
            try { snippets.closePopover() } catch { /* 忽略 */ }
            /* feat 指向所属功能开关：关闭的功能不进命令列表。 */
            const commands = [
              { title: '打开 / 收起对话大纲', hint: 'Ctrl+Shift+O', feat: 'outline', run: () => toggleOutline() },
              { title: '问答折叠：全部折叠（轮次概览）', hint: '折叠', feat: 'chat-fold', run: () => {
                const n = window.__dshChatFold?.collapseAll() ?? 0
                showToast(n > 0 ? '已折叠 ' + String(n) + ' 轮（点预览行展开单轮）' : '当前会话没有可折叠的轮次')
              } },
              { title: '问答折叠：全部展开', hint: '折叠', feat: 'chat-fold', run: () => {
                const n = window.__dshChatFold?.expandAll() ?? 0
                showToast(n > 0 ? '已展开 ' + String(n) + ' 轮' : '当前没有已折叠的轮次')
              } },
              { title: '设置中心：偏好 / 功能开关 / 标题栏控件', hint: '外观', run: () => toggleSettings() },
              { title: '打开快速切换器', hint: 'Ctrl+Tab / Ctrl+`', feat: 'quickswitch', run: () => { window.__dshCtbQuickSwitch?.open() } },
              { title: '导出当前对话为 Markdown (.md)', hint: '导出', feat: 'export', run: () => exportConversationMarkdown() },
              { title: '复制最后一条完整回答', hint: '导出', feat: 'export', run: () => copyLastReply() },
              { title: '跳到下一个待交互 / 未读会话', hint: 'Alt+N', feat: 'notify', run: () => jumpNextAttention() },
              { title: '打开通知中心（监控 / 问答）', hint: '通知', feat: 'notify', run: () => toggleMonitor() },
              { title: '打开 Prompt 片段库', hint: 'Ctrl+Shift+K', feat: 'snippets', run: () => snippets.openModal() },
              { title: '切换浅色 / 深色主题', hint: '主题', run: () => {
                const s = ctx.theme.getTheme().active.colorScheme
                ctx.theme.setTheme(s === 'dark' ? 'light' : 'dark')
              } },
              { title: '主题：跟随系统', hint: '主题', run: () => ctx.theme.setTheme('system') },
              { title: '切换左侧栏', hint: '布局', run: () => ctx.layout.toggleSidebar() },
              { title: '切换右侧栏', hint: 'Ctrl+Alt+B', run: () => {
                if (ctx.sidebarRight.mounted.getSnapshot() !== undefined) ctx.sidebarRight.toggleExpanded()
              } },
              { title: '连接中心：手机访问二维码', hint: '网络', run: () => { openConnect() } },
              ...(serverSwitch.supported() ? [{ title: '连接中心：切换服务器（换心不换皮）', hint: '网络', feat: 'switch', run: () => { openConnect() } }] : []),
              { title: '切换提示音模式（当前：' + soundLabel() + '）', hint: '通知', feat: 'notify', run: () => cycleSoundMode() },
              { title: '标签工作区色标（当前：' + (wsColorOn() ? '开' : '关') + '）', hint: '外观', run: () => toggleWsColor() },
              { title: '聊天宽度：默认', hint: '宽度', feat: 'chatwidth', run: () => { window.__dshChatWidth?.setMode('default'); syncPrefChecks() } },
              { title: '聊天宽度：1080', hint: '宽度', feat: 'chatwidth', run: () => { window.__dshChatWidth?.setMode('1080'); syncPrefChecks() } },
              { title: '聊天宽度：1200', hint: '宽度', feat: 'chatwidth', run: () => { window.__dshChatWidth?.setMode('1200'); syncPrefChecks() } },
              { title: '聊天宽度：1440', hint: '宽度', feat: 'chatwidth', run: () => { window.__dshChatWidth?.setMode('1440'); syncPrefChecks() } },
              { title: '聊天宽度：全宽', hint: '宽度', feat: 'chatwidth', run: () => { window.__dshChatWidth?.setMode('full'); syncPrefChecks() } },
              { title: '回到对话', hint: '导航', run: () => ctx.layout.selectPanel(null) },
              { title: '打开插件页', hint: '导航', run: () => ctx.layout.selectPanel('plugins') },
            ].filter(c => c.feat === undefined || settings.isEnabled(c.feat))
            const backdrop = document.createElement('div')
            backdrop.className = 'dsh-ctb-qs-backdrop'
            const box = document.createElement('div')
            box.className = 'dsh-ctb-qs'
            const input = document.createElement('input')
            input.type = 'text'
            input.className = 'dsh-ctb-qs-input'
            input.placeholder = '输入命令（支持拼音 / 关键字）…'
            const listEl = document.createElement('div')
            listEl.className = 'dsh-ctb-qs-list'
            let hi = 0
            let filtered = commands
            const renderList = () => {
              filtered = commands.filter(c => matchQuery(c.title + ' ' + c.hint, input.value))
              if (hi >= filtered.length) hi = Math.max(0, filtered.length - 1)
              listEl.replaceChildren()
              filtered.forEach((cmd, idx) => {
                const row = document.createElement('div')
                row.className = 'dsh-ctb-qs-item' + (idx === hi ? ' hi' : '')
                const name = document.createElement('span')
                name.className = 'dsh-ctb-qs-name'
                name.textContent = cmd.title
                const ws = document.createElement('span')
                ws.className = 'dsh-ctb-qs-ws'
                ws.textContent = cmd.hint
                row.append(name, ws)
                row.addEventListener('mouseenter', () => { hi = idx; renderList() })
                row.addEventListener('click', () => { closeModal(); cmd.run() })
                listEl.appendChild(row)
              })
            }
            input.addEventListener('input', () => { hi = 0; renderList() })
            input.addEventListener('keydown', (e) => {
              if (e.key === 'Escape') { e.preventDefault(); closeModal() }
              else if (e.key === 'ArrowDown') { e.preventDefault(); if (filtered.length > 0) { hi = (hi + 1) % filtered.length; renderList() } }
              else if (e.key === 'ArrowUp') { e.preventDefault(); if (filtered.length > 0) { hi = (hi - 1 + filtered.length) % filtered.length; renderList() } }
              else if (e.key === 'Enter') { e.preventDefault(); const pick = filtered[hi]; closeModal(); pick?.run() }
            })
            backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) closeModal() })
            box.append(input, listEl)
            backdrop.appendChild(box)
            document.body.appendChild(backdrop)
            modalBackdrop = backdrop
            renderList()
            input.focus()
          }


          /* ---- 对话轮次收集（大纲 / 导出 / 复制共用）：委托共享转录引擎 ----
             client.transcript.js：官方 DOM → 规范化行 → 按轮分组的唯一采集层，
             与问答折叠同源，官方聊天渲染器改版时只修一处。 */
          const collectConversationTurns = (root) => transcript.collectConversationTurns(root)
          const exportConversationMarkdown = () => {
            const turns = collectConversationTurns()
            if (turns.length === 0) { showToast('当前没有可导出的对话内容'); return }
            const title = (document.title.replace(/\s*—\s*DeepSeek Harness$/, '').trim() || 'conversation')
              .replace(/[\\/:*?"<>|]/g, '_')
            const lines = ['# ' + title, '']
            turns.forEach((t, idx) => {
              const heading = t.role === 'user' ? '## 用户 #' + String(idx + 1)
                : t.role === 'assistant' ? '## 助手 #' + String(idx + 1)
                : '## 轮次 #' + String(idx + 1)
              lines.push(heading, '', t.text, '')
            })
            const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' })
            const url = URL.createObjectURL(blob)
            const a = document.createElement('a')
            a.href = url
            a.download = title + '.md'
            document.body.appendChild(a)
            a.click()
            a.remove()
            setTimeout(() => URL.revokeObjectURL(url), 1000)
            showToast('已导出 ' + title + '.md')
          }
          const copyLastReply = async () => {
            const turns = collectConversationTurns()
            if (turns.length === 0) { showToast('当前没有可复制的回答'); return }
            let target = [...turns].reverse().find(t => t.role === 'assistant')
            if (target === undefined) target = turns[turns.length - 1]
            try {
              await navigator.clipboard.writeText(target.text)
              showToast('已复制最后一条完整回答')
            } catch {
              showToast('复制失败：剪贴板不可用')
            }
          }

          /* ---- 对话大纲（左缘「大纲」栏：悬停速览 / 点击常驻 + Ctrl+Shift+O）----
             把手贴聊天列左缘：折叠态悬停即浮出速览（移开自动收回），点击把手 /
             Ctrl+Shift+O 常驻展开。展开的面板全高、贴聊天列左缘（盖住把手位置），
             头部按钮语境化——速览态「常驻」固定、常驻态 « 收起。一问一答：
             每组默认只显示「用户提问 + 最后一条 AI 回答」两条，中间的过程
             步骤折叠为「N 个过程」行（点击展开全部）；首条用户消息之前
             的轮次作顶层条目；过滤时自动展开只显示命中。 */
          const outlineRail = document.createElement('button')
          outlineRail.type = 'button'
          outlineRail.className = 'dsh-ctb-outline-rail'
          outlineRail.title = '对话大纲（Ctrl+Shift+O）：悬停速览，点击常驻开关'
          outlineRail.innerHTML = '<span>大</span><span>纲</span>'
          const outlinePanel = document.createElement('div')
          outlinePanel.className = 'dsh-ctb-outline-panel'
          outlinePanel.hidden = true
          let outlinePinned = false
          let outlinePeek = false
          let outlineCodeOnly = false
          let outlineQuery = ''
          /* 常驻嵌入：面板宽 272px（= client.styles.js 的面板宽），
             常驻时给聊天滚动列写 margin-left 让位——官方 .scrollBody 是
             flex 列的拉伸子项，margin 即收窄整列（视图 + composer 一起
             右移，与官方左右侧栏同一伸缩模式），面板落在让出的沟槽里，
             不再遮挡正文；速览仍是浮层。React 重挂载会带来无 margin 的
             新元素：syncOutlineChat 每帧补写（同值写入是样式系统 no-op）。 */
          const OUTLINE_DOCK_W = 272
          const applyOutlineDock = () => {
            try {
              const scrollEl = document.querySelector('[data-conversation-scroll]')
              if (scrollEl === null) return
              scrollEl.style.marginLeft = outlinePinned ? OUTLINE_DOCK_W + 'px' : ''
            } catch { /* 忽略 */ }
          }
          /* 聊天在场门控：大纲是会话视图的附属 UI——路由切到无聊天 DOM 的
             界面（设置页 / 插件市场等）时把手与面板整体隐藏，回到聊天
             界面自动恢复（常驻态原样回来）。远程换心视图不受影响（webview
             层 1145/1146 本就盖过把手 1140）。body 结构观察器 + rAF 合并：
             每帧至多一次 querySelector（约 0.2ms），流式期间无感。 */
          let outlineChatOn = true
          let outlineChatQueued = false
          /* 放置自愈状态（声明提前：syncOutlineChat 在初始化即被调用）。
             outlineBoundScrollEl = 已绑 ResizeObserver 的聊天滚动节点；
             侧栏节点记在 observedOutlineSidebar（trackOutlinePlace 赋值）。 */
          let outlineBoundScrollEl = null
          let outlineTrackQueued = false
          let observedOutlineSidebar = null
          /* 轮次属主 key（data-conversation-session）：面板可见时对比它，
             换会话即自动重渲染大纲列表（此前需手动点刷新或重开面板）。 */
          let outlineSessionKey = undefined
          /* 换会话稳态追渲染：官方切会话分两步——先原地翻
             data-conversation-session 属主属性，Views 再异步回放历史行
             （openState=loading 阶段）。属主 key 消费那一刻 DOM 里往往
             还没有行，首渲染常是空 / 全置灰列表，行落地后 key 已不变，
             旧逻辑就此卡死不刷新。这里在换会话 / 开面板后开一个短稳态
             窗口：窗口内随 body 变更对「行签名」（属主 + 轮次号序列），
             真有新行落地才重建列表——流式文本不进签名，稳态零成本。 */
          let outlineSettleTimers = []
          let outlineSettleUntil = 0
          let outlineRenderedSig = null
          const outlineTurnSignature = () => {
            try {
              const parts = []
              for (const el of document.querySelectorAll('[data-chat-turn]')) {
                parts.push(el.getAttribute('data-chat-turn') ?? '')
              }
              return (outlineSessionKey ?? '') + '|' + parts.join(',')
            } catch { return null }
          }
          const renderOutlineIfChanged = () => {
            if (outlinePanel.hidden) return
            if (outlineTurnSignature() === outlineRenderedSig) return
            renderOutlinePanel()
          }
          const scheduleOutlineSettle = () => {
            for (const t of outlineSettleTimers) clearTimeout(t)
            outlineSettleTimers = []
            outlineSettleUntil = Date.now() + 10000
            /* 兜底节拍：窗口内的 body 变更观察器本就逐帧对签名，定时器只
               兜「行到了但观察器没被唤醒」的边角（长会话慢回放也接得住）。 */
            for (const delay of [600, 2000, 5000, 9000]) {
              outlineSettleTimers.push(window.setTimeout(renderOutlineIfChanged, delay))
            }
          }
          const syncOutlineChat = () => {
            outlineChatQueued = false
            const scrollEl = document.querySelector('[data-conversation-scroll]')
            const on = scrollEl !== null
            /* 图表画廊兼容：dsh-diagram-view 的全屏画廊层 z-index ≈100，低于
               本面板 1080——画廊打开时大纲（把手 + 面板）整体隐身，关闭即恢复。
               画廊元素的挂载 / 卸载本身就是 body 变更，会被本观察器捕获，
               无需新增监听。 */
            try {
              root.toggleAttribute('data-ctb-gallery-on',
                document.querySelector('.dsh-diagram-view-gallery') !== null)
            } catch { /* 忽略 */ }
            /* 常驻嵌入自愈：换会话 / React 重挂载带来新的无 margin 元素时补写。 */
            if (on && outlinePinned) scrollEl.style.marginLeft = OUTLINE_DOCK_W + 'px'
            /* 放置自愈：React 重挂载会替换 conversation DOM / 侧栏节点，已绑的
               ResizeObserver 挂在旧节点上永远不再触发——把手就滞留旧位（侧栏
               展开后像「跑进侧栏最左边」）。检测换节点 / 侧栏失联 → rAF 换绑
               + 重定位（初始化调用走 rAF，此刻 trackOutlinePlace 必已就绪）。 */
            if (on && !outlineTrackQueued
              && (outlineBoundScrollEl !== scrollEl
                || (observedOutlineSidebar !== null && !observedOutlineSidebar.isConnected))) {
              outlineTrackQueued = true
              requestAnimationFrame(() => { outlineTrackQueued = false; trackOutlinePlace() })
            }
            /* 会话切换自刷新：本函数本就随 body 变更 rAF 合并运行，key 对比
               保证只在真正换会话时走一次 renderOutlinePanel，稳态零成本。
               过滤状态一并清空——新会话不该继承旧会话的过滤词。
               新会话的历史行是异步回放的：首渲染常赶在行落地之前，随开
               稳态追渲染窗口（见 scheduleOutlineSettle）接住后续行。 */
            if (on && !outlinePanel.hidden
              && (document.querySelector('[data-conversation-content]')
                ?.getAttribute('data-conversation-session') ?? '') !== outlineSessionKey) {
              resetOutlineFilter()
              renderOutlinePanel()
              scheduleOutlineSettle()
            } else if (!on) {
              outlineSessionKey = undefined
            } else if (!outlinePanel.hidden && Date.now() < outlineSettleUntil) {
              renderOutlineIfChanged()
            }
            if (on === outlineChatOn) return
            outlineChatOn = on
            outlineRail.toggleAttribute('data-no-chat', !on)
            outlinePanel.toggleAttribute('data-no-chat', !on)
          }
          const outlineRouteObserver = new MutationObserver(() => {
            if (outlineChatQueued) return
            outlineChatQueued = true
            requestAnimationFrame(syncOutlineChat)
          })
          /* childList 之外再盯 data-conversation-session 属性本身：官方切会话
             是 React 原地改属性（不换节点），两个无行会话互切时可以没有
             任何结构变更——只看 childList 会漏掉这次换会话。attributeFilter
             收窄到唯一属性，属性观察零噪音，仍走同一 rAF 合并。 */
          outlineRouteObserver.observe(document.body, {
            childList: true, subtree: true,
            attributes: true, attributeFilter: ['data-conversation-session'],
          })
          syncOutlineChat()
          /* 官方 turnOutline 投影（dsh-session-turn-outline 宿主全量计算）：
             每轮 {turn, seq, prompt, response}、升序，含未加载进 DOM 的旧轮。
             与 subagentCatalog 同通道（projectionsBySession[sid].values）。
             渲染时机不变（打开 / 切会话 / 过滤时读一次快照）；缺投影时触发
             一次补算，落地后由下方等待订阅补渲染一次——只在等待期间看
             投影是否真的到了，流式列表更新不放大渲染频率。 */
          let outlineProjPending = false
          const outlineProjRefreshed = new Set()
          const readTurnOutline = (sid) => {
            try {
              const value = ctx.sessions.list.getSnapshot()
                ?.projectionsBySession?.[sid]?.values?.turnOutline
              if (Array.isArray(value)) return value
            } catch { /* 服务不可用：仅 DOM 采集 */ }
            return undefined
          }
          const stopOutlineProj = ctx.sessions.list.subscribe(() => {
            if (!outlineProjPending || outlinePanel.hidden) return
            if (readTurnOutline(outlineSessionKey) !== undefined) renderOutlinePanel()
          })
          /* 展开状态只记内存（WeakSet 挂在轮次元素上）：默认一问一答（过程
              折叠），点开过的轮次展开全部步骤；换会话 / 重载恢复默认。 */
          const outlineExpanded = new WeakSet()
          const outlinePreview = (text, n) => text.replace(/\s+/g, ' ').slice(0, n)
          const renderOutlinePanel = () => {
            if (outlinePanel.hidden) return
            const listEl = outlinePanel.querySelector('.dsh-ctb-outline-list')
            if (listEl === null) return
            /* 记录轮次属主：syncOutlineChat 靠对比它感知会话切换。 */
            outlineSessionKey = document.querySelector('[data-conversation-content]')
              ?.getAttribute('data-conversation-session') ?? ''
            const rows = collectConversationTurns()
            const groups = []
            for (const t of rows) {
              const last = groups[groups.length - 1]
              if (t.role === 'user') groups.push({ head: t, children: [] })
              else if (last !== undefined) last.children.push(t)
              else groups.push({ head: null, children: [t] })
            }
            /* turnOutline 投影合并（接法 A）：DOM 轮次号集合之外的投影条目
               = 未加载轮（聊天窗口是日志尾部，窗口外基本是更早轮）。渲染为
               置灰预览行——只有问/答摘要，不可跳转（按 seq 翻页加载是
               ChatView 内部行为，无插件入口）。 */
            const projection = outlineSessionKey === '' ? undefined : readTurnOutline(outlineSessionKey)
            outlineProjPending = false
            const loadedTurns = new Set()
            for (const t of rows) {
              const n = Number(t.turn)
              if (Number.isSafeInteger(n) && n >= 0) loadedTurns.add(n)
            }
            let maxLoaded = -Infinity
            for (const n of loadedTurns) {
              if (n > maxLoaded) maxLoaded = n
            }
            const unloadedOlder = []
            const unloadedNewer = []
            if (projection !== undefined) {
              outlineProjRefreshed.delete(outlineSessionKey)
              for (const e of projection) {
                const n = e?.turn
                if (!Number.isSafeInteger(n) || n < 0 || loadedTurns.has(n)) continue
                if (outlineCodeOnly) continue /* 投影无代码信息：含代码过滤下不参与 */
                const prompt = typeof e.prompt === 'string' ? e.prompt : ''
                const response = typeof e.response === 'string' ? e.response : ''
                if (outlineQuery !== '' && !matchQuery(prompt + ' ' + response, outlineQuery)) continue
                if (maxLoaded >= 0 && n > maxLoaded) unloadedNewer.push(e)
                else unloadedOlder.push(e)
              }
            } else if (outlineSessionKey !== '' && !outlineProjRefreshed.has(outlineSessionKey)) {
              outlineProjRefreshed.add(outlineSessionKey)
              outlineProjPending = true
              try { void ctx.sessions.refreshProjections(outlineSessionKey).catch(() => {}) } catch { /* 忽略 */ }
            }
            listEl.replaceChildren()
            const filtering = outlineQuery !== '' || outlineCodeOnly
            const match = t => (!outlineCodeOnly || t.hasCode) && (outlineQuery === '' || matchQuery(t.text, outlineQuery))
            const gotoTurn = (t) => {
              /* 轮次概览中先展开该轮，隐藏行才能滚动定位。 */
              try { window.__dshChatFold?.revealTurn?.(t.el) } catch { /* 概览未启用无妨 */ }
              t.el.scrollIntoView({ behavior: 'smooth', block: 'start' })
              const prevOutline = t.el.style.outline
              t.el.style.outline = '1.5px solid var(--dsw-alias-state-business-primary)'
              setTimeout(() => { t.el.style.outline = prevOutline }, 1200)
              /* 速览模式点完即收；常驻模式保持展开继续浏览。 */
              if (!outlinePinned) { outlinePeek = false; applyOutlineOpen() }
            }
            /* 未加载轮段渲染：投影契约升序，旧轮段排列表最前（加载窗口是
               日志尾部）；过滤词命中同样参与（投影层先匹配，零 DOM 成本）。 */
            const renderUnloaded = (entries, label) => {
              if (entries.length === 0) return
              const sec = document.createElement('div')
              sec.className = 'dsh-ctb-outline-sec'
              sec.textContent = label
              listEl.appendChild(sec)
              for (const e of entries) {
                const prompt = typeof e.prompt === 'string' ? e.prompt : ''
                const response = typeof e.response === 'string' ? e.response : ''
                const btn = document.createElement('button')
                btn.type = 'button'
                btn.className = 'dsh-ctb-outline-item dsh-ctb-outline-unloaded'
                const num = document.createElement('span')
                num.className = 'dsh-ctb-outline-idx'
                num.textContent = '#' + String(e.turn)
                const txt = document.createElement('span')
                txt.className = 'dsh-ctb-outline-txt'
                txt.textContent = outlinePreview(prompt !== '' ? prompt : response !== '' ? response : '第 ' + String(e.turn) + ' 轮', 48)
                btn.append(num, txt)
                const tip = []
                if (prompt !== '') tip.push('问：' + prompt)
                if (response !== '') tip.push('答：' + response)
                btn.title = tip.join('\n') + (tip.length > 0 ? '\n' : '') + '未加载轮：在聊天中向上翻页加载后可跳转'
                btn.addEventListener('click', () => showToast('该轮尚未加载——在聊天中向上翻页加载后再跳转'))
                listEl.appendChild(btn)
              }
            }
            renderUnloaded(unloadedOlder, '更早 · 未加载')
            let userNo = 0
            let shown = 0
            for (const g of groups) {
              if (g.head !== null) userNo += 1
              const headHit = g.head !== null && match(g.head)
              const kidHits = g.children.filter(match)
              if (filtering && !headHit && kidHits.length === 0) continue
              shown += 1
              /* 展开键：有头用头元素，无头组（压缩 / 上下文前缀）用首行元素——
                 无头组不再默认整组展开（那是「所有 step 都列出来」的另一条
                 来路），与有头组同一套折叠语义。 */
              const expandKey = g.head !== null ? g.head.el : g.children[0]?.el
              const expanded = filtering ? true : (expandKey !== undefined && outlineExpanded.has(expandKey))
              /* 一问一答：默认只显示「最后一条 AI 回答」，其余为过程步骤。 */
              let lastAnswer = -1
              for (let i = g.children.length - 1; i >= 0; i -= 1) {
                if (g.children[i].role === 'assistant') { lastAnswer = i; break }
              }
              const stepsCount = g.children.length - (lastAnswer >= 0 ? 1 : 0)
              /* 头行：有头 = 提问；无头组（压缩 / 上下文 / 系统前缀行）= ⋯ 前缀行，
                 同样可点击跳转、可折叠——不再默认整组平铺。 */
              if (g.head !== null || g.children.length > 0) {
                const headless = g.head === null
                const headTarget = headless ? g.children[0] : g.head
                const head = document.createElement('div')
                head.className = 'dsh-ctb-outline-ghead'
                head.setAttribute('role', 'button')
                if (expandKey !== undefined) {
                  const caret = document.createElement('button')
                  caret.type = 'button'
                  caret.className = 'dsh-ctb-outline-caret'
                  caret.textContent = expanded ? '▾' : '▸'
                  caret.title = expanded ? '收起过程步骤（只看问答）' : '展开全部过程步骤'
                  caret.addEventListener('click', (e) => {
                    e.stopPropagation()
                    if (outlineExpanded.has(expandKey)) outlineExpanded.delete(expandKey)
                    else outlineExpanded.add(expandKey)
                    renderOutlinePanel()
                  })
                  head.appendChild(caret)
                }
                const num = document.createElement('span')
                num.className = 'dsh-ctb-outline-idx'
                num.textContent = headless ? '⋯' : '#' + String(userNo)
                const txt = document.createElement('span')
                txt.className = 'dsh-ctb-outline-txt'
                txt.textContent = outlinePreview(headTarget.text, 48)
                head.append(num, txt)
                head.addEventListener('click', () => gotoTurn(headTarget))
                listEl.appendChild(head)
              }
              const renderKid = (t, wrap) => {
                const btn = document.createElement('button')
                btn.type = 'button'
                btn.className = 'dsh-ctb-outline-item'
                const dot = document.createElement('span')
                dot.className = 'dsh-ctb-outline-bullet'
                dot.textContent = '·'
                const txt = document.createElement('span')
                txt.className = 'dsh-ctb-outline-txt'
                txt.textContent = outlinePreview(t.text, 64)
                btn.append(dot, txt)
                if (t.hasCode) {
                  const badge = document.createElement('span')
                  badge.className = 'dsh-ctb-outline-code'
                  badge.textContent = '</>'
                  btn.appendChild(badge)
                }
                btn.addEventListener('click', () => gotoTurn(t))
                wrap.appendChild(btn)
              }
              const kidsWrap = document.createElement('div')
              kidsWrap.className = 'dsh-ctb-outline-kids'
              if (filtering) {
                for (const t of kidHits) renderKid(t, kidsWrap)
              } else if (expanded) {
                for (const t of g.children) renderKid(t, kidsWrap)
              } else {
                /* 一问一答默认态：「N 个过程」折叠行 + 最后一条回答。 */
                if (stepsCount > 0) {
                  const steps = document.createElement('button')
                  steps.type = 'button'
                  steps.className = 'dsh-ctb-outline-steps'
                  steps.textContent = '▸ ' + String(stepsCount) + ' 个过程'
                  steps.title = '展开全部过程步骤'
                  steps.addEventListener('click', () => {
                    if (expandKey !== undefined) outlineExpanded.add(expandKey)
                    renderOutlinePanel()
                  })
                  kidsWrap.appendChild(steps)
                }
                if (lastAnswer >= 0) renderKid(g.children[lastAnswer], kidsWrap)
              }
              if (kidsWrap.childElementCount > 0) listEl.appendChild(kidsWrap)
            }
            renderUnloaded(unloadedNewer, '更新 · 未加载')
            if (shown === 0 && unloadedOlder.length === 0 && unloadedNewer.length === 0) {
              const empty = document.createElement('div')
              empty.className = 'mempty'
              empty.style.cssText = 'font-size:12px;color:var(--dsw-alias-label-tertiary);text-align:center;padding:20px 8px;'
              empty.textContent = groups.length === 0 ? '当前会话暂无轮次' : '无匹配轮次'
              listEl.appendChild(empty)
            }
            /* 记录本次渲染的行签名：稳态追渲染窗口靠它去重，避免无新行时
               反复重建列表（见 renderOutlineIfChanged）。 */
            outlineRenderedSig = outlineTurnSignature()
          }
          outlinePanel.innerHTML = '<div class="dsh-ctb-outline-head"><span>对话大纲</span><button type="button" class="mclear" title="收起（Esc）">«</button></div><div class="dsh-ctb-outline-tools"><input type="text" placeholder="过滤（支持拼音）…" /><button type="button" class="code-btn">含代码</button><button type="button" class="ref-btn" title="刷新">↻</button></div><div class="dsh-ctb-outline-list"></div>'
          const outlineInput = outlinePanel.querySelector('input')
          const outlineCodeBtn = outlinePanel.querySelector('.code-btn')
          outlineInput.addEventListener('input', () => { outlineQuery = outlineInput.value; renderOutlinePanel() })
          outlineCodeBtn.addEventListener('click', () => {
            outlineCodeOnly = !outlineCodeOnly
            outlineCodeBtn.toggleAttribute('data-on', outlineCodeOnly)
            renderOutlinePanel()
          })
          outlinePanel.querySelector('.ref-btn').addEventListener('click', renderOutlinePanel)
          /* 过滤状态不粘滞：面板关闭 / 换会话即清空——大纲重新打开永远回到
             干净的一问一答默认态（残留过滤曾让列表以全展开态渲染，看起来
             就是「所有 step 都列出来」）。 */
          const resetOutlineFilter = () => {
            outlineQuery = ''
            outlineCodeOnly = false
            outlineInput.value = ''
            outlineCodeBtn.removeAttribute('data-on')
          }
          const outlineToggleBtn = outlinePanel.querySelector('.mclear')
          /* 惰性闭包：toggleOutline 在下方才定义（TDZ），点击时才求值。 */
          outlineToggleBtn.addEventListener('click', () => toggleOutline())
          /* 面板全高：常驻时贴在聊天列让出的沟槽里（顶到滚动区顶、底到窗口
              底），速览时浮在聊天左缘盖住把手位置；把手只在收起态露出。
             位置跟随侧边栏（同工作区按钮 wsButton 的定位策略，三件套）：
             ① ResizeObserver 观察官方侧栏元素本体（拖宽逐帧触发）；
             ② MutationObserver 观察 html/body 内联变量与 class——侧栏
                开合时「位置变、尺寸不变」，ResizeObserver 捕捉不到，变量先变；
             ③ 0/150/350/800ms 短促多次重定位，兜住开合动画的中间帧与慢尾巴。
             findSidebarEl 复用标签条定位的同一发现器（sidebarCol → aside
             → logoRow 父级），侧栏 DOM 重建时自动换绑。 */
          const outlineSidebarObserver = new ResizeObserver(() => { syncOutlinePlace() })
          const outlineBurst = () => {
            for (const delay of [0, 150, 350, 800]) {
              window.setTimeout(() => { syncOutlinePlace() }, delay)
            }
          }
          const outlineVarObserver = new MutationObserver(outlineBurst)
          outlineVarObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] })
          try { outlineVarObserver.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] }) } catch { /* 忽略 */ }
          const syncOutlinePlace = () => {
            let railLeft = 10
            let panelLeft = 8
            let panelTop = 56
            const scrollEl = document.querySelector('[data-conversation-scroll]')
            if (scrollEl !== null) {
              const rect = scrollEl.getBoundingClientRect()
              if (rect.width > 0) {
                railLeft = Math.max(6, Math.round(rect.left + 6))
                /* 常驻嵌入：rect.left 已含让位 margin，减去面板宽 = 让出的
                   沟槽左缘（贴侧栏右缘）；速览浮层仍贴聊天列左缘。 */
                panelLeft = Math.max(0, Math.round(rect.left) - (outlinePinned ? OUTLINE_DOCK_W : 0))
                panelTop = Math.max(0, Math.round(rect.top))
              }
            }
            outlineRail.style.left = railLeft + 'px'
            outlinePanel.style.left = panelLeft + 'px'
            outlinePanel.style.top = panelTop + 'px'
          }
          let outlineResizeObserver = null
          const trackOutlinePlace = () => {
            syncOutlinePlace()
            try { outlineResizeObserver?.disconnect() } catch { /* 忽略 */ }
            const scrollEl = document.querySelector('[data-conversation-scroll]')
            if (scrollEl !== null && typeof ResizeObserver === 'function') {
              outlineResizeObserver = new ResizeObserver(syncOutlinePlace)
              outlineResizeObserver.observe(scrollEl)
            }
            outlineBoundScrollEl = scrollEl
            const sidebarEl = findSidebarEl()
            if (sidebarEl !== null && observedOutlineSidebar !== sidebarEl) {
              if (observedOutlineSidebar !== null) outlineSidebarObserver.unobserve(observedOutlineSidebar)
              outlineSidebarObserver.observe(sidebarEl)
              observedOutlineSidebar = sidebarEl
            }
          }
          const applyOutlineOpen = () => {
            const visible = outlinePinned || outlinePeek
            outlinePanel.hidden = !visible
            outlinePanel.toggleAttribute('data-peek', outlinePeek && !outlinePinned)
            /* 常驻 = 嵌入侧栏：根标 + 聊天列让位 margin 一起落地；收起即还原。 */
            root.toggleAttribute('data-ctb-outline-embed', outlinePinned)
            applyOutlineDock()
            /* 面板盖住把手位置：展开时把手隐身，收起即复位（悬停区域随之换成面板）。 */
            outlineRail.style.visibility = visible ? 'hidden' : ''
            outlineRail.toggleAttribute('data-on', outlinePinned)
            /* 头部按钮语境化：速览态 = 「常驻」一键固定；常驻态 = « 收起。 */
            if (outlinePeek && !outlinePinned) { outlineToggleBtn.textContent = '常驻'; outlineToggleBtn.title = '固定为常驻面板' }
            else { outlineToggleBtn.textContent = '«'; outlineToggleBtn.title = '收起（Esc）' }
            outlineToggleBtn.toggleAttribute('data-pin', outlinePeek && !outlinePinned)
            /* 开面板即开稳态窗口：此刻会话历史若仍在回放（切话题后立刻
               开面板），行落地后由追渲染接住，不再停在空列表。 */
            if (visible) { trackOutlinePlace(); renderOutlinePanel(); scheduleOutlineSettle() }
            /* 关闭即清过滤：下次打开（无论速览还是常驻）都是干净的一问一答。 */
            else resetOutlineFilter()
          }
          const setOutlinePinned = (on) => {
            outlinePinned = on
            outlinePeek = false
            applyOutlineOpen()
            if (on) outlineInput.focus()
          }
          const toggleOutline = () => setOutlinePinned(!outlinePinned)
          /* 悬停速览：折叠态悬停把手 ~160ms 浮出，移开 ~260ms 收回；点击常驻。 */
          let outlinePeekTimer = 0
          let outlineLeaveTimer = 0
          const scheduleOutlinePeek = () => {
            if (!settings.isEnabled('outline')) return /* 功能关闭：不触发速览 */
            clearTimeout(outlineLeaveTimer)
            if (outlinePinned || outlinePeek) return
            clearTimeout(outlinePeekTimer)
            outlinePeekTimer = setTimeout(() => {
              if (!outlinePinned && !outlinePeek) { outlinePeek = true; applyOutlineOpen() }
            }, 160)
          }
          const scheduleOutlinePeekClose = () => {
            clearTimeout(outlinePeekTimer)
            if (!outlinePeek || outlinePinned) return
            clearTimeout(outlineLeaveTimer)
            outlineLeaveTimer = setTimeout(() => {
              if (outlinePeek && !outlinePinned && !outlinePanel.matches(':hover') && !outlineRail.matches(':hover')) {
                outlinePeek = false
                applyOutlineOpen()
              }
            }, 260)
          }
          outlineRail.addEventListener('pointerenter', scheduleOutlinePeek)
          outlineRail.addEventListener('pointerleave', scheduleOutlinePeekClose)
          outlinePanel.addEventListener('pointerenter', () => clearTimeout(outlineLeaveTimer))
          outlinePanel.addEventListener('pointerleave', scheduleOutlinePeekClose)
          outlineRail.addEventListener('click', () => setOutlinePinned(!outlinePinned))
          window.addEventListener('resize', trackOutlinePlace)
          trackOutlinePlace()
          document.body.appendChild(outlineRail)
          document.body.appendChild(outlinePanel)

          /* ---- 设置中心：偏好 + 功能开关 + 标题栏控件显隐排序 ----
             控件条右端 ⚙ 呼出，☰ 菜单 / Ctrl+Shift+P 也可打开。
             偏好分区 = 持久化偏好值（主题 / 聊天宽度 / 提示音）的唯一面板
             入口（☰ 菜单不再改偏好；就地快捷按钮照旧直切）；
             功能开关走 settings 模块（dsh-ctb-features，即时生效）；
             控件显隐 / 排序存 localStorage（dsh-ctb-strip：hidden + order），
             无效/未配置回退全量默认——就算把 ⚙ 和 ☰ 都藏起来，命令面板
             仍能找回，绝不锁死。 */
          const SLIDERS_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2 4.2h5.4M10.9 4.2H14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="9.1" cy="4.2" r="1.7" stroke="currentColor" stroke-width="1.3"/><path d="M2 8h1.2M6.7 8H14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="4.9" cy="8" r="1.7" stroke="currentColor" stroke-width="1.3"/><path d="M2 11.8h7.2M12.7 11.8H14" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="10.9" cy="11.8" r="1.7" stroke="currentColor" stroke-width="1.3"/></svg>'
          const settingsButton = document.createElement('button')
          settingsButton.type = 'button'
          settingsButton.innerHTML = SLIDERS_SVG
          settingsButton.title = '设置中心（偏好 / 功能开关 / 标题栏显隐）'
          settingsButton.setAttribute('aria-haspopup', 'dialog')
          settingsButton.setAttribute('aria-expanded', 'false')
          const stripControls = [
            /* 🌐 连接中心居首：手机访问 + 服务器切换（换心）合一入口；
               服务器分区仅桌面壳出现，按钮本身全端常驻。 */
            { id: 'connect', label: '连接中心', icon: GLOBE_SVG, el: connectButton },
            { id: 'sidebar-left', label: '左侧栏开关', icon: PANEL_LEFT_SVG, el: sidebarLeftButton },
            { id: 'sidebar-right', label: '右侧栏开关', icon: PANEL_RIGHT_SVG, el: sidebarRightButton },
            { id: 'theme', label: '主题切换', icon: THEME_SUN_SVG, el: themeButton },
            { id: 'menu', label: '菜单', icon: MENU_SVG, el: menuButton },
            { id: 'settings', label: '设置中心', icon: SLIDERS_SVG, el: settingsButton },
            /* 🔔 通知中心殿后：紧邻窗口控制区，新消息一眼可辨。 */
            { id: 'bell', label: '通知中心', icon: BELL_SVG, el: bellButton },
          ]
          const STRIP_KEY = 'dsh-ctb-strip'
          const loadStripConfig = () => {
            try {
              const raw = JSON.parse(localStorage.getItem(STRIP_KEY) || 'null')
              if (raw === null || typeof raw !== 'object') return null
              const hidden = Array.isArray(raw.hidden) ? raw.hidden.filter(x => typeof x === 'string') : []
              const order = Array.isArray(raw.order) ? raw.order.filter(x => typeof x === 'string') : []
              if (hidden.length === 0 && order.length === 0) return null
              return { hidden, order, v: typeof raw.v === 'number' ? raw.v : 1 }
            } catch { return null }
          }
          const savedStrip = loadStripConfig()
          /* 旧控件 id 迁移：v1.9 起 📶 手机访问 + ❤️ 切换服务器 合并为
             🌐 连接中心——order 里两者的位置由 connect 顶替（首个出现
             处），hidden 仅在两者都被藏过时才藏 connect。 */
          if (savedStrip !== null && !savedStrip.order.includes('connect')
            && (savedStrip.order.includes('mobile') || savedStrip.order.includes('switch'))) {
            const order = []
            let mapped = false
            for (const id of savedStrip.order) {
              if (id === 'mobile' || id === 'switch') {
                if (!mapped) { order.push('connect'); mapped = true }
              } else order.push(id)
            }
            const hideBoth = savedStrip.hidden.includes('mobile') && savedStrip.hidden.includes('switch')
            savedStrip.order = order
            savedStrip.hidden = hideBoth
              ? [...savedStrip.hidden.filter(x => x !== 'mobile' && x !== 'switch'), 'connect']
              : savedStrip.hidden.filter(x => x !== 'mobile' && x !== 'switch')
          }
          /* v1.9.1 起标题栏新秩序：🌐 连接中心居首、🔔 通知中心殿后。老
             存量 order（多为旧默认的快照）一次性挪位并落 v=3 标记——
             之后的手动排序不再被覆盖。 */
          if (savedStrip !== null && savedStrip.v !== 3) {
            if (savedStrip.order.includes('bell')) {
              savedStrip.order = [...savedStrip.order.filter(x => x !== 'bell'), 'bell']
            }
            if (savedStrip.order.includes('connect')) {
              savedStrip.order = ['connect', ...savedStrip.order.filter(x => x !== 'connect')]
            }
            savedStrip.v = 3
            try {
              localStorage.setItem(STRIP_KEY, JSON.stringify({ hidden: savedStrip.hidden, order: savedStrip.order, v: 3 }))
            } catch { /* 忽略 */ }
          }
          const stripIds = stripControls.map(c => c.id)
          let stripHidden = new Set(savedStrip !== null ? savedStrip.hidden.filter(id => stripIds.includes(id)) : [])
          let stripOrder = []
          if (savedStrip !== null) for (const id of savedStrip.order) if (stripIds.includes(id) && !stripOrder.includes(id)) stripOrder.push(id)
          for (const id of stripIds) if (!stripOrder.includes(id)) stripOrder.push(id)
          const stripControlOf = (id) => stripControls.find(c => c.id === id)
          const saveStripConfig = () => {
            try { localStorage.setItem(STRIP_KEY, JSON.stringify({ hidden: [...stripHidden], order: stripOrder, v: 3 })) } catch { /* 忽略 */ }
          }
          /* 按清单渲染控件条：data-ctb-hidden 控制显隐，appendChild 顺序即条内顺序。 */
          const applyStripLayout = () => {
            for (const c of stripControls) {
              if (stripHidden.has(c.id)) c.el.setAttribute('data-ctb-hidden', '')
              else c.el.removeAttribute('data-ctb-hidden')
            }
            for (const id of stripOrder) {
              const c = stripControlOf(id)
              if (c !== undefined) bar.appendChild(c.el)
            }
          }
          /* ---- 设置中心弹层：上偏好，中功能开关（settings 注册表），下标题栏控件 ---- */
          const settingsPanel = document.createElement('div')
          settingsPanel.className = 'dsh-ctb-settings'
          settingsPanel.setAttribute('role', 'dialog')
          settingsPanel.hidden = true
          settingsPanel.innerHTML = [
            '<div class="label">设置中心</div>',
            /* 页签：偏好 / 功能开关 / 标题栏控件三页各取所需，面板不再一屏到底。 */
            '<div class="stabs">',
            '  <button type="button" data-tab="prefs">偏好</button>',
            '  <button type="button" data-tab="feats">功能开关</button>',
            '  <button type="button" data-tab="strip">标题栏控件</button>',
            '</div>',
            '<div class="sbody">',
            '  <div class="slist prefs" data-tab="prefs"></div>',
            '  <div class="slist feats" data-tab="feats"></div>',
            '  <div class="slist strip" data-tab="strip"></div>',
            '</div>',
            '<div class="sfoot">',
            '  <span class="hint">开关即时生效 · 命令面板常驻可找回</span>',
            '  <button type="button" class="reset">恢复默认</button>',
            '</div>',
          ].join('')
          const settingsList = settingsPanel.querySelector('.slist.strip')
          const featList = settingsPanel.querySelector('.slist.feats')
          /* ---- 偏好分区：持久化偏好值的唯一面板入口（单选 ✓ 标当前值）。
             三组：主题 / 聊天宽度 / 提示音；feat 指向功能开关（关闭时整组
             隐藏）；与标题栏主题按钮、会话头宽度按钮、通知中心提示音按钮
             及命令面板双向同步（syncPrefChecks 统一复勾）。 ---- */
          const prefList = settingsPanel.querySelector('.slist.prefs')
          /* ---- 页签切换：偏好 / 功能开关 / 标题栏控件各一页；
             记内存（重开保持上次页），默认偏好页。 ---- */
          let settingsTab = 'prefs'
          const applySettingsTab = () => {
            for (const btn of settingsPanel.querySelectorAll('.stabs button')) {
              btn.toggleAttribute('data-on', btn.dataset.tab === settingsTab)
            }
            for (const list of settingsPanel.querySelectorAll('.slist')) {
              list.hidden = list.dataset.tab !== settingsTab
            }
          }
          for (const btn of settingsPanel.querySelectorAll('.stabs button')) {
            btn.addEventListener('click', () => {
              settingsTab = btn.dataset.tab
              applySettingsTab()
            })
          }
          applySettingsTab()
          const prefThemeItems = []
          const prefWidthItems = []
          const prefSoundItems = []
          const prefText = (zh, en) => (settings.lang() === 'en' ? en : zh)
          const prefGroups = () => [
            { kind: 'theme', label: prefText('主题', 'Theme'), items: [
              { id: 'light', label: prefText('浅色', 'Light') },
              { id: 'dark', label: prefText('深色', 'Dark') },
              { id: 'system', label: prefText('跟随系统', 'System') },
            ] },
            { kind: 'width', label: prefText('聊天宽度', 'Chat width'), feat: 'chatwidth', items: [
              { id: 'default', label: prefText('默认', 'Default') },
              { id: '1080', label: '1080' },
              { id: '1200', label: '1200' },
              { id: '1440', label: '1440' },
              { id: 'full', label: prefText('全宽', 'Full') },
            ] },
            { kind: 'sound', label: prefText('提示音', 'Alert sound'), feat: 'notify', items: [
              { id: 'pending', label: prefText('仅待交互响', 'Pending only') },
              { id: 'all', label: prefText('全部响', 'All') },
              { id: 'off', label: prefText('静音', 'Mute') },
            ] },
          ]
          const prefValue = (kind) => {
            if (kind === 'theme') { try { return ctx.theme.getTheme().preference } catch { return 'system' } }
            if (kind === 'width') return window.__dshChatWidth?.activeMode()?.id ?? 'default'
            return soundMode
          }
          const setPrefValue = (kind, id) => {
            if (kind === 'theme') { try { ctx.theme.setTheme(id) } catch { /* 忽略 */ } }
            else if (kind === 'width') window.__dshChatWidth?.setMode(id)
            else setSoundMode(id)
          }
          const syncPrefChecks = () => {
            for (const [kind, items] of [['theme', prefThemeItems], ['width', prefWidthItems], ['sound', prefSoundItems]]) {
              const current = prefValue(kind)
              for (const item of items) {
                if (item.dataset.value === current) item.setAttribute('data-on', '')
                else item.removeAttribute('data-on')
              }
            }
          }
          const renderPrefRows = () => {
            prefThemeItems.length = 0
            prefWidthItems.length = 0
            prefSoundItems.length = 0
            prefList.replaceChildren()
            for (const group of prefGroups()) {
              if (group.feat !== undefined && !settings.isEnabled(group.feat)) continue
              const gl = document.createElement('div')
              gl.className = 'label gl'
              gl.textContent = group.label
              prefList.appendChild(gl)
              for (const opt of group.items) {
                const row = document.createElement('div')
                row.className = 'srow'
                const main = document.createElement('button')
                main.type = 'button'
                main.className = 'smain'
                main.dataset.value = opt.id
                const check = document.createElement('span')
                check.className = 'check'
                check.textContent = '✓'
                const label = document.createElement('span')
                label.className = 'slabel'
                label.textContent = opt.label
                main.append(check, label)
                main.addEventListener('click', () => { setPrefValue(group.kind, opt.id); syncPrefChecks() })
                row.appendChild(main)
                prefList.appendChild(row)
                if (group.kind === 'theme') prefThemeItems.push(main)
                else if (group.kind === 'width') prefWidthItems.push(main)
                else prefSoundItems.push(main)
              }
            }
            syncPrefChecks()
          }
          /* 功能开关行：点击即切换（DOM 联动由 settings 订阅广播驱动）；
             instant: false 的功能标注「刷新生效」，改动后标签变「点击刷新」。 */
          const loadedFeat = new Map(settings.FEATURES.map(f => [f.id, settings.isEnabled(f.id)]))
          const renderFeatureRows = () => {
            featList.replaceChildren()
            for (const group of settings.GROUPS) {
              const feats = settings.FEATURES.filter(f => f.group === group.id)
              if (feats.length === 0) continue
              const gl = document.createElement('div')
              gl.className = 'label gl'
              gl.textContent = settings.groupLabel(group)
              featList.appendChild(gl)
              for (const f of feats) {
                if (f.hidden === true) continue /* 开关项已迁往别处（如工作区下拉） */
                const row = document.createElement('div')
                row.className = 'srow'
                const main = document.createElement('button')
                main.type = 'button'
                main.className = 'smain'
                if (settings.isEnabled(f.id)) main.setAttribute('data-on', '')
                main.title = settings.desc(f)
                const check = document.createElement('span')
                check.className = 'check'
                check.textContent = '✓'
                const label = document.createElement('span')
                label.className = 'slabel'
                label.textContent = settings.label(f)
                main.append(check, label)
                main.addEventListener('click', () => {
                  settings.toggle(f.id)
                  renderFeatureRows()
                })
                row.appendChild(main)
                if (f.instant !== true) {
                  const tag = document.createElement('button')
                  tag.type = 'button'
                  tag.className = 'stag'
                  if (loadedFeat.get(f.id) !== settings.isEnabled(f.id)) {
                    tag.textContent = '点击刷新'
                    tag.title = '该开关在启动期生效，点击刷新页面'
                    tag.addEventListener('click', () => location.reload())
                  } else {
                    tag.textContent = '刷新生效'
                    tag.title = '该开关在启动期生效，改动后需刷新页面'
                    tag.disabled = true
                  }
                  row.appendChild(tag)
                }
                featList.appendChild(row)
              }
            }
          }
          const renderSettingsRows = () => {
            settingsList.replaceChildren()
            stripOrder.forEach((id, idx) => {
              const c = stripControlOf(id)
              if (c === undefined) return
              const row = document.createElement('div')
              row.className = 'srow'
              const main = document.createElement('button')
              main.type = 'button'
              main.className = 'smain'
              if (!stripHidden.has(id)) main.setAttribute('data-on', '')
              const check = document.createElement('span')
              check.className = 'check'
              check.textContent = '✓'
              const icon = document.createElement('span')
              icon.className = 'sicon'
              icon.innerHTML = c.icon
              const label = document.createElement('span')
              label.className = 'slabel'
              label.textContent = c.label
              main.append(check, icon, label)
              main.addEventListener('click', () => {
                if (stripHidden.has(id)) stripHidden.delete(id)
                else stripHidden.add(id)
                saveStripConfig()
                applyStripLayout()
                renderSettingsRows()
              })
              const ordButton = (text, title, delta) => {
                const b = document.createElement('button')
                b.type = 'button'
                b.className = 'sord'
                b.textContent = text
                b.title = title
                b.disabled = (delta < 0 && idx === 0) || (delta > 0 && idx === stripOrder.length - 1)
                b.addEventListener('click', () => {
                  const at = stripOrder.indexOf(id)
                  const to = at + delta
                  if (at < 0 || to < 0 || to >= stripOrder.length) return
                  stripOrder.splice(to, 0, stripOrder.splice(at, 1)[0])
                  saveStripConfig()
                  applyStripLayout()
                  renderSettingsRows()
                })
                return b
              }
              row.append(main, ordButton('↑', '上移', -1), ordButton('↓', '下移', 1))
              settingsList.appendChild(row)
            })
          }
          settingsPanel.querySelector('.reset').addEventListener('click', () => {
            stripHidden = new Set()
            stripOrder = stripIds.slice()
            try { localStorage.removeItem(STRIP_KEY) } catch { /* 忽略 */ }
            settings.reset() /* 订阅广播 → applyFeatureStates 全量联动 */
            setPrefValue('theme', 'system') /* 偏好回默认：主题 / 宽度 / 提示音 */
            setPrefValue('width', 'default')
            setPrefValue('sound', 'pending')
            applyStripLayout()
            renderPrefRows()
            renderSettingsRows()
            renderFeatureRows()
          })
          const closeSettings = () => {
            settingsPanel.hidden = true
            settingsButton.setAttribute('aria-expanded', 'false')
          }
          const toggleSettings = () => {
            closeMenu(); closeMonitor(); closeConnect(); closeTabMenu(); closeChildMenu(); closeWsMenu(); closeTabCtxMenu()
            settingsPanel.hidden = !settingsPanel.hidden
            settingsButton.setAttribute('aria-expanded', settingsPanel.hidden ? 'false' : 'true')
            if (!settingsPanel.hidden) {
              renderPrefRows()
              renderSettingsRows()
              renderFeatureRows()
              const rect = settingsButton.getBoundingClientRect()
              const width = settingsPanel.getBoundingClientRect().width
              if (rect.width === 0) {
                /* ⚙ 被隐藏时经命令面板打开：居中展示，保住找回入口。 */
                settingsPanel.style.left = Math.max(8, Math.round((window.innerWidth - width) / 2)) + 'px'
                settingsPanel.style.top = '48px'
              } else {
                settingsPanel.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + 'px'
                settingsPanel.style.top = Math.ceil(rect.bottom + 4) + 'px'
              }
            }
          }
          settingsButton.addEventListener('click', toggleSettings)
          applyStripLayout()

          /* ---- 功能开关中央应用器：settings 订阅广播 → DOM 显隐 / 菜单重建 /
             模块联动，绝大多数开关即时生效。chatwidth 的宽度覆盖由其模块
             自行门控（关 = 撤销覆盖，存储档位保留），此处只需复刷菜单勾选。 ---- */
          const applyFeatureStates = () => {
            const off = (id) => !settings.isEnabled(id)
            bar.toggleAttribute('data-ctb-feat-off', off('titlebar'))
            tabsStrip.toggleAttribute('data-ctb-feat-off', off('tabs'))
            wsButton.toggleAttribute('data-ctb-feat-off', off('ws-button'))
            outlineRail.toggleAttribute('data-ctb-feat-off', off('outline'))
            outlinePanel.toggleAttribute('data-ctb-feat-off', off('outline'))
            bellButton.toggleAttribute('data-ctb-feat-off', off('notify'))
            monitorPanel.toggleAttribute('data-ctb-feat-off', off('notify'))
            root.toggleAttribute('data-ctb-no-sidebar-status', off('sidebar-status'))
            if (off('outline')) setOutlinePinned(false)
            if (off('notify')) closeMonitor()
            renderMenu()
            renderPrefRows()
            connectPanel.querySelector('.cserver').hidden = !connectServerReady() /* 服务器分区随开关显隐 */
            lastLayoutKey = ''
            renderTabs()
            syncTabsRight()
          }
          const stopSettingsSync = settings.subscribe(applyFeatureStates)

          /* 点外部 / Esc 关闭菜单。 */
          const onPointerDown = (event) => {
            if (!wsMenu.hidden && !wsButton.contains(event.target) && !wsMenu.contains(event.target)) closeWsMenu()
            if (!menu.hidden && !bar.contains(event.target) && !menu.contains(event.target)) closeMenu()
            if (!monitorPanel.hidden && !bar.contains(event.target) && !monitorPanel.contains(event.target)) closeMonitor()
            if (!connectPanel.hidden && !bar.contains(event.target) && !connectPanel.contains(event.target)) closeConnect()
            if (!settingsPanel.hidden && !bar.contains(event.target) && !settingsPanel.contains(event.target)) closeSettings()
            if (!tabMenu.hidden && !tabsStrip.contains(event.target) && !tabMenu.contains(event.target)) closeTabMenu()
            if (!childMenu.hidden && !tabsStrip.contains(event.target) && !childMenu.contains(event.target)) closeChildMenu()
            if (!tabCtxMenu.hidden && !tabCtxMenu.contains(event.target)) closeTabCtxMenu()
            /* 大纲：常驻态点外部不收（常驻面板语义），速览态点外部即收。 */
            if (outlinePeek && !outlinePinned && !outlinePanel.contains(event.target) && !outlineRail.contains(event.target)) { outlinePeek = false; applyOutlineOpen() }
          }
          const onKeyDown = (event) => {
            if (event.key === 'Escape') { closeMenu(); closeMonitor(); closeConnect(); closeSettings(); closeTabMenu(); closeChildMenu(); closeWsMenu(); closeTabCtxMenu(); setOutlinePinned(false); closeModal(); return }
            if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'n') {
              if (settings.isEnabled('notify')) { event.preventDefault(); jumpNextAttention() }
            } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'p') {
              /* 命令面板常驻（兜底找回入口），不受功能开关约束。 */
              event.preventDefault()
              openCommandPalette()
            } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k') {
              if (settings.isEnabled('snippets')) { event.preventDefault(); snippets.openModal() }
            } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'o') {
              if (settings.isEnabled('outline')) { event.preventDefault(); toggleOutline() }
            }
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
          applyFeatureStates() /* 功能开关初始落地：显隐 / 菜单与偏好行 / chatwidth 还原 */
          document.body.appendChild(menu)
          document.body.appendChild(wsMenu)
          document.body.appendChild(connectPanel)
          document.body.appendChild(settingsPanel)
          document.body.appendChild(monitorPanel)


          let stopWidthSync
          try { stopWidthSync = window.__dshChatWidth?.subscribe(syncPrefChecks) } catch (_error) { /* chat-width 未挂载 */ }
          const stopThemeSync = ctx.on('theme/change', syncThemeButton)
          const stopTabSkinSync = ctx.on('theme/change', syncTabSkin)
          syncThemeButton()
          updateWsButton()
          const winTitleTimers = [
            setTimeout(syncWinTitle, 1200), /* 水合竞态兜底：列表晚到也能刷对 */
            setTimeout(syncWinTitle, 3000),
          ]
          return () => {
            if (typeof stopThemeSync === 'function') stopThemeSync()
            if (typeof stopTabSkinSync === 'function') stopTabSkinSync()
            if (typeof stopWidthSync === 'function') stopWidthSync()
            if (typeof stopSettingsSync === 'function') stopSettingsSync()
            layoutObserver.disconnect()
            if (typeof stopTabsList === 'function') stopTabsList()
            if (typeof stopWsSync === 'function') stopWsSync()
            if (typeof stopTitleSync === 'function') stopTitleSync()
            if (typeof stopTabsWorkspaces === 'function') stopTabsWorkspaces()
            if (renderTabsRaf !== 0) { cancelAnimationFrame(renderTabsRaf); renderTabsRaf = 0 }
            tabNodes.clear()
            document.removeEventListener('visibilitychange', onWinFocusTabs)
            window.removeEventListener('blur', scheduleRenderTabs)
            window.removeEventListener('focus', onWinFocusTabs)
            if (typeof stopTabsStatus === 'function') stopTabsStatus()
            if (tabsRetry !== undefined) clearInterval(tabsRetry)
            if (tabsRetryStop !== undefined) clearTimeout(tabsRetryStop)
            for (const t of burstTimers) clearTimeout(t)
            burstTimers.clear()
            for (const t of winTitleTimers) clearTimeout(t)
            delete root.dataset.ctbScheme
            root.style.removeProperty('--dsh-ctb-tab-foot')
            root.style.removeProperty('--dsh-ctb-tab-border')
            delete window.__dshCtbMode
            delete window.__dshCtbCycle
            delete window.__dshCtbCycleInfo
            tabsObserver.disconnect()
            sidebarResizeObserver.disconnect()
            menuVarObserver.disconnect()
            tabsStripObserver.disconnect()
            barResizeObserver.disconnect()
            window.removeEventListener('resize', syncTabsRight)
            try { window.__dshCtbEdgeStyle?.remove(); window.__dshCtbEdgeStyle = null } catch { /* 已移除 */ }
            closeModal()
            clearTimeout(outlinePeekTimer)
            clearTimeout(outlineLeaveTimer)
            for (const t of outlineSettleTimers) clearTimeout(t)
            outlineSettleTimers = []
            try { outlineResizeObserver?.disconnect() } catch { /* 忽略 */ }
            try { outlineSidebarObserver.disconnect(); outlineVarObserver.disconnect(); outlineRouteObserver.disconnect() } catch { /* 忽略 */ }
            try { stopOutlineProj() } catch { /* 已退订 */ }
            window.removeEventListener('resize', trackOutlinePlace)
            /* 常驻嵌入清理：还原聊天列让位 margin 与根标（HMR 重挂会先清再装）。
               不走 applyOutlineDock——此刻 outlinePinned 仍可能为 true。 */
            root.removeAttribute('data-ctb-outline-embed')
            try {
              const dockEl = document.querySelector('[data-conversation-scroll]')
              if (dockEl !== null) dockEl.style.marginLeft = ''
            } catch { /* 忽略 */ }
            outlineRail.remove()
            outlinePanel.remove()
            tabsViewport.removeEventListener('wheel', onTabsWheel)
            tabsStrip.remove()
            tabCtxMenu.remove()
            tabMenu.remove()
            childMenu.remove()
            wsMenu.remove()
            document.removeEventListener('pointerdown', onPointerDown, true)
            document.removeEventListener('keydown', onKeyDown, true)
            bar.remove()
            menu.remove()
            connectPanel.remove()
            settingsPanel.remove()
            monitorPanel.remove()
            element.remove()
            if (manifestLink !== null) manifestLink.remove()
            /* 还原自建的标题栏语义（HMR 重载会先清理再重挂）。 */
            if (selfTitlebar) {
              root.removeAttribute('data-windows-titlebar')
              root.style.removeProperty('--dsh-windows-titlebar-height')
            }
            if (root.dataset.ctbMode !== undefined) delete root.dataset.ctbMode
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
            if (ed === null) return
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
                state.lastSet = Date.now()
              }
            } catch { /* 忽略 */ }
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
            } catch { /* 忽略 */ }
          }
          /* 官方 composer 弹层（斜杠命令 / @ 引用 / 技能菜单）打开时焦点留在
             输入框（combobox 模式，aria-activedescendant 承载高亮），↑↓ 被
             弹层仲裁消费（arbitrate ≠ pass → preventDefault），光标不动——
             事后验证法会把「没动」误判成「顶到边界」，用历史条目覆盖正在
             输入的命令。修复：翻页前查一次弹层在不在。官方触发弹层挂
             [data-trigger-menu]（关闭即卸载）；其他 combobox 弹层（模型
             选择器等）用 listbox[aria-activedescendant] 兜住。只在「光标
             没动、即将翻页」的分支查一次：稳态零成本，无轮询无观察器。 */
          const composerMenuOpen = () => {
            try {
              return document.querySelector(
                '[data-trigger-menu], [role="listbox"][aria-activedescendant], [data-composer-card] [role="listbox"]',
              ) !== null
            } catch { return false }
          }
          const onKeyDown = (e) => {
            if (!settings.isEnabled('input-history')) return
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            if (e.isComposing || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return
            const y = caretY()
            if (y === null) return
            /* 事后验证：不拦截，官方先走；走完看光标是否真的动了 */
            const token = {}
            state.nav = { dir: e.key === 'ArrowUp' ? -1 : 1, y, token }
            setTimeout(() => {
              const nav = state.nav
              if (nav === undefined || nav.token !== token) return
              state.nav = undefined
              const y1 = caretY()
              if (y1 !== null && Math.abs(y1 - nav.y) > 1) return /* 官方移动了：不翻页 */
              if (composerMenuOpen()) return /* 弹层开着：↑↓ 归弹层导航 */
              navigate(nav.dir) /* 光标被边界挡住：翻页 */
            }, 0)
          }
          const onEnter = (e) => {
            if (!settings.isEnabled('input-history')) return
            if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return
            if (e.isComposing) return
            const txt = readComposerText().trim()
            if (txt.length > 0) state.pendingSent = { text: txt, at: Date.now() }
          }
          /* 会话级草稿自动保存与恢复（按 sid 存 localStorage，发送后自动清空） */
          const draftKey = (sid) => 'dsh-ctb-draft:' + sid
          let draftTimer = 0
          const saveDraft = (sid, text) => {
            if (sid === undefined) return
            try {
              if (text.trim().length === 0) localStorage.removeItem(draftKey(sid))
              else localStorage.setItem(draftKey(sid), text)
            } catch { /* 忽略 */ }
          }
          const loadDraft = (sid) => {
            if (sid === undefined) return ''
            try { return localStorage.getItem(draftKey(sid)) || '' } catch { return '' }
          }
          const restoreDraftIfEmpty = (sid) => {
            if (!settings.isEnabled('input-history')) return
            if (sid === undefined || state.editor === null) return
            const saved = loadDraft(sid)
            if (saved.length === 0) return
            setTimeout(() => {
              if (state.sid !== sid || state.editor === null) return
              if (readComposerText().trim().length === 0) setText(saved, 'end')
            }, 80)
          }
          window.__dshCtbInsertText = (snippet) => {
            bind()
            if (state.editor === null) return
            const cur = readComposerText()
            const next = cur.trim().length > 0 ? cur + '\n' + snippet : snippet
            setText(next, 'end')
            saveDraft(state.sid, next)
          }
          /* 用户动手改了召回内容 → 立刻脱钩：修改版成为新草稿，
             翻页不再覆盖它；发送时按新条目入史 */
          const onInput = () => {
            if (!settings.isEnabled('input-history')) return
            try {
              if (state.pointer !== -1 && Date.now() - state.lastSet > 300) {
                state.draft = readComposerText()
                state.pointer = -1
              }
              if (draftTimer !== 0) clearTimeout(draftTimer)
              const sid = state.sid
              draftTimer = setTimeout(() => {
                draftTimer = 0
                if (state.sid === sid) saveDraft(sid, readComposerText())
              }, 250)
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
            restoreDraftIfEmpty(state.sid)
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
                    saveDraft(state.sid, '')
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
              if (state.sid !== undefined && state.editor !== null) saveDraft(state.sid, readComposerText())
              state.sid = sid
              state.stack = sid !== undefined ? loadStack(sid) : []
              state.pointer = -1
              state.draft = null
              restoreDraftIfEmpty(sid)
            }
          })
          return () => {
            clearInterval(poll)
            if (draftTimer !== 0) clearTimeout(draftTimer)
            delete window.__dshCtbInsertText
            window.__dshCtbInputHistory = false
            if (typeof listStop === 'function') listStop()
            if (state.composer !== null) {
              state.composer.removeEventListener('keydown', onKeyDown, true)
              state.composer.removeEventListener('keydown', onEnter, true)
              state.composer.removeEventListener('input', onInput, true)
            }
          }
        }, 'input-history: recall with arrow keys')
      },
    }
  },
})
