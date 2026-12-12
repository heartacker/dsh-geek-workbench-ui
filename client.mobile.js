;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.mobile.js',
  factory() {
    /* 移动端沉浸阅读 + 键盘视口适配模块：
       - 严格限定 @media (pointer: coarse) and (max-width: 768px)，桌面端零影响；
       - 顶栏 overlay 化：absolute 锚定 .root（ConversationRoot 官方就是 position:relative
         的 absolute 锚点），沉浸时 translateY(-100%) 滑走；scrollBody 的 padding-top
         同曲线收到 0，正文与顶栏同步上移补位，真正腾出阅读空间；
       - 顶栏锚定不能直取 previousElementSibling：scrollBody 与 header 之间隔着
         hero.frame 占位输出与插槽运行时的 data-slot 包裹层（display:contents，
         布局隐形），active 阶段取到 null、hero 阶段会误中 canvas。改为沿
         [data-conversation-content] 逐级上爬取 [data-slot=conversation.header]
         包裹层内的 header，只认 HEADER 标签；顶栏高度用 ResizeObserver 跟踪
         （标签换行 / 会话打开）；
       - 输入区纯 compositor transform 收起为 44px 药丸，不改 seat offsetHeight，
         零布局重排、不惊动 ChatViewport / ResizeObserver；收起期间把
         --dsh-composer-height 临时压到 44px，回底按钮跟着让位药丸，恢复时按
         座位实测高度回写（与 ConversationContent 的观察器同源）；
       - 换挡后 280ms 抑制滚动增量：padding 收放引发的 scrollTop 钳制不回灌方向判定；
       - 自动补充 viewport meta interactive-widget=resizes-content + visualViewport 兜底；
       - 会话头 ⚙（设置中心入口）由 client.mobilesettings.js 经官方
         conversation.session.header.utilities 席位注册，本模块不再自挂。 */
    const MOBILE_CSS = [
      '@media (pointer: coarse) and (max-width: 768px) {',
      '  [data-dsh-mobile-hdr] {',
      '    position: absolute !important; top: 0; left: 0; right: 0; z-index: 12;',
      '    background: var(--dsw-alias-bg-base);',
      '    will-change: transform;',
      '    transition: transform 200ms var(--ds-ease-in-out, ease);',
      '  }',
      '  html[data-dsh-mobile-shell="immersive"] [data-dsh-mobile-hdr] {',
      '    transform: translateY(-100%);',
      '    pointer-events: none;',
      '  }',
      /* 顶栏 overlay 后由滚动容器让位；沉浸时同曲线收 0，正文上移补位 */
      '  [data-dsh-mobile-scroll] {',
      '    padding-top: var(--dsh-mobile-hdr-h, 76px) !important;',
      '    scroll-padding-top: var(--dsh-mobile-hdr-h, 76px) !important;',
      '    transition: padding-top 200ms var(--ds-ease-in-out, ease);',
      '  }',
      '  html[data-dsh-mobile-shell="immersive"] [data-dsh-mobile-scroll] {',
      '    padding-top: 0px !important;',
      '    scroll-padding-top: 0px !important;',
      '  }',
      '  [data-composer-seat] {',
      '    transition: transform 200ms var(--ds-ease-in-out, ease);',
      '  }',
      '  html[data-dsh-mobile-shell="compose"] [data-composer-seat] {',
      '    transform: translateY(calc(-1 * var(--dsh-mobile-kb-inset, 0px)));',
      '  }',
      '  html[data-dsh-mobile-shell="immersive"] [data-composer-seat],',
      '  html[data-dsh-mobile-shell="browse"] [data-composer-seat] {',
      '    transform: translateY(calc(100% + 20px));',
      '    pointer-events: none;',
      '  }',
      '  .dsh-mob-pill {',
      '    position: fixed; left: 16px; right: 16px; z-index: 14;',
      '    bottom: calc(10px + env(safe-area-inset-bottom, 0px));',
      '    height: 44px; padding: 0 16px; border-radius: 22px;',
      '    display: flex; align-items: center; gap: 8px;',
      '    background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base));',
      '    border: 0.5px solid var(--dsw-alias-border-l3);',
      '    box-shadow: 0 4px 18px rgba(0, 0, 0, 0.16);',
      '    color: var(--dsw-alias-label-secondary);',
      '    font-family: var(--dsw-font-family); font-size: 14px;',
      '    opacity: 0; pointer-events: none;',
      '    transform: translateY(16px);',
      '    transition: opacity 180ms var(--ds-ease-in-out, ease), transform 180ms var(--ds-ease-in-out, ease);',
      '  }',
      '  html[data-dsh-mobile-shell="immersive"] .dsh-mob-pill,',
      '  html[data-dsh-mobile-shell="browse"] .dsh-mob-pill {',
      '    opacity: 1; pointer-events: auto; transform: translateY(0);',
      '  }',
      '}',
      '@media (min-width: 769px), (pointer: fine) {',
      '  .dsh-mob-pill { display: none !important; }',
      '}',
      '@media (prefers-reduced-motion: reduce) {',
      '  [data-dsh-mobile-hdr], [data-composer-seat], .dsh-mob-pill, [data-dsh-mobile-scroll] { transition: none !important; }',
      '}',
    ].join('\n')

    const init = (ctx) => {
      ctx.effect(() => {
        const mq = window.matchMedia('(pointer: coarse) and (max-width: 768px)')
        const root = document.documentElement

        /* 1. 补齐 viewport meta interactive-widget=resizes-content（防 Android 键盘遮挡） */
        const ensureViewportMeta = () => {
          if (!mq.matches) return
          const meta = document.querySelector('meta[name="viewport"]')
          if (meta === null) return
          const content = meta.getAttribute('content') || ''
          if (!/interactive-widget=/i.test(content)) {
            meta.setAttribute('content', (content ? content + ', ' : '') + 'interactive-widget=resizes-content')
          }
        }
        ensureViewportMeta()

        /* 2. visualViewport 键盘高度兜底 */
        const syncKbInset = () => {
          if (!mq.matches || window.visualViewport === undefined) {
            root.style.setProperty('--dsh-mobile-kb-inset', '0px')
            return
          }
          const vv = window.visualViewport
          const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop))
          root.style.setProperty('--dsh-mobile-kb-inset', inset > 60 ? String(inset) + 'px' : '0px')
        }
        window.visualViewport?.addEventListener('resize', syncKbInset)
        window.visualViewport?.addEventListener('scroll', syncKbInset)
        syncKbInset()

        /* 3. 注入移动端专属样式 + 44px 恢复药丸 */
        const styleEl = document.createElement('style')
        styleEl.setAttribute('data-plugin', 'dsh-geek-workbench-ui-mobile')
        styleEl.textContent = MOBILE_CSS
        document.head.appendChild(styleEl)

        const pill = document.createElement('button')
        pill.type = 'button'
        pill.className = 'dsh-mob-pill'
        pill.setAttribute('aria-label', '展开输入框')
        pill.innerHTML = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11.8 2.2a1.4 1.4 0 0 1 2 2L5.6 12.4l-2.8.8.8-2.8 8.2-8.2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg><span>输入消息…</span>'
        document.body.appendChild(pill)
        /* 药丸句柄：客户端模块诊断的长按入口（client.modulesdiag 消费，
           长按后在本按钮上标 data-suppress-click，下方 click 处理器跳过一次）。 */
        window.__dshMobilePill = pill

        /* 输入卡收起期间临时占用 --dsh-composer-height（回底按钮等浮动件让位药丸），
           恢复时按座位实测高度回写，与 ConversationContent 的座位观察器同源。 */
        let shell = 'compose'
        let shellHidden = false
        let suppressUntil = 0
        const SHELL_SETTLE = 280
        const restoreComposerVar = () => {
          if (scrollEl === null || !shellHidden) return
          shellHidden = false
          const seat = scrollEl.querySelector('[data-composer-seat]')
          if (seat !== null && seat.offsetHeight > 0) {
            scrollEl.style.setProperty('--dsh-composer-height', String(seat.offsetHeight) + 'px')
          } else {
            scrollEl.style.removeProperty('--dsh-composer-height')
          }
        }
        const setShell = (next) => {
          if (shell === next) return
          shell = next
          root.dataset.dshMobileShell = next
          suppressUntil = performance.now() + SHELL_SETTLE
          if (next === 'compose') {
            restoreComposerVar()
          } else if (scrollEl !== null && !shellHidden) {
            shellHidden = true
            scrollEl.style.setProperty('--dsh-composer-height', '44px')
          }
        }
        root.dataset.dshMobileShell = 'compose'

        pill.addEventListener('click', () => {
          /* 模块诊断长按松手会补发 click：suppress 一次，不弹输入框。 */
          if (pill.dataset.suppressClick === '1') { delete pill.dataset.suppressClick; return }
          setShell('compose')
          const editor = document.querySelector('[data-lexical-editor]')
          if (editor !== null) editor.focus()
        })

        /* 4. 绑定当前对话滚动容器 + 顶栏 */
        let scrollEl = null
        let hdrEl = null
        let hdrObserver = null
        let readerActive = false
        let composerFocused = false
        let lastTop = 0
        let accDelta = 0
        const THRESHOLD = 28

        const syncHdrHeight = () => {
          if (hdrEl === null) return
          const h = hdrEl.offsetHeight
          if (h > 0) root.style.setProperty('--dsh-mobile-hdr-h', String(h) + 'px')
        }

        /* 插槽运行时（dsh-client-ui-renderer）为每个插槽输出包一层
           div[data-slot=<name>]（ANCHOR_STYLE = display:contents，布局隐形）。
           真实 DOM：.root > [data-slot=conversation.header] > header（标题行+对话/轨迹标签）
                + [data-slot=conversation.content] > .body[data-conversation-content]
                > .layer(display:contents, hero.frame) > .scrollBody。
           display:contents 包裹层不生成盒，absolute 的 header 仍锚定 .root（position:relative）。
           从 content 逐级上爬（≤3 层），每级优先取 conversation.header 包裹层内的
           header，再回退到 anchor 之前兄弟里的第一个 header（本体或其内部）；
           只认 HEADER 标签，hero 阶段的 whale canvas 绝不会被误中。 */
        const findHeader = (scroll) => {
          const content = scroll.closest('[data-conversation-content]')
          if (content === null) return null
          /* 兄弟扫描只认本体是 HEADER 的元素：包裹层情形走上面的精确选择器，
             这里若再向兄弟内部搜 header 会误中无关面板（右栏/侧栏）里的 header。 */
          const headerIn = (el) => el.tagName === 'HEADER' && content.contains(el) === false ? el : null
          let anchor = content
          for (let depth = 0; depth < 3; depth++) {
            const parent = anchor.parentElement
            if (parent === null) return null
            const wrapped = parent.querySelector(':scope > [data-slot="conversation.header"] header')
            if (wrapped !== null && content.contains(wrapped) === false) return wrapped
            for (const child of parent.children) {
              if (child === anchor || child.contains(anchor)) break
              const hdr = headerIn(child)
              if (hdr !== null) return hdr
            }
            anchor = parent
          }
          return null
        }

        const onTouchStart = (e) => {
          if (!mq.matches) return
          const target = e.target
          if (target instanceof Element && target.closest('[data-composer-seat]') !== null) {
            readerActive = false
            return
          }
          readerActive = true
          accDelta = 0
          if (scrollEl !== null) lastTop = scrollEl.scrollTop
        }
        const onScroll = () => {
          if (!mq.matches || scrollEl === null) return
          const top = scrollEl.scrollTop
          const delta = top - lastTop
          lastTop = top
          /* 换挡收放（padding 动画 + scrollTop 钳制）期间的增量不进方向判定 */
          if (performance.now() < suppressUntil) return
          if (composerFocused) { setShell('compose'); return }
          const sel = window.getSelection()
          if (sel !== null && !sel.isCollapsed) return
          const distBottom = scrollEl.scrollHeight - top - scrollEl.clientHeight
          if (distBottom <= 48) { setShell('compose'); accDelta = 0; return }
          if (top <= 16) {
            if (shell === 'immersive') setShell('browse')
            accDelta = 0
            return
          }
          if (!readerActive) return
          if ((delta > 0 && accDelta < 0) || (delta < 0 && accDelta > 0)) accDelta = 0
          accDelta += delta
          if (accDelta >= THRESHOLD) {
            setShell('immersive')
            accDelta = 0
          } else if (accDelta <= -THRESHOLD) {
            setShell('browse')
            accDelta = 0
          }
        }
        const onFocusIn = (e) => {
          if (!mq.matches) return
          if (e.target instanceof Element && e.target.closest('[data-composer-seat]') !== null) {
            composerFocused = true
            setShell('compose')
          }
        }
        const onFocusOut = (e) => {
          if (e.target instanceof Element && e.target.closest('[data-composer-seat]') !== null) {
            composerFocused = false
          }
        }

        const unbind = () => {
          if (scrollEl !== null) {
            scrollEl.removeEventListener('touchstart', onTouchStart)
            scrollEl.removeEventListener('scroll', onScroll)
            scrollEl.removeAttribute('data-dsh-mobile-scroll')
            restoreComposerVar()
            scrollEl = null
          }
          hdrObserver?.disconnect()
          hdrObserver = null
          if (hdrEl !== null) {
            hdrEl.removeAttribute('data-dsh-mobile-hdr')
            hdrEl = null
          }
        }

        const bind = () => {
          if (!mq.matches) {
            unbind()
            setShell('compose')
            return
          }
          ensureViewportMeta()
          const nextScroll = document.querySelector('[data-conversation-scroll]')
          if (nextScroll === null) {
            if (scrollEl !== null) unbind()
            return
          }
          if (nextScroll !== scrollEl) {
            unbind()
            scrollEl = nextScroll
            scrollEl.setAttribute('data-dsh-mobile-scroll', '')
            lastTop = scrollEl.scrollTop
            readerActive = false
            accDelta = 0
            setShell('compose')
            scrollEl.addEventListener('touchstart', onTouchStart, { passive: true })
            scrollEl.addEventListener('scroll', onScroll, { passive: true })
          }
          /* 顶栏可能晚于滚动容器就位（或上一次未锚定到）：每次 bind 重试 */
          const hdr = findHeader(scrollEl)
          if (hdr !== null && hdr !== hdrEl) {
            hdrEl = hdr
            hdrEl.setAttribute('data-dsh-mobile-hdr', '')
            hdrObserver?.disconnect()
            hdrObserver = new ResizeObserver(syncHdrHeight)
            hdrObserver.observe(hdrEl)
            syncHdrHeight()
          }
        }

        document.addEventListener('focusin', onFocusIn, true)
        document.addEventListener('focusout', onFocusOut, true)
        const onMqChange = () => { syncKbInset(); bind() }
        mq.addEventListener('change', onMqChange)
        const poll = setInterval(bind, 800)
        bind()

        return () => {
          clearInterval(poll)
          mq.removeEventListener('change', onMqChange)
          document.removeEventListener('focusin', onFocusIn, true)
          document.removeEventListener('focusout', onFocusOut, true)
          window.visualViewport?.removeEventListener('resize', syncKbInset)
          window.visualViewport?.removeEventListener('scroll', syncKbInset)
          unbind()
          pill.remove()
          delete window.__dshMobilePill
          styleEl.remove()
          delete root.dataset.dshMobileShell
          root.style.removeProperty('--dsh-mobile-kb-inset')
          root.style.removeProperty('--dsh-mobile-hdr-h')
        }
      }, 'mobile-shell: immersive reading & keyboard viewport')
    }

    return { init }
  },
})
