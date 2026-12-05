;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.chatfold.js',
  factory(require) {
    /* ================== 问答折叠（chat-fold）==================
       长消息折叠为预览框，长会话一眼扫到底。行采集与轮次分组复用共享
       引擎 client.transcript.js（大纲 / 导出 / 复制同源，官方改版只修
       一处）：
       - 用户输入 / 追问（data-chat-flow-kind=user|steering）：预览开头部分
         （折叠 [data-message-bubble] 气泡本体，附件行不受影响）；
       - AI 回复（data-chat-flow-kind=assistant-step 且 group-part=response，
         即最终结论文本行——工具调用与推理过程由官方 turn-process 折叠负责）：
         预览结论的开头部分；折叠目标取 slot 锚点内第一个真实布局盒
         （锚点本身是官方 display:contents 包装，不生成盒、压不住）；
       - 高度超过阈值（CF_THRESHOLD_PX）才提供折叠，折叠后保留 CF_PREVIEW_PX
         预览高度 + 底部渐隐，悬浮「收起 / 展开全部」药丸按钮；
       - 收起结论 = 整轮收起（v1.12.0）：官方过程折叠只压内容不消行，
         一轮几十个 step 的卡片标题连起来仍几屏——收起 AI 结论时该轮
         全部过程行（工具卡 / 推理 / 过程条 / 中间步骤）一起隐藏，
         视野只剩「问题 + 结论预览」，展开全部 = 整轮复原；用户输入行
         仍只折自身气泡；收起方向带锚点保持（anti layout-shift）滚动
         补偿：点击的药丸与其后内容留在原视口位置；
         过程行 ≥2 的轮（过程轮）结论即使短也挂药丸作整轮收起入口
         （工具密集轮结论常只有一行，过程却几百行）；收起后过程
         （含中间回答）聚成一条「▸ N 个过程步骤」摘要条，比结论预览矮，
         平时无底淡显、悬停高亮，点摘要条或结论药丸均可展开；
         展开 / 收起药丸一律悬停该行浮现（含折叠态「展开全部 ▾」，
         渐隐线本身已是「还有下文」的线索）；
       - 「全部折叠」= 轮次概览（v1.7.0）：每轮（按 data-chat-turn 分组）
         只留「用户行 + 最后一条结论文本行」两条「收起为预览」样式的预览卡
         （132px + 渐隐 + 「展开全部 ▾」药丸，整行点击展开该轮），其余
         步骤文本 / 工具 / turn-tail / reasoning 行整体隐藏（hide）；
         内容不足一屏预览的短消息（如简短提问）完全不折叠、无任何 UI；
         不预展开任何轮次，
         运行中 / 待交互的会话（[data-chat-running]）动态保持最新一轮展开
         （问题 / 审批不被折没，跑完自动收起）；展开轮首行悬停「收起该轮
         ▴」药丸可再收起；
       - 会话头按钮（conversation.session.header.actions 槽位，紧邻聊天宽度）：
         一键全部折叠 / 全部展开；☰ 菜单与 Ctrl+Shift+P 由 client.js 注册入口；
       - 折叠状态只存内存 Map（键 = 会话 id + data-chat-anchor-key /
         轮次号），不落任何持久化：重启应用 / 重载页面后恢复全部展开。
       实现为 DOM 渐进增强：官方 React 只认自己的子节点，外来按钮挂在折叠
       目标内部末尾，被重渲染清掉时由扫描自愈补回。 */
    const React = require('react')
    const { useEffect, useState } = React
    const h = React.createElement

    const CF_NS = 'chat-fold'
    /* 内容高度超过该值才可折叠；折叠后预览高度。 */
    const CF_THRESHOLD_PX = 300
    const CF_PREVIEW_PX = 132
    /* 概览预览：内容不超过该高度视为「短消息」，完全不折叠、无任何 UI。 */
    const CF_TURN_MIN_PX = 140
    /* 过程行达到此数的轮 = 「过程轮」：结论即使短也挂整轮收起入口
       （工具密集轮结论常只有一行，过程却几百行——没有入口就没法收）。 */
    const CF_TURN_MIN_STEPS = 2
    /* 只认 data 属性（官方构建的 class 名带哈希，不可依赖）。 */
    const CF_ROW_SELECTOR = [
      '[data-chat-flow-kind="user"]',
      '[data-chat-flow-kind="steering"]',
      '[data-chat-flow-kind="assistant-step"][data-chat-group-part="response"]',
    ].join(', ')

    const cfEn = {
      'action.collapse': 'Fold',
      'action.expand': 'Unfold',
      'action.tooltip.collapse': 'Fold all: one preview line per turn ({count} turns)',
      'action.tooltip.expand': 'Unfold all turns ({count} folded)',
      'action.tooltip.none': 'Nothing to fold in this session yet',
    }
    const cfZh = {
      'action.collapse': '折叠',
      'action.expand': '展开',
      'action.tooltip.collapse': '全部折叠：每轮收成预览行（共 {count} 轮）',
      'action.tooltip.expand': '展开全部轮次（已折叠 {count} 轮）',
      'action.tooltip.none': '当前会话没有可折叠的内容',
    }
    function cfFallbackTranslate(key, params) {
      let text = cfEn[key] ?? cfZh[key] ?? key
      if (params !== undefined && params !== null) {
        for (const [name, value] of Object.entries(params)) {
          text = text.split('{' + name + '}').join(String(value))
        }
      }
      return text
    }
    function cfTranslator(props) {
      return typeof props.t === 'function' ? props.t : cfFallbackTranslate
    }

    /* ---- 折叠状态（仅内存；重启即清空 → 全部展开）---- */
    const cfCollapsed = new Map()
    const cfListeners = new Set()
    let cfCounts = { foldable: 0, collapsed: 0, overview: false, turns: 0, turnTotal: 0 }
    /* ---- 轮次概览（全部折叠）：每轮压成两条单行预览 ---- */
    const cfOverview = new Set()       // 处于概览态的会话 key
    const cfTurnOpen = new Set()       // 概览中保持展开的轮次（key#turn）
    const cfTurnCounts = new Map()     // 会话 key → 已折叠轮数
    const cfTurnClicks = new WeakSet() // 已挂「点击展开」监听的行
    /* ---- 单条模式的整轮折叠：收起结论 = 过程一起收（key#turn）----
       动机：官方给工具卡 / 推理的过程折叠只压内容不消行——一轮几十个
       step 的卡片标题连起来仍是几屏；收起结论后视野里应只剩
       「问题 + 结论预览」，过程行整体隐藏（同概览语义，只作用选定轮）。 */
    const cfFoldTurns = new Set()
    /* 过程轮登记（key#turn → true）：每次全量扫描重建，供 cfArm 给短结论
       行武装「整轮收起」入口。 */
    let cfProcessTurns = new Set()
    let cfObserver = null
    let cfStyleElement = null
    let cfDisposed = false
    let cfScanQueued = false
    let cfLastFullScan = 0
    let cfLastScheme = null

    function cfEmit() {
      for (const listener of cfListeners) {
        try { listener() } catch (_error) { /* 单个订阅者出错不阻塞其余 */ }
      }
    }
    function cfSubscribe(listener) {
      cfListeners.add(listener)
      return () => { cfListeners.delete(listener) }
    }
    function cfSessionKey(row) {
      const content = row.closest('[data-conversation-content]')
      return content?.getAttribute('data-conversation-session') ?? 'blank'
    }
    function cfRowKey(row) {
      return cfSessionKey(row) + '::' + (row.getAttribute('data-chat-anchor-key')
        ?? row.getAttribute('data-chat-flow-key') ?? '')
    }
    /* 折叠目标的底色（渐隐要融进所在背景）：用户气泡取自身底色，
       AI 回复取最近的有底色祖先（正文列背景）。 */
    function cfFadeColor(target, kind) {
      try {
        const solid = (color) => color !== undefined && color !== '' && color !== 'transparent'
          && !/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0\s*\)/.test(color)
        if (kind === 'user') {
          const own = getComputedStyle(target).backgroundColor
          if (solid(own)) return own
        }
        let el = target.parentElement
        while (el !== null && el !== document.documentElement) {
          const color = getComputedStyle(el).backgroundColor
          if (solid(color)) return color
          el = el.parentElement
        }
        const body = getComputedStyle(document.body).backgroundColor
        return solid(body) ? body : 'rgba(127,127,127,0.12)'
      } catch (_error) { return 'rgba(127,127,127,0.12)' }
    }
    function cfFindTarget(row, kind) {
      /* 用户行折叠气泡本体（附件 / 操作按钮留在折叠区外）；
         AI 行折叠整段结论文本（操作在独立的 turn-tail 行，不受影响）。 */
      if (kind === 'user') return row.querySelector('[data-message-bubble]')
      /* AI 行不能拿 slot 锚点当折叠目标：官方 SlotOutlet 的 [data-slot]
         包装恒为 display:contents——不生成布局盒，getClientRects() 恒为
         空行（会被当成隐藏行跳过）、scrollHeight 恒为 0，max-height 也
         压不住它（v1.6.0「按钮无效」的根因）。从锚点逐层下钻，跳过
         contents / none 包装，取第一个真实布局盒（AssistantMarkdown
         根元素）作为折叠目标。 */
      const anchor = row.querySelector('[data-slot="conversation.chat.node"]')
      if (anchor === null) return null
      const pending = [anchor]
      while (pending.length > 0) {
        const wrapper = pending.shift()
        for (const child of wrapper.children) {
          let display = 'block'
          try { display = getComputedStyle(child).display } catch { /* 样式不可得时按真实盒处理 */ }
          if (display === 'none') continue
          if (display === 'contents') { pending.push(child); continue }
          return child
        }
      }
      return null
    }
    function cfApply(row, collapsed) {
      row.setAttribute('data-dsh-fold-state', collapsed ? 'collapsed' : 'expanded')
      const target = row.querySelector('[data-dsh-fold-target]')
      const btn = target?.querySelector(':scope > button.dsh-cf-toggle')
      if (btn === undefined || btn === null) return
      const chars = row.getAttribute('data-dsh-fold-chars') ?? ''
      const hint = chars === '' ? '' : '（约 ' + chars + ' 字）'
      if (collapsed) {
        btn.textContent = '展开全部 ▾'
        btn.title = '展开全文' + hint
        btn.setAttribute('aria-expanded', 'false')
      } else {
        btn.textContent = '收起 ▴'
        btn.title = '收起为预览' + hint
        btn.setAttribute('aria-expanded', 'true')
      }
    }
    function cfSetRow(row, collapsed) {
      const key = cfRowKey(row)
      if (collapsed) cfCollapsed.set(key, true)
      else cfCollapsed.delete(key)
      cfApply(row, collapsed)
    }
    function cfRefreshCounts() {
      let foldable = 0
      let collapsed = 0
      for (const row of document.querySelectorAll('[data-dsh-fold-row]')) {
        foldable += 1
        if (row.getAttribute('data-dsh-fold-state') === 'collapsed') collapsed += 1
      }
      const key = cfActiveKey()
      const overview = cfOverview.has(key)
      const turns = overview ? cfTurnCounts.get(key) ?? 0 : 0
      let turnTotal = 0
      if (!overview) {
        const content = document.querySelector('[data-conversation-content]')
        if (content !== null) turnTotal = cfTranscript.groupTurns(cfTranscript.collectRows(content)).size
      }
      if (foldable !== cfCounts.foldable || collapsed !== cfCounts.collapsed
        || overview !== cfCounts.overview || turns !== cfCounts.turns
        || turnTotal !== cfCounts.turnTotal) {
        cfCounts = { foldable, collapsed, overview, turns, turnTotal }
        cfEmit()
      }
    }
    function cfDisarm(row) {
      if (!row.hasAttribute('data-dsh-fold-row')) return
      const target = row.querySelector('[data-dsh-fold-target]')
      if (target !== null) {
        target.removeAttribute('data-dsh-fold-target')
        target.style.removeProperty('--dsh-cf-fade-bg')
        target.querySelector(':scope > button.dsh-cf-toggle')?.remove()
        target.querySelector(':scope > .dsh-cf-fade')?.remove()
      }
      row.removeAttribute('data-dsh-fold-row')
      row.removeAttribute('data-dsh-fold-kind')
      row.removeAttribute('data-dsh-fold-state')
      row.removeAttribute('data-dsh-fold-short')
      row.removeAttribute('data-dsh-fold-chars')
    }
    function cfArm(row, allowMeasure, refreshColors) {
      /* 已武装且按钮健在：跳过量测（流式输出期间也零成本）。 */
      if (row.hasAttribute('data-dsh-fold-row') && !refreshColors) {
        const armed = row.querySelector('[data-dsh-fold-target]')
        if (armed !== null && armed.querySelector(':scope > button.dsh-cf-toggle') !== null) return
        /* 按钮被官方重渲染清掉：落到下方重新武装（自愈）。 */
      }
      const kindAttr = row.getAttribute('data-chat-flow-kind') ?? ''
      const kind = kindAttr === 'user' || kindAttr === 'steering' ? 'user' : 'assistant'
      /* 流式输出中先解除武装（省掉目标查找与样式查询），流结束自动补挂。 */
      if (row.querySelector('[data-streaming]') !== null) { cfDisarm(row); return }
      const target = cfFindTarget(row, kind)
      /* 无正文目标（如纯工具轮的空结论文本行）：解除武装。 */
      if (target === null) { cfDisarm(row); return }
      /* 官方折叠暂时隐藏（display:none）量不出高度：本轮跳过、不动现有状态。 */
      if (target.getClientRects().length === 0) return
      /* 节流：未到全量扫描窗口的新行留待下轮量测。 */
      if (!allowMeasure) return
      if (target.scrollHeight <= CF_THRESHOLD_PX) {
        /* 短结论 + 过程轮：仍武装——这颗药丸是整轮收起的唯一入口；
           标记 data-dsh-fold-short：药丸常显（没有渐隐提示可折叠，
           药丸本身就是线索）、不加渐隐（短内容没有裁切可言）。 */
        const turnNum = row.getAttribute('data-chat-turn') ?? ''
        if (kind !== 'assistant' || turnNum === ''
          || !cfProcessTurns.has(cfTurnId(cfSessionKey(row), turnNum))) {
          cfDisarm(row)
          return
        }
        row.setAttribute('data-dsh-fold-short', '')
      } else if (row.hasAttribute('data-dsh-fold-short')) {
        /* 结论流式长高了：摘掉短标记，回归常规长文折叠。 */
        row.removeAttribute('data-dsh-fold-short')
      }
      row.setAttribute('data-dsh-fold-row', '')
      row.setAttribute('data-dsh-fold-kind', kind)
      target.setAttribute('data-dsh-fold-target', '')
      if (refreshColors || target.style.getPropertyValue('--dsh-cf-fade-bg') === '') {
        target.style.setProperty('--dsh-cf-fade-bg', cfFadeColor(target, kind))
      }
      /* 字数在挂按钮之前统计（按钮文字不计入）。 */
      if (row.getAttribute('data-dsh-fold-chars') === null) {
        row.setAttribute('data-dsh-fold-chars',
          String((target.textContent ?? '').replace(/\s+/g, ' ').trim().length))
      }
      let fade = target.querySelector(':scope > .dsh-cf-fade')
      if (fade === null && target.scrollHeight > CF_PREVIEW_PX) {
        fade = document.createElement('div')
        fade.className = 'dsh-cf-fade'
        fade.setAttribute('aria-hidden', 'true')
        target.appendChild(fade)
      }
      let btn = target.querySelector(':scope > button.dsh-cf-toggle')
      if (btn === null) {
        btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'dsh-cf-toggle'
        btn.addEventListener('click', (event) => {
          event.stopPropagation()
          const kind = row.getAttribute('data-dsh-fold-kind') ?? ''
          const scrollEl = document.querySelector('[data-conversation-scroll]')
          const before = btn.getBoundingClientRect().top
          if (kind === 'assistant') {
            /* 结论行收起 = 整轮收起：过程行（工具卡 / 推理 / 过程条 /
               中间步骤）一起隐藏，视野里只剩「问题 + 结论预览」——
               官方过程折叠只压内容不消行，几十张卡连起来仍几屏。
               展开 = 整轮复原；无轮次号的兜底只动本行。 */
            const turn = row.getAttribute('data-chat-turn') ?? ''
            const content = row.closest('[data-conversation-content]')
            const id = content !== null && turn !== '' ? cfTurnId(cfSessionKey(row), turn) : ''
            if (id === '') {
              cfSetRow(row, !cfCollapsed.has(cfRowKey(row)))
            } else if (cfFoldTurns.has(id)) {
              cfFoldTurns.delete(id)
              cfRestoreSingleTurn(row)
            } else {
              cfFoldTurns.add(id)
              cfSyncSingleTurns()
            }
          } else {
            /* 用户输入行：只折自己的气泡。 */
            cfSetRow(row, !cfCollapsed.has(cfRowKey(row)))
          }
          /* 锚点保持（anti layout-shift）：收起后按钮与其后内容会整体
             上移（整轮收起时含过程行高度）——同步回滚 scrollTop 让点击
             的控件留在原视口位置，只有上方多露出历史，视觉零抖动。
             展开不补偿：接缝天然稳定、内容从点击处生长 = 阅读起点
             即点击点（GitHub diff 同款）。折叠无过渡动画（max-height
             瞬时），测量-变更-再测量-补偿四步同帧完成；scrollTop 顶端
             自然截断（近顶部时部分补偿）。 */
          if (scrollEl !== null) {
            const delta = btn.getBoundingClientRect().top - before
            if (delta < 0) scrollEl.scrollTop = Math.max(0, scrollEl.scrollTop + delta)
          }
          cfRefreshCounts()
        })
        target.appendChild(btn)
      }
      cfApply(row, cfCollapsed.has(cfRowKey(row)))
    }
    function cfScan(force) {
      cfScanQueued = false
      if (cfDisposed) return
      if (!cfFeatOn()) return
      const now = Date.now()
      const allowMeasure = force === true || now - cfLastFullScan >= 300
      if (!allowMeasure) {
        /* 快速轮：只自愈已武装行的按钮与轮次标记，不量测、不刷色。 */
        for (const row of document.querySelectorAll(CF_ROW_SELECTOR)) {
          if (cfOverview.size === 0 || !cfOverview.has(cfSessionKey(row))) cfArm(row, false, false)
        }
        if (cfOverview.size > 0) cfSyncTurns()
        if (cfFoldTurns.size > 0) cfSyncSingleTurns()
        cfRefreshCounts()
        return
      }
      cfLastFullScan = now
      const scheme = document.documentElement.dataset.ctbScheme ?? ''
      const refreshColors = scheme !== cfLastScheme
      cfLastScheme = scheme
      /* 过程轮登记（全量扫描重建）：过程行 ≥ CF_TURN_MIN_STEPS 的轮，
         短结论行也武装整轮收起入口。 */
      cfProcessTurns = new Set()
      for (const content of document.querySelectorAll('[data-conversation-content]')) {
        const key = content.getAttribute('data-conversation-session') ?? 'blank'
        for (const [turn, list] of cfTranscript.groupTurns(cfTranscript.collectRows(content))) {
          let process = 0
          for (const item of list) {
            if (item.kind === 'user' || item.kind === 'steering') continue
            if (item.kind === 'assistant-step' && item.part === 'response') continue
            process += 1
          }
          if (process >= CF_TURN_MIN_STEPS) cfProcessTurns.add(cfTurnId(key, turn))
        }
      }
      for (const row of document.querySelectorAll(CF_ROW_SELECTOR)) {
        if (cfOverview.size === 0 || !cfOverview.has(cfSessionKey(row))) cfArm(row, true, refreshColors)
      }
      if (cfOverview.size > 0) cfSyncTurns()
      if (cfFoldTurns.size > 0) cfSyncSingleTurns()
      cfRefreshCounts()
    }
    function cfSchedule() {
      if (cfScanQueued || cfDisposed) return
      cfScanQueued = true
      requestAnimationFrame(() => { cfScan(false) })
    }
    function cfSetAll(collapsed) {
      let changed = 0
      for (const row of document.querySelectorAll('[data-dsh-fold-row]')) {
        const is = row.getAttribute('data-dsh-fold-state') === 'collapsed'
        if (is !== collapsed) { cfSetRow(row, collapsed); changed += 1 }
      }
      cfRefreshCounts()
      return changed
    }

    /* ---- 轮次概览（全部折叠）：每轮压成「用户 + AI 结论」两条单行预览 ---- */
    function cfActiveKey() {
      return document.querySelector('[data-conversation-content]')
        ?.getAttribute('data-conversation-session') ?? 'blank'
    }
    function cfTurnId(key, turn) { return key + '#' + turn }
    function cfEnsureTurnClick(row) {
      if (cfTurnClicks.has(row)) return
      cfTurnClicks.add(row)
      row.addEventListener('click', (event) => {
        if (row.getAttribute('data-dsh-turn-fold') !== 'clamp') return
        if (event.button !== 0) return
        const selection = window.getSelection?.()
        if (selection !== undefined && selection !== null && String(selection).length > 0) return
        event.stopPropagation()
        event.preventDefault()
        const root = row.closest('[data-conversation-content]')
        const key = root?.getAttribute('data-conversation-session') ?? 'blank'
        const turn = row.getAttribute('data-chat-turn') ?? ''
        if (turn === '') return
        cfTurnOpen.add(cfTurnId(key, turn))
        cfSyncTurns()
        cfRefreshCounts()
      })
    }
    function cfEnsureTurnPin(row) {
      if (row.querySelector(':scope > button.dsh-cf-turnpin') !== null) return
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'dsh-cf-turnpin'
      btn.textContent = '收起该轮 ▴'
      btn.title = '收起为轮次预览'
      btn.addEventListener('click', (event) => {
        event.stopPropagation()
        event.preventDefault()
        const host = btn.closest('[data-chat-turn]')
        const root = host?.closest('[data-conversation-content]')
        const key = root?.getAttribute('data-conversation-session') ?? 'blank'
        const turn = host?.getAttribute('data-chat-turn') ?? ''
        if (turn === '') return
        cfTurnOpen.delete(cfTurnId(key, turn))
        cfSyncTurns()
        cfRefreshCounts()
      })
      row.appendChild(btn)
    }
    function cfStripTurnMarks(root) {
      for (const row of root.querySelectorAll('[data-dsh-turn-fold]')) {
        cfStripRowFoldDecor(row)
        row.removeAttribute('data-dsh-turn-fold')
        row.removeAttribute('data-dsh-cf-steps')
      }
    }
    /* 概览预览行的渐隐装饰：与逐条折叠的 dsh-cf-fade 同一套视觉。 */
    function cfFoldKind(row) {
      const kind = row.getAttribute('data-chat-flow-kind') ?? ''
      return kind === 'user' || kind === 'steering' ? 'user'
        : kind === 'assistant-step' ? 'assistant' : null
    }
    function cfStripRowFoldDecor(row) {
      row.querySelector(':scope > button.dsh-cf-turnpin')?.remove()
      const kind = cfFoldKind(row)
      if (kind === null) return
      const target = cfFindTarget(row, kind)
      if (target !== null) target.querySelector(':scope > .dsh-cf-fade')?.remove()
    }
    function cfEnsureRowFade(row, kind) {
      const target = cfFindTarget(row, kind)
      if (target === null) return
      /* 内容不足一屏预览（不会被裁切）时不加渐隐，避免雾住完整短消息。 */
      if (target.scrollHeight <= CF_TURN_MIN_PX) return
      if (target.style.getPropertyValue('--dsh-cf-fade-bg') === '') {
        target.style.setProperty('--dsh-cf-fade-bg', cfFadeColor(target, kind))
      }
      if (target.querySelector(':scope > .dsh-cf-fade') === null) {
        const fade = document.createElement('div')
        fade.className = 'dsh-cf-fade'
        fade.setAttribute('aria-hidden', 'true')
        target.appendChild(fade)
      }
    }
    function cfSyncTurns() {
      for (const content of document.querySelectorAll('[data-conversation-content]')) {
        const key = content.getAttribute('data-conversation-session') ?? 'blank'
        if (!cfOverview.has(key)) { cfStripTurnMarks(content); continue }
        const turns = cfTranscript.groupTurns(cfTranscript.collectRows(content))
        /* 会话在跑 / 等待交互（官方 RunningStatus 挂 [data-chat-running]）：
           最新一轮动态保持展开——问题和审批 UI 不会被折没；跑完自动收起。 */
        const running = content.querySelector('[data-chat-running]') !== null
        let maxTurn = null
        for (const turn of turns.keys()) {
          const num = Number(turn)
          if (Number.isFinite(num) && (maxTurn === null || num > maxTurn)) maxTurn = num
        }
        let folded = 0
        for (const [turn, list] of turns) {
          const num = Number(turn)
          const live = list.some(row => row.el.querySelector('[data-streaming]') !== null)
          const open = cfTurnOpen.has(cfTurnId(key, turn)) || live
            || (running && maxTurn !== null && num === maxTurn)
          if (open) {
            for (const row of list) { cfStripRowFoldDecor(row.el); row.el.setAttribute('data-dsh-turn-fold', 'open') }
            cfEnsureTurnPin(list[0].el)
            continue
          }
          folded += 1
          /* 每轮只留「用户输入行 + 最后一条结论文本行」两条预览；
             中间的步骤文本 / 工具 / 推理 / 操作行全部隐藏。 */
          let lastResponse = -1
          for (let i = list.length - 1; i >= 0; i -= 1) {
            const row = list[i]
            if (row.kind === 'assistant-step' && row.part === 'response') { lastResponse = i; break }
          }
          for (let i = 0; i < list.length; i += 1) {
            const row = list[i]
            const el = row.el
            cfStripRowFoldDecor(el)
            const preview = row.kind === 'user' || row.kind === 'steering' || i === lastResponse
            const foldKind = row.kind === 'user' || row.kind === 'steering' ? 'user'
              : row.kind === 'assistant-step' ? 'assistant' : null
            if (!preview || foldKind === null) {
              el.setAttribute('data-dsh-turn-fold', 'hide')
              continue
            }
            /* 短消息（内容不足一屏预览）完全不折叠：不标记、无 UI、不打扰。 */
            const target = cfFindTarget(el, foldKind)
            if (target === null || target.scrollHeight <= CF_TURN_MIN_PX) continue
            el.setAttribute('data-dsh-turn-fold', 'clamp')
            cfEnsureTurnClick(el)
            cfEnsureRowFade(el, foldKind)
          }
        }
        cfTurnCounts.set(key, folded)
      }
    }
    /* ---- 单条模式整轮折叠的标记同步（自愈：React 重渲染丢标记时补回）----
       折叠轮：user/steering 行保留；最后一条 response（结论）压成预览；
       其余全部行（工具卡 / 推理 / 过程条 / 中间回答）收进「一条」步骤
       摘要条（首个过程行化身，比结论预览矮，点它或点结论药丸均展开）。
       概览态的会话由 cfSyncTurns 接管，此处跳过。 */
    const cfStepsClicks = new WeakSet()
    function cfEnsureStepsClick(el) {
      if (cfStepsClicks.has(el)) return
      cfStepsClicks.add(el)
      el.addEventListener('click', (event) => {
        if (el.getAttribute('data-dsh-turn-fold') !== 'steps') return
        if (event.button !== 0) return
        const selection = window.getSelection?.()
        if (selection !== undefined && selection !== null && String(selection).length > 0) return
        event.stopPropagation()
        event.preventDefault()
        const host = el.closest('[data-chat-turn]')
        const root = host?.closest('[data-conversation-content]')
        const key = root?.getAttribute('data-conversation-session') ?? 'blank'
        const turn = host?.getAttribute('data-chat-turn') ?? ''
        if (turn === '') return
        cfFoldTurns.delete(cfTurnId(key, turn))
        cfRestoreSingleTurn(host)
        cfRefreshCounts()
      })
    }
    function cfSyncSingleTurns() {
      for (const content of document.querySelectorAll('[data-conversation-content]')) {
        const key = content.getAttribute('data-conversation-session') ?? 'blank'
        if (cfOverview.has(key)) continue
        const turns = cfTranscript.groupTurns(cfTranscript.collectRows(content))
        for (const [turn, list] of turns) {
          if (!cfFoldTurns.has(cfTurnId(key, turn))) continue
          let lastResponse = -1
          for (let i = list.length - 1; i >= 0; i -= 1) {
            const r = list[i]
            if (r.kind === 'assistant-step' && r.part === 'response') { lastResponse = i; break }
          }
          let stepsHead = null
          let steps = 0
          for (let i = 0; i < list.length; i += 1) {
            const r = list[i]
            if (r.kind === 'user' || r.kind === 'steering') continue
            if (i === lastResponse) {
              if (r.el.hasAttribute('data-dsh-fold-row')) cfSetRow(r.el, true)
              continue
            }
            steps += 1
            if (stepsHead === null) stepsHead = r.el
            r.el.setAttribute('data-dsh-turn-fold', 'hide')
          }
          if (stepsHead !== null) {
            stepsHead.setAttribute('data-dsh-turn-fold', 'steps')
            /* attr() 而非 var()：content 里 var 替换出裸数字 token 会让整条
               声明失效（computed content = none）。 */
            stepsHead.setAttribute('data-dsh-cf-steps', String(steps))
            cfEnsureStepsClick(stepsHead)
          }
        }
      }
    }
    /* 展开整轮：撤掉该轮全部 hide/steps 标记与步骤计数、response 复位为展开。 */
    function cfRestoreSingleTurn(row) {
      const content = row.closest('[data-conversation-content]')
      if (content === null) return
      const turn = row.getAttribute('data-chat-turn') ?? ''
      if (turn === '') return
      const list = cfTranscript.groupTurns(cfTranscript.collectRows(content)).get(turn) ?? []
      for (const item of list) {
        if (item.kind === 'user' || item.kind === 'steering') continue
        if (item.kind === 'assistant-step' && item.part === 'response') {
          if (item.el.hasAttribute('data-dsh-fold-row')) cfSetRow(item.el, false)
        }
        const mark = item.el.getAttribute('data-dsh-turn-fold')
        if (mark === 'hide' || mark === 'steps') {
          item.el.removeAttribute('data-dsh-turn-fold')
          item.el.removeAttribute('data-dsh-cf-steps')
        }
      }
    }
    function cfEnterOverview() {
      const content = document.querySelector('[data-conversation-content]')
      if (content === null) return 0
      const key = content.getAttribute('data-conversation-session') ?? 'blank'
      if (cfTranscript.groupTurns(cfTranscript.collectRows(content)).size === 0) return 0
      cfOverview.add(key)
      /* 全部折叠 = 真的全部：不预展开任何轮次（要点开就点预览行）。
         运行中 / 待交互的会话由扫描期动态保持最新一轮展开，跑完自动收起。 */
      for (const id of [...cfTurnOpen]) if (id.startsWith(key + '#')) cfTurnOpen.delete(id)
      /* 概览接管折叠语义：单条整轮折叠态让位（标记由 cfSyncTurns 重打）。 */
      for (const id of [...cfFoldTurns]) if (id.startsWith(key + '#')) cfFoldTurns.delete(id)
      /* 概览态下逐条 132px 折叠无意义：先复位为展开，避免残留；
         短结论过程轮的常显药丸在概览里是杂音——一并解除
         （退出概览后下一轮全量扫描自动重新武装）。 */
      for (const row of document.querySelectorAll('[data-dsh-fold-short]')) cfDisarm(row)
      for (const row of document.querySelectorAll('[data-dsh-fold-row]')) cfApply(row, false)
      cfCollapsed.clear()
      /* 概览有自己的标记体系：先剥净单条模式的 steps/hide 残留再重打。 */
      cfStripTurnMarks(content)
      cfSyncTurns()
      cfRefreshCounts()
      return cfTurnCounts.get(key) ?? 0
    }
    function cfExitOverview() {
      const key = cfActiveKey()
      const was = cfTurnCounts.get(key) ?? 0
      cfOverview.delete(key)
      cfTurnCounts.delete(key)
      for (const id of [...cfTurnOpen]) if (id.startsWith(key + '#')) cfTurnOpen.delete(id)
      /* 「全部展开」语义：单条整轮折叠态一并复位，不复活。 */
      for (const id of [...cfFoldTurns]) if (id.startsWith(key + '#')) cfFoldTurns.delete(id)
      const content = document.querySelector('[data-conversation-content]')
      if (content !== null) cfStripTurnMarks(content)
      /* 「全部展开」语义：逐条折叠态一并复位。 */
      for (const row of document.querySelectorAll('[data-dsh-fold-row]')) cfApply(row, false)
      cfCollapsed.clear()
      cfRefreshCounts()
      return was
    }
    function cfToggleAll() {
      if (cfOverview.has(cfActiveKey())) return cfExitOverview()
      const collapsed = cfEnterOverview()
      if (collapsed === 0) return cfSetAll(true)
      return collapsed
    }

    /* ---- 样式 ---- */
    const CF_CSS = [
      '/* 会话头按钮（视觉对齐 chat-width 的 trigger）。 */',
      '.dsh-chat-fold-trigger {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 4px;',
      '  min-height: 28px;',
      '  padding: 3px 2px;',
      '  border: 0;',
      '  border-radius: var(--dsw-radius-sm);',
      '  background: transparent;',
      '  color: var(--dsw-alias-label-tertiary);',
      '  font-size: 12px;',
      '  line-height: 18px;',
      '  cursor: pointer;',
      '}',
      '.dsh-chat-fold-trigger:focus-visible {',
      '  color: var(--dsw-alias-label-secondary);',
      '}',
      '@media (hover: hover) {',
      '  .dsh-chat-fold-trigger:not([aria-disabled="true"]):hover {',
      '    color: var(--dsw-alias-label-secondary);',
      '  }',
      '}',
      '.dsh-chat-fold-trigger[aria-disabled="true"] {',
      '  opacity: 0.45;',
      '  cursor: default;',
      '}',
      '.dsh-chat-fold-icon {',
      '  display: inline-flex;',
      '  flex: none;',
      '  align-items: center;',
      '  justify-content: center;',
      '  width: 14px;',
      '  height: 14px;',
      '}',
      '.dsh-chat-fold-label {',
      '  white-space: nowrap;',
      '}',
      '@container (max-width: 460px) {',
      '  .dsh-chat-fold-trigger {',
      '    box-sizing: border-box;',
      '    width: 28px;',
      '    height: 28px;',
      '    padding: 0;',
      '    justify-content: center;',
      '    color: var(--dsw-alias-label-secondary);',
      '  }',
      '  .dsh-chat-fold-trigger .dsh-chat-fold-label { display: none; }',
      '  .dsh-chat-fold-trigger .dsh-chat-fold-icon,',
      '  .dsh-chat-fold-trigger .dsh-chat-fold-icon > svg { width: 15px; height: 15px; }',
      '}',
      '/* 折叠目标与预览框。 */',
      '[data-dsh-fold-target] { position: relative; }',
      '[data-dsh-fold-state="collapsed"] [data-dsh-fold-target] {',
      '  max-height: ' + String(CF_PREVIEW_PX) + 'px;',
      '  overflow: hidden;',
      '}',
      '.dsh-cf-fade {',
      '  position: absolute;',
      '  left: 0;',
      '  right: 0;',
      '  bottom: 0;',
      '  height: 56px;',
      '  pointer-events: none;',
      '  background: linear-gradient(to bottom, transparent, var(--dsh-cf-fade-bg, transparent));',
      '  border-bottom-left-radius: inherit;',
      '  border-bottom-right-radius: inherit;',
      '}',
      '[data-dsh-fold-state="expanded"] .dsh-cf-fade { display: none; }',
      '.dsh-cf-toggle {',
      '  position: absolute;',
      '  bottom: 6px;',
      '  left: 50%;',
      '  transform: translateX(-50%);',
      '  z-index: 2;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  gap: 4px;',
      '  height: 24px;',
      '  padding: 0 12px;',
      '  border: 0.5px solid var(--dsw-alias-border-l2);',
      '  border-radius: 999px;',
      '  background: var(--dsw-alias-bg-module-platform);',
      '  color: var(--dsw-alias-label-secondary);',
      '  font: inherit;',
      '  font-size: 12px;',
      '  line-height: 18px;',
      '  white-space: nowrap;',
      '  cursor: pointer;',
      '  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);',
      '  opacity: 0;',
      '  pointer-events: none;',
      '  transition: opacity 120ms ease;',
      '}',
      '[data-dsh-fold-kind="user"] .dsh-cf-toggle {',
      '  left: auto;',
      '  right: 10px;',
      '  transform: none;',
      '}',
      '@media (hover: hover) {',
      '  .dsh-cf-toggle:hover {',
      '    color: var(--dsw-alias-label-primary);',
      '    background: var(--dsw-alias-interactive-bg-hover);',
      '  }',
      '}',
      '.dsh-cf-toggle:focus-visible {',
      '  outline: 2px solid var(--dsw-alias-state-business-primary);',
      '  outline-offset: 1px;',
      '}',
      '/* 展开态：收起按钮平时隐身，悬停该行时浮现。 */',
      '[data-dsh-fold-state="expanded"] .dsh-cf-toggle {',
      '  bottom: 0;',
      '  left: auto;',
      '  right: 0;',
      '  transform: none;',
      '  height: 20px;',
      '  padding: 0 10px;',
      '  opacity: 0;',
      '  pointer-events: none;',
      '  transition: opacity 120ms ease;',
      '  box-shadow: none;',
      '}',
      '[data-dsh-fold-row]:hover .dsh-cf-toggle,',
      '.dsh-cf-toggle:focus-visible {',
      '  opacity: 1;',
      '  pointer-events: auto;',
      '}',
      '/* 轮次概览（全部折叠）：每轮「用户 + AI 结论」两条单行预览。 */',
      '[data-dsh-turn-fold="hide"] { display: none !important; }',
      '/* 单条模式步骤摘要条：整轮过程（工具/推理/中间回答）收成一条，',
      '   比结论预览（132px）矮；点击展开整轮（与结论药丸等效）。 */',
      '[data-dsh-turn-fold="steps"] {',
      '  position: relative;',
      '  height: 30px !important;',
      '  max-height: 30px !important;',
      '  overflow: hidden;',
      '  cursor: pointer;',
      '  margin-top: 4px !important;',
      '  margin-bottom: 4px !important;',
      '  border-radius: var(--dsw-radius-sm, 8px);',
      '}',
      '[data-dsh-turn-fold="steps"] > * { display: none !important; }',
      '[data-dsh-turn-fold="steps"]::after {',
      "  content: '▸ ' attr(data-dsh-cf-steps) ' 个过程步骤';",
      '  position: absolute;',
      '  inset: 0;',
      '  display: flex;',
      '  align-items: center;',
      '  padding: 0 12px;',
      '  font-size: 12px;',
      '  color: var(--dsw-alias-label-tertiary);',
      '  background: transparent;',
      '  border-radius: inherit;',
      '}',
      '@media (hover: hover) {',
      '  [data-dsh-turn-fold="steps"]:hover::after {',
      '    color: var(--dsw-alias-label-primary);',
      '    background: var(--dsw-alias-interactive-bg-hover);',
      '  }',
      '}',
      '[data-dsh-turn-fold="clamp"] {',
      '  position: relative;',
      '  overflow: hidden;',
      '  cursor: pointer;',
      '  max-height: 132px;',
      '  border-radius: var(--dsw-radius-md, 10px);',
      '  margin-top: 10px !important;',
      '  margin-bottom: 10px !important;',
      '}',
      '[data-dsh-turn-fold="clamp"] [data-message-attachments] { display: none; }',
      '[data-dsh-turn-fold="clamp"] .dsh-cf-toggle { display: none; }',
      '/* 概览预览行 = 「收起为预览」同款：132px 预览 + 底部渐隐 + 居中药丸。 */',
      '[data-dsh-turn-fold="clamp"]::after {',
      "  content: '展开全部 ▾';",
      '  position: absolute;',
      '  bottom: 6px;',
      '  left: 50%;',
      '  transform: translateX(-50%);',
      '  z-index: 2;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  height: 24px;',
      '  padding: 0 12px;',
      '  border: 0.5px solid var(--dsw-alias-border-l2);',
      '  border-radius: 999px;',
      '  background: var(--dsw-alias-bg-module-platform);',
      '  color: var(--dsw-alias-label-secondary);',
      '  font: inherit;',
      '  font-size: 12px;',
      '  line-height: 18px;',
      '  white-space: nowrap;',
      '  pointer-events: none;',
      '  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.08);',
      '}',
      '/* 用户 / 追问行的药丸右对齐（气泡在右，同逐条折叠）。 */',
      '[data-dsh-turn-fold="clamp"][data-chat-flow-kind="user"]::after,',
      '[data-dsh-turn-fold="clamp"][data-chat-flow-kind="steering"]::after {',
      '  left: auto;',
      '  right: 10px;',
      '  transform: none;',
      '}',
      '/* 概览间距收紧：卡与相邻行统一 10px，替代官方为完整消息设计的大间距；',
      '   只作用于带概览标记的行，退出概览即还原。 */',
      '[data-dsh-turn-fold="clamp"] + [data-chat-turn],',
      '[data-dsh-turn-fold="hide"] + [data-chat-turn] {',
      '  margin-top: 10px !important;',
      '}',
      '@media (hover: hover) {',
      '  [data-dsh-turn-fold="clamp"]:hover { background: var(--dsw-alias-interactive-bg-hover); }',
      '}',
      '[data-dsh-turn-fold="open"] { position: relative; }',
      '.dsh-cf-turnpin {',
      '  position: absolute;',
      '  right: 0;',
      '  bottom: 0;',
      '  z-index: 2;',
      '  display: inline-flex;',
      '  align-items: center;',
      '  height: 20px;',
      '  padding: 0 10px;',
      '  border: 0.5px solid var(--dsw-alias-border-l2);',
      '  border-radius: 999px;',
      '  background: var(--dsw-alias-bg-module-platform);',
      '  color: var(--dsw-alias-label-secondary);',
      '  font: inherit;',
      '  font-size: 12px;',
      '  line-height: 18px;',
      '  white-space: nowrap;',
      '  cursor: pointer;',
      '  opacity: 0;',
      '  pointer-events: none;',
      '  transition: opacity 120ms ease;',
      '}',
      '[data-dsh-turn-fold="open"]:hover .dsh-cf-turnpin,',
      '.dsh-cf-turnpin:focus-visible {',
      '  opacity: 1;',
      '  pointer-events: auto;',
      '}',
      '.dsh-cf-turnpin:focus-visible {',
      '  outline: 2px solid var(--dsw-alias-state-business-primary);',
      '  outline-offset: 1px;',
      '}',
    ].join('\n')

    /* ---- 组件：会话头「折叠 / 展开」一键按钮 ---- */
    function CfCollapseIcon() {
      return h('svg', {
        viewBox: '0 0 16 16', width: '14', height: '14', fill: 'none', 'aria-hidden': 'true',
      },
        h('path', { d: 'M2 4h12', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
        h('path', { d: 'M8 13V7', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
        h('path', { d: 'M5 9.5 8 6.5l3 3', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' }))
    }
    function CfExpandIcon() {
      return h('svg', {
        viewBox: '0 0 16 16', width: '14', height: '14', fill: 'none', 'aria-hidden': 'true',
      },
        h('path', { d: 'M2 4h12', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
        h('path', { d: 'M8 6.5v6', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
        h('path', { d: 'M5 10 8 13l3-3', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' }))
    }
    function cfUseCounts() {
      const [counts, setCounts] = useState(cfCounts)
      useEffect(() => cfSubscribe(() => { setCounts({ ...cfCounts }) }), [])
      return counts
    }
    /* 功能开关（settings 模块注入）：chat-fold 关闭 = 扫描跳过 + 现有折叠
       即时解除（折叠状态本就不持久化，重开重新武装），会话头按钮随开关显隐。 */
    let cfSettings = null
    /* 共享转录采集引擎（client.js 注入）：行采集与轮次分组单一事实源。 */
    let cfTranscript = null
    const cfFeatOn = () => cfSettings === null || cfSettings.isEnabled('chat-fold')
    function cfUseFeatOn() {
      const [on, setOn] = useState(cfFeatOn())
      useEffect(() => {
        if (cfSettings === null) return undefined
        return cfSettings.subscribe(() => setOn(cfFeatOn()))
      }, [])
      return on
    }
    function ChatFoldAction(props) {
      const featOn = cfUseFeatOn()
      if (!featOn) return null
      const t = cfTranslator(props)
      const counts = cfUseCounts()
      /* 概览态 → 「展开」退出；平时 → 「折叠」进轮次概览（有轮次即可用）。 */
      const hasContent = counts.overview || counts.turnTotal > 0 || counts.foldable > 0
      const next = counts.overview ? 'expand' : 'collapse'
      const label = next === 'expand' ? t('action.expand') : t('action.collapse')
      const tooltip = !hasContent ? t('action.tooltip.none')
        : next === 'expand' ? t('action.tooltip.expand', { count: counts.turns })
          : t('action.tooltip.collapse', { count: counts.turnTotal })
      return h('button', {
        type: 'button',
        className: 'dsh-chat-fold-trigger',
        'data-fold-next': next,
        'aria-disabled': hasContent ? undefined : 'true',
        'aria-label': tooltip,
        title: tooltip,
        onClick: () => { if (hasContent) cfToggleAll() },
      },
        h('span', { className: 'dsh-chat-fold-icon' }, next === 'expand' ? CfExpandIcon() : CfCollapseIcon()),
        h('span', { className: 'dsh-chat-fold-label' }, label))
    }

    return {
      init(ctx, settings, transcript) {
        /* 词典：沿用 chat-width 的 locale 注册方式。 */
        cfSettings = settings ?? null
        cfTranscript = transcript ?? null
        const locale = typeof ctx.locale === 'object' && ctx.locale !== null
          ? ctx.locale
          : ctx.get('locale')
        if (locale !== undefined) {
          ctx.effect(() => locale.register(CF_NS, { en: cfEn, zh: cfZh }), 'chat-fold: dictionaries')
        }
        ctx.effect(() => {
          cfDisposed = false
          cfStyleElement = document.createElement('style')
          cfStyleElement.setAttribute('data-plugin', 'dsh-geek-workbench-ui:chat-fold')
          cfStyleElement.textContent = CF_CSS
          document.head.appendChild(cfStyleElement)
          cfObserver = new MutationObserver(cfSchedule)
          cfObserver.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: [
              'data-chat-flow-kind', 'data-chat-group-part', 'data-streaming',
              'data-chat-anchor-key', 'data-turn-process-hidden', 'hidden',
              'data-ctb-scheme', 'class',
            ],
          })
          /* 图片晚到改变高度：捕获阶段监听 load 重扫。 */
          document.addEventListener('load', cfSchedule, true)
          /* 集成面：client.js 的 ☰ 菜单 / 命令面板经此调用。 */
          window.__dshChatFold = {
            collapseAll: () => {
              const n = cfEnterOverview()
              return n > 0 ? n : cfSetAll(true)
            },
            expandAll: () => cfExitOverview(),
            toggleAll: cfToggleAll,
            counts: () => ({ ...cfCounts }),
            subscribe: cfSubscribe,
            /* 大纲点击条目时先把该轮从概览中展开，再滚动定位。 */
            revealTurn: (el) => {
              const host = el?.closest?.('[data-chat-turn]') ?? null
              const root = el?.closest?.('[data-conversation-content]') ?? null
              if (host === null || root === null) return
              const key = root.getAttribute('data-conversation-session') ?? 'blank'
              if (!cfOverview.has(key)) return
              const turn = host.getAttribute('data-chat-turn') ?? ''
              if (turn === '') return
              cfTurnOpen.add(cfTurnId(key, turn))
              cfSyncTurns()
              cfRefreshCounts()
            },
          }
          cfSchedule()
          /* 首屏内容异步就位：稍后补一轮强制全量扫描。 */
          const timer = window.setTimeout(() => { cfScan(true) }, 900)
          /* 功能开关：关闭时解除全部折叠并停扫，开启时重扫武装。 */
          const stopFeatSync = cfSettings !== null
            ? cfSettings.subscribe(() => {
                if (cfFeatOn()) cfSchedule()
                else {
                  for (const row of document.querySelectorAll('[data-dsh-fold-row]')) cfDisarm(row)
                  for (const content of document.querySelectorAll('[data-conversation-content]')) cfStripTurnMarks(content)
                  cfOverview.clear()
                  cfTurnOpen.clear()
                  cfFoldTurns.clear()
                  cfTurnCounts.clear()
                  cfCollapsed.clear()
                  cfRefreshCounts()
                }
              })
            : null
          return () => {
            if (stopFeatSync !== null) stopFeatSync()
            cfDisposed = true
            window.clearTimeout(timer)
            cfObserver?.disconnect()
            cfObserver = null
            document.removeEventListener('load', cfSchedule, true)
            for (const row of document.querySelectorAll('[data-dsh-fold-row]')) cfDisarm(row)
            for (const content of document.querySelectorAll('[data-conversation-content]')) cfStripTurnMarks(content)
            cfOverview.clear()
            cfTurnOpen.clear()
            cfFoldTurns.clear()
            cfTurnCounts.clear()
            cfCollapsed.clear()
            cfRefreshCounts()
            cfStyleElement?.remove()
            cfStyleElement = null
            delete window.__dshChatFold
          }
        }, 'chat-fold: transcript folding')
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'chat-fold',
          order: 16,
          locale: CF_NS,
        }, ChatFoldAction))
      },
    }
  },
})
