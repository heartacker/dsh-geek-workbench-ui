;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.mobilesettings.js',
  factory(require) {
    /* ============ 手机设置单（会话头 ⚙ 呼出）============
       手机（触屏窄屏）上控件条整体不挂载，桌面 ⚙ 设置中心在手机端
       不可达——诊断面板因此一度只能靠长按药丸这种隐藏手势。这里做一张
       手机精简设置单（底部抽屉形态）：
       - 主题快切（浅色 / 深色 / 跟随系统，ctx.theme 同一通路）；
       - 功能开关全量：直接遍历 settings 注册表（单一事实源——注册表里
         加一项，这里自动带上；hidden 项与桌面设置中心同规则不出现，
         instant: false 的项标注「刷新生效」）；
        - 客户端模块诊断入口（require.async 直拉 modulesdiag 的 open，
          不经任何全局句柄）；
        - 显示分区：全屏切换（Fullscreen API——Android 隐藏地址栏的正道；
          iPhone Safari 不支持时整行隐藏）与「添加到主屏幕」（捕获
          beforeinstallprompt 就地触发安装，iOS 无事件时给分享菜单
          指引，已在独立窗口只示状态行）。
       入口按钮：注册官方会话头 `conversation.session.header.utilities`
       席位（list，右对齐工具列）——与官方按钮同排布局、绝不重叠
       （首版浮动在 title 行右缘，压住了官方切换按钮，已废弃）。
       桌面上该按钮经 CSS 媒体查询隐藏（控件条已有 ⚙，不重复）。
       由 client.mobile.js 调 window.__dshMobileSettings.toggle()。 */
    const React = require('react')

    const GEAR_SVG = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><circle cx="6" cy="4.5" r="2" fill="currentColor"/><circle cx="10.5" cy="8" r="2" fill="currentColor"/><circle cx="5.2" cy="11.5" r="2" fill="currentColor"/></svg>'

    let Ctx = null
    let Settings = null
    let Req = null
    let sheet = null
    let backdrop = null
    let onDocKeyDown = null
    let styleEl = null
    let deferredInstall = null

    /* ---- i18n：沿用 settings 模块的尽力判定 ---- */
    const lang = () => {
      try { if (typeof Settings?.lang === 'function') return Settings.lang() } catch { /* 忽略 */ }
      const tag = typeof navigator === 'object' && navigator !== null ? navigator.language : ''
      return typeof tag === 'string' && tag !== '' && !tag.toLowerCase().startsWith('zh') ? 'en' : 'zh'
    }
    const L = (zh, en) => (lang() === 'en' ? en : zh)

    /* ---- 纯函数（供测试直接导入）：手机设置单的可见开关集 ----
       与桌面设置中心功能页同规则：hidden 项不出现，畸形项丢弃。 */
    const visibleFeatures = (features) => (Array.isArray(features) ? features : [])
      .filter(f => f !== null && typeof f === 'object' && typeof f.id === 'string' && f.id !== '' && f.hidden !== true)

    /* ---- 纯函数（供测试直接导入）：手机设置单「显示」分区行集 ----
       输入布尔（探测在渲染层做，纯函数只管取舍与文案）：
       - standalone（PWA / 主屏独立窗口）→ 单条状态行，无任何动作行；
       - fullscreenSupported=false（iPhone Safari 等）→ 无全屏行；
       - fullscreenActive → 全屏行动作 = 退出，否则 = 进入；
       - installAvailable（beforeinstallprompt 已捕获）→ 主屏安装行，
         优先于 iOS 指引；iosHint 仅在无安装事件时兑底。 */
    const displayRows = (state) => {
      const s = state !== null && typeof state === 'object' ? state : {}
      const rows = []
      if (s.standalone === true) {
        rows.push({ id: 'installed', kind: 'status',
          zh: '已在独立窗口运行，无浏览器地址栏', en: 'Running standalone — no browser bar' })
        return rows
      }
      if (s.fullscreenSupported !== false) {
        rows.push(s.fullscreenActive === true
          ? { id: 'fullscreen-exit', kind: 'action', zh: '退出全屏', en: 'Exit fullscreen' }
          : { id: 'fullscreen-enter', kind: 'action', zh: '全屏（隐藏浏览器地址栏）', en: 'Fullscreen (hide the browser bar)' })
      }
      if (s.installAvailable === true) {
        rows.push({ id: 'install', kind: 'action', zh: '添加到主屏幕（独立窗口使用）', en: 'Add to Home Screen (standalone window)' })
      } else if (s.iosHint === true) {
        rows.push({ id: 'ios-hint', kind: 'status',
          zh: 'iOS：Safari 分享菜单 →「添加到主屏幕」，即可无地址栏使用',
          en: 'iOS: Safari Share menu → Add to Home Screen for a chromeless window' })
      }
      return rows
    }

    const CSS = [
      '/* 会话头 ⚙：官方 utilities 席位占用者，桌面隐藏（控件条已有 ⚙）。 */',
      '.dsh-mob-gear { display: none; }',
      '@media (pointer: coarse) and (max-width: 768px) {',
      '  .dsh-mob-gear {',
      '    display: inline-flex; align-items: center; justify-content: center;',
      '    min-height: 28px; padding: 3px 4px; border: 0; border-radius: var(--dsw-radius-sm);',
      '    background: transparent; color: var(--dsw-alias-label-tertiary); cursor: default;',
      '    -webkit-tap-highlight-color: transparent;',
      '  }',
      '  .dsh-mob-gear:active { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-interactive-bg-hover) }',
      '}',
      '.dsh-mob-set-backdrop { position: fixed; inset: 0; z-index: 1149; background: rgba(0,0,0,.32); }',
      '.dsh-mob-set {',
      '  position: fixed; left: 12px; right: 12px; bottom: calc(12px + env(safe-area-inset-bottom, 0px));',
      '  z-index: 1150; max-height: min(72vh, 640px); overflow-y: auto;',
      '  background: var(--dsw-alias-bg-base); border: 0.5px solid var(--dsw-alias-border-l3);',
      '  border-radius: 16px; box-shadow: 0 12px 32px rgba(0,0,0,.22);',
      '  font-family: var(--dsw-font-family); padding: 2px 14px 12px; -webkit-app-region: no-drag;',
      '}',
      '.dsh-mob-set[hidden] { display: none }',
      '.dsh-mob-set .mhead { display: flex; align-items: center; padding: 10px 0 6px; }',
      '.dsh-mob-set .mhead .t { font-size: 14px; color: var(--dsw-alias-label-primary); flex: 1 1 auto; }',
      '.dsh-mob-set .mhead .x { width: 26px; height: 26px; border: 0; border-radius: 8px; background: transparent; color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 12px; cursor: default; }',
      '.dsh-mob-set .mhead .x:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary) }',
      '.dsh-mob-set .msec { border-top: 0.5px solid var(--dsw-alias-border-l3); padding: 9px 0 4px; }',
      '.dsh-mob-set .st { font-size: 11px; color: var(--dsw-alias-label-tertiary); margin-bottom: 7px; letter-spacing: .02em; }',
      '.dsh-mob-set .trow { display: flex; gap: 6px; }',
      '.dsh-mob-set .trow button { flex: 1 1 auto; height: 30px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: 9px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; cursor: default; }',
      '.dsh-mob-set .trow button:active { background: var(--dsw-alias-interactive-bg-hover) }',
      '.dsh-mob-set .trow button.active { background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-bg-base); border-color: transparent; }',
      '.dsh-mob-set .flist { display: flex; flex-direction: column; }',
      '.dsh-mob-set .frow { display: flex; align-items: center; gap: 10px; padding: 7px 2px; }',
      '.dsh-mob-set .frow .ft { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }',
      '.dsh-mob-set .frow .fname { font-size: 13px; color: var(--dsw-alias-label-primary); }',
      '.dsh-mob-set .frow .fdesc { font-size: 11px; line-height: 1.45; color: var(--dsw-alias-label-tertiary); }',
      '.dsh-mob-set .frow input[type="checkbox"] { width: 18px; height: 18px; flex: 0 0 auto; margin: 0; accent-color: var(--dsw-alias-state-business-primary); cursor: default; }',
      '.dsh-mob-set .diag { width: 100%; height: 34px; border: 0; border-radius: 9px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: default; text-align: left; padding: 0 10px; }',
      '.dsh-mob-set .diag:active { background: var(--dsw-alias-interactive-bg-hover) }',
      '.dsh-mob-set .arow { width: 100%; height: 34px; border: 0; border-radius: 9px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: default; text-align: left; padding: 0 10px; }',
      '.dsh-mob-set .arow:active { background: var(--dsw-alias-interactive-bg-hover) }',
      '.dsh-mob-set .srow { padding: 4px 10px 2px; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-tertiary); }',
    ].join('\n')

    const el = (tag, cls, text) => {
      const node = document.createElement(tag)
      if (cls !== undefined) node.className = cls
      if (text !== undefined) node.textContent = text
      return node
    }

    const themePreference = () => {
      try { return Ctx?.theme?.getTheme?.()?.preference } catch { return undefined }
    }

    const renderTheme = () => {
      const row = sheet.querySelector('.trow')
      const current = themePreference()
      row.replaceChildren()
      for (const [id, zh, en] of [['light', '浅色', 'Light'], ['dark', '深色', 'Dark'], ['system', '跟随系统', 'System']]) {
        const btn = el('button', undefined, L(zh, en))
        btn.type = 'button'
        btn.classList.toggle('active', current === id)
        btn.addEventListener('click', () => {
          try { Ctx?.theme?.setTheme?.(id) } catch { /* 忽略 */ }
          renderTheme()
        })
        row.appendChild(btn)
      }
    }

    const renderFeats = () => {
      const list = sheet.querySelector('.flist')
      list.replaceChildren()
      for (const f of visibleFeatures(Settings?.FEATURES)) {
        const row = el('label', 'frow')
        const ft = el('span', 'ft')
        ft.appendChild(el('span', 'fname', L(f.zh, f.en)))
        let desc = L(f.descZh, f.descEn) ?? ''
        if (f.instant === false) desc += L('（刷新生效）', ' (reload to apply)')
        if (typeof desc === 'string' && desc !== '') ft.appendChild(el('span', 'fdesc', desc))
        row.appendChild(ft)
        const box = document.createElement('input')
        box.type = 'checkbox'
        box.checked = (Settings?.isEnabled?.(f.id) ?? true) === true
        box.addEventListener('change', () => {
          try { Settings?.setEnabled?.(f.id, box.checked) } catch { /* 忽略 */ }
        })
        row.appendChild(box)
        list.appendChild(row)
      }
    }

    /* ---- 显示分区：探测（渲染层）→ 行集（纯函数 displayRows）→ 动作 ----
       Fullscreen API 与 beforeinstallprompt 都是「用户手势内请求、浏览器
       决定」的正规通道：前者 Android 可用（iPhone Safari 不支持元素
       全屏，行隐藏、iOS 指引兜底），后者只在满足安装条件的 Chromium
       触发（HTTPS + manifest）；iOS 走分享菜单指引，不依赖事件。 */
    const displayState = () => {
      const state = { standalone: false, fullscreenSupported: false, fullscreenActive: false, installAvailable: deferredInstall !== null, iosHint: false }
      try {
        state.standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true
      } catch { /* 忽略 */ }
      try { state.fullscreenSupported = document.fullscreenEnabled === true } catch { /* 忽略 */ }
      try { state.fullscreenActive = document.fullscreenElement !== null } catch { /* 忽略 */ }
      try {
        const ua = typeof navigator === 'object' && navigator !== null ? navigator.userAgent : ''
        state.iosHint = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)
      } catch { /* 忽略 */ }
      return state
    }

    const toggleFullscreen = async () => {
      try {
        if (document.fullscreenElement !== null) await document.exitFullscreen()
        else await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      } catch { /* 用户拒绝 / 引擎拒绝：静默 */ }
    }

    /* 安装事件只能 prompt() 一次：先取走再触发；被拒后 Chromium 后续
       再发 beforeinstallprompt 会重新捕获，入口自动回来。 */
    const promptInstall = async () => {
      const event = deferredInstall
      if (event === null) return
      deferredInstall = null
      try { await event.prompt() } catch { /* 静默 */ }
      renderDisplay()
    }

    const renderDisplay = () => {
      if (sheet === null) return
      const list = sheet.querySelector('.dlist')
      if (list === null) return
      list.replaceChildren()
      for (const row of displayRows(displayState())) {
        if (row.kind === 'action') {
          const btn = el('button', 'arow', L(row.zh, row.en))
          btn.type = 'button'
          if (row.id === 'install') btn.addEventListener('click', () => { void promptInstall() })
          else btn.addEventListener('click', () => { void toggleFullscreen() })
          list.appendChild(btn)
        } else {
          list.appendChild(el('div', 'srow', L(row.zh, row.en)))
        }
      }
    }

    const ensureSheet = () => {
      if (sheet !== null) return
      sheet = el('div', 'dsh-mob-set')
      sheet.setAttribute('role', 'dialog')
      sheet.setAttribute('aria-label', L('手机设置', 'Mobile settings'))
      sheet.hidden = true
      sheet.innerHTML = [
        '<div class="mhead"><div class="t"></div><button type="button" class="x">✕</button></div>',
        '<div class="msec mtheme"><div class="st"></div><div class="trow"></div></div>',
        '<div class="msec mdisplay"><div class="st"></div><div class="dlist"></div></div>',
        '<div class="msec mfeats"><div class="st"></div><div class="flist"></div></div>',
        '<div class="msec mdiag"><div class="st"></div><button type="button" class="diag"></button></div>',
      ].join('')
      sheet.querySelector('.mhead .t').textContent = L('手机设置', 'Mobile settings')
      sheet.querySelector('.mhead .x').title = L('关闭', 'Close')
      sheet.querySelector('.mhead .x').addEventListener('click', () => { close() })
      sheet.querySelector('.mtheme .st').textContent = L('主题', 'Theme')
      sheet.querySelector('.mdisplay .st').textContent = L('显示', 'Display')
      sheet.querySelector('.mfeats .st').textContent = L('功能开关', 'Features')
      sheet.querySelector('.mdiag .st').textContent = L('诊断', 'Diagnostics')
      const diag = sheet.querySelector('.diag')
      diag.textContent = L('客户端模块诊断…', 'Client module diagnostics…')
      diag.addEventListener('click', async () => {
        /* 先开诊断、再收设置单：两者在手机端都是同一几何的底部抽屉，
           视觉上是「同位进入下一层」，不会出现关闭后内容凭空消失、
           又在别处冒出来的断裂感（首版先收后开的教训）。 */
        try {
          const modulesDiag = await Req?.async?.('./client.modulesdiag.js')
          modulesDiag?.open?.()
          close()
        } catch { /* 诊断模块缺失：静默 */ }
      })
      document.body.appendChild(sheet)
    }

    const open = () => {
      ensureSheet()
      if (backdrop !== null) return
      renderTheme()
      renderFeats()
      renderDisplay()
      /* 打开即拉远端意见（功能开关跨端同步）：合并完成后抽屉仍开着则
         重渲染功能行，桌面 / 其他端改的开关这里即时可见。 */
      void Settings?.resync?.().then(() => {
        if (backdrop !== null) renderFeats()
      }).catch(() => { /* 静默 */ })
      sheet.hidden = false
      backdrop = el('div', 'dsh-mob-set-backdrop')
      backdrop.addEventListener('click', () => { close() })
      document.body.appendChild(backdrop)
      onDocKeyDown = (event) => { if (event.key === 'Escape') close() }
      document.addEventListener('keydown', onDocKeyDown)
    }

    const close = () => {
      if (backdrop === null) return
      document.removeEventListener('keydown', onDocKeyDown)
      onDocKeyDown = null
      backdrop.remove()
      backdrop = null
      sheet.hidden = true
    }

    const toggle = () => {
      if (backdrop !== null) close()
      else open()
    }

    /** 会话头 utilities 席位占用者：官方 list 席位，右对齐升序，与官方
        按钮同排布局（首版浮动 title 行右缘压住官方切换按钮，废弃）。
        媒体查询隐藏桌面端——控件条已有 ⚙，不重复。 */
    const MobileSettingsButton = () => React.createElement('button', {
      type: 'button',
      className: 'dsh-mob-gear',
      title: L('设置（主题 / 功能开关 / 模块诊断）', 'Settings (theme / features / diagnostics)'),
      'aria-label': L('设置', 'Settings'),
      onClick: () => {
        try { window.__dshMobileSettings?.toggle() } catch { /* 设置单缺失：静默 */ }
      },
      dangerouslySetInnerHTML: { __html: GEAR_SVG },
    })

    const init = (ctx, settings) => {
      Ctx = ctx
      Settings = settings
      Req = require
      window.__dshMobileSettings = { toggle }
      ctx.effect(() => {
        /* 会话头工具列席位：order 900 排官方按钮之后（最右），手机触屏窄屏
           才显示（CSS 媒体查询），桌面不渲染可见内容。 */
        const disposeSlot = ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register(
          { name: 'conversation.session.header.utilities', id: 'dsh-geek-workbench-ui/mobile-settings', order: 900 },
          MobileSettingsButton,
        ))
        return () => {
          if (typeof disposeSlot === 'function') disposeSlot()
        }
      }, 'mobile-settings: header utilities gear')
      ctx.effect(() => {
        styleEl = el('style')
        styleEl.setAttribute('data-plugin', 'dsh-geek-workbench-ui-mobile-settings')
        styleEl.textContent = CSS
        document.head.appendChild(styleEl)
        /* 显示分区事件源：beforeinstallprompt 捕获安装意图（preventDefault
           抑制浏览器自带安装条，入口收进设置单）、appinstalled 清意图、
           fullscreenchange 同步全屏行文案。设置单开着时即时重渲染。 */
        const onBeforeInstall = (event) => {
          event.preventDefault()
          deferredInstall = event
          if (backdrop !== null) renderDisplay()
        }
        const onAppInstalled = () => {
          deferredInstall = null
          if (backdrop !== null) renderDisplay()
        }
        const onFsChange = () => {
          if (backdrop !== null) renderDisplay()
        }
        window.addEventListener('beforeinstallprompt', onBeforeInstall)
        window.addEventListener('appinstalled', onAppInstalled)
        document.addEventListener('fullscreenchange', onFsChange)
        return () => {
          window.removeEventListener('beforeinstallprompt', onBeforeInstall)
          window.removeEventListener('appinstalled', onAppInstalled)
          document.removeEventListener('fullscreenchange', onFsChange)
          deferredInstall = null
          close()
          try { sheet?.remove() } catch { /* 忽略 */ }
          sheet = null
          try { styleEl?.remove() } catch { /* 忽略 */ }
          styleEl = null
          delete window.__dshMobileSettings
        }
      }, 'mobile-settings: sheet')
    }

    /* displayRows 与 visibleFeatures 同为纯函数导出（测试直接吃）。 */
    return { init, toggle, close, visibleFeatures, displayRows }
  },
})
