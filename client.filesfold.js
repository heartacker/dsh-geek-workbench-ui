;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.filesfold.js',
  factory() {
    /* ============ 工作区折叠按钮（官方文件树搜索行尾注入） ============
       官方工作区（dsh-client-ui-sidebar-files）的文件树挂在文档预览旁时，
       搜索行只有三个工具钮——搜索设置、显示隐藏、清空；「收起文件树」的
       开关（NavigatorToggle，data-files-navigator-toggle）却住在预览头部
       最右端，从树这边要横跨整个预览才能点到。本模块在搜索行尾注入第
       4 个按钮：点击 = 找到本面板的官方开关代为点击（官方通路
       actions.shown，收起后焦点落回开关，与 Esc 收起同款），树即刻收起。

       实现要点：
       - 纯 DOM 观察：MutationObserver 盯 body 增删（rAF 合并去抖），
         只认 aside[data-files-navigator][data-files-navigator-mode]——
         带 mode 标记 = 预览侧的树（push / overlay / fill）；「files」页
         的树无 mode 标记、整页即树，没有「收起」语义，不注入；
       - 开关定位：从树往上爬，第一层含 data-files-navigator-toggle 的
         祖先就是预览根（PreviewFrame：头部与内容行同住）——绝不越过
         预览根去点别的面板 / 分栏的开关；
       - 视觉零偏差：按钮类名运行时克隆同行「显示隐藏」钮（css module
         哈希随构建变，克隆即跟随），图标克隆官方开关里的文件夹 SVG
         （克隆不到给线性兜底）；
       - React 共存：按钮插进 React 管理的搜索行（清空钮之前），React
         增删自己的子节点不会动外来节点；树重挂 / 换预览时按钮随宿主
         子树消亡，观察器下一批自动重注（幂等：行内已有即跳过）；
       - 设置中心「工作区折叠按钮」开关即时生效（关 = 摘按钮停观察，
         开 = 重扫）；HMR 自愈：effect 起手清掉上次装载的残根。 */
    const init = (ctx, settings) => {
      ctx.effect(() => {
        /* 预览侧文件树（files 页的树不带 mode 标记，整页即树，无收起语义）。 */
        const NAV_SEL = 'aside[data-files-navigator][data-files-navigator-mode]'
        const BTN_ATTR = 'data-ctb-files-fold'
        const BTN_SEL = '[' + BTN_ATTR + ']'
        /* 克隆不到官方文件夹图标时的线性兜底。 */
        const FALLBACK_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M1.8 3.4h4.3l1.4 1.9h6.7v7.3H1.8z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>'

        /* HMR 自愈：清掉上次装载（effect 中途抛错）滞留的残根按钮。 */
        for (const stale of document.querySelectorAll(BTN_SEL)) stale.remove()

        /* 本面板的官方开关：从树往上爬，逐层找 data-files-navigator-toggle。
           预览根（头部 + 内容行）是第一个含开关的祖先——预览不嵌套、
           分栏各自成根，命中的必是本面板自己的开关。 */
        const findToggle = (nav) => {
          for (let scope = nav.parentElement; scope !== null && scope !== document.documentElement; scope = scope.parentElement) {
            for (const t of scope.querySelectorAll('[data-files-navigator-toggle]')) {
              if (t.isConnected) return t
            }
          }
          return null
        }

        let raf = 0
        const scan = () => {
          raf = 0
          if (!settings.isEnabled('ws-fold')) return
          for (const nav of document.querySelectorAll(NAV_SEL)) {
            /* 搜索行 = 搜索输入的直接父容器（搜索栏常驻于预览侧树）。 */
            const input = nav.querySelector('[data-files-search]')
            const field = input === null ? null : input.parentElement
            if (field === null) continue
            if (field.querySelector(BTN_SEL) !== null) continue /* 已注入（幂等） */
            const eye = field.querySelector('[data-files-show-hidden]')
            if (eye === null) continue
            const toggle = findToggle(nav)
            if (toggle === null) continue /* 开关未上屏：等下一批 DOM 变更再试 */
            const btn = document.createElement('button')
            btn.type = 'button'
            btn.setAttribute(BTN_ATTR, '')
            btn.title = '折叠工作区（隐藏文件树）'
            btn.setAttribute('aria-label', btn.title)
            /* 类名克隆官方工具钮：随官方 css module 哈希，样式天然同源；
               克隆不到时靠全局兜底样式不至于裸奔。 */
            if (typeof eye.className === 'string' && eye.className !== '') btn.className = eye.className
            const icon = toggle.querySelector('svg')
            btn.innerHTML = icon !== null ? icon.outerHTML : FALLBACK_ICON
            btn.addEventListener('click', () => {
              const ownerNav = btn.closest('[data-files-navigator]')
              if (ownerNav === null) return
              const target = findToggle(ownerNav)
              if (target === null) { btn.remove(); return }
              /* 先把焦点交给开关再代点：树收起后焦点稳定落在预览头部的
                 开关上（与官方 Esc 收起的焦点移交同款）；预览被 fill 盖住
                 时 focus 静默失败，无碍 click。 */
              try { target.focus({ preventScroll: true }) } catch { /* 忽略 */ }
              target.click()
            })
            /* 插在「清空」钮之前：清空钮随查询有无增删（React append 到
               行尾），本钮位置恒定在「显示隐藏」与「清空」之间。 */
            field.insertBefore(btn, field.querySelector('[data-files-search-clear]'))
          }
        }
        const schedule = () => {
          if (raf !== 0) return
          raf = requestAnimationFrame(scan)
        }

        /* 观察器随开关启停：关闭时摘掉全部注入钮并停观察，重开即重扫。 */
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
      }, 'titlebar-tools: files fold')
    }

    return { init }
  },
})
