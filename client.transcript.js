;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.transcript.js',
  factory(require) {
    /* ================== 会话转录采集引擎（transcript）==================
       大纲 / 快照导出 / 复制回答 / 问答折叠 共用的唯一采集层：
       官方聊天 DOM → 规范化行 → 按轮分组。
       只认官方 data 属性（构建 class 名带哈希不可依赖）——官方聊天渲染器
       （dsh-client-ui-chat）给每行打：
       - data-chat-turn：轮次号（同号 = 同一轮：用户输入 + 它的全部回答），
         每个流_seat 行都有；RunningStatus 等非行元素没有；
       - data-chat-flow-kind：行类型（user / steering / assistant-step /
         tool-call / turn-process / turn-tail / context / model-retry /
         turn-error…），过程分组行（ChatGroupSeat）没有；
       - data-chat-group-part：AI 步骤分区（reasoning / response）；
       - data-chat-anchor-key / data-chat-flow-key：稳定身份；
       - data-chat-group-key：过程分组行标记。
       官方改版时只修这一个文件。 */
    function collectRows(root) {
      const rows = []
      for (const el of (root ?? document).querySelectorAll('[data-chat-turn]')) {
        rows.push({
          el,
          kind: el.getAttribute('data-chat-flow-kind') ?? '',
          part: el.getAttribute('data-chat-group-part') ?? '',
          turn: el.getAttribute('data-chat-turn') ?? '',
          group: el.hasAttribute('data-chat-group-key'),
          anchor: el.getAttribute('data-chat-anchor-key')
            ?? el.getAttribute('data-chat-flow-key') ?? '',
          /* 惰性：折叠扫描高频跑、用不到文本；大纲 / 导出才取。
             textContent 而非 innerText：display:none 的官方折叠行也有
             全文，且避免逐行强制回流。 */
          get text() { return (el.textContent ?? '').trim() },
        })
      }
      return rows
    }
    /* 按轮分组：turn → 该轮全部行（保持 DOM 顺序）；无轮次号的行不进组。
       一个 assistant-step 节点最多拆两行——reasoning 行 + response 行
       （官方分组器所为），「AI 正式回答」数 response 行即对。 */
    function groupTurns(rows) {
      const turns = new Map()
      for (const row of rows) {
        if (row.turn === '') continue
        let list = turns.get(row.turn)
        if (list === undefined) { list = []; turns.set(row.turn, list) }
        list.push(row)
      }
      return turns
    }
    /* 文本轮次（大纲树 / Markdown 导出 / 复制回答共用，保留历史语义）：
       跳过 turn-process（「工作了 X」折叠钮）/ turn-tail（操作行）/
       reasoning 分区（推理归官方过程折叠）与空行；
       user / steering 记「用户」，assistant-step 记「助手」。 */
    function collectConversationTurns(root) {
      const turns = []
      for (const row of collectRows(root)) {
        if (row.kind === 'turn-process' || row.kind === 'turn-tail') continue
        if (row.kind === 'assistant-step' && row.part === 'reasoning') continue
        const text = row.text
        if (text.length === 0) continue
        const role = row.kind === 'user' || row.kind === 'steering' ? 'user'
          : row.kind === 'assistant-step' ? 'assistant' : ''
        turns.push({ el: row.el, role, text, turn: row.turn, hasCode: row.el.querySelector('pre, code') !== null })
      }
      if (turns.length > 0) return turns
      /* 回退：非 chat 目标（无轮次标注）沿用直接子块扫描。 */
      const scrollEl = (root ?? document).querySelector?.('[data-conversation-scroll]') ?? null
      if (scrollEl === null) return []
      const chatRoot = scrollEl.querySelector('[data-conversation-content]') ?? scrollEl
      const blocks = [...chatRoot.children]
        .filter(el => !el.hasAttribute('data-composer-seat') && (el.textContent ?? '').trim().length > 0)
      return blocks.map(el => ({
        el,
        role: '',
        turn: '',
        text: (el.textContent ?? '').trim(),
        hasCode: el.querySelector('pre, code') !== null,
      }))
    }
    return { collectRows, groupTurns, collectConversationTurns }
  },
})
