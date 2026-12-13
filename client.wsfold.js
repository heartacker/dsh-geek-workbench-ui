;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.wsfold.js',
  factory() {
    /* ============ 工作区折叠按钮（左栏「工作区」标题行注入第 4 钮） ============
       官方左栏「工作区」区块（dsh-client-ui-workspace）标题行右侧只有
       三个钮——搜索 / 视图选项 / 添加工作区。树状列表（工作区分组树）
       展开多了想一眼看全貌，只能逐行点折叠。本模块在标题行注入第 4 个
       「折叠」钮，VS Code 资源管理器式：**一键收起全部已展开的分组行，
       再点恢复到折叠前的展开状态**——不隐藏任何内容，只切树的开合。

       位置契约：**插在搜索钮左边**——标题行是 justify-content:flex-end
       的 flex 行，新钮作为搜索槽的前一个兄弟插入，「🔍 ≈ +」三个官方钮
       的相对位置与顺序原样保留（用户习惯不动）。

       实现要点：
       - 官方通路驱动：官方工作区分组行自带
         [role="treeitem"][data-row-key="workspace:<键>"][aria-expanded]，
         且**点击行本身即切换展开**（ProjectRow onClick=onToggle）——
         折叠 = 依文档序逐行 click（父行先折，子行随父卸载，后续 click
         落在游离节点上是无害 no-op）；恢复 = 按记住的行键，对当下
         aria-expanded="false" 的同键行逐行 click。绝不碰官方 store；
       - 折叠集只存内存（页面活着即可恢复；刷新 / 换模式后按钮回
         「可折叠」态，与官方树的真实状态对齐）；
       - 挂点全用官方留好的稳定 data 钩子：标题行
         data-sidebar-workspace-header、列表区 data-sidebar-list-area
         （css module 哈希类一律不碰，抗官方重新打包）；
       - 不塞进 .headerActions：其 max-width:60px + overflow:hidden 是
         搜索展开动画的收拢空间，第 4 钮必被裁；插在标题行层、搜索槽
         之前，搜索展开时本钮仍可见可点；
       - 视觉零偏差：按钮类名运行时克隆官方「添加工作区」钮
         （css.iconButton，hover / 尺寸 / 颜色全同源），图标自带线性
         chevron，折叠态 CSS 旋转 180°；
       - React 共存：标题行的官方子节点（标签 / 搜索槽 / 按钮组）按
         条件 reconcile，不动外来插入节点；区块重挂（语言切换 / HMR）
         观察器下一批自动重注（幂等：行内已有即跳过）；宽窄互切可能把
         官方节点插到本钮与搜索槽之间——扫描带位置守卫自动搬回；
       - 可见性：窄条（rail）模式标题行无搜索框、列表区无工作区分组行
         （未就绪 / 平铺模式 / 搜索结果态）→ 本钮暂隐，条件恢复即复现；
       - 设置中心「工作区折叠」开关即时生效（关 = 摘按钮，开 = 重扫）；
         HMR 自愈：effect 起手清残根。 */
    const init = (ctx, settings) => {
      ctx.effect(() => {
        const HEADER_SEL = '[data-sidebar-workspace-header]'
        const AREA_SEL = '[data-sidebar-list-area]'
        const ROW_SEL = '[data-row-key^="workspace:"]'
        const BTN_ATTR = 'data-ctb-ws-fold'
        const BTN_SEL = '[' + BTN_ATTR + ']'
        /* 线性 chevron（向上 = 收起分组）；折叠态 CSS 旋 180° 变向下。 */
        const ICON = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.5 9.8 8 5.3l4.5 4.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>'

        /* 折叠前的展开行键集（null = 当前是展开态，可折叠）。 */
        let rememberedKeys = null

        /* HMR 自愈：清掉上次装载滞留的残根按钮。 */
        for (const stale of document.querySelectorAll(BTN_SEL)) stale.remove()

        const listAreaOf = (scope) => {
          const header = scope.closest !== undefined ? scope.closest(HEADER_SEL) : scope
          if (header === null || header.parentElement === null) return null
          return header.parentElement.querySelector(':scope > ' + AREA_SEL)
        }

        const applyVisual = (btn) => {
          const collapsed = rememberedKeys !== null
          btn.toggleAttribute('data-collapsed', collapsed)
          btn.title = collapsed ? '展开分组（恢复折叠前的展开状态）' : '折叠全部分组'
          btn.setAttribute('aria-label', btn.title)
          btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true')
        }

        /* 展开中的工作区分组行（文档序：父行先于子行）。 */
        const expandedRows = (area) => [...area.querySelectorAll('[role="treeitem"]' + ROW_SEL + '[aria-expanded="true"]')]
        const rowsByKey = (area) => {
          const map = new Map()
          for (const row of area.querySelectorAll('[role="treeitem"]' + ROW_SEL)) {
            map.set(row.getAttribute('data-row-key'), row)
          }
          return map
        }

        let raf = 0
        const scan = () => {
          raf = 0
          if (!settings.isEnabled('ws-fold')) return
          for (const header of document.querySelectorAll(HEADER_SEL)) {
            /* 插入锚 = 搜索槽（搜索输入框所在的标题行直接子节点）。 */
            const input = header.querySelector('input')
            const existing = header.querySelector(BTN_SEL)
            /* 列表区从标题行反查（标题行与列表区同为区块根的子节点）——
               绝不能从「已注入的按钮」反查：首次注入时按钮尚不存在。 */
            const area = listAreaOf(header)
            const hasRows = area !== null && area.querySelector('[role="treeitem"]' + ROW_SEL) !== null
            if (input === null || !hasRows) {
              /* 窄条（rail）/ 列表未就绪 / 平铺与搜索态：暂隐，条件恢复即复现。 */
              if (existing !== null) existing.style.display = 'none'
              continue
            }
            let slot = input
            while (slot.parentElement !== null && slot.parentElement !== header) slot = slot.parentElement
            if (slot.parentElement !== header) continue
            if (existing !== null) {
              /* 位置守卫：React 重挂官方子节点（宽窄互切重挂标签等）可能
                 插到本钮与搜索槽之间——不在搜索槽前一位就搬回去。 */
              if (existing.nextElementSibling !== slot) header.insertBefore(existing, slot)
              existing.style.display = ''
              continue
            }
            /* 类名克隆源 = 标题行最后一个官方按钮（宽态「添加工作区」，
               css.iconButton）：hover / 几何 / 配色全同源。 */
            const anchor = [...header.querySelectorAll('button')].at(-1)
            if (anchor === undefined) continue
            const btn = document.createElement('button')
            btn.type = 'button'
            btn.setAttribute(BTN_ATTR, '')
            if (typeof anchor.className === 'string' && anchor.className !== '') btn.className = anchor.className
            btn.innerHTML = ICON
            btn.addEventListener('click', () => {
              const region = listAreaOf(btn)
              if (region === null) return
              if (rememberedKeys === null) {
                /* 折叠：快照当前展开行键 → 依文档序逐行点击（父先折、
                   子随父卸载，落空的 click 是无害 no-op）。 */
                const rows = expandedRows(region)
                if (rows.length === 0) return
                rememberedKeys = rows.map(row => row.getAttribute('data-row-key'))
                for (const row of rows) row.click()
              } else {
                /* 恢复：对折叠前展开、当下收起的行逐行点击。 */
                const map = rowsByKey(region)
                for (const key of rememberedKeys) {
                  const row = map.get(key)
                  if (row !== undefined && row.getAttribute('aria-expanded') === 'false') row.click()
                }
                rememberedKeys = null
              }
              applyVisual(btn)
            })
            /* 搜索钮左边：搜索槽之前的兄弟位置，官方三钮原位不动。 */
            header.insertBefore(btn, slot)
            applyVisual(btn)
          }
        }
        const schedule = () => {
          if (raf !== 0) return
          raf = requestAnimationFrame(scan)
        }

        /* 观察器随开关启停：关闭时摘掉注入钮，重开即重扫。 */
        let observer = null
        const syncObserver = () => {
          const want = settings.isEnabled('ws-fold')
          if (want && observer === null) {
            observer = new MutationObserver(schedule)
            observer.observe(document.body, { childList: true, subtree: true })
            schedule()
          } else if (!want && observer !== null) {
            observer.disconnect()
            observer = null
            if (raf !== 0) { cancelAnimationFrame(raf); raf = 0 }
            rememberedKeys = null
            for (const b of document.querySelectorAll(BTN_SEL)) b.remove()
          }
        }
        const stopSettings = settings.subscribe(syncObserver)
        syncObserver()

        return () => {
          if (observer !== null) observer.disconnect()
          stopSettings()
          if (raf !== 0) cancelAnimationFrame(raf)
          for (const b of document.querySelectorAll(BTN_SEL)) b.remove()
        }
      }, 'titlebar-tools: ws fold')
    }

    return { init }
  },
})
