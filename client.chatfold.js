;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.chatfold.js',
  factory(require) {
    /* ================== 问答折叠（chat-fold）==================
       长消息折叠为预览框，长会话一眼扫到底：
       - 用户输入 / 追问（data-chat-flow-kind=user|steering）：预览开头部分
         （折叠 [data-message-bubble] 气泡本体，附件行不受影响）；
       - AI 回复（data-chat-flow-kind=assistant-step 且 group-part=response，
         即最终结论文本行——工具调用与推理过程由官方 turn-process 折叠负责）：
         预览结论的开头部分；
       - 高度超过阈值（CF_THRESHOLD_PX）才提供折叠，折叠后保留 CF_PREVIEW_PX
         预览高度 + 底部渐隐，悬浮「收起 / 展开全部」药丸按钮；
       - 会话头按钮（conversation.session.header.actions 槽位，紧邻聊天宽度）：
         一键全部折叠 / 全部展开；☰ 菜单与 Ctrl+Shift+P 由 client.js 注册入口；
       - 折叠状态只存内存 Map（键 = 会话 id + data-chat-anchor-key），
         不落任何持久化：重启应用 / 重载页面后恢复全部展开。
       实现为 DOM 渐进增强：官方 React 只认自己的子节点，外来按钮挂在折叠
       目标内部末尾，被重渲染清掉时由扫描自愈补回。 */
    const React = require('react')
    const { useEffect, useState } = React
    const h = React.createElement

    const CF_NS = 'chat-fold'
    /* 内容高度超过该值才可折叠；折叠后预览高度。 */
    const CF_THRESHOLD_PX = 300
    const CF_PREVIEW_PX = 132
    /* 只认 data 属性（官方构建的 class 名带哈希，不可依赖）。 */
    const CF_ROW_SELECTOR = [
      '[data-chat-flow-kind="user"]',
      '[data-chat-flow-kind="steering"]',
      '[data-chat-flow-kind="assistant-step"][data-chat-group-part="response"]',
    ].join(', ')

    const cfEn = {
      'action.collapse': 'Fold',
      'action.expand': 'Unfold',
      'action.tooltip.collapse': 'Fold all long messages ({count} left)',
      'action.tooltip.expand': 'Unfold all long messages ({count} total)',
      'action.tooltip.none': 'No foldable long messages yet',
    }
    const cfZh = {
      'action.collapse': '折叠',
      'action.expand': '展开',
      'action.tooltip.collapse': '全部折叠长消息（剩 {count} 条）',
      'action.tooltip.expand': '全部展开长消息（共 {count} 条）',
      'action.tooltip.none': '当前没有可折叠的长消息',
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
    let cfCounts = { foldable: 0, collapsed: 0 }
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
      return kind === 'user'
        ? row.querySelector('[data-message-bubble]')
        : row.querySelector('[data-slot="conversation.chat.node"]')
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
      if (foldable !== cfCounts.foldable || collapsed !== cfCounts.collapsed) {
        cfCounts = { foldable, collapsed }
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
      const target = cfFindTarget(row, kind)
      /* 流式输出中 / 无正文目标：解除武装，等流结束再折。 */
      if (target === null || row.querySelector('[data-streaming]') !== null) { cfDisarm(row); return }
      /* 官方折叠暂时隐藏（display:none）量不出高度：本轮跳过、不动现有状态。 */
      if (target.getClientRects().length === 0) return
      /* 节流：未到全量扫描窗口的新行留待下轮量测。 */
      if (!allowMeasure) return
      if (target.scrollHeight <= CF_THRESHOLD_PX) { cfDisarm(row); return }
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
      if (fade === null) {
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
          cfSetRow(row, !cfCollapsed.has(cfRowKey(row)))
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
        /* 快速轮：只自愈已武装行的按钮，不量测、不刷色。 */
        for (const row of document.querySelectorAll(CF_ROW_SELECTOR)) cfArm(row, false, false)
        cfRefreshCounts()
        return
      }
      cfLastFullScan = now
      const scheme = document.documentElement.dataset.ctbScheme ?? ''
      const refreshColors = scheme !== cfLastScheme
      cfLastScheme = scheme
      for (const row of document.querySelectorAll(CF_ROW_SELECTOR)) {
        cfArm(row, true, refreshColors)
      }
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
    function cfToggleAll() {
      if (cfCounts.foldable > 0 && cfCounts.collapsed < cfCounts.foldable) return cfSetAll(true)
      return cfSetAll(false)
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
      useEffect(() => cfSubscribe(() => { setCounts({ foldable: cfCounts.foldable, collapsed: cfCounts.collapsed }) }), [])
      return counts
    }
    /* 功能开关（settings 模块注入）：chat-fold 关闭 = 扫描跳过 + 现有折叠
       即时解除（折叠状态本就不持久化，重开重新武装），会话头按钮随开关显隐。 */
    let cfSettings = null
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
      const hasFoldable = counts.foldable > 0
      const allCollapsed = hasFoldable && counts.collapsed >= counts.foldable
      const next = !hasFoldable ? 'none' : allCollapsed ? 'expand' : 'collapse'
      const label = next === 'expand' ? t('action.expand') : t('action.collapse')
      const tooltip = !hasFoldable ? t('action.tooltip.none')
        : next === 'expand' ? t('action.tooltip.expand', { count: counts.foldable })
          : t('action.tooltip.collapse', { count: counts.foldable - counts.collapsed })
      return h('button', {
        type: 'button',
        className: 'dsh-chat-fold-trigger',
        'data-fold-next': next,
        'aria-disabled': hasFoldable ? undefined : 'true',
        'aria-label': tooltip,
        title: tooltip,
        onClick: () => { if (hasFoldable) cfToggleAll() },
      },
        h('span', { className: 'dsh-chat-fold-icon' }, next === 'expand' ? CfExpandIcon() : CfCollapseIcon()),
        h('span', { className: 'dsh-chat-fold-label' }, label))
    }

    return {
      init(ctx, settings) {
        /* 词典：沿用 chat-width 的 locale 注册方式。 */
        cfSettings = settings ?? null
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
            collapseAll: () => cfSetAll(true),
            expandAll: () => cfSetAll(false),
            toggleAll: cfToggleAll,
            counts: () => ({ foldable: cfCounts.foldable, collapsed: cfCounts.collapsed }),
            subscribe: cfSubscribe,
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
