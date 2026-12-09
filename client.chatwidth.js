;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.chatwidth.js',
  factory(require) {
    /* 聊天宽度模块（吸收自 @local/dsh-chat-width）：模式表 + API + 官方槽位组件。
       手机端（触屏 + ≤768px，与移动端沉浸同一判定）整模块隐身：会话头按钮与
       设置行不渲染、宽度覆盖不输出（窄屏下各档位无意义），跨过断点即时
       切换回桌面形态；存储的档位偏好原样保留。 */
    const React = require('react')
    const { useEffect, useRef, useState } = React
    const h = React.createElement

    /* ================== 聊天宽度（吸收自 @local/dsh-chat-width） ==================
       对话正文在 [data-conversation-content] 上发布 --dsh-chat-content-width，
       整条宽度轴（transcript 列、输入卡、hero 卡、dock 卡、回底钮）都从它取值；
       原生公式 clamp(680px, 64%列宽, 920px)，拖拽偏好再夹到列宽-176px。
       非默认档用 !important 覆盖该变量并隐藏原生拖柄；默认档完全还原原生行为。
       偏好存 localStorage 'dsh.chatWidth.mode'（与原生拖拽同一存储体系）。
       window.__dshChatWidth 集成面保持不变（本插件就是活实例）。 */
    const CW_NS = 'chat-width'
    const CW_STORAGE_KEY = 'dsh.chatWidth.mode'
    const CW_MODES = [
      { id: 'default', value: null },
      { id: '1080', value: '1080px' },
      { id: '1200', value: '1200px' },
      { id: '1440', value: '1440px' },
      { id: 'full', value: '100%' },
    ]
    const cwEn = {
      'action.name': 'Chat width',
      'action.tooltip': 'Chat width: {current}. Click to switch to {next}.',
      'mode.default': 'Default',
      'mode.full': 'Full',
      'settings.title': 'Chat width',
      'settings.description':
        'Widen the conversation column. Default is the native behavior '
        + '(920px cap, drag the transcript edges); the other modes pin the '
        + 'width, pixel modes by number and Full across the available area.',
    }
    const cwZh = {
      'action.name': '聊天宽度',
      'action.tooltip': '聊天宽度：{current}，点击切换为 {next}',
      'mode.default': '默认',
      'mode.full': '全宽',
      'settings.title': '聊天宽度',
      'settings.description':
        '加宽对话内容区。默认档为原生行为（上限 920px，可拖动两侧边缘调宽）；'
        + '其余档位固定宽度，数值为像素，全宽铺满可用区域。',
    }
    function cwFallbackTranslate(key, params) {
      let text = cwEn[key] ?? cwZh[key] ?? key
      if (params !== undefined && params !== null) {
        for (const [name, value] of Object.entries(params)) {
          text = text.split('{' + name + '}').join(String(value))
        }
      }
      return text
    }
    function cwTranslator(props) {
      return typeof props.t === 'function' ? props.t : cwFallbackTranslate
    }
    function cwModeLabel(mode, t) {
      if (mode.id === 'default') return t('mode.default')
      if (mode.id === 'full') return t('mode.full')
      return mode.id
    }
    /* ---- 手机端判定（与 client.gestures / client.mobile 同一断点）----
       coarse + ≤768px = 手机形态：UI 不渲染、宽度覆盖不输出。 */
    const cwMobileMq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse) and (max-width: 768px)')
      : null
    function cwIsMobile() {
      return cwMobileMq !== null && cwMobileMq.matches === true
    }
    function cwUseMobile() {
      const [mobile, setMobile] = useState(cwIsMobile())
      useEffect(() => {
        if (cwMobileMq === null) return undefined
        const onChange = () => setMobile(cwIsMobile())
        cwMobileMq.addEventListener('change', onChange)
        return () => cwMobileMq.removeEventListener('change', onChange)
      }, [])
      return mobile
    }

    /* ---- 模式仓库（localStorage 持久化 + 订阅广播） ---- */
    const cwListeners = new Set()
    function cwReadStored() {
      try {
        const raw = localStorage.getItem(CW_STORAGE_KEY)
        return CW_MODES.some(mode => mode.id === raw) ? raw : 'default'
      } catch (_error) {
        return 'default'
      }
    }
    let cwCurrent = cwReadStored()
    function cwActiveMode() {
      return CW_MODES.find(mode => mode.id === cwCurrent) ?? CW_MODES[0]
    }
    function cwSetMode(id) {
      if (id === cwCurrent || !CW_MODES.some(mode => mode.id === id)) return
      cwCurrent = id
      try { localStorage.setItem(CW_STORAGE_KEY, id) } catch (_error) { /* 内存态兜底 */ }
      cwApplyStyles()
      for (const listener of cwListeners) {
        try { listener() } catch (_error) { /* 单个订阅者出错不阻塞其余 */ }
      }
    }
    function cwSubscribe(listener) {
      cwListeners.add(listener)
      return () => { cwListeners.delete(listener) }
    }
    function cwReload() {
      cwCurrent = cwReadStored()
      cwApplyStyles()
      for (const listener of cwListeners) {
        try { listener() } catch (_error) { /* 单个订阅者出错不阻塞其余 */ }
      }
    }
    /* 标题栏工具条/菜单的集成面：读 + 切 + 订阅。 */
    window.__dshChatWidth = { setMode: cwSetMode, subscribe: cwSubscribe, reload: cwReload, activeMode: cwActiveMode, modes: CW_MODES }
    function cwNext(mode) {
      return CW_MODES[(CW_MODES.findIndex(entry => entry.id === mode.id) + 1) % CW_MODES.length]
    }
    function cwPrev(mode) {
      return CW_MODES[(CW_MODES.findIndex(entry => entry.id === mode.id) - 1 + CW_MODES.length) % CW_MODES.length]
    }
    /* ---- 样式：控件外观 + 生效档的宽度覆盖 ---- */
    const CW_UI_CSS = [
      '/* Header action (pattern: ui-jobs JobListAction .trigger). */',
      '.dsh-chat-width-trigger {',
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
      '  font-variant-numeric: tabular-nums;',
      '  cursor: pointer;',
      '}',
      '.dsh-chat-width-trigger:focus-visible {',
      '  color: var(--dsw-alias-label-secondary);',
      '}',
      '@media (hover: hover) {',
      '  .dsh-chat-width-trigger:hover {',
      '    color: var(--dsw-alias-label-secondary);',
      '  }',
      '}',
      '.dsh-chat-width-icon {',
      '  display: inline-flex;',
      '  flex: none;',
      '  align-items: center;',
      '  justify-content: center;',
      '  width: 14px;',
      '  height: 14px;',
      '}',
      '.dsh-chat-width-label {',
      '  white-space: nowrap;',
      '}',
      '@container (max-width: 460px) {',
      '  .dsh-chat-width-trigger {',
      '    box-sizing: border-box;',
      '    width: 28px;',
      '    height: 28px;',
      '    padding: 0;',
      '    justify-content: center;',
      '    color: var(--dsw-alias-label-secondary);',
      '  }',
      '  .dsh-chat-width-trigger .dsh-chat-width-label {',
      '    display: none;',
      '  }',
      '  .dsh-chat-width-trigger .dsh-chat-width-icon,',
      '  .dsh-chat-width-trigger .dsh-chat-width-icon > svg {',
      '    width: 15px;',
      '    height: 15px;',
      '  }',
      '  .dsh-chat-width-trigger:active {',
      '    background: var(--dsw-alias-interactive-bg-active);',
      '  }',
      '  @media (hover: hover) {',
      '    .dsh-chat-width-trigger:hover {',
      '      color: var(--dsw-alias-label-secondary);',
      '      background: var(--dsw-alias-interactive-bg-hover);',
      '    }',
      '  }',
      '}',
      '/* Settings row (pattern: ui-chat PreferenceRow). */',
      '.dsh-chat-width-row {',
      '  display: flex;',
      '  align-items: center;',
      '  gap: 8px;',
      '  padding: 16px 0;',
      '  border-bottom: 0.5px solid var(--dsw-alias-border-l2);',
      '}',
      '.dsh-chat-width-row-text {',
      '  flex: 1;',
      '  min-width: 0;',
      '  display: flex;',
      '  flex-direction: column;',
      '  gap: 4px;',
      '  padding-right: 48px;',
      '}',
      '@media (max-width: 767px) {',
      "  html:not([data-windows-titlebar]):not([data-platform='darwin']) .dsh-chat-width-row-text {",
      '    padding-right: 16px;',
      '  }',
      '}',
      '.dsh-chat-width-title {',
      '  font-size: 14px;',
      '  font-weight: 400;',
      '  line-height: 22px;',
      '  color: var(--dsw-alias-label-primary);',
      '}',
      '.dsh-chat-width-desc {',
      '  font-size: 12px;',
      '  font-weight: 400;',
      '  line-height: 18px;',
      '  color: var(--dsw-alias-label-tertiary);',
      '}',
      '.dsh-chat-width-options {',
      '  display: flex;',
      '  flex: none;',
      '  flex-wrap: wrap;',
      '  align-items: center;',
      '  gap: 6px;',
      '}',
      '.dsh-chat-width-option {',
      '  display: inline-flex;',
      '  align-items: center;',
      '  justify-content: center;',
      '  height: 36px;',
      '  padding: 0 12px;',
      '  border: none;',
      '  border-radius: var(--dsw-radius-md);',
      '  background: var(--dsw-alias-bg-module-platform);',
      '  font: inherit;',
      '  font-size: 14px;',
      '  line-height: 22px;',
      '  color: var(--dsw-alias-label-secondary);',
      '  white-space: nowrap;',
      '  cursor: pointer;',
      '}',
      '.dsh-chat-width-option:focus-visible {',
      '  color: var(--dsw-alias-label-primary);',
      '}',
      '@media (hover: hover) {',
      '  .dsh-chat-width-option:hover {',
      '    background: var(--dsw-alias-interactive-bg-hover);',
      '  }',
      '}',
      '.dsh-chat-width-option[data-active] {',
      '  background: var(--dsw-alias-fill-l2);',
      '  color: var(--dsw-alias-label-primary);',
      '}',
    ].join('\n')
    let cwStyleElement = null
    /* 功能开关（settings 模块注入）：chatwidth 关闭 = 不输出宽度覆盖
       （原生行为），存储的档位偏好原样保留，重新开启即恢复。 */
    let cwSettings = null
    const cwFeatOn = () => cwSettings === null || cwSettings.isEnabled('chatwidth')
    function cwUseFeatOn() {
      const [on, setOn] = useState(cwFeatOn())
      useEffect(() => {
        if (cwSettings === null) return undefined
        return cwSettings.subscribe(() => setOn(cwFeatOn()))
      }, [])
      return on
    }
    function cwWidthCss() {
      if (!cwFeatOn() || cwIsMobile()) return ''
      const mode = cwActiveMode()
      if (mode.value === null) return ''
      return [
        '/* chat-width: pin the shared conversation width axis. */',
        '[data-conversation-content] {',
        '  --dsh-chat-content-width: ' + mode.value + ' !important;',
        '}',
        '[data-width-handle] {',
        '  display: none !important;',
        '}',
      ].join('\n')
    }
    function cwApplyStyles() {
      if (cwStyleElement !== null) cwStyleElement.textContent = CW_UI_CSS + '\n' + cwWidthCss()
    }
    /* ---- 组件：会话头按钮 + 设置行 ---- */
    function CwExpandIcon() {
      return h('svg', {
        viewBox: '0 0 16 16', width: '14', height: '14', fill: 'none', 'aria-hidden': 'true',
      },
        h('path', { d: 'M2 8h12', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }),
        h('path', { d: 'M5 5 2 8l3 3', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' }),
        h('path', { d: 'M11 5l3 3-3 3', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' }))
    }
    function cwUseMode() {
      const [modeId, setModeId] = useState(cwCurrent)
      useEffect(() => cwSubscribe(() => { setModeId(cwCurrent) }), [])
      return CW_MODES.find(mode => mode.id === modeId) ?? CW_MODES[0]
    }
    function ChatWidthAction(props) {
      const featOn = cwUseFeatOn()
      if (!featOn || cwUseMobile()) return null
      const t = cwTranslator(props)
      const mode = cwUseMode()
      const next = cwNext(mode)
      const label = cwModeLabel(mode, t)
      const tooltip = t('action.tooltip', { current: label, next: cwModeLabel(next, t) })
      return h('button', {
        type: 'button',
        className: 'dsh-chat-width-trigger',
        'data-chat-width-mode': mode.id,
        'aria-label': tooltip,
        title: tooltip,
        onClick: (event) => { cwSetMode((event.shiftKey ? cwPrev(mode) : next).id) },
      },
        h('span', { className: 'dsh-chat-width-icon' }, CwExpandIcon()),
        h('span', { className: 'dsh-chat-width-label' }, label))
    }
    function ChatWidthRow(props) {
      const featOn = cwUseFeatOn()
      if (!featOn || cwUseMobile()) return null
      const t = cwTranslator(props)
      const mode = cwUseMode()
      const buttons = useRef(new Map())
      const onKeyDown = (event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight'
          && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        const target = backward ? cwPrev(mode) : cwNext(mode)
        cwSetMode(target.id)
        buttons.current.get(target.id)?.focus()
      }
      return h('div', { className: 'dsh-chat-width-row' },
        h('div', { className: 'dsh-chat-width-row-text' },
          h('div', { className: 'dsh-chat-width-title' }, t('settings.title')),
          h('div', { className: 'dsh-chat-width-desc' }, t('settings.description'))),
        h('div', {
          className: 'dsh-chat-width-options',
          role: 'radiogroup',
          'aria-label': t('settings.title'),
        },
          CW_MODES.map(entry => h('button', {
            key: entry.id,
            ref: (element) => {
              if (element === null) buttons.current.delete(entry.id)
              else buttons.current.set(entry.id, element)
            },
            type: 'button',
            role: 'radio',
            'aria-checked': entry.id === mode.id ? 'true' : 'false',
            tabIndex: entry.id === mode.id ? 0 : -1,
            className: 'dsh-chat-width-option',
            'data-active': entry.id === mode.id ? 'true' : undefined,
            onClick: () => { cwSetMode(entry.id) },
            onKeyDown,
          }, cwModeLabel(entry, t)))))
    }

    return {
      init(ctx, settings) {
        /* ---- 聊天宽度（吸收功能）：词典 + 样式 + 官方槽位，独立于标题栏存在 ---- */
        cwSettings = settings ?? null
        const locale = typeof ctx.locale === 'object' && ctx.locale !== null
          ? ctx.locale
          : ctx.get('locale')
        if (locale !== undefined) {
          ctx.effect(() => locale.register(CW_NS, { en: cwEn, zh: cwZh }), 'chat-width: dictionaries')
        }
        if (cwSettings !== null) {
          /* 功能开关变化即时重算样式（开 = 恢复存储档，关 = 撤销覆盖）。 */
          ctx.effect(() => cwSettings.subscribe(() => cwApplyStyles()), 'chat-width: settings sync')
        }
        if (cwMobileMq !== null) {
          /* 跨过手机断点（旋转 / 拉伸窗口）即时重算：进手机 = 撤销覆盖，
             回桌面 = 恢复存储档。 */
          ctx.effect(() => {
            const onChange = () => cwApplyStyles()
            cwMobileMq.addEventListener('change', onChange)
            return () => cwMobileMq.removeEventListener('change', onChange)
          }, 'chat-width: mobile viewport sync')
        }
        ctx.effect(() => {
          cwStyleElement = document.createElement('style')
          cwStyleElement.setAttribute('data-plugin', 'dsh-geek-workbench-ui:chat-width')
          cwApplyStyles()
          document.head.appendChild(cwStyleElement)
          return () => {
            cwStyleElement.remove()
            cwStyleElement = null
          }
        }, 'chat-width: stylesheet')
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'chat-width',
          order: 15,
          locale: CW_NS,
        }, ChatWidthAction))
        ctx.slots.inject('settings.general.item', () => ctx.slots.register({
          name: 'settings.general.item',
          id: 'chat-width',
          order: 13,
          locale: CW_NS,
        }, ChatWidthRow))
      },
    }
  },
})
