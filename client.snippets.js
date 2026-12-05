;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.snippets.js',
  factory(require) {
    /* ================== Prompt 片段库（snippets）==================
       常用 Prompt 存 localStorage（dsh-ctb-snippets），三层入口：
       1. 输入框工具行内嵌触发（conversation.input.right 槽位——
          官方 composer 工具行、模型选择器左边）：点击弹出锚定速选
          浮层（搜索 + 列表 + Enter 插入），不离开输入上下文，
          插完焦点回输入框；
       2. Ctrl+Shift+K / ☰ 菜单 / 命令面板 → 管理模态（搜 / 增 / 删 /
          插入），即原 client.js 的 openSnippetModal 平移而来；
       3. 浮层与模态均为 vanilla DOM：浮层必须挂 document.body——
          composer 自带变换包含（transform/contain），fixed 层不传送
          出去会被裁剪（官方槽位说明原文如此）；触发按钮是官方
          React 槽位件（require('react')，与 chat-fold 同套路）。
       插入统一走 window.__dshCtbInsertText（client.js 输入历史模块
       所有：追加正文 + 草稿联动 + 光标置尾）。 */
    const React = require('react')
    const { useEffect, useState } = React
    const h = React.createElement

    const SNIP_KEY = 'dsh-ctb-snippets'
    const DEFAULT_SNIPPETS = [
      { title: '代码审查', text: '请帮我审查上述改动，重点关注边界条件、潜在 Bug 和性能问题。' },
      { title: '总结变更', text: '请用简洁的要点总结本次改动的核心内容和影响范围。' },
      { title: '解释报错', text: '请分析这个报错的根本原因，并给出最小化修复方案。' },
      { title: '精简回复', text: '请直接给结论和关键代码，不要展开背景铺垫。' },
    ]
    /* client.js 的 matchQuery（拼音首字母模糊匹配）运行期注入；
       未注入时回退大小写不敏感子串。 */
    let snMatcher = null
    /* client.js 宿主回调：closeModal 关旧模态、adoptModal 把新模态
       登记进 modalBackdrop 供全局 closeModal / Esc 收口。 */
    let snHost = null
    let snSettings = null
    let snPop = null
    let snPopDispose = null

    const snFilter = (text, q) => {
      if (q === '') return true
      if (snMatcher !== null) {
        try { return snMatcher(text, q) === true } catch { /* 回退子串 */ }
      }
      return text.toLowerCase().includes(q.toLowerCase())
    }
    const loadSnippets = () => {
      try {
        const raw = JSON.parse(localStorage.getItem(SNIP_KEY) || 'null')
        if (Array.isArray(raw) && raw.length > 0) return raw.filter(s => typeof s?.title === 'string' && typeof s?.text === 'string')
      } catch { /* 忽略 */ }
      return DEFAULT_SNIPPETS.slice()
    }
    const saveSnippets = (list) => {
      try { localStorage.setItem(SNIP_KEY, JSON.stringify(list)) } catch { /* 忽略 */ }
    }
    const snFeatOn = () => (snSettings === null ? true : snSettings.isEnabled('snippets'))
    const focusComposer = () => {
      try {
        const area = document.querySelector('[data-slot="conversation.composer.bar"] textarea')
        if (area !== null) area.focus()
      } catch { /* 忽略 */ }
    }
    const insertSnippet = (text) => {
      snClosePopover()
      if (typeof window.__dshCtbInsertText === 'function') window.__dshCtbInsertText(text)
      focusComposer()
    }

    /* ---- 锚定速选浮层（搜索 + 列表 + Enter 插入）----
       从触发按钮向上展开；外部 pointerdown / Esc 收口；
       ↑↓ 换行、Enter 插入、底部「管理全库」跳模态。 */
    function snClosePopover() {
      if (snPopDispose !== null) { try { snPopDispose() } catch { /* 忽略 */ } snPopDispose = null }
      snPop = null
    }
    function snOpenPopover(anchor) {
      snClosePopover()
      const snippets = loadSnippets()
      const pop = document.createElement('div')
      pop.className = 'dsh-ctb-snip-pop'
      pop.setAttribute('role', 'dialog')
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'dsh-ctb-snip-search'
      input.placeholder = '搜索片段（Enter 插入，↑↓ 选择）…'
      const listEl = document.createElement('div')
      listEl.className = 'dsh-ctb-snip-list'
      let hi = 0
      let filtered = snippets
      const renderList = () => {
        filtered = snippets.filter(s => snFilter(s.title + ' ' + s.text, input.value))
        if (hi >= filtered.length) hi = Math.max(0, filtered.length - 1)
        listEl.replaceChildren()
        filtered.forEach((s, idx) => {
          const row = document.createElement('div')
          row.className = 'dsh-ctb-snip-row' + (idx === hi ? ' hi' : '')
          const title = document.createElement('span')
          title.className = 'dsh-ctb-snip-title'
          title.textContent = s.title
          const text = document.createElement('span')
          text.className = 'dsh-ctb-snip-text'
          text.textContent = s.text
          row.append(title, text)
          row.addEventListener('mouseenter', () => { if (hi !== idx) { hi = idx; renderList() } })
          row.addEventListener('click', () => insertSnippet(s.text))
          listEl.appendChild(row)
        })
        if (filtered.length === 0) {
          const empty = document.createElement('div')
          empty.className = 'dsh-ctb-snip-empty'
          empty.textContent = '无匹配片段'
          listEl.appendChild(empty)
        }
      }
      const foot = document.createElement('div')
      foot.className = 'dsh-ctb-snip-foot'
      const hint = document.createElement('span')
      hint.textContent = '点击插入到输入框'
      const manage = document.createElement('button')
      manage.type = 'button'
      manage.textContent = '管理全库（Ctrl+Shift+K）'
      manage.addEventListener('click', () => { snOpenModal() })
      foot.append(hint, manage)
      input.addEventListener('input', () => { hi = 0; renderList() })
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); snClosePopover(); focusComposer() }
        else if (e.key === 'ArrowDown') { e.preventDefault(); if (filtered.length > 0) { hi = (hi + 1) % filtered.length; renderList() } }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (filtered.length > 0) { hi = (hi - 1 + filtered.length) % filtered.length; renderList() } }
        else if (e.key === 'Enter') { e.preventDefault(); const pick = filtered[hi]; if (pick !== undefined) insertSnippet(pick.text) }
      })
      pop.append(input, listEl, foot)
      document.body.appendChild(pop)
      /* 锚定：向上展开、右缘对齐触发按钮（钉在视口内）。 */
      const rect = anchor.getBoundingClientRect()
      const width = pop.offsetWidth
      const height = pop.offsetHeight
      pop.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + 'px'
      pop.style.top = Math.max(8, rect.top - height - 8) + 'px'
      const onDoc = (e) => { if (snPop === pop && !pop.contains(e.target)) snClosePopover() }
      document.addEventListener('pointerdown', onDoc, true)
      snPop = pop
      snPopDispose = () => {
        document.removeEventListener('pointerdown', onDoc, true)
        pop.remove()
      }
      renderList()
      input.focus()
    }

    /* ---- composer 工具行触发按钮（官方 React 槽位件）----
       conversation.input.right：模型选择器左边的紧凑控件位。 */
    function SnippetTrigger() {
      const [on, setOn] = useState(snFeatOn())
      useEffect(() => (snSettings === null ? undefined : snSettings.subscribe(() => setOn(snFeatOn()))), [])
      if (!on) return null
      return h('button', {
        type: 'button',
        className: 'dsh-ctb-snip-trigger',
        title: 'Prompt 片段库：点选插入（Ctrl+Shift+K 管理全库）',
        'aria-label': 'Prompt 片段库',
        'aria-haspopup': 'dialog',
        onClick: (e) => { snOpenPopover(e.currentTarget) },
      },
        h('span', { className: 'dsh-ctb-snip-icon', 'aria-hidden': 'true' },
          h('svg', { width: '14', height: '14', viewBox: '0 0 16 16', fill: 'none' },
            h('path', {
              d: 'M5.5 2.5h5M4.2 2.5h-.2A1.5 1.5 0 0 0 2.5 4v8.5A1.5 1.5 0 0 0 4 14h8a1.5 1.5 0 0 0 1.5-1.5V4a1.5 1.5 0 0 0-1.5-1.5h-.2',
              stroke: 'currentColor', 'stroke-width': '1.3', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
            }),
            h('path', { d: 'M5.5 7h5M5.5 10h3.5', stroke: 'currentColor', 'stroke-width': '1.3', 'stroke-linecap': 'round' })),
        h('span', { className: 'dsh-ctb-snip-trigger-label' }, '片段')))
    }

    /* ---- 管理模态（client.js 平移：搜 / 增 / 删 / 插入）---- */
    function snOpenModal() {
      snClosePopover()
      snHost?.closeModal?.()
      let snippets = loadSnippets()
      const backdrop = document.createElement('div')
      backdrop.className = 'dsh-ctb-qs-backdrop'
      const box = document.createElement('div')
      box.className = 'dsh-ctb-qs'
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'dsh-ctb-qs-input'
      input.placeholder = '搜索 Prompt 片段（Enter 插入到输入框）…'
      const listEl = document.createElement('div')
      listEl.className = 'dsh-ctb-qs-list'
      let hi = 0
      let filtered = snippets
      const insertFromModal = (text) => {
        insertSnippet(text)
      }
      const renderList = () => {
        filtered = snippets.filter(s => snFilter(s.title + ' ' + s.text, input.value))
        if (hi >= filtered.length) hi = Math.max(0, filtered.length - 1)
        listEl.replaceChildren()
        filtered.forEach((s, idx) => {
          const row = document.createElement('div')
          row.className = 'dsh-ctb-qs-item' + (idx === hi ? ' hi' : '')
          const name = document.createElement('span')
          name.className = 'dsh-ctb-qs-name'
          name.textContent = s.title + ' — ' + s.text
          name.title = s.text
          const del = document.createElement('button')
          del.type = 'button'
          del.className = 'dsh-ctb-qs-btn'
          del.textContent = '×'
          del.title = '删除片段'
          del.addEventListener('click', (e) => {
            e.stopPropagation()
            snippets = snippets.filter(x => x !== s)
            saveSnippets(snippets)
            renderList()
          })
          row.append(name, del)
          row.addEventListener('mouseenter', () => { hi = idx; renderList() })
          row.addEventListener('click', () => insertFromModal(s.text))
          listEl.appendChild(row)
        })
      }
      const addBar = document.createElement('div')
      addBar.className = 'dsh-ctb-snip-bar'
      const titleIn = document.createElement('input')
      titleIn.type = 'text'
      titleIn.placeholder = '新片段标题'
      titleIn.style.maxWidth = '110px'
      const textIn = document.createElement('input')
      textIn.type = 'text'
      textIn.placeholder = '片段内容…'
      const addBtn = document.createElement('button')
      addBtn.type = 'button'
      addBtn.textContent = '添加'
      addBtn.addEventListener('click', () => {
        const t = titleIn.value.trim()
        const c = textIn.value.trim()
        if (t === '' || c === '') return
        snippets.unshift({ title: t, text: c })
        saveSnippets(snippets)
        titleIn.value = ''
        textIn.value = ''
        renderList()
      })
      addBar.append(titleIn, textIn, addBtn)
      input.addEventListener('input', () => { hi = 0; renderList() })
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); snHost?.closeModal?.() }
        else if (e.key === 'ArrowDown') { e.preventDefault(); if (filtered.length > 0) { hi = (hi + 1) % filtered.length; renderList() } }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (filtered.length > 0) { hi = (hi - 1 + filtered.length) % filtered.length; renderList() } }
        else if (e.key === 'Enter') { e.preventDefault(); const pick = filtered[hi]; if (pick !== undefined) insertFromModal(pick.text) }
      })
      backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) snHost?.closeModal?.() })
      box.append(input, listEl, addBar)
      backdrop.appendChild(box)
      document.body.appendChild(backdrop)
      snHost?.adoptModal?.(backdrop)
      renderList()
      input.focus()
    }

    return {
      init(ctx, settings) {
        snSettings = settings ?? null
        /* 槽位登记随插件 fiber 生命周期自动卸载；浮层是 body 级单例，
           fiber 卸载（关功能 / HMR）时兜底收掉。 */
        ctx.effect(() => snClosePopover, 'snippets: popover cleanup')
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'snippets',
          order: 10,
        }, SnippetTrigger))
      },
      /* client.js 的 matchQuery 定义在 effect 闭包里，运行期注入。 */
      bindMatcher(fn) { snMatcher = typeof fn === 'function' ? fn : null },
      /* closeModal / adoptModal 两个宿主回调。 */
      bindHost(api) { snHost = api ?? null },
      openModal: snOpenModal,
      closePopover: snClosePopover,
    }
  }
})
