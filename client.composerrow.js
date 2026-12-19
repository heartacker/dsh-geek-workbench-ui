;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.composerrow.js',
  factory() {
    /* ============ 输入工具行不换行（composer-row）============
       官方 composer 工具行（InputBar 的 .row）天生 flex-wrap: wrap：
       控件自然宽超过行宽时，右组（片段 / 模型位 / 录音 / 发送）整体折到
       第二行。官方测量器只负责把模型位收成图标（data-model-compact），
       注释明说「若连图标也放不下，仍允许换行」——本插件给行里加了
       「片段」触发钮，恰好常把窄卡推过这条线，于是窄窗口 / 窄聊天列下
       工具行永远是两行。

       本模块改回单行，收纳次序：
       1. flex-wrap: nowrap 永不折行；两组 flex:none 不收缩——官方
          CSS 注释写明左组收缩会让芯片叠上模型位，折行没了它就只剩
          这条坏路，直接堵死；
       2. 行自身就是 inline-size 容器（官方为 PermissionSelect 的
          @container 收纳而设），借同一容器做逐级收纳：≤640px 片段钮
          收成纯图标（自家按钮、自有类名，动它最安全），≤500px 行与
          各组间距再收紧一档；
       3. 真放不下的极端窄卡：行内横向滚动兜底（滚动条隐藏，视觉仍是
          单行），控件全部仍可达——绝不折行、绝不叠压。

       选择器契约：官方 data-composer-card 钩子 + CSS modules「hash_原名」
       的类名后缀稳定性（编译器保证后缀即源类名），行是卡片直接子节点
       且 class 恰以 _row 结尾（clsx 单类）。活动面板接管工具行时
       trailing 换挂 _trailingActive 后缀，$="_trailing" 不再命中、
       官方 flex:1 原样生效，另补一条显式规则双保险。全部纯 CSS、
       零观察器零测量循环；官方改版最多回退原生换行，不会损坏。 */
    const CSS = [
      /* 单行化：永不折行 + 横向滚动兜底（滚动条隐藏）。 */
      '[data-composer-card] > [class$="_row"] {',
      '  flex-wrap: nowrap;',
      '  overflow-x: auto;',
      '  scrollbar-width: none;',
      '}',
      '[data-composer-card] > [class$="_row"]::-webkit-scrollbar { display: none }',
      /* 两组都不收缩：宁可滚动也不压扁左组（防芯片叠压模型位）。 */
      '[data-composer-card] > [class$="_row"] > [class$="_tools"],',
      '[data-composer-card] > [class$="_row"] > [class$="_trailing"] {',
      '  flex: none;',
      '}',
      /* 活动面板（录音等）接管时右组恢复伸展；此时类名后缀已是
         _trailingActive，上一条规则天然失配，这条是显式双保险。 */
      '[data-composer-card] > [class$="_row"] > [class$="_trailingActive"] {',
      '  flex: 1 1 auto;',
      '}',
      /* 收纳一级（≤640px）：片段钮收成纯图标。 */
      '@container (width <= 640px) {',
      '  [data-composer-card] .dsh-ctb-snip-trigger { gap: 3px; padding: 0 7px; }',
      '  [data-composer-card] .dsh-ctb-snip-trigger-label { display: none; }',
      '}',
      /* 收纳二级（≤500px）：行距与组内间距收紧一档（官方 560px 档之后）。 */
      '@container (width <= 500px) {',
      '  [data-composer-card] > [class$="_row"] { gap: 8px; }',
      '  [data-composer-card] > [class$="_row"] > [class$="_tools"],',
      '  [data-composer-card] > [class$="_row"] > [class$="_modes"],',
      '  [data-composer-card] > [class$="_row"] > [class$="_trailing"],',
      '  [data-composer-card] [class$="_standardControls"] { gap: 6px; }',
      '}',
    ].join('\n')

    const init = (ctx, settings) => {
      ctx.effect(() => {
        /* HMR 自愈：清掉上次装载滞留的残根样式。 */
        for (const ghost of document.querySelectorAll('style[data-ctb-composer-row]')) ghost.remove()
        const styleEl = document.createElement('style')
        styleEl.setAttribute('data-plugin', 'dsh-geek-workbench-ui')
        styleEl.setAttribute('data-ctb-composer-row', '')
        styleEl.textContent = CSS
        document.head.appendChild(styleEl)
        /* 开关即时生效：关 = 样式表整张禁用，回官方原生换行。 */
        const apply = () => {
          try { styleEl.disabled = settings.isEnabled('composer-row') === false } catch { /* 保持现状 */ }
        }
        apply()
        const off = settings.subscribe(apply)
        return () => { try { off() } catch { /* 已失效不追究 */ } styleEl.remove() }
      }, 'composer-row: single-line styles')
    }

    return { init, CSS }
  },
})