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
         不经任何全局句柄）。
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

    const ensureSheet = () => {
      if (sheet !== null) return
      sheet = el('div', 'dsh-mob-set')
      sheet.setAttribute('role', 'dialog')
      sheet.setAttribute('aria-label', L('手机设置', 'Mobile settings'))
      sheet.hidden = true
      sheet.innerHTML = [
        '<div class="mhead"><div class="t"></div><button type="button" class="x">✕</button></div>',
        '<div class="msec mtheme"><div class="st"></div><div class="trow"></div></div>',
        '<div class="msec mfeats"><div class="st"></div><div class="flist"></div></div>',
        '<div class="msec mdiag"><div class="st"></div><button type="button" class="diag"></button></div>',
      ].join('')
      sheet.querySelector('.mhead .t').textContent = L('手机设置', 'Mobile settings')
      sheet.querySelector('.mhead .x').title = L('关闭', 'Close')
      sheet.querySelector('.mhead .x').addEventListener('click', () => { close() })
      sheet.querySelector('.mtheme .st').textContent = L('主题', 'Theme')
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
        return () => {
          close()
          try { sheet?.remove() } catch { /* 忽略 */ }
          sheet = null
          try { styleEl?.remove() } catch { /* 忽略 */ }
          styleEl = null
          delete window.__dshMobileSettings
        }
      }, 'mobile-settings: sheet')
    }

    return { init, toggle, close, visibleFeatures }
  },
})
