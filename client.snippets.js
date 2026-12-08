;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.snippets.js',
  factory(require) {
    /* ================== Prompt 片段库（snippets）==================
       常用 Prompt 存 localStorage（dsh-ctb-snippets），四层入口：
       1. 输入框工具行内嵌触发（conversation.input.right 槽位——
          官方 composer 工具行、模型选择器左边）：点击弹出锚定速选
          浮层（搜索 + 列表 + Enter 插入），不离开输入上下文，
          插完焦点回输入框；
       2. Ctrl+Shift+K / ☰ 菜单 / 命令面板 → 管理模态（搜 / 增 / 删 /
          插入），即原 client.js 的 openSnippetModal 平移而来；
       3. 官方斜杠菜单：输入框打 / 呼出的官方候选菜单（指令 / 技能 /
          @ 引用同款）多出「片段」分组——经 ctx.inputTriggers.
          registerSource 注册第四个 '/' 源，↑↓ / Enter / Esc / IME
          仲裁全归官方机器，onPick 返回 { text } 由官方输入机把
          /词元 原位替换为片段正文（见文末「官方斜杠菜单源」一节）；
       4. 浮层与模态均为 vanilla DOM：浮层必须挂 document.body——
          composer 自带变换包含（transform/contain），fixed 层不传送
          出去会被裁剪（官方槽位说明原文如此）；触发按钮是官方
          React 槽位件（require('react')，与 chat-fold 同套路）。
       插入统一走 window.__dshCtbInsertText（client.js 输入历史模块
       所有：追加正文 + 草稿联动 + 光标置尾）。 */
    const React = require('react')
    const { useEffect, useState } = React
    const h = React.createElement

    const SNIP_KEY = 'dsh-ctb-snippets'
    const SNIP_DEFAULT_CAT = '默认'
    /* 分类：缺省 / 空 = 「默认」（旧数据无此字段一律归默认，免迁移）。 */
    const snCategoryOf = (s) => {
      const c = s?.category
      return typeof c === 'string' && c.trim() !== '' ? c.trim() : SNIP_DEFAULT_CAT
    }
    /* 分类筛选记忆（内存级：重开浮层保持上次分类，重载回「全部」）。 */
    let snLastCat = '全部'
    const DEFAULT_SNIPPETS = [
      { title: '代码审查', text: '请帮我审查上述改动，重点关注边界条件、潜在 Bug 和性能问题。', category: SNIP_DEFAULT_CAT },
      { title: '总结变更', text: '请用简洁的要点总结本次改动的核心内容和影响范围。', category: SNIP_DEFAULT_CAT },
      { title: '解释报错', text: '请分析这个报错的根本原因，并给出最小化修复方案。', category: SNIP_DEFAULT_CAT },
      { title: '精简回复', text: '请直接给结论和关键代码，不要展开背景铺垫。', category: SNIP_DEFAULT_CAT },
    ]
    /* client.js 的 matchQuery（拼音首字母模糊匹配）运行期注入；
       未注入时回退大小写不敏感子串。 */
    let snMatcher = null
    /* client.js 宿主回调：closeModal 关旧模态、adoptModal 把新模态
       登记进 modalBackdrop 供全局 closeModal / Esc 收口、closeOthers
       关兄弟浮层（菜单 / 监控 / 连接中心等）。
       注意：绑定发生在 client.js 的桌面态 effect 里——darwin / 手机 /
       窄窗口等被门控的模式 snHost 为 null，所以模态必须自带本地
       关闭路径（snModalEl），不能只依赖宿主。 */
    let snHost = null
    let snSettings = null
    let snPop = null
    let snPopDispose = null
    let snModalEl = null
    /* 模态收口：本地优先（任何模式都能关），宿主兜底同步其 modalBackdrop。 */
    const snDismissModal = () => {
      if (snModalEl !== null) {
        try { snModalEl.remove() } catch { /* 忽略 */ }
        snModalEl = null
      }
      snHost?.closeModal?.()
    }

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
        /* 存过就算空数组也尊重（用户删光了不复活默认）；只有从未存过 /
           数据损坏才播种默认。 */
        if (Array.isArray(raw)) {
          return raw
            .filter(s => typeof s?.title === 'string' && typeof s?.text === 'string')
            .map(s => ({ title: s.title, text: s.text, category: snCategoryOf(s) }))
        }
      } catch { /* 忽略 */ }
      return DEFAULT_SNIPPETS.slice()
    }
    const saveSnippets = (list) => {
      try { localStorage.setItem(SNIP_KEY, JSON.stringify(list)) } catch { /* 忽略 */ }
    }
    const snFeatOn = () => (snSettings === null ? true : snSettings.isEnabled('snippets'))
    /* 官方输入区是 Lexical contenteditable（[data-lexical-editor]），
       不是 textarea——快速切换器 / 手机模块同款选择器。 */
    const composerEl = () => {
      try { return document.querySelector('[data-lexical-editor]') } catch { return null }
    }
    const focusComposer = () => {
      try { composerEl()?.focus() } catch { /* 忽略 */ }
    }
    const readComposerText = () => {
      try { return String(composerEl()?.textContent ?? '').trim() } catch { return '' }
    }
    const insertSnippet = (text) => {
      snClosePopover()
      if (typeof window.__dshCtbInsertText === 'function') window.__dshCtbInsertText(text)
      focusComposer()
    }

    /* ---- 锚定速选浮层（搜索 + 列表 + Enter 插入 + 内联新建）----
       从输入卡片上缘向上展开；外部 pointerdown / Esc 收口；
       ↑↓ 换行、Enter 插入；底栏「＋ 新建」进内联新建页（标题 + 内容
       就地保存），搜索无命中时一键「将关键词存为片段」；新建页可
       「取输入框内容」把刚打的长 Prompt 直接存成片段；「管理全库」
       跳模态。 */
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
      /* ---- 速选页 ---- */
      const pickPage = document.createElement('div')
      pickPage.className = 'dsh-ctb-snip-pick'
      const input = document.createElement('input')
      input.type = 'text'
      input.className = 'dsh-ctb-snip-search'
      input.placeholder = '搜索片段（Enter 插入，↑↓ 选择）…'
      const listEl = document.createElement('div')
      listEl.className = 'dsh-ctb-snip-list'
      let hi = 0
      let filtered = snippets
      /* ---- 分类筛选 chips（浮层顶栏：「全部」+ 已有分类，默认在前）---- */
      /* 分类筛选记忆：重开浮层保持上次选择（snLastCat 记内存）。 */
      let activeCat = snLastCat
      const catsRow = document.createElement('div')
      catsRow.className = 'dsh-ctb-snip-cats'
      const renderCats = () => {
        const set = [...new Set(snippets.map(snCategoryOf))]
        set.sort((a, b) => (a === SNIP_DEFAULT_CAT ? -1 : b === SNIP_DEFAULT_CAT ? 1 : a.localeCompare(b, 'zh')))
        const cats = ['全部', ...set]
        if (!cats.includes(activeCat)) activeCat = '全部'
        catsRow.replaceChildren()
        for (const cat of cats) {
          const chip = document.createElement('button')
          chip.type = 'button'
          chip.className = 'dsh-ctb-snip-cat' + (cat === activeCat ? ' on' : '')
          chip.textContent = cat
          chip.title = cat === '全部' ? '显示全部分类' : '只看「' + cat + '」分类'
          chip.addEventListener('click', () => {
            if (activeCat === cat) return
            activeCat = cat
            snLastCat = cat
            hi = 0
            renderCats()
            renderList()
          })
          catsRow.appendChild(chip)
        }
      }
      const renderList = () => {
        filtered = snippets.filter(s => (activeCat === '全部' || snCategoryOf(s) === activeCat) && snFilter(s.title + ' ' + s.text, input.value))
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
        const query = input.value.trim()
        if (filtered.length === 0 && query !== '') {
          /* 无命中 = 搜索词直接变成新片段（标题取前 12 字）。 */
          const create = document.createElement('div')
          create.className = 'dsh-ctb-snip-create'
          create.textContent = '＋ 将「' + query + '」存为新片段'
          create.title = '以此内容新建片段'
          create.addEventListener('click', () => { enterAdd({ title: query.slice(0, 12), text: query, category: activeCat === '全部' ? SNIP_DEFAULT_CAT : activeCat }) })
          listEl.appendChild(create)
        } else if (filtered.length === 0) {
          const empty = document.createElement('div')
          empty.className = 'dsh-ctb-snip-empty'
          empty.textContent = '暂无片段——点「＋ 新建」添加'
          listEl.appendChild(empty)
        }
        /* 列表行数变化后重定位：底边重新钉在锚上缘（place 见下）。 */
        place()
      }
      const foot = document.createElement('div')
      foot.className = 'dsh-ctb-snip-foot'
      const hint = document.createElement('span')
      hint.textContent = 'Enter 插入 · ↑↓ 选择'
      const addBtn = document.createElement('button')
      addBtn.type = 'button'
      addBtn.textContent = '＋ 新建'
      addBtn.title = '新建片段（可取输入框内容）'
      addBtn.addEventListener('click', () => { enterAdd() })
      const manage = document.createElement('button')
      manage.type = 'button'
      manage.textContent = '管理全库（Ctrl+Shift+K）'
      manage.addEventListener('click', () => { snOpenModal() })
      foot.append(hint, addBtn, manage)
      pickPage.append(catsRow, input, listEl, foot)
      input.addEventListener('input', () => { hi = 0; renderList() })
      input.addEventListener('keydown', (e) => {
        /* 中文输入法组合态不拦截：Enter 是选词、↑↓ 是候选翻页。 */
        if (e.isComposing) return
        if (e.key === 'Escape') { e.preventDefault(); snClosePopover(); focusComposer() }
        else if (e.key === 'ArrowDown') { e.preventDefault(); if (filtered.length > 0) { hi = (hi + 1) % filtered.length; renderList() } }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (filtered.length > 0) { hi = (hi - 1 + filtered.length) % filtered.length; renderList() } }
        else if (e.key === 'Enter') { e.preventDefault(); const pick = filtered[hi]; if (pick !== undefined) insertSnippet(pick.text) }
      })
      /* ---- 新建页（内联添加，保存即回速选页）---- */
      const addPage = document.createElement('div')
      addPage.className = 'dsh-ctb-snip-add'
      addPage.hidden = true
      /* 标题 + 分类同排；内容多行。 */
      const headRow = document.createElement('div')
      headRow.className = 'dsh-ctb-snip-addhead'
      const titleIn = document.createElement('input')
      titleIn.type = 'text'
      titleIn.className = 'dsh-ctb-snip-field'
      titleIn.placeholder = '片段标题…'
      const catIn = document.createElement('input')
      catIn.type = 'text'
      catIn.className = 'dsh-ctb-snip-field dsh-ctb-snip-catfield'
      catIn.placeholder = '分类…'
      catIn.title = '场景分类（同分类可在浮层顶部筛选）'
      headRow.append(titleIn, catIn)
      const textIn = document.createElement('textarea')
      textIn.className = 'dsh-ctb-snip-field dsh-ctb-snip-area'
      textIn.rows = 3
      textIn.placeholder = '片段内容…'
      const addRow = document.createElement('div')
      addRow.className = 'dsh-ctb-snip-addrow'
      const grabBtn = document.createElement('button')
      grabBtn.type = 'button'
      grabBtn.className = 'ghost'
      grabBtn.textContent = '取输入框内容'
      grabBtn.title = '把当前输入框正文填入片段内容'
      grabBtn.addEventListener('click', () => {
        const val = readComposerText()
        if (val !== '') { textIn.value = val; titleIn.focus(); syncSaveBtn() }
      })
      const cancelBtn = document.createElement('button')
      cancelBtn.type = 'button'
      cancelBtn.className = 'ghost'
      cancelBtn.textContent = '取消'
      cancelBtn.addEventListener('click', () => { exitAdd() })
      const saveBtn = document.createElement('button')
      saveBtn.type = 'button'
      saveBtn.className = 'primary'
      saveBtn.textContent = '保存'
      saveBtn.addEventListener('click', () => { saveNew() })
      addRow.append(grabBtn, cancelBtn, saveBtn)
      addPage.append(headRow, textIn, addRow)
      /* 保存按钮随两字段有效性启停（:disabled 样式已备）。 */
      const syncSaveBtn = () => {
        saveBtn.disabled = titleIn.value.trim() === '' || textIn.value.trim() === ''
      }
      titleIn.addEventListener('input', syncSaveBtn)
      textIn.addEventListener('input', syncSaveBtn)
      const enterAdd = (prefill) => {
        titleIn.value = prefill?.title ?? ''
        textIn.value = prefill?.text ?? ''
        catIn.value = prefill?.category ?? (activeCat === '全部' ? SNIP_DEFAULT_CAT : activeCat)
        syncSaveBtn()
        pickPage.hidden = true
        addPage.hidden = false
        if (titleIn.value === '') titleIn.focus()
        else textIn.focus()
        place()
      }
      const exitAdd = () => {
        addPage.hidden = true
        pickPage.hidden = false
        input.focus()
        place()
      }
      const saveNew = () => {
        const t = titleIn.value.trim()
        const c = textIn.value.trim()
        if (t === '' || c === '') return
        const cat = catIn.value.trim() !== '' ? catIn.value.trim() : SNIP_DEFAULT_CAT
        snippets.unshift({ title: t, text: c, category: cat })
        saveSnippets(snippets)
        input.value = ''
        hi = 0
        activeCat = cat
        snLastCat = cat
        addPage.hidden = true
        pickPage.hidden = false
        renderCats()
        renderList()
        input.focus()
      }
      const onAddKey = (e) => {
        if (e.isComposing) return
        if (e.key === 'Escape') { e.preventDefault(); exitAdd() }
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveNew() }
        else if (e.key === 'Enter' && e.target === titleIn) {
          e.preventDefault()
          if (textIn.value.trim() !== '') saveNew()
          else textIn.focus()
        }
      }
      titleIn.addEventListener('keydown', onAddKey)
      textIn.addEventListener('keydown', onAddKey)
      pop.append(pickPage, addPage)
      document.body.appendChild(pop)
      /* 锚定：右缘对齐输入卡片右缘、底边贴输入卡片上缘——浮在整张
         输入卡上方，不遮输入框本体（触发按钮在工具行里，贴按钮弹会
         盖住 textarea）；视口内钉住；找不到卡片（理论不会）回退
         触发按钮锚定。
         place 在每次 renderList 后重跑：先填列表再量高（首版 bug =
         拿空列表 85px 定位，列表填充后向下长高把按钮整个盖住），
         过滤收缩 / 展开时底边始终钉在锚上缘。 */
      const rect = anchor.getBoundingClientRect()
      let anchorRight = rect.right
      let anchorBottom = rect.top
      try {
        const cardSlot = anchor.closest('[data-slot="conversation.composer.bar"]')
        const card = cardSlot !== null ? (cardSlot.parentElement ?? cardSlot) : null
        if (card !== null) {
          const cr = card.getBoundingClientRect()
          if (cr.width > 0 && cr.height > 0) { anchorRight = cr.right; anchorBottom = cr.top }
        }
      } catch { /* 回退触发按钮锚定 */ }
      const place = () => {
        const width = pop.offsetWidth
        const height = pop.offsetHeight
        pop.style.left = Math.max(8, Math.min(anchorRight - width, window.innerWidth - width - 8)) + 'px'
        pop.style.top = Math.max(8, anchorBottom - height - 8) + 'px'
      }
      const onDoc = (e) => { if (snPop === pop && !pop.contains(e.target)) snClosePopover() }
      document.addEventListener('pointerdown', onDoc, true)
      snPop = pop
      snPopDispose = () => {
        document.removeEventListener('pointerdown', onDoc, true)
        pop.remove()
      }
      /* 分类 chips 先渲染（含 snLastCat 失效回退「全部」守卫），再渲染列表。 */
      renderCats()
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
      snDismissModal()
      snHost?.closeOthers?.()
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
        /* 先关模态再插入：预览版回归——模态 backdrop 会盖住刚插入正文
           的输入框（原 client.js 实现即先 closeModal 再插入）。 */
        snDismissModal()
        insertSnippet(text)
      }
      const renderList = () => {
        filtered = snippets.filter(s => snFilter(s.title + ' ' + s.text + ' ' + snCategoryOf(s), input.value))
        if (hi >= filtered.length) hi = Math.max(0, filtered.length - 1)
        listEl.replaceChildren()
        filtered.forEach((s, idx) => {
          const row = document.createElement('div')
          row.className = 'dsh-ctb-qs-item' + (idx === hi ? ' hi' : '')
          const name = document.createElement('span')
          name.className = 'dsh-ctb-qs-name'
          name.textContent = s.title + ' — ' + s.text
          name.title = s.text
          /* 非默认分类行尾挂徽标（与速选浮场同款）。 */
          const badge = snCategoryOf(s) !== SNIP_DEFAULT_CAT
            ? (() => {
                const b = document.createElement('span')
                b.className = 'dsh-ctb-qs-catbadge'
                b.textContent = snCategoryOf(s)
                return b
              })()
            : null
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
          if (badge !== null) row.append(name, badge, del)
          else row.append(name, del)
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
      const catIn = document.createElement('input')
      catIn.type = 'text'
      catIn.placeholder = '分类'
      catIn.title = '场景分类（默认 = 「默认」）'
      catIn.style.maxWidth = '72px'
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
        snippets.unshift({ title: t, text: c, category: catIn.value.trim() !== '' ? catIn.value.trim() : SNIP_DEFAULT_CAT })
        saveSnippets(snippets)
        titleIn.value = ''
        textIn.value = ''
        catIn.value = ''
        renderList()
      })
      addBar.append(titleIn, catIn, textIn, addBtn)
      input.addEventListener('input', () => { hi = 0; renderList() })
      input.addEventListener('keydown', (e) => {
        if (e.isComposing) return
        if (e.key === 'Escape') { e.preventDefault(); snDismissModal() }
        else if (e.key === 'ArrowDown') { e.preventDefault(); if (filtered.length > 0) { hi = (hi + 1) % filtered.length; renderList() } }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (filtered.length > 0) { hi = (hi - 1 + filtered.length) % filtered.length; renderList() } }
        else if (e.key === 'Enter') { e.preventDefault(); const pick = filtered[hi]; if (pick !== undefined) insertFromModal(pick.text) }
      })
      backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) snDismissModal() })
      box.append(input, listEl, addBar)
      backdrop.appendChild(box)
      document.body.appendChild(backdrop)
      snModalEl = backdrop
      snHost?.adoptModal?.(backdrop)
      renderList()
      input.focus()
    }

    /* ---- 官方斜杠菜单源（ctx.inputTriggers.registerSource）----
       官方输入框自带 / 触发管线（指令 / 技能 / @ 引用分组）：光标处
       活跃的 / 词元驱动候选菜单，↑↓ 跨组高亮、Enter / Tab 选中、Esc
       关闭、IME 组合态全放行——输入历史的 composerMenuOpen 让路
       逻辑即为它让位。这里把片段库注册成第四个 '/' 源：
       - candidates：标题 + 内容预览行，过滤走 snFilter（拼音全拼 /
         首字母 / 原文，与速选浮层 / 模态同款匹配器）；
       - onPick 返回 { text }：官方输入机按 pick 时的 span（词元起点
         → 光标 + draftRev CAS 防并发覆盖）把 /词元 原位替换为片段
         正文——不碰 Lexical、不发 DOM 事件，草稿保存钩子照常收到
         input；
       - 不实现 matchSpace / matchEnter / lexicon：不参与空格 / 回车
         仲裁与正文词元装饰，官方指令流程零影响；
       - 优雅降级：老运行时无 inputTriggers 服务（或无 ctx.inject）
         则整块跳过，按钮浮层 / 模态两条既有入口不受影响。 */
    let snSlashOff = null
    /* 注册态同步：开关开 = 注册（幂等重建），关 / 卸载 = 注销。
       服务重启（ctx.inject 重跑）传入新实例，先注销旧源再登记。 */
    const snSyncSlash = (it) => {
      if (snSlashOff !== null) { try { snSlashOff() } catch { /* 忽略 */ } snSlashOff = null }
      if (it !== null && snFeatOn()) {
        try { snSlashOff = it.registerSource(snSlashSource()) } catch { /* 重名等异常：保持未注册，开关再触发重试 */ snSlashOff = null }
      }
    }
    /* 菜单行图标：与触发按钮同款笔记本 glyph（官方菜单以
       <icon size={14} /> 渲染，官方 React 与 require('react') 同实例）。 */
    const SnipMenuIcon = (props) => h('svg', {
      width: props?.size ?? 14, height: props?.size ?? 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true',
    },
      h('path', {
        d: 'M5.5 2.5h5M4.2 2.5h-.2A1.5 1.5 0 0 0 2.5 4v8.5A1.5 1.5 0 0 0 4 14h8a1.5 1.5 0 0 0 1.5-1.5V4a1.5 1.5 0 0 0-1.5-1.5h-.2',
        stroke: 'currentColor', 'stroke-width': '1.3', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      }),
      h('path', { d: 'M5.5 7h5M5.5 10h3.5', stroke: 'currentColor', 'stroke-width': '1.3', 'stroke-linecap': 'round' }))
    const snSlashSource = () => ({
      trigger: '/',
      /* 名即分组标题：slash.menu 字典对未知 key 原样回显（注册表单一
         占有者制，第三方无法往该命名空间补 key），与插件全中文 UI
         一致；optionId / 精确匹配键均以此名标识。 */
      name: '片段',
      /* 排在官方分组之后（command 0 / skill 2），用户内容殿后。 */
      order: 10,
      async candidates(_session, req) {
        const q = String(req?.query ?? '').trim()
        const list = loadSnippets()
        const rows = q === '' ? list : list.filter(s => snFilter(s.title + ' ' + s.text, q))
        return rows.map(s => ({
          name: s.title,
          description: s.text,
          /* 不透明 pick 载荷：标题可重名不能当键，正文经 value 取回。 */
          value: s.text,
          icon: SnipMenuIcon,
        }))
      },
      onPick(pick) {
        const text = pick?.candidate?.value
        return typeof text === 'string' ? { text } : undefined
      },
    })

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
        /* 斜杠源挂载：ctx.inject 等官方 inputTriggers 服务（回调即
           插件体，服务重启自动卸了重跑；返回的清理函数在卸载时注销
           源）。服务缺席（老运行时）则回调永不执行，静默无斜杠集成。
           不往 package.json 的 dsh.client.inject 声明包依赖边——
           那会把「缺包」升级成整插件装载失败，违背本模块优雅降级。 */
        try {
          ctx.inject(['inputTriggers'], (scope) => {
            const it = scope.inputTriggers
            if (it === undefined || typeof it.registerSource !== 'function') return undefined
            snSyncSlash(it)
            /* 功能开关即时联动：关 = 注销源，开 = 重新注册。 */
            const off = snSettings === null ? null : snSettings.subscribe(() => snSyncSlash(it))
            return () => {
              if (off !== null) { try { off() } catch { /* 忽略 */ } }
              snSyncSlash(null)
            }
          })
        } catch { /* 老运行时无 ctx.inject / inputTriggers：无斜杠集成 */ }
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
