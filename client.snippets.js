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
    /* ---- 跨端同步（宿主半同源路由）----
       localStorage 仍是本地即时层（离线可用、写不打断）；启动拉服务端
       合并（并集去重，两端各有新增全保留），任何保存 = 本地写 + 防抖
       推送。桌面 127.0.0.1:<port> 与手机 10.x.x.x:<port> 的 localStorage
       互不相通，但两者 fetch('/titlebar-tools/snippets') 落到同一个宿主
       路由（手机经 geekui 转发器代理，Host 已规范化）——库从此跟宿主走。
       fetch 失败（老宿主 / 未认证 / 离线）静默退回本地模式。 */
    const SNIP_SYNC_URL = '/titlebar-tools/snippets'
    /** 并集合并（纯函数）：key = title+'\u0000'+text；先 a 后 b 补差集，
        各自内部保序。edited 同名片段会两版并存——冲突交给用户删一份。 */
    const snMergeSnippets = (a, b) => {
      const seen = new Set()
      const out = []
      for (const s of [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]) {
        if (s === null || typeof s !== 'object') continue
        if (typeof s.title !== 'string' || typeof s.text !== 'string') continue
        if (s.title === '' || s.text === '') continue
        const key = s.title + '\u0000' + s.text
        if (seen.has(key)) continue
        seen.add(key)
        out.push({ title: s.title, text: s.text, category: snCategoryOf(s) })
      }
      return out
    }
    let snPushTimer = null
    const snPushRemote = (list) => {
      if (snPushTimer !== null) clearTimeout(snPushTimer)
      snPushTimer = setTimeout(() => {
        snPushTimer = null
        try {
          void fetch(SNIP_SYNC_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ snippets: list }),
          }).catch(() => { /* 离线 / 老宿主：本地已存，静默 */ })
        } catch { /* 忽略 */ }
      }, 600)
    }
    const snPullRemote = async () => {
      try {
        const res = await fetch(SNIP_SYNC_URL, { cache: 'no-store' })
        if (!res.ok) return
        const data = await res.json()
        if (!Array.isArray(data?.snippets)) return
        const remote = data.snippets
        const local = loadSnippets()
        if (remote.length === 0) {
          /* 服务端无库（首次）：把本地现状（含默认播种）推上去建库。 */
          if (local.length > 0) snPushRemote(local)
          return
        }
        const merged = snMergeSnippets(local, remote)
        const same = merged.length === local.length && merged.length === remote.length
        if (same) return
        try { localStorage.setItem(SNIP_KEY, JSON.stringify(merged)) } catch { /* 忽略 */ }
      } catch { /* 忽略 */ }
    }
    /* 片段库全量样式（trigger / 速选浮层 / 管理模态 / 窄屏紧凑）：
       主样式表只在桌面模式注入——触屏 / 窄屏下 client.js 模式判定提前返回，
       浮层若依赖主表就是裸 div（白底输入框、列表平铺、深色主题失效）。
       这份数据在 init 时随模块挂 <head>，双端生效、卸载即摘。 */
    const SNIP_CSS = `
.dsh-ctb-snip-bar { display: flex; gap: 6px; padding: 8px 12px; border-top: 1px solid var(--dsw-alias-border-l3) }
.dsh-ctb-snip-bar input {
  flex: 1; min-width: 0; padding: 4px 8px; border-radius: 5px;
  border: 1px solid var(--dsw-alias-border-l3); background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; outline: none;
}
.dsh-ctb-snip-bar button {
  flex: 0 0 auto; padding: 4px 10px; border: 0; border-radius: 5px;
  background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-bg-base);
  font: inherit; font-size: 12px; cursor: pointer;
}
/* ---- 片段库 · composer 工具行触发（conversation.input.right 槽位，
模型选择器左边）+ 锚定速选浮层（v1.10.0）---- */
.dsh-ctb-snip-trigger {
  display: inline-flex; align-items: center; gap: 5px;
  height: 28px; padding: 0 9px; border: 0; border-radius: 8px;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font: inherit; font-size: 12px; line-height: 1; cursor: pointer; white-space: nowrap;
  transition: color 140ms ease, background 140ms ease;
  -webkit-app-region: no-drag;
}
.dsh-ctb-snip-trigger:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dsh-ctb-snip-icon { display: inline-flex; flex: 0 0 auto; }
.dsh-ctb-snip-icon svg { display: block; width: 14px; height: 14px; }
.dsh-ctb-snip-trigger-label { flex: 0 0 auto; }
.dsh-ctb-snip-pop {
  position: fixed; z-index: 1180; width: 360px; max-width: calc(100vw - 16px);
  padding: 4px; display: flex; flex-direction: column;
  background: var(--dsw-alias-bg-base);
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 12px; box-shadow: 0 1px 2px rgba(0,0,0,.05), 0 12px 32px rgba(0,0,0,.13);
  font-family: var(--dsw-font-family);
  animation: dsh-snip-in 140ms cubic-bezier(0.2, 0.8, 0.3, 1);
  -webkit-app-region: no-drag;
}
@keyframes dsh-snip-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.dsh-ctb-snip-search {
  margin: 2px 2px 6px; height: 30px; padding: 0 9px; border-radius: 7px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; outline: none;
  transition: border-color 140ms ease, background 140ms ease;
}
.dsh-ctb-snip-search:focus { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-bg-base); }
.dsh-ctb-snip-search::placeholder { color: var(--dsw-alias-label-tertiary); }
.dsh-ctb-snip-list { flex: 0 1 auto; max-height: 38vh; overflow-y: auto; padding: 0 2px; }
.dsh-ctb-snip-row {
  display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box;
  padding: 7px 9px; border-radius: 7px; cursor: pointer;
  transition: background 100ms ease;
}
.dsh-ctb-snip-row:hover, .dsh-ctb-snip-row.hi { background: var(--dsw-alias-interactive-bg-hover); }
/* 标题 + 预览的行主区：桌面同行（标题 | 预览），手机折叠两行（见窄屏块）。 */
.dsh-ctb-snip-rowmain {
  flex: 1 1 auto; min-width: 0; display: flex; align-items: baseline; gap: 8px;
}
.dsh-ctb-snip-title {
  flex: 0 0 auto; max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 12.5px; font-weight: 600; color: var(--dsw-alias-label-primary);
}
.dsh-ctb-snip-text {
  flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-size: 12px; color: var(--dsw-alias-label-tertiary);
}
/* 行尾直发：占位小、默认隐性，悬停 / 触点显色——绝不抢行点击（插入）。 */
.dsh-ctb-snip-send {
  flex: 0 0 auto; width: 26px; height: 26px;
  display: inline-flex; align-items: center; justify-content: center;
  border: 0; border-radius: 7px; padding: 0;
  background: transparent; color: var(--dsw-alias-label-tertiary);
  cursor: pointer; transition: color 120ms ease, background 120ms ease;
}
.dsh-ctb-snip-send:hover { color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dsh-ctb-snip-send svg { display: block; }
.dsh-ctb-snip-empty { padding: 16px 8px; font-size: 12px; color: var(--dsw-alias-label-tertiary); text-align: center; }
.dsh-ctb-snip-foot {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 10px 5px; border-top: 0.5px solid var(--dsw-alias-border-l3); margin-top: 4px;
}
.dsh-ctb-snip-foot span { flex: 1 1 auto; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dsh-ctb-snip-foot button {
  border: 0; border-radius: 6px; padding: 3px 8px; background: transparent;
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; cursor: pointer;
  transition: color 120ms ease, background 120ms ease;
}
.dsh-ctb-snip-foot button:hover { color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-interactive-bg-hover); }
/* 速选页 / 新建页（两页互斥，[hidden] 必须压过 display:flex）。 */
.dsh-ctb-snip-pick { display: flex; flex-direction: column; }
.dsh-ctb-snip-pick[hidden] { display: none }
.dsh-ctb-snip-add { display: flex; flex-direction: column; gap: 6px; padding: 4px; }
.dsh-ctb-snip-add[hidden] { display: none }
.dsh-ctb-snip-field {
  height: 30px; padding: 0 9px; border-radius: 7px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary); font: inherit; font-size: 12.5px; outline: none;
  transition: border-color 140ms ease, background 140ms ease;
}
.dsh-ctb-snip-field:focus { border-color: var(--dsw-alias-state-business-primary); background: var(--dsw-alias-bg-base); }
.dsh-ctb-snip-field::placeholder { color: var(--dsw-alias-label-tertiary); }
.dsh-ctb-snip-area { height: auto; min-height: 58px; padding: 7px 9px; resize: vertical; line-height: 1.5; }
.dsh-ctb-snip-addrow { display: flex; align-items: center; gap: 6px; }
.dsh-ctb-snip-addrow .ghost {
  margin-right: auto; border: 0; border-radius: 6px; padding: 3px 8px; background: transparent;
  color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 11px; cursor: pointer;
  transition: color 120ms ease, background 120ms ease;
}
.dsh-ctb-snip-addrow .ghost:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.dsh-ctb-snip-addrow .primary {
  border: 0; border-radius: 6px; padding: 4px 14px;
  background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-bg-base);
  font: inherit; font-size: 12px; cursor: pointer;
}
.dsh-ctb-snip-addrow .primary:disabled { opacity: 0.5; cursor: default; }
/* 无命中时的「将关键词存为片段」行。 */
.dsh-ctb-snip-create {
  display: flex; align-items: center; gap: 6px; margin: 4px 2px 2px; padding: 7px 9px;
  border: 1px dashed var(--dsw-alias-border-l3); border-radius: 7px; cursor: pointer;
  font-size: 12px; color: var(--dsw-alias-label-secondary);
  transition: border-color 120ms ease, color 120ms ease, background 120ms ease;
}
.dsh-ctb-snip-create:hover { border-color: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-state-business-primary); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 6%, transparent); }
/* 分类筛选 chips（浮层顶栏）+ 新建页标题行 + 模态分类徽标。 */
.dsh-ctb-snip-cats { display: flex; gap: 4px; margin: 2px 2px 4px; overflow-x: auto; scrollbar-width: none; }
.dsh-ctb-snip-cats::-webkit-scrollbar { display: none }
.dsh-ctb-snip-cat {
  flex: 0 0 auto; height: 22px; padding: 0 10px; border: 0; border-radius: 11px;
  background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-tertiary);
  font: inherit; font-size: 11px; line-height: 1; cursor: pointer; white-space: nowrap;
  transition: color 120ms ease, background 120ms ease;
}
.dsh-ctb-snip-cat:hover { color: var(--dsw-alias-label-primary); }
.dsh-ctb-snip-cat.on {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, transparent);
  color: var(--dsw-alias-state-business-primary);
}
.dsh-ctb-snip-addhead { display: flex; gap: 6px; }
.dsh-ctb-snip-addhead .dsh-ctb-snip-field:first-child { flex: 1 1 auto; min-width: 0; }
.dsh-ctb-snip-catfield { flex: 0 0 92px; }

/* ---- 手机 / 窄屏紧凑形态（≤480px）----
   行改两行主区（标题 + 内容预览各一行，直发前看得到内容），底栏键盘
   提示隐藏（触屏无键盘），触点与字号加大（直发钮 34px 触标），浮层
   占满屏宽减边距、限高防没顶。 */
@media (max-width: 480px) {
  .dsh-ctb-snip-pop { width: calc(100vw - 16px); max-height: min(76vh, 620px); }
  .dsh-ctb-snip-list { max-height: 52vh; }
  .dsh-ctb-snip-foot span { display: none; }
  .dsh-ctb-snip-row { padding: 9px 11px; gap: 10px; }
  .dsh-ctb-snip-rowmain { flex-direction: column; align-items: stretch; gap: 2px; }
  .dsh-ctb-snip-title { max-width: 100%; font-size: 13.5px; }
  .dsh-ctb-snip-text { display: block; font-size: 11.5px; }
  .dsh-ctb-snip-foot button { padding: 7px 12px; font-size: 12px; }
  .dsh-ctb-snip-cat { height: 26px; padding: 0 12px; font-size: 12px; }
  .dsh-ctb-snip-send { width: 34px; height: 34px; border-radius: 9px; }
}
`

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
    /* init 注入的插件 ctx：直发用的 sessions 服务从这里来
       （client.js inject 已声明 sessions——cordis 铁律，未声明访问即抛）。 */
    let snCtx = null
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
      snPushRemote(list)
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

    /* ---- 片段直接发送（不进输入框，v1.26.0）----
       「有时候片段就是整条消息，发完就完事」：行尾 ▶ 一点即以当前会话
       官方通路发出——与自动继续同款（ctx.sessions.scope(sid).get(
       'conversation').send，mode=queue，失败落 promptError），排队 /
       空闲都安全，绝不碰输入框草稿。无当前会话（Hero 首页）退回插入
       输入框并说明。 */
    const SNIP_SEND_SVG = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M14 2 7.3 8.7M14 2 9.8 14l-2.5-5.3L2 6.2 14 2Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round"/></svg>'
    const snToast = (msg) => {
      const el = document.createElement('div')
      el.className = 'dsh-ctb-toast'
      el.textContent = msg
      document.body.appendChild(el)
      setTimeout(() => { el.remove() }, 2600)
    }
    const snCurrentSid = () => {
      try {
        const list = snCtx?.sessions?.list?.getSnapshot?.()
        if (list === undefined || list === null) return undefined
        let cur
        for (const id of list.ids) {
          if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) { cur = id; break }
        }
        if (cur !== undefined && list.byId[cur]?.origin === 'subagent') cur = list.byId[cur].parentId ?? cur
        return cur
      } catch { return undefined }
    }
    const sendSnippet = (text, title) => {
      const sid = snCurrentSid()
      if (sid === undefined) {
        insertSnippet(text)
        snToast('当前没有打开的会话——已填入输入框')
        return
      }
      try {
        const actx = snCtx.sessions.scope(sid)
        const conversation = actx === undefined ? undefined : actx.get('conversation')
        if (conversation === undefined || conversation === null || typeof conversation.send !== 'function') {
          snToast('发送失败：conversation 服务不可用')
          return
        }
        void Promise.resolve(conversation.send(text)).then(
          () => { snClosePopover(); snToast('已发送「' + title + '」') },
          (error) => { snToast('发送失败：' + String(error?.message ?? error)) },
        )
      } catch (error) { snToast('发送失败：' + String(error?.message ?? error)) }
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
      /* 悬停高亮 = 现有行切类，绝不重建列表：DOM 替换后 Chromium 会对
         光标下的新节点重发 mouseenter（指针不动也触发），重建 → 再触发 →
         再重建无限循环；人手点击的按下/抬起之间列表已换代多轮，click
         落到公共祖先上被吞——「× 删不掉片段」即此因（管理模态同款）。 */
      const paintHi = () => {
        const rows = listEl.children
        for (let i = 0; i < rows.length; i++) rows[i].classList.toggle('hi', i === hi)
      }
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
          const main = document.createElement('span')
          main.className = 'dsh-ctb-snip-rowmain'
          const title = document.createElement('span')
          title.className = 'dsh-ctb-snip-title'
          title.textContent = s.title
          const text = document.createElement('span')
          text.className = 'dsh-ctb-snip-text'
          text.textContent = s.text
          main.append(title, text)
          /* 行尾直发：一点即作为消息发出（当前会话），不碰输入框。 */
          const send = document.createElement('button')
          send.type = 'button'
          send.className = 'dsh-ctb-snip-send'
          send.title = '直接发送（当前会话）——不进输入框'
          send.setAttribute('aria-label', '直接发送「' + s.title + '」')
          send.innerHTML = SNIP_SEND_SVG
          send.addEventListener('click', (e) => { e.stopPropagation(); sendSnippet(s.text, s.title) })
          row.append(main, send)
          row.addEventListener('mouseenter', () => { if (hi !== idx) { hi = idx; paintHi() } })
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
      /* 锚定：横向贴触发按钮（浮层右缘 = 按钮右缘，向左展开，视口内
         钳制）——卡片宽度随聊天宽度档位变（全宽档整卡贴满窗口），贴
         卡片右缘会把浮层送到窗口最右、离按钮十万八千里；按钮在哪浮层
         就在哪，与档位彻底解耦。纵向仍贴输入卡片上缘（浮在整张输入卡
         上方，不遮 textarea 本体）；找不到卡片回退按钮顶。
         place 在每次 renderList 后重跑：先填列表再量高（首版 bug =
         拿空列表 85px 定位，列表填充后向下长高把按钮整个盖住），
         过滤收缩 / 展开时底边始终钉在锚上缘。 */
      const rect = anchor.getBoundingClientRect()
      let anchorRight = rect.right
      let anchorBottom = rect.top
      try {
        /* 0.3 起真「输入卡片」自带 data-composer-card 钩子（InputBar 的
           cardRef）——不能再拿 bar 槽位的 parentElement 当卡片：0.3 的
           composer 外面套了全宽 composerStack（含用量 pills 行），旧链取到
           全宽容器。钩子只取纵向（卡片顶）；横向恒用按钮，与宽度档位
           解耦。找不到卡片再回退旧父元素链，最后回退按钮锚定。 */
        const card = anchor.closest('[data-composer-card]')
          ?? (() => {
            const cardSlot = anchor.closest('[data-slot="conversation.composer.bar"]')
            return cardSlot !== null ? (cardSlot.parentElement ?? cardSlot) : null
          })()
        if (card !== null) {
          const cr = card.getBoundingClientRect()
          if (cr.width > 0 && cr.height > 0) { anchorBottom = cr.top }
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
      /* 悬停高亮 = 现有行切类（paintHi），绝不重建列表——无守卫的
         mouseenter+renderList 在 Chromium 下形成「重建→原地重发
         mouseenter→再重建」循环，点击落在换代节点上被吞：这就是
         「点 × 无法删除片段」的根因（1.26.1 修复）。 */
      const paintHi = () => {
        const rows = listEl.children
        for (let i = 0; i < rows.length; i++) rows[i].classList.toggle('hi', i === hi)
      }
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
          row.addEventListener('mouseenter', () => { if (hi !== idx) { hi = idx; paintHi() } })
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
        snCtx = ctx ?? null
        snSettings = settings ?? null
        /* 跨端同步：启动即拉服务端合并（功能开着才拉——关 = 端侧离线库；
           异步不阻塞 UI，晚到的合并结果在下次打开浮层 / 模态时生效——
           两处都现读 localStorage）。 */
        if (snFeatOn()) void snPullRemote()
        /* 槽位登记随插件 fiber 生命周期自动卸载；浮层是 body 级单例，
           fiber 卸载（关功能 / HMR）时兜底收掉。 */
        ctx.effect(() => snClosePopover, 'snippets: popover cleanup')
        /* 样式自注入（见 SNIP_CSS 注释）：init 即挂载，双端生效。 */
        ctx.effect(() => {
          const styleEl = document.createElement('style')
          styleEl.setAttribute('data-plugin', 'dsh-geek-workbench-ui-snippets')
          styleEl.textContent = SNIP_CSS
          document.head.appendChild(styleEl)
          return () => { styleEl.remove() }
        }, 'snippets: popover styles')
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
      /* 纯函数导出（测试用）：并集合并契约。 */
      merge: snMergeSnippets,
    }
  }
})
