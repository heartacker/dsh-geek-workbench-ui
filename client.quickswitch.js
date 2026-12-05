;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.quickswitch.js',
  factory() {
    /* ============ Ctrl+Tab 快速切换器（浏览器式） ============
       按住 Ctrl 敲 Tab：弹出会话列表（三区序 + 状态图标 + 工作区
       后缀），高亮停在当前会话；再敲 Tab（Shift 反向）或 ↑↓ 移动；
       Enter 立即确认；Esc 取消；松开 Ctrl：动过 → 切走，
       没动过 = 列表留驻继续浏览（绝不误切）。 */
    function init(ctx, PY, settings) {
      ctx.effect(() => {
        if (window.__dshCtbQuick === true) return /* 幽灵实例去重 */
        window.__dshCtbQuick = true
        let backdrop = null, panel = null
        let items = []
        let hi = -1
        let openCur = undefined
        let tabUp = true
        let revealCursor = null
        let view = []          /* 过滤后的可见列表 */
        let query = ''         /* 搜索词（查询输入框驱动，IME 原生支持） */
        let box = null, hintEl = null, searchInput = null
        let entryCache = new Map()
        const close = (commit) => {
          if (revealCursor !== null) { window.removeEventListener('mousemove', revealCursor, true); revealCursor = null }
          if (backdrop !== null) { backdrop.remove(); backdrop = null }
          panel = null
          window.__dshCtbQuickOpen = false
          if (commit === true && view[hi] !== undefined && view[hi] !== openCur) ctx.uiWorkspace.openSession(view[hi])
          query = ''
          entryCache = new Map()
          try { document.querySelector('[data-lexical-editor]')?.focus() } catch { /* 忽略 */ }
        }
        const renderHi = () => {
          if (panel === null) return
          const rows = panel.querySelectorAll('.dsh-ctb-qs-item')
          rows.forEach((r, i) => r.classList.toggle('hi', i === hi))
          if (rows[hi] !== undefined) rows[hi].scrollIntoView({ block: 'nearest' })
        }
        const move = (d) => {
          if (view.length === 0) return
          hi = (hi + d + view.length) % view.length
          renderHi()
        }
        /* 当前工作区名：含当前主会话的区；找不到取最近更新的区兜底。 */
        const currentWsTitle = (cur) => {
          try {
            const rows = ctx.get('workspaces')?.list?.getSnapshot?.()?.items ?? []
            if (cur !== undefined) {
              for (const row of rows) {
                if (Array.isArray(row?.sessionIds) && row.sessionIds.includes(cur)
                  && typeof row.title === 'string' && row.title.length > 0) return row.title
              }
            }
            let best = null
            for (const row of rows) {
              if (best === null || (row.updatedAt ?? 0) > (best.updatedAt ?? 0)) best = row
            }
            if (best !== null && typeof best.title === 'string' && best.title.length > 0) return best.title
          } catch { /* 服务不可用 */ }
          return undefined
        }
        /* ---------- 即时搜索：原文 / 全拼 / 首字母 模糊匹配 ----------
           「帮我总结一下」可被 zj（首字母子序列）、总结（连续）、
           总下（原文字序列）、zongjie（全拼）命中。 */
        const isSubseq = (hay, needle) => {
          if (needle.length === 0) return true
          let j = 0
          for (let i = 0; i < hay.length && j < needle.length; i++) {
            if (hay[i] === needle[j]) j++
          }
          return j === needle.length
        }
        const entryOf = (id) => {
          let e = entryCache.get(id)
          if (e !== undefined) return e
          const inf = (window.__dshCtbCycleInfo ?? {})[id] ?? {}
          const title = String(inf.title ?? id)
          const ws = typeof inf.ws === 'string' ? inf.ws : ''
          const text = title + ' ' + ws
          let ini = ''
          let py = ''
          for (const ch of text) {
            const cp = ch.codePointAt(0)
            if (PY !== null && cp >= 0x4E00 && cp <= 0x9FFF) {
              const i = cp - 0x4E00
              ini += PY.initials[i] ?? '_'
              const code = PY.full.substring(i * 2, i * 2 + 2)
              py += code === '~~' ? '' : PY.syllables[parseInt(code, 36)]
            } else {
              ini += ch.toLowerCase()
              py += ch.toLowerCase()
            }
          }
          e = { lower: text.toLowerCase(), ini, py }
          entryCache.set(id, e)
          return e
        }
        const matchEntry = (e, q) => {
          if (e.lower.includes(q)) return 4
          if (isSubseq(e.lower, q)) return 3
          if (/^[\x20-\x7e]+$/.test(q)) {
            if (e.py.includes(q)) return 4
            if (isSubseq(e.py, q)) return 3
            if (e.ini.length > 0 && isSubseq(e.ini, q)) return 2
          }
          return -1
        }
        const applyQuery = () => {
          const q = query.trim().toLowerCase()
          if (q === '') {
            view = items.slice()
            const ci = openCur !== undefined ? view.indexOf(openCur) : -1
            hi = ci === -1 ? 0 : ci
          } else {
            view = items.filter(id => matchEntry(entryOf(id), q) >= 0)
            hi = view.length > 0 ? 0 : -1
          }
          renderList()
          updateStatus()
        }
        const renderList = () => {
          if (box === null) return
          while (box.firstChild !== null) box.removeChild(box.firstChild)
          const info = window.__dshCtbCycleInfo ?? {}
          view.forEach((id, i) => {
            const inf = info[id] ?? {}
            const row = document.createElement('div')
            row.className = 'dsh-ctb-qs-item' + (inf.current === true ? ' cur' : '')
            const icon = document.createElement('span')
            icon.className = 'dsh-ctb-qs-ic ' + (inf.running === true ? 'run' : inf.kidRunning === true ? 'kid' : inf.unread === true ? 'dot' : 'none')
            const name = document.createElement('span')
            name.className = 'dsh-ctb-qs-name'
            name.textContent = inf.title ?? id
            row.appendChild(icon)
            row.appendChild(name)
            if (typeof inf.ws === 'string' && inf.ws.length > 0) {
              const ws = document.createElement('span')
              ws.className = 'dsh-ctb-qs-ws'
              ws.textContent = inf.ws
              row.appendChild(ws)
            }
            row.addEventListener('mousedown', (ev) => { ev.preventDefault(); hi = i; close(true) })
            row.addEventListener('mouseenter', () => { if (hi !== i) { hi = i; renderHi() } })
            box.appendChild(row)
          })
          if (view.length === 0) {
            const empty = document.createElement('div')
            empty.className = 'dsh-ctb-qs-item'
            empty.style.opacity = '0.6'
            empty.textContent = '无匹配 —— Backspace 删词'
            box.appendChild(empty)
          }
          renderHi()
        }
        const updateStatus = () => {
          if (hintEl === null) return
          const summonKey = window.__dshCtbMode === 'desktop' ? 'Ctrl+Tab / Ctrl+`' : 'Ctrl+`'
          hintEl.textContent = query === ''
            ? summonKey + ' 唤出 · 输入即过滤（拼音/首字母/文字） · Tab/↑↓ 移动 · 松开 Ctrl 切走（没动过 = 留驻） · Esc 取消'
            : '搜索 "' + query + '" · ' + String(view.length) + '/' + String(items.length) + ' 项 · Backspace 删词'
        }
        const open = () => {
          const cycle = window.__dshCtbCycle
          const info = window.__dshCtbCycleInfo
          if (!Array.isArray(cycle) || cycle.length < 2 || info === undefined) return
          items = cycle
          const list = ctx.sessions.list.getSnapshot()
          let cur
          for (const id of list.ids) {
            if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) { cur = id; break }
          }
          if (cur !== undefined && list.byId[cur]?.origin === 'subagent') cur = list.byId[cur].parentId ?? cur
          openCur = cur
          tabUp = false
          const ci = cur !== undefined ? items.indexOf(cur) : -1
          hi = ci === -1 ? 0 : ci
          backdrop = document.createElement('div')
          backdrop.className = 'dsh-ctb-qs-backdrop'
          panel = document.createElement('div')
          panel.className = 'dsh-ctb-qs'
          /* 面板头：当前工作区（侧栏隐藏时的定位锚） */
          const wsHead = document.createElement('div')
          wsHead.className = 'dsh-ctb-qs-wshead'
          const wsTag = document.createElement('span')
          wsTag.className = 'dsh-ctb-qs-wstag'
          wsTag.textContent = '工作区'
          const wsTxt = document.createElement('span')
          wsTxt.className = 'dsh-ctb-qs-wstitle'
          /* 严格同源：优先取 qsInfo[cur].ws（= tab tooltip 的区后缀字段） */
          const tipWs = (window.__dshCtbCycleInfo ?? {})[cur]?.ws
          wsTxt.textContent = (typeof tipWs === 'string' && tipWs.length > 0 ? tipWs : currentWsTitle(cur)) ?? '—'
          wsHead.appendChild(wsTag)
          wsHead.appendChild(wsTxt)
          panel.appendChild(wsHead)
          /* 查询输入框：常驻 + 自动聚焦（IME 组合进这里，不再漏进聊天框） */
          searchInput = document.createElement('input')
          searchInput.type = 'text'
          searchInput.className = 'dsh-ctb-qs-input'
          searchInput.placeholder = '输入过滤：拼音 / 首字母 / 文字…'
          searchInput.addEventListener('input', () => { query = searchInput.value; applyQuery() })
          panel.appendChild(searchInput)
          /* 状态行：过滤计数 + 操作提示 */
          const hintBar = document.createElement('div')
          hintBar.className = 'dsh-ctb-qs-hint dsh-ctb-qs-hintbar'
          hintEl = document.createElement('span')
          hintEl.className = 'dsh-ctb-qs-status'
          hintBar.appendChild(hintEl)
          panel.appendChild(hintBar)
          box = document.createElement('div')
          box.className = 'dsh-ctb-qs-list'
          panel.appendChild(box)
          backdrop.appendChild(panel)
          backdrop.addEventListener('mousedown', (ev) => { if (ev.target === backdrop) close(false) })
          document.body.appendChild(backdrop)
          /* 键盘唤出：光标隐身，动鼠标才现身 */
          backdrop.classList.add('dsh-ctb-qs-hidecursor')
          revealCursor = () => { if (backdrop !== null) backdrop.classList.remove('dsh-ctb-qs-hidecursor') }
          window.addEventListener('mousemove', revealCursor, true)
          window.__dshCtbQuickOpen = true
          searchInput.value = ''
          applyQuery()
          searchInput.focus()
        }
        /* 唤出入口暴露给菜单 / 命令面板（清理时回收，防 HMR 幽灵）。 */
        window.__dshCtbQuickSwitch = { open, close: (commit) => close(commit) }
        const onKey = (e) => {
          if (e.isComposing) return
          /* 功能开关：quickswitch 关闭时不响应唤出键（面板开着时导航键照常，
             由订阅负责关闭）。 */
          if (settings !== undefined && !settings.isEnabled('quickswitch')) return
          if (window.__dshCtbQuickOpen === true) {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); return }
            if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(true); return }
            if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); move(1); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); move(-1); return }
            if (!e.metaKey && !e.altKey && e.key === 'Tab') {
              e.preventDefault(); e.stopPropagation()
              if (e.repeat === true && tabUp === false) return /* 开列表那一下的长按重复：不走位 */
              move(e.shiftKey ? -1 : 1); return
            }
            return
          }
          /* 桌面壳：Ctrl+Tab。普通浏览器把 Ctrl+Tab 留给了切标签页（页面收不到
             keydown），Ctrl+`（Backquote）为全模式等效唤出键——桌面 / 浏览器 /
             PWA 通吃，web 与 desktop 混用时只记一把键；面板内的 Tab/↑↓/Enter/
             Esc 导航两种环境一致。 */
          const ctrlTab = e.ctrlKey && !e.metaKey && !e.altKey && e.key === 'Tab'
          const ctrlBackquote = e.ctrlKey && !e.metaKey && !e.altKey && e.key === '`'
          if (ctrlTab || ctrlBackquote) {
            e.preventDefault(); e.stopPropagation()
            open()
          }
        }
        const onKeyUp = (e) => {
          if (window.__dshCtbQuickOpen !== true) return
          if (e.key === 'Tab') { tabUp = true; return }
          if (e.key === 'Control') {
            /* 焦点=当前：不退出，列表留驻继续浏览；动过才切走 */
            if (view[hi] !== undefined && view[hi] !== openCur) close(true)
          }
        }
        const onBlur = () => close(false)
        document.addEventListener('keydown', onKey, true)
        document.addEventListener('keyup', onKeyUp, true)
        window.addEventListener('blur', onBlur)
        /* 功能开关：运行中被关闭时立即收起面板（订阅广播驱动）。 */
        const stopFeatSync = settings !== undefined
          ? settings.subscribe(() => {
              if (!settings.isEnabled('quickswitch') && window.__dshCtbQuickOpen === true) close(false)
            })
          : null
        return () => {
          if (stopFeatSync !== null) stopFeatSync()
          document.removeEventListener('keydown', onKey, true)
          document.removeEventListener('keyup', onKeyUp, true)
          window.removeEventListener('blur', onBlur)
          close(false)
          delete window.__dshCtbQuickSwitch
          window.__dshCtbQuick = false
        }
      }, 'quick-switcher: ctrl+tab palette')
    }
    return { init }
  },
})
