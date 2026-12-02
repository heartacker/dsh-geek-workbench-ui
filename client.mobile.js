;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.mobile.js',
  factory() {
    /* 移动端沉浸阅读 + 键盘视口适配模块：
       - 严格限定 @media (pointer: coarse) and (max-width: 768px)，桌面端零影响；
       - 顶栏改为 overlay + transform，输入区用纯 compositor transform 收起为 44px 药丸，
         不改变 seat offsetHeight，零布局重排、不惊动 ChatViewport / ResizeObserver；
       - 自动补充 viewport meta interactive-widget=resizes-content + visualViewport 兜底。 */
    const MOBILE_CSS = [
      '@media (pointer: coarse) and (max-width: 768px) {',
      '  [data-dsh-mobile-parent] { position: relative !important; }',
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
      '  [data-dsh-mobile-scroll] {',
      '    padding-top: var(--dsh-mobile-hdr-h, 76px) !important;',
      '    scroll-padding-top: var(--dsh-mobile-hdr-h, 76px) !important;',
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
      '  [data-dsh-mobile-hdr], [data-composer-seat], .dsh-mob-pill { transition: none !important; }',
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

        let shell = 'compose'
        const setShell = (next) => {
          if (shell === next) return
          shell = next
          root.dataset.dshMobileShell = next
        }
        root.dataset.dshMobileShell = 'compose'

        pill.addEventListener('click', () => {
          setShell('compose')
          const editor = document.querySelector('[data-lexical-editor]')
          if (editor !== null) editor.focus()
        })

        /* 4. 绑定当前对话滚动容器 + 顶栏 */
        let scrollEl = null
        let hdrEl = null
        let parentEl = null
        let readerActive = false
        let composerFocused = false
        let lastTop = 0
        let accDelta = 0
        const THRESHOLD = 28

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
            scrollEl = null
          }
          if (hdrEl !== null) {
            hdrEl.removeAttribute('data-dsh-mobile-hdr')
            hdrEl = null
          }
          if (parentEl !== null) {
            parentEl.removeAttribute('data-dsh-mobile-parent')
            parentEl = null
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
          if (nextScroll === scrollEl) {
            if (hdrEl !== null && hdrEl.offsetHeight > 0) {
              root.style.setProperty('--dsh-mobile-hdr-h', String(hdrEl.offsetHeight) + 'px')
            }
            return
          }
          unbind()
          if (nextScroll === null) return
          scrollEl = nextScroll
          scrollEl.setAttribute('data-dsh-mobile-scroll', '')
          parentEl = scrollEl.parentElement
          if (parentEl !== null) parentEl.setAttribute('data-dsh-mobile-parent', '')
          const prev = scrollEl.previousElementSibling
          if (prev !== null) {
            hdrEl = prev
            hdrEl.setAttribute('data-dsh-mobile-hdr', '')
            if (hdrEl.offsetHeight > 0) {
              root.style.setProperty('--dsh-mobile-hdr-h', String(hdrEl.offsetHeight) + 'px')
            }
          }
          lastTop = scrollEl.scrollTop
          readerActive = false
          accDelta = 0
          setShell('compose')
          scrollEl.addEventListener('touchstart', onTouchStart, { passive: true })
          scrollEl.addEventListener('scroll', onScroll, { passive: true })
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
