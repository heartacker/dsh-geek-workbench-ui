;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.outline.js',
  factory() {
    /* ============ 对话大纲（左缘「大纲」栏：悬停速览 / 📌 图钉固定 + Ctrl+Shift+O） ============
       把手贴聊天列左缘：折叠态悬停即浮出速览（移开自动收回），点击把手 /
       Ctrl+Shift+O 图钉固定展开。展开的面板全高、贴聊天列左缘（盖住把手
       位置），头部只留一枚「📌 图钉」——点亮 = 常驻嵌入，再点取消（指针
       在面板上退回悬停速览、移开自动收，否则直接收起）；Esc / 点面板
       外部同样收起。一问一答：
       每组默认只显示「用户提问 + 最后一条 AI 回答」两条，中间的过程
       步骤折叠为「N 个过程」行（点击展开全部）；首条用户消息之前
       的轮次作顶层条目；过滤时自动展开只显示命中。 */

    /* 图钉（常驻开关）图标：lucide pin 同形（24 视框描边 2 ≈ 本插件
       16 视框描边 1.3 的视觉重量）；固定态由 CSS 填充钉身为实心。 */
    const PIN_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 17v5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>'

    const mount = ({ ctx, settings, root, collectConversationTurns, matchQuery, findSidebarEl, showToast }) => {
      const outlineRail = document.createElement('button')
      outlineRail.type = 'button'
      outlineRail.className = 'dsh-ctb-outline-rail'
      outlineRail.title = '对话大纲（Ctrl+Shift+O）：悬停速览，点击图钉固定'
      outlineRail.innerHTML = '<span>大</span><span>纲</span>'
      const outlinePanel = document.createElement('div')
      outlinePanel.className = 'dsh-ctb-outline-panel'
      outlinePanel.hidden = true
      let outlinePinned = false
      let outlinePeek = false
      let outlineCodeOnly = false
      let outlineQuery = ''

      const OUTLINE_DOCK_W = 272
      const applyOutlineDock = () => {
        try {
          const scrollEl = document.querySelector('[data-conversation-scroll]')
          if (scrollEl === null) return
          scrollEl.style.marginLeft = outlinePinned ? OUTLINE_DOCK_W + 'px' : ''
        } catch { /* 忽略 */ }
      }

      let outlineChatOn = true
      let outlineChatQueued = false
      let outlineBoundScrollEl = null
      let outlineTrackQueued = false
      let observedOutlineSidebar = null
      let outlineSessionKey = undefined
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
        for (const delay of [600, 2000, 5000, 9000]) {
          outlineSettleTimers.push(window.setTimeout(renderOutlineIfChanged, delay))
        }
      }

      const syncOutlineChat = () => {
        outlineChatQueued = false
        const scrollEl = document.querySelector('[data-conversation-scroll]')
        const on = scrollEl !== null
        try {
          root.toggleAttribute('data-ctb-gallery-on',
            document.querySelector('.dsh-diagram-view-gallery') !== null)
        } catch { /* 忽略 */ }
        if (on && outlinePinned) scrollEl.style.marginLeft = OUTLINE_DOCK_W + 'px'
        if (on && !outlineTrackQueued
          && (outlineBoundScrollEl !== scrollEl
            || (observedOutlineSidebar !== null && !observedOutlineSidebar.isConnected))) {
          outlineTrackQueued = true
          requestAnimationFrame(() => { outlineTrackQueued = false; trackOutlinePlace() })
        }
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
      outlineRouteObserver.observe(document.body, {
        childList: true, subtree: true,
        attributes: true, attributeFilter: ['data-conversation-session'],
      })
      syncOutlineChat()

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

      const outlineExpanded = new WeakSet()
      const outlinePreview = (text, n) => text.replace(/\s+/g, ' ').slice(0, n)

      const renderOutlinePanel = () => {
        if (outlinePanel.hidden) return
        const listEl = outlinePanel.querySelector('.dsh-ctb-outline-list')
        if (listEl === null) return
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
            if (outlineCodeOnly) continue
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
          try { window.__dshChatFold?.revealTurn?.(t.el) } catch { /* 概览未启用无妨 */ }
          t.el.scrollIntoView({ behavior: 'smooth', block: 'start' })
          const prevOutline = t.el.style.outline
          t.el.style.outline = '1.5px solid var(--dsw-alias-state-business-primary)'
          setTimeout(() => { t.el.style.outline = prevOutline }, 1200)
          if (!outlinePinned) { outlinePeek = false; applyOutlineOpen() }
        }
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
          const expandKey = g.head !== null ? g.head.el : g.children[0]?.el
          const expanded = filtering ? true : (expandKey !== undefined && outlineExpanded.has(expandKey))
          let lastAnswer = -1
          for (let i = g.children.length - 1; i >= 0; i -= 1) {
            if (g.children[i].role === 'assistant') { lastAnswer = i; break }
          }
          const stepsCount = g.children.length - (lastAnswer >= 0 ? 1 : 0)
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
        outlineRenderedSig = outlineTurnSignature()
      }

      outlinePanel.innerHTML = '<div class="dsh-ctb-outline-head"><span>对话大纲</span><button type="button" class="mpin" title="图钉固定为常驻面板">' + PIN_SVG + '</button></div><div class="dsh-ctb-outline-tools"><input type="text" placeholder="过滤（支持拼音）…" /><button type="button" class="code-btn">含代码</button><button type="button" class="ref-btn" title="刷新">↻</button></div><div class="dsh-ctb-outline-list"></div>'
      const outlineInput = outlinePanel.querySelector('input')
      const outlineCodeBtn = outlinePanel.querySelector('.code-btn')
      outlineInput.addEventListener('input', () => { outlineQuery = outlineInput.value; renderOutlinePanel() })
      outlineCodeBtn.addEventListener('click', () => {
        outlineCodeOnly = !outlineCodeOnly
        outlineCodeBtn.toggleAttribute('data-on', outlineCodeOnly)
        renderOutlinePanel()
      })
      outlinePanel.querySelector('.ref-btn').addEventListener('click', renderOutlinePanel)

      const resetOutlineFilter = () => {
        outlineQuery = ''
        outlineCodeOnly = false
        outlineInput.value = ''
        outlineCodeBtn.removeAttribute('data-on')
      }
      /* 📌 图钉（头部唯一按钮，兼常驻开关与收起）：点亮 = 常驻嵌入；
         再点取消——指针在面板上时退回悬停速览（移开自动收回，不闪断），
         否则直接收起（键盘触发 :hover 为假，同样直接收起）。
         Esc / 点击面板外部同样收起。 */
      const outlinePinBtn = outlinePanel.querySelector('.mpin')
      outlinePinBtn.addEventListener('click', () => {
        if (!outlinePinned) { setOutlinePinned(true); return }
        outlinePinned = false
        outlinePeek = outlinePanel.matches(':hover')
        applyOutlineOpen()
      })

      const outlineSidebarObserver = new ResizeObserver(() => { syncOutlinePlace() })
      const outlineBurst = () => {
        for (const delay of [0, 150, 350, 800]) {
          window.setTimeout(() => { syncOutlinePlace() }, delay)
        }
      }
      const outlineVarObserver = new MutationObserver(outlineBurst)
      outlineVarObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] })
      try { outlineVarObserver.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] }) } catch { /* 忽略 */ }

      /* 官方 0.3 turn rail（TurnNavigator）：聊天滚列左沟槽里的 <nav>，内含
         带 data-index 的虚拟化轮次标记。找到且可见（有实际尺寸、贴滚列左
         缘——防误配别处的同名结构）才返回它的实时矩形。 */
      const findOfficialRail = () => {
        try {
          const scrollEl = document.querySelector('[data-conversation-scroll]')
          if (scrollEl === null) return null
          const nav = scrollEl.querySelector('nav button[data-index]')?.closest('nav') ?? null
          if (nav === null) return null
          const navRect = nav.getBoundingClientRect()
          if (navRect.width <= 0 || navRect.height <= 0) return null
          const scrollRect = scrollEl.getBoundingClientRect()
          if (navRect.left - scrollRect.left > 60 || navRect.right - scrollRect.left > 80) return null
          return { navRect }
        } catch { return null }
      }

      const syncOutlinePlace = () => {
        let railLeft = 10
        let panelLeft = 8
        let panelTop = 56
        const scrollEl = document.querySelector('[data-conversation-scroll]')
        if (scrollEl !== null) {
          const rect = scrollEl.getBoundingClientRect()
          if (rect.width > 0) {
            railLeft = Math.max(6, Math.round(rect.left + 6))
            panelLeft = Math.max(0, Math.round(rect.left) - (outlinePinned ? OUTLINE_DOCK_W : 0))
            panelTop = Math.max(0, Math.round(rect.top))
            /* —— 官方 0.3 turn rail 适配：官方轮次导航栏也钉在聊天左沟槽、
               垂直居中，与把手正面相撞。官方栏在场时把手改为「叠在它正上
               方」：底边 = 官方栏顶 − 6px、水平对齐它的刻度轨（28px 框内
               放 22px 把手 → 左缘 +3px），并撤掉 CSS 的垂直居中 transform；
               官方栏 max-height 顶满的矮窗口里它顶上只留 32px，放不下时钳
               到聊天列顶（接受贴边）。官方栏不在场（轮次 <2 / 窄沟槽容器
               查询隐藏）则清掉内联定位，回到原垂直居中——彼时左缘只有把
               手自己，无碰撞。 —— */
            const official = findOfficialRail()
            if (official !== null) {
              const railH = outlineRail.offsetHeight || 56
              const dockedLeft = Math.round(official.navRect.left) + 3
              let dockedTop = Math.round(official.navRect.top) - 6 - railH
              const minTop = Math.round(rect.top) + 4
              if (dockedTop < minTop) dockedTop = minTop
              outlineRail.style.left = dockedLeft + 'px'
              outlineRail.style.top = dockedTop + 'px'
              outlineRail.style.transform = 'none'
              outlinePanel.style.left = panelLeft + 'px'
              outlinePanel.style.top = panelTop + 'px'
              return
            }
          }
        }
        outlineRail.style.left = railLeft + 'px'
        outlineRail.style.top = ''
        outlineRail.style.transform = ''
        outlinePanel.style.left = panelLeft + 'px'
        outlinePanel.style.top = panelTop + 'px'
      }

      let outlineScrollObserver = null

      let outlineResizeObserver = null
      const trackOutlinePlace = () => {
        syncOutlinePlace()
        try { outlineResizeObserver?.disconnect() } catch { /* 忽略 */ }
        const scrollEl = document.querySelector('[data-conversation-scroll]')
        if (scrollEl !== null && typeof ResizeObserver === 'function') {
          outlineResizeObserver = new ResizeObserver(syncOutlinePlace)
          outlineResizeObserver.observe(scrollEl)
        }
        /* 官方 rail 的纵向位置随 band（视口高 − 输入区高）走，而 band 由
           ConversationRoot 以自定义属性发布在滚列 style 上——官方栏高度
           不变也会挪。盯住滚列的 style/class 变更即覆盖。 */
        try {
          if (outlineBoundScrollEl !== scrollEl) {
            outlineScrollObserver?.disconnect()
            outlineScrollObserver = null
            if (scrollEl !== null) {
              outlineScrollObserver = new MutationObserver(syncOutlinePlace)
              outlineScrollObserver.observe(scrollEl, { attributes: true, attributeFilter: ['style', 'class'] })
            }
          }
        } catch { /* 忽略 */ }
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
        root.toggleAttribute('data-ctb-outline-embed', outlinePinned)
        applyOutlineDock()
        outlineRail.style.visibility = visible ? 'hidden' : ''
        outlineRail.toggleAttribute('data-on', outlinePinned)
        outlinePinBtn.toggleAttribute('data-on', outlinePinned)
        outlinePinBtn.title = outlinePinned ? '已图钉固定 · 点击取消（移开指针即收起）' : '图钉固定为常驻面板'
        if (visible) { trackOutlinePlace(); renderOutlinePanel(); scheduleOutlineSettle() }
        else resetOutlineFilter()
      }

      const setOutlinePinned = (on) => {
        outlinePinned = on
        outlinePeek = false
        applyOutlineOpen()
        if (on) outlineInput.focus()
      }
      const toggleOutline = () => setOutlinePinned(!outlinePinned)

      let outlinePeekTimer = 0
      let outlineLeaveTimer = 0
      const scheduleOutlinePeek = () => {
        if (!settings.isEnabled('outline')) return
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

      const onPointerDown = (event) => {
        if (outlinePeek && !outlinePinned && !outlinePanel.contains(event.target) && !outlineRail.contains(event.target)) {
          outlinePeek = false
          applyOutlineOpen()
        }
      }

      const dispose = () => {
        clearTimeout(outlinePeekTimer)
        clearTimeout(outlineLeaveTimer)
        for (const t of outlineSettleTimers) clearTimeout(t)
        outlineSettleTimers = []
        try { outlineResizeObserver?.disconnect() } catch { /* 忽略 */ }
        try { outlineScrollObserver?.disconnect() } catch { /* 忽略 */ }
        try { outlineSidebarObserver.disconnect(); outlineVarObserver.disconnect(); outlineRouteObserver.disconnect() } catch { /* 忽略 */ }
        try { stopOutlineProj() } catch { /* 已退订 */ }
        window.removeEventListener('resize', trackOutlinePlace)
        root.removeAttribute('data-ctb-outline-embed')
        try {
          const dockEl = document.querySelector('[data-conversation-scroll]')
          if (dockEl !== null) dockEl.style.marginLeft = ''
        } catch { /* 忽略 */ }
        outlineRail.remove()
        outlinePanel.remove()
      }

      return {
        rail: outlineRail,
        panel: outlinePanel,
        toggle: toggleOutline,
        setPinned: setOutlinePinned,
        onPointerDown,
        dispose,
      }
    }

    return { mount }
  },
})
