;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.history.js',
  factory() {
    /* ============ 输入历史：↑↓ 行内移动优先、边界翻页 + 会话草稿 + 文本插入 ============
       事后验证法：不拦截——官方先移动光标，移动后若光标纵坐标未变
       （被第一行/最后一行挡住），才触发历史翻页。↑ 落行首，↓ 落行尾。
       历史 = 发送捕获（Enter 快照 + 清空确认），每会话 localStorage 50 条。 */

    const init = (ctx, settings) => {
      ctx.effect(() => {
        if (window.__dshCtbInputHistory === true) return /* 幽灵实例去重 */
        window.__dshCtbInputHistory = true
        const state = {
          composer: null, editor: null, sid: undefined,
          pointer: -1, draft: null, stack: [],
          pendingSent: undefined, lastSet: 0, nav: undefined,
        }
        const histKey = (sid) => 'dsh-ctb-input-hist:' + sid
        const loadStack = (sid) => {
          try {
            const v = JSON.parse(localStorage.getItem(histKey(sid)) || '[]')
            return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []
          } catch { return [] }
        }
        const saveStack = () => {
          try { localStorage.setItem(histKey(state.sid), JSON.stringify(state.stack.slice(0, 50))) } catch { /* 忽略 */ }
        }
        const currentSid = () => {
          const list = ctx.sessions.list.getSnapshot()
          for (const id of list.ids) {
            if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) return id
          }
          return undefined
        }
        const readComposerText = () => {
          try {
            const json = state.editor?.getEditorState().toJSON()
            const paras = json?.root?.children ?? []
            return paras.map(p => (p.children ?? []).map(c => c.text ?? '').join('')).join('\n')
          } catch { return state.composer?.textContent ?? '' }
        }
        /* 光标相对【首行文本顶】的纵向偏移——滚动/动画是公共位移，
           相减后不变；边界判定只看这个不变量。 */
        const firstLineTop = () => {
          const el = state.composer
          if (el === null) return null
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          let top = Number.POSITIVE_INFINITY
          while (walker.nextNode()) {
            const r = document.createRange()
            r.selectNodeContents(walker.currentNode)
            for (const rect of r.getClientRects()) {
              if (rect.width === 0 && rect.height === 0) continue
              if (rect.top < top) top = rect.top
            }
          }
          return top === Number.POSITIVE_INFINITY ? null : top
        }
        const caretY = () => {
          try {
            /* 空编辑器：无文本节点，firstLineTop 无锚 → 光标必在第一行 */
            if (firstLineTop() === null) return 0
            const sel = window.getSelection()
            if (sel === null || sel.rangeCount === 0) return null
            const r = sel.getRangeAt(0)
            let rect = r.getBoundingClientRect()
            if (rect.height === 0 && rect.top === 0 && rect.left === 0) {
              const r2 = document.createRange()
              if (r.startContainer.nodeType === 3 && r.startOffset > 0) {
                r2.setStart(r.startContainer, r.startOffset - 1)
                r2.setEnd(r.startContainer, r.startOffset)
              } else if (r.startContainer.nodeType === 3 && r.startContainer.length > r.startOffset) {
                r2.setStart(r.startContainer, r.startOffset)
                r2.setEnd(r.startContainer, r.startOffset + 1)
              } else {
                const host = r.startContainer.nodeType === 3 ? r.startContainer.parentElement : r.startContainer
                if (host === null) return null
                r2.selectNodeContents(host)
              }
              rect = r2.getBoundingClientRect()
            }
            const base = firstLineTop()
            if (base === null) return null
            return rect.top - base
          } catch { return null }
        }
        const setText = (text, caretTo) => {
          const ed = state.editor
          if (ed === null) return
          try {
            const json = ed.getEditorState().toJSON()
            const root = json?.root
            if (root && Array.isArray(root.children)) {
              const paras = String(text).split('\n').map(line => ({
                type: 'paragraph',
                children: line.length > 0 ? [{ type: 'text', text: line }] : [],
              }))
              root.children = paras.length > 0 ? paras : [{ type: 'paragraph', children: [] }]
              ed.setEditorState(ed.parseEditorState(JSON.stringify(json)))
              state.lastSet = Date.now()
            }
          } catch { /* 忽略 */ }
          queueMicrotask(() => {
            try {
              state.composer?.focus()
              const walker = document.createTreeWalker(state.composer, NodeFilter.SHOW_TEXT)
              const nodes = []
              while (walker.nextNode()) nodes.push(walker.currentNode)
              const sel = window.getSelection()
              if (sel === null || nodes.length === 0) return
              const range = document.createRange()
              if (caretTo === 'end') {
                const last = nodes[nodes.length - 1]
                range.setStart(last, last.length)
              } else {
                range.setStart(nodes[0], 0)
              }
              range.collapse(true)
              sel.removeAllRanges()
              sel.addRange(range)
            } catch { /* 光标放置失败：默认即可 */ }
          })
        }
        const navigate = (dir) => {
          try {
            if (dir < 0) {
              if (state.pointer === -1) {
                if (state.stack.length === 0) return
                state.draft = readComposerText()
                state.pointer = 0
                setText(state.stack[0], 'start')
                return
              }
              const k = state.pointer + 1
              if (k >= state.stack.length) return
              state.pointer = k
              setText(state.stack[k], 'start')
              return
            }
            if (state.pointer === -1) return
            const k = state.pointer - 1
            if (k < 0) {
              state.pointer = -1
              setText(state.draft ?? '', 'end')
              state.draft = null
              return
            }
            state.pointer = k
            setText(state.stack[k], 'end')
          } catch { /* 忽略 */ }
        }
        const composerMenuOpen = () => {
          try {
            return document.querySelector(
              '[data-trigger-menu], [role="listbox"][aria-activedescendant], [data-composer-card] [role="listbox"]',
            ) !== null
          } catch { return false }
        }
        const onKeyDown = (e) => {
          if (!settings.isEnabled('input-history')) return
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          if (e.isComposing || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return
          const y = caretY()
          if (y === null) return
          const token = {}
          state.nav = { dir: e.key === 'ArrowUp' ? -1 : 1, y, token }
          setTimeout(() => {
            const nav = state.nav
            if (nav === undefined || nav.token !== token) return
            state.nav = undefined
            const y1 = caretY()
            if (y1 !== null && Math.abs(y1 - nav.y) > 1) return
            if (composerMenuOpen()) return
            navigate(nav.dir)
          }, 0)
        }
        const onEnter = (e) => {
          if (!settings.isEnabled('input-history')) return
          if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return
          if (e.isComposing) return
          const txt = readComposerText().trim()
          if (txt.length > 0) state.pendingSent = { text: txt, at: Date.now() }
        }
        /* 会话级草稿自动保存与恢复（按 sid 存 localStorage，发送后自动清空） */
        const draftKey = (sid) => 'dsh-ctb-draft:' + sid
        let draftTimer = 0
        const saveDraft = (sid, text) => {
          if (sid === undefined) return
          try {
            if (text.trim().length === 0) localStorage.removeItem(draftKey(sid))
            else localStorage.setItem(draftKey(sid), text)
          } catch { /* 忽略 */ }
        }
        const loadDraft = (sid) => {
          if (sid === undefined) return ''
          try { return localStorage.getItem(draftKey(sid)) || '' } catch { return '' }
        }
        const restoreDraftIfEmpty = (sid) => {
          if (!settings.isEnabled('input-history')) return
          if (sid === undefined || state.editor === null) return
          const saved = loadDraft(sid)
          if (saved.length === 0) return
          setTimeout(() => {
            if (state.sid !== sid || state.editor === null) return
            if (readComposerText().trim().length === 0) setText(saved, 'end')
          }, 80)
        }
        window.__dshCtbInsertText = (snippet) => {
          bind()
          if (state.editor === null) return
          const cur = readComposerText()
          const next = cur.trim().length > 0 ? cur + '\n' + snippet : snippet
          setText(next, 'end')
          saveDraft(state.sid, next)
        }
        const onInput = () => {
          if (!settings.isEnabled('input-history')) return
          try {
            if (state.pointer !== -1 && Date.now() - state.lastSet > 300) {
              state.draft = readComposerText()
              state.pointer = -1
            }
            if (draftTimer !== 0) clearTimeout(draftTimer)
            const sid = state.sid
            draftTimer = setTimeout(() => {
              draftTimer = 0
              if (state.sid === sid) saveDraft(sid, readComposerText())
            }, 250)
          } catch { /* 忽略 */ }
        }
        const bind = () => {
          const el = document.querySelector('[data-lexical-editor]')
          if (el === state.composer) return
          if (state.composer !== null) {
            state.composer.removeEventListener('keydown', onKeyDown, true)
            state.composer.removeEventListener('keydown', onEnter, true)
            state.composer.removeEventListener('input', onInput, true)
          }
          state.composer = el
          state.editor = el?.__lexicalEditor ?? null
          if (el !== null) {
            el.addEventListener('keydown', onKeyDown, true)
            el.addEventListener('keydown', onEnter, true)
            el.addEventListener('input', onInput, true)
          }
          state.sid = currentSid()
          state.stack = state.sid !== undefined ? loadStack(state.sid) : []
          state.pointer = -1
          state.draft = null
          restoreDraftIfEmpty(state.sid)
        }
        const poll = setInterval(() => {
          try {
            bind()
            if (state.composer === null) return
            const now = Date.now()
            if (state.pendingSent !== undefined) {
              if (readComposerText().length === 0) {
                if (now - state.pendingSent.at < 3000 && state.sid !== undefined) {
                  if (state.stack[0] !== state.pendingSent.text) {
                    state.stack.unshift(state.pendingSent.text)
                    state.stack = state.stack.slice(0, 50)
                    saveStack()
                  }
                  saveDraft(state.sid, '')
                }
                state.pendingSent = undefined
                state.pointer = -1
              } else if (now - state.pendingSent.at > 3000) {
                state.pendingSent = undefined
              }
            }
            if (readComposerText().length === 0 && state.pointer !== -1 && now - state.lastSet > 400) {
              state.pointer = -1
            }
          } catch { /* 轮询失败：下轮再试 */ }
        }, 400)
        const listStop = ctx.sessions.list.subscribe(() => {
          const sid = currentSid()
          if (sid !== state.sid) {
            if (state.sid !== undefined && state.editor !== null) saveDraft(state.sid, readComposerText())
            state.sid = sid
            state.stack = sid !== undefined ? loadStack(sid) : []
            state.pointer = -1
            state.draft = null
            restoreDraftIfEmpty(sid)
          }
        })
        return () => {
          clearInterval(poll)
          if (draftTimer !== 0) clearTimeout(draftTimer)
          delete window.__dshCtbInsertText
          window.__dshCtbInputHistory = false
          if (typeof listStop === 'function') listStop()
          if (state.composer !== null) {
            state.composer.removeEventListener('keydown', onKeyDown, true)
            state.composer.removeEventListener('keydown', onEnter, true)
            state.composer.removeEventListener('input', onInput, true)
          }
        }
      }, 'input-history: recall with arrow keys')
    }

    return { init }
  },
})
