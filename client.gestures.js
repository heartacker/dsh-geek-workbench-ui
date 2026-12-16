;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.gestures.js',
  factory() {
    /* ============ 移动端边缘滑动手势（mobile-swipe）============
       手机浏览器 / PWA（鸿蒙、安卓、iOS 等触屏环境）上，滑动直接开合侧栏。
       状态机（关闭优先，任何时刻至多一个动作）：
       - 双栏皆净 → 开栏：左缘右滑 / 页面中部快甩右滑 = 开左侧栏（官方抽屉）；
         右缘左滑 / 中部快甩左滑 = 开右侧栏；
       - 有栏开着 → 只关闭、不再开：与开着的栏反向的横滑（任意位置、含
         面板自己的内容上）关闭它——右栏在窄屏近乎全屏、盖住边缘区，必须
         能在面板上滑回去；方向不对的滑动一律不动作，绝不在开着的栏上再
         叠开另一栏（v1.22.0 初版会在右栏上再叠左栏抽屉，且起手豁免过严
         导致「右栏打不开回不去」，本版一并修掉）；
       - 豁免宽严随「本次触控能做什么」决定：只可能关闭时放宽（面板上满
         是会话行 / 按钮，起手即响应）；中部起手在双栏皆净时额外避让交互
         元件；边缘区是刻意的导航手势带，输入控件 / composer 不豁免——
         新建会话页输入卡居中且横穿边缘条，避让会让整页开不出侧栏；滑杆 /
         官方弹层 / 本插件浮层 / 横向可滚区（代码块、终端）任何情形都
         让位原生行为；
       - 全程 passive 观察式：不 preventDefault、不改官方布局，开合走官方
         服务（左栏 ctx.layout.toggleSidebar，与抽屉蒙层点击同路；右栏
         ctx.sidebarRight.toggleExpanded，与 Ctrl+Alt+B 同路；官方面板头
         部也有 data-sidebar-right-toggle 收起按钮兜底）。已核对官方
         dsh-client-ui-layout / sidebar-right bundle：无任何 touch 手势，
         不会二次触发；
       - 与系统手势共存：最外 18px 不参与（让给鸿蒙 / 安卓的边缘返回与
         浏览器历史侧滑），18–100px 内起手算边缘手势（慢拖可用）；触发要求
         横向位移显著占优（边缘 ≥1.25×、中部 ≥2.4×纵向分量），纵向滚动带横向
         漂移不会误触；有栏开着时中部同按边缘档（关栏是高频动作，不应
         比开栏更费劲）；触发轻震动反馈（无振动能力静默跳过）；
       - 仅 (pointer: coarse) and (max-width: 768px) 生效（与移动端沉浸
         同一判定）；设置中心「移动端边缘滑动」开关逐次触控即时生效。 */
    const init = (ctx, settings) => {
      ctx.effect(() => {
        const mq = window.matchMedia('(pointer: coarse) and (max-width: 768px)')

        /* 起手区间与触发距离：距屏幕左/右缘 18–100px 内起手 = 边缘手势
           （最外 18px 让给系统返回），横向位移 ≥40px 触发、慢拖可用；
           中部只认快甩：≥80px、横向 ≥2.4 倍纵向、≤400ms（长按拖选光标
           不会误触）；有栏开着时全屏都是关闭目标，中部同按边缘档判定
           （无快甩门槛）——v1.29.4 灵敏度调优：门槛整体放宽，关栏
           不再需要快甩。 */
        const EDGE_ZONE = 100
        const SYSTEM_EDGE = 18
        const EDGE_DIST = 40
        const EDGE_RATIO = 1.25
        const FLICK_DIST = 80
        const FLICK_RATIO = 2.4
        const FLICK_MS = 400

        /* 任何情形都不参与手势的触点：输入控件（横拖是移动光标 / 选词）、
           原生横向滑杆、官方弹层（菜单 / 对话框 / 列表）、输入区、本插件
           全部浮层（控件条 / Tab 条 / 面板 / 药丸 / 返回胶囊）。 */
        const SKIP_BASE = [
          'input', 'textarea', 'select',
          '[contenteditable="true"]', '[contenteditable=""]',
          '[role="slider"]', '[role="dialog"]', '[role="menu"]', '[role="listbox"]',
          '[data-composer-seat]',
          '[class*="dsh-ctb-"]', '.dsh-ss-panel', '.dsh-mob-pill',
        ].join(', ')
        /* 双栏皆净时中部起手额外避让交互元件：屏幕中部的按钮上一甩开栏
           容易违背预期；边缘区贴着屏边、按钮本就罕至，不做这层避让。 */
        const SKIP_FLICK = SKIP_BASE + ', button, a, label, [role="button"], [role="menuitem"], [role="tab"]'
        /* 边缘区窄豁免：贴边起手是刻意的导航手势，不再避让输入控件——
           composer 座（data-composer-seat）是包住输入卡的整块 div，在
           新建会话页横穿边缘条，避让会让那一片起手全部无效；仍让位
           滑杆 / 官方弹层 / 本插件浮层。 */
        const SKIP_EDGE = [
          '[role="slider"]', '[role="dialog"]', '[role="menu"]', '[role="listbox"]',
          '[class*="dsh-ctb-"]', '.dsh-ss-panel', '.dsh-mob-pill',
        ].join(', ')

        /* 左栏三态：官方 frame 元素同挂 data-sidebar-collapsed（关）与
           data-sidebar-drawer（抽屉模式标记）。两属性都缺 = 布局未水合 /
           非抽屉环境 → 返回 unknown，手势一律不动作——绝不能把「未知」
           当「开着」：未水合时一次左缘反滑就会误开抽屉。 */
        const leftState = () => {
          if (document.querySelector('[data-sidebar-collapsed]') !== null) return 'collapsed'
          if (document.querySelector('[data-sidebar-drawer]') !== null) return 'open'
          return 'unknown'
        }
        /* 右栏服务未挂载（无当前会话面）时返回 null：与标题栏按钮同守卫，
           未挂载时左右滑动都不动作。 */
        const rightSvc = () => ctx.sidebarRight.mounted.getSnapshot() === undefined ? null : ctx.sidebarRight
        const rightExpanded = () => {
          const svc = rightSvc()
          return svc !== null && svc.isExpanded() === true
        }
        const buzz = () => { try { navigator.vibrate?.(8) } catch { /* 无振动能力 */ } }

        /* 起手元素存在横向可滚祖先（auto/scroll，如代码块 / 终端 / Tab 条）→
           原生横向滚动优先，本手势让位。 */
        const inHScroll = (start) => {
          for (let el = start, depth = 0; el !== null && depth < 10; el = el.parentElement, depth++) {
            if (el === document.documentElement) return false
            /* 会话滚动器是纵滚容器（overflow-y:auto 使 overflow-x 计算为
               auto）：英雄卡等内容偶发的几像素横向溢出会让整页手势失效，
               纵滚容器不做横向让位；真正的横向滚动区（代码块等）都在它
               内层、更先命中。 */
            if (el.hasAttribute('data-conversation-scroll')) continue
            if (el.scrollWidth > el.clientWidth + 8) {
              const ox = getComputedStyle(el).overflowX
              if (ox === 'auto' || ox === 'scroll') return true
            }
          }
          return false
        }

        /* 一次触控的跟踪态：起手时定区（left/right/mid）与豁免，move 只做
           几何计算；handled 保证一次触控至多触发一个动作。 */
        let track = null

        const onTouchStart = (e) => {
          track = null
          if (!mq.matches || !settings.isEnabled('mobile-swipe')) return
          if (e.touches.length !== 1) return /* 双指 = 捏合缩放，不参与 */
          const target = e.target
          if (!(target instanceof Element)) return
          const t = e.touches[0]
          const x0 = t.clientX
          const vw = window.innerWidth
          let zone = 'mid'
          if (x0 >= SYSTEM_EDGE && x0 <= EDGE_ZONE) zone = 'left'
          else if (x0 >= vw - EDGE_ZONE && x0 <= vw - SYSTEM_EDGE) zone = 'right'
          /* 有栏开着 → 本次触控只可能关闭，豁免放宽（面板上满是会话行 /
             按钮，不放宽就滑不回去）；双栏皆净 → 中部起手额外避让交互
             元件，边缘区照旧。 */
          const panelOpen = leftState() === 'open' || rightExpanded()
          /* 边缘区（left/right）用窄豁免：起手即认，输入控件不挡导航手势；
             中部沿用原两档（关栏放宽 / 开栏避让）。 */
          if (target.closest(zone === 'mid' ? (panelOpen ? SKIP_BASE : SKIP_FLICK) : SKIP_EDGE) !== null) return
          if (inHScroll(target)) return
          track = { id: t.identifier, x0, y0: t.clientY, t0: performance.now(), zone, panelOpen, handled: false }
        }

        const onTouchMove = (e) => {
          const s = track
          if (s === null || s.handled || e.touches.length !== 1) return
          const t = e.touches[0]
          if (t.identifier !== s.id) return
          const dx = t.clientX - s.x0
          const dy = t.clientY - s.y0
          const adx = Math.abs(dx)
          const ady = Math.abs(dy)
          const edge = s.zone !== 'mid'
          /* 门槛取档：边缘起手或有栏开着（关闭是唯一可能动作，全屏都是
             关闭目标）→ 边缘档，短距宽容慢拖；双栏皆净的中部 → 快甩档。 */
          const easy = edge || s.panelOpen === true
          if (adx < (easy ? EDGE_DIST : FLICK_DIST)) return
          if (adx <= ady * (easy ? EDGE_RATIO : FLICK_RATIO)) return
          if (!easy && performance.now() - s.t0 > FLICK_MS) return
          s.handled = true
          const dir = dx > 0 ? 1 : -1
          const svc = rightSvc()
          const rightOpen = svc !== null && svc.isExpanded() === true
          /* 关闭优先：任意区域、任意起手，反方向横滑先关开着的栏。 */
          if (dir > 0 && rightOpen) {
            svc.toggleExpanded()
            buzz()
            return
          }
          if (dir < 0 && leftState() === 'open') {
            ctx.layout.toggleSidebar()
            buzz()
            return
          }
          /* 有栏开着但方向不是它的关闭方向 → 不动作：绝不在开着的栏上
             再开另一栏（防套娃）。 */
          if (leftState() === 'open' || rightOpen) return
          /* 双栏皆净 → 开栏：右滑开左栏（左缘 / 中部），左滑开右栏
             （右缘 / 中部）；对侧缘起手的同向滑动不跨侧开栏。 */
          if (dir > 0) {
            if (s.zone !== 'right' && leftState() === 'collapsed') {
              ctx.layout.toggleSidebar()
              buzz()
            }
          } else if (s.zone !== 'left' && svc !== null && !svc.isExpanded()) {
            svc.toggleExpanded()
            buzz()
          }
        }

        const onTouchEnd = () => { track = null }

        /* capture：官方层若对 touchstart 调 stopPropagation 也不致失联；
           passive：纯观察，绝不阻塞滚动 / 缩放。touch 事件的目标始终是
           起手元素，豁免判定一次即可。 */
        const opts = { capture: true, passive: true }
        document.addEventListener('touchstart', onTouchStart, opts)
        document.addEventListener('touchmove', onTouchMove, opts)
        document.addEventListener('touchend', onTouchEnd, opts)
        document.addEventListener('touchcancel', onTouchEnd, opts)

        return () => {
          document.removeEventListener('touchstart', onTouchStart, opts)
          document.removeEventListener('touchmove', onTouchMove, opts)
          document.removeEventListener('touchend', onTouchEnd, opts)
          document.removeEventListener('touchcancel', onTouchEnd, opts)
          track = null
        }
      }, 'mobile-swipe: edge swipe to toggle sidebars')
    }

    return { init }
  },
})
