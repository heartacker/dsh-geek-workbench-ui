;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.settings.js',
  factory() {
    /* ============ 设置模块：功能开关（注册表 + 持久化 + 订阅广播）============
       设计要点：
       - 只存「关闭集」（off: [...]）：新功能天然默认开，未知 id 读取时忽略
         （前向兼容），localStorage 不可用 / JSON 损坏 → 回退全默认，绝不锁死 UI；
       - v1.3 旧散键（dsh-ctb-notify / dsh-ctb-wscolor）一次性迁移：新键存在
         即以新键为准（旧键保留不删，降级安全）；
       - subscribe 广播：消费者（client.js 中央应用器、chunk 模块守卫）即时
         响应开关变化——绝大多数开关即时生效，无需刷新；
       - defOff: true 的功能「默认关」：用户没动过（stamps 无意见）时视为
          关闭——用于「让位官方 / 内建能力」类开关，保证未配置 = 原始兜底；
       - instant: false 的功能（如 mobile）只能启动期判定，面板标注「刷新生效」；
       - 命令面板（Ctrl+Shift+P）与设置中心本身不进注册表：兜底找回入口，
         任何组合都不能把用户锁在外面。 */
    const STORAGE_KEY = 'dsh-ctb-features'
    const LEGACY_KEYS = { notify: 'dsh-ctb-notify', 'ws-color': 'dsh-ctb-wscolor' }

    const GROUPS = [
      { id: 'ui', zh: '界面', en: 'Interface' },
      { id: 'interact', zh: '交互', en: 'Interaction' },
      { id: 'func', zh: '功能', en: 'Features' },
    ]

    /* 功能注册表：加新功能就在这里加一项（client.js 中央应用器按 id 接线）。
       requires: 依赖的另一功能 id（如工作区按钮依赖 Tab 条）——
       依赖关闭时本功能视为关闭，但自身开关状态保留。 */
    const FEATURES = [
      { id: 'titlebar', group: 'ui', instant: true,
        zh: '标题栏控件条', en: 'Titlebar control strip',
        descZh: '顶栏右侧按钮组：侧栏、手机访问、主题、菜单、通知、设置',
        descEn: 'Right-aligned control cluster: sidebars, phone access, theme, menu, bell, settings' },
      { id: 'tabs', group: 'ui', instant: true,
        zh: '会话 Tab 条', en: 'Session tab bar',
        descZh: '三区模型标签条：运行 → 完成 → 已读，含折叠候传区',
        descEn: 'Three-zone session tabs: running → done → read, with overflow' },
      { id: 'ws-button', group: 'ui', instant: true, requires: 'tabs',
        zh: '工作区按钮', en: 'Workspace button',
        descZh: 'Tab 条最前的工作区下拉，快速切换本区会话（依赖 Tab 条）',
        descEn: 'Workspace dropdown at the front of the tab bar (requires tabs)' },
      { id: 'outline', group: 'ui', instant: true,
        zh: '对话轮次大纲', en: 'Turn outline',
        descZh: '左缘「大纲」把手与 Ctrl+Shift+O：📌 图钉固定时嵌入聊天左侧（聊天列右移让位不遮挡），悬停速览；一问一答、拼音过滤、含代码筛选',
        descEn: 'Outline rail with hover peek; pin (📌) docks beside the chat (Ctrl+Shift+O), pinyin filter' },
      { id: 'sidebar-status', group: 'ui', instant: true,
        zh: '侧栏状态圈行尾化', en: 'Sidebar status dots',
        descZh: '官方侧栏会话行的运行状态圈挪到行尾，树干对齐',
        descEn: 'Move sidebar status dots to row ends for tree alignment' },
      { id: 'ws-fold', group: 'ui', instant: true,
        zh: '工作区折叠按钮', en: 'Workspace tree collapse',
        descZh: '左栏「工作区」标题行搜索钮左边补「折叠」钮：一键收起全部已展开的工作区分组（再点恢复折叠前状态），官方三钮原位不动',
        descEn: 'Adds a collapse-all button left of the sidebar Workspaces search that folds every expanded group (click again to restore)' },
      { id: 'composer-row', group: 'ui', instant: true,
        zh: '输入工具行不换行', en: 'Single-line composer toolbar',
        descZh: '窄卡上官方会把片段 / 模型 / 发送折到第二行——改回单行：先逐级收纳（片段收成图标、间距收紧），真放不下行内横滑兜底，永不折行',
        descEn: 'Keep the composer toolbar on one line on narrow cards: the snippet button collapses to its icon and gaps tighten first, extreme narrow scrolls instead of wrapping' },
      { id: 'win-title', group: 'ui', instant: true,
        zh: '窗口标题同步', en: 'Window title sync',
        descZh: '窗口标题跟随当前会话名',
        descEn: 'Keep the window title in sync with the current session' },
      { id: 'tb-drag', group: 'ui', instant: true,
        zh: '标题栏空白区拖拽', en: 'Blank-area window drag',
        descZh: '会话头整行与控件条 / Tab 条的空白处都能拖动窗口（官方只在 macOS 开放整行契约，Windows 只留 40px 顶带）；关闭回到官方原状',
        descEn: 'Drag the window from the conversation header row and blank spots of the control/tab bars (officially macOS-only; Windows ships a 40px caption band); off restores stock behavior' },
      /* hidden: 开关项不在设置中心功能页出现（标签栏细节设置统一住在
         工作区下拉「设置」组）；注册表机制照旧——持久化 / 订阅广播 /
         命令面板入口与 isEnabled 判定全部保留。 */
      { id: 'ws-color', group: 'ui', instant: true, hidden: true,
        zh: '标签工作区色标', en: 'Tab workspace colors',
        descZh: '按工作区给标签分配低饱和顶条色（开关在工作区下拉「设置」组）',
        descEn: 'Per-workspace accent colors on tabs (toggle lives in the workspace dropdown)' },
      { id: 'quickswitch', group: 'interact', instant: true,
        zh: 'Ctrl+Tab 快速切换器', en: 'Quick switcher',
        descZh: '会话速切面板：拼音全拼 / 首字母 / 原文模糊过滤',
        descEn: 'Fuzzy session switcher with pinyin matching' },
      { id: 'snippets', group: 'interact', instant: true,
        zh: 'Prompt 片段库', en: 'Prompt snippets',
        descZh: 'Ctrl+Shift+K 可编辑片段库；输入框打 / 呼出官方斜杠菜单选片段，Enter 原位插入',
        descEn: 'Editable snippet library (Ctrl+Shift+K); type / to pick snippets from the native slash menu' },
      { id: 'input-history', group: 'interact', instant: true,
        zh: '输入历史与草稿', en: 'Input history & drafts',
        descZh: '↑↓ 翻最近 50 条已发消息，切会话自动存 / 恢复草稿',
        descEn: 'Arrow-key history recall and per-session drafts' },
      { id: 'chatwidth', group: 'func', instant: true,
        zh: '聊天宽度', en: 'Chat width',
        descZh: '五档对话宽度（默认 / 1080 / 1200 / 1440 / 全宽），默认档即原生行为',
        descEn: 'Five-step conversation width; Default is native behavior' },
      { id: 'notify', group: 'func', instant: true,
        zh: '通知中心', en: 'Notification center',
        descZh: '铃铛、监控面板、系统通知、提示音与 Alt+N 待交互跳转',
        descEn: 'Bell, monitor panel, system notifications, sounds and Alt+N' },
      { id: 'export', group: 'func', instant: true,
        zh: '会话快照导出', en: 'Conversation export',
        descZh: '一键导出当前对话 Markdown、复制最后一条完整回答',
        descEn: 'Export conversation as Markdown, copy the last reply' },
      { id: 'chat-fold', group: 'func', instant: true,
        zh: '问答折叠', en: 'Message folding',
        descZh: '长消息自动折叠为预览框，会话头一键全部折叠 / 展开',
        descEn: 'Fold long messages into previews; collapse or expand all' },
      { id: 'switch', group: 'func', instant: true,
        zh: '服务器切换（换心）', en: 'Server switcher',
        descZh: '连接中心下半分区：一键把窗口切到其他 DSH 实例（清单存 ~/.dsh/server-switcher.json），对方页面出现「返回」胶囊',
        descEn: 'Switch the window to another DSH instance from the connect center; a return pill appears on the target page' },
      { id: 'official-first', group: 'func', instant: true,
        zh: '官方能力优先（连接中心）', en: 'Prefer official connection features',
        descZh: '检测到官方「远程连接」时，连接中心收起临时 token 二维码并引导到官方入口（设置 → 远程连接：一次性二维码 / 配对批准）；内网转发、稳定收藏设备钥匙与授权接入保留，官方缺席 / 地址回环 / 关闭开关时自动回到本插件全套',
        descEn: 'When the official Remote connection plugin is present, the connect center hides the temporary QR/link and points to Settings → Remote connection (one-time QR / pairing); the LAN forwarder, stable device keys and access approvals stay, and the full panel returns when the official plugin is absent, loopback-only, or the toggle is off' },
      { id: 'module-diag', group: 'func', instant: true,
        zh: '客户端模块诊断', en: 'Client module diagnostics',
        descZh: '设置中心「诊断」页签：列出页面客户端模块装载失败项并支持一键重试（手机长按输入药丸、会话头 ⚙ 设置抽屉或地址加 #dsh-ctb-diag 打开）',
        descEn: 'Diagnostics tab in the settings center: failed client module loads with one-tap retry (long-press the mobile pill, the mobile settings sheet, or open #dsh-ctb-diag)' },
      { id: 'nextlan-yield', group: 'func', instant: true, defOff: true,
        zh: '连接中心让位内建 LAN HTTPS', en: 'Yield connect center to built-in LAN HTTPS',
        descZh: 'DSH NEXT 桌面壳开启内建「局域网 HTTPS」后，临时 token 二维码收起、改显示桌面局域网直连链接（首次需信任桌面导出的 CA 证书）。默认关=原始兜底：转发器与临时码照常；内网转发、稳定收藏与授权接入始终保留',
        descEn: 'When the DSH NEXT desktop shell runs its built-in LAN HTTPS, hide the temporary QR and show the shell direct LAN link instead (trust the exported CA first). Default off: forwarder and temporary QR stay; the LAN forwarder, stable device keys and access approvals always remain' },
      { id: 'mobile-swipe', group: 'func', instant: true,
        zh: '移动端边缘滑动', en: 'Mobile edge swipes',
        descZh: '手机浏览器左缘右滑开左栏、右缘左滑开右栏，中部快甩直开；有栏开着时反向横滑（任意位置）关闭',
        descEn: 'Edge swipes and quick flicks open either sidebar on touch phones; swiping against an open panel closes it from anywhere' },
      { id: 'mobile', group: 'func', instant: false,
        zh: '移动端沉浸阅读', en: 'Mobile immersive reading',
        descZh: '手机触屏沉浸模式与软键盘防遮挡（刷新后生效）',
        descEn: 'Immersive reading on touch devices (reload to apply)' },
    ]
    const REGISTRY = new Map(FEATURES.map(f => [f.id, f]))

    /* localStorage 访问全兜底：隐私模式 / node 测试环境不可用时走内存态。 */
    const lsGet = (key) => { try { return localStorage.getItem(key) } catch { return null } }
    const lsSet = (key, val) => { try { localStorage.setItem(key, val) } catch { /* 内存态兜底 */ } }
    const lsDel = (key) => { try { localStorage.removeItem(key) } catch { /* 忽略 */ } }

    /* 读「关闭集 + 逐键时间戳」：新键存在即以新键为准（损坏 → 全默认）；
       新键不存在 → 一次性迁移旧散键（'off' → 关闭），并把迁移结果固化。
       stamps = 每个被改过键的最近意见时间——跨端同步逐键 LWW 的本地时钟
       （旧格式无 stamps → 全 0，远端意见直接胜出，天然前向兼容）。 */
    const readStored = () => {
      const raw = lsGet(STORAGE_KEY)
      if (raw !== null) {
        try {
          const parsed = JSON.parse(raw)
          if (parsed !== null && typeof parsed === 'object' && Array.isArray(parsed.off)) {
            const off = parsed.off.filter(x => typeof x === 'string' && REGISTRY.has(x))
            const stamps = {}
            if (parsed.stamps !== null && typeof parsed.stamps === 'object' && !Array.isArray(parsed.stamps)) {
              for (const [k, v] of Object.entries(parsed.stamps)) {
                if (REGISTRY.has(k) && Number.isFinite(v)) stamps[k] = v
              }
            }
            return { off, stamps }
          }
        } catch { /* 损坏 → 全默认 */ }
        return { off: [], stamps: {} }
      }
      const off = []
      for (const [id, key] of Object.entries(LEGACY_KEYS)) {
        if (REGISTRY.has(id) && lsGet(key) === 'off') off.push(id)
      }
      return { off, stamps: {} }
    }
    const persist = () => lsSet(STORAGE_KEY, JSON.stringify({ off: [...disabled], stamps }))

    const stored0 = readStored()
    let disabled = new Set(stored0.off)
    let stamps = { ...stored0.stamps }
    if (lsGet(STORAGE_KEY) === null && disabled.size > 0) persist()

    /* 尽力判定文案语言：非 zh 开头的 navigator.language 用英文，其余中文。 */
    const lang = () => {
      try {
        const nav = typeof navigator === 'object' && navigator !== null
          ? navigator
          : (typeof window === 'object' && window !== null ? window.navigator : undefined)
        const tag = nav?.language ?? ''
        return typeof tag === 'string' && tag !== '' && !tag.toLowerCase().startsWith('zh') ? 'en' : 'zh'
      } catch { return 'zh' }
    }

    const listeners = new Set()
    const notify = (id) => {
      for (const cb of listeners) {
        try { cb(id) } catch { /* 单个消费者异常不影响其他 */ }
      }
    }

    /* isEnabled：未知 id 一律 true（前向兼容）；requires 链不满足视为关闭。 */
    const isEnabled = (id) => {
      const f = REGISTRY.get(id)
      if (f === undefined) return true
      if (f.requires !== undefined && !isEnabled(f.requires)) return false
      /* defOff（默认关）：从未被用户动过（无意见时间戳）= 关；一旦 toggle
         过（开或关都算意见）即按常规关闭集语义走。 */
      if (f.defOff === true && !disabled.has(id) && !Object.prototype.hasOwnProperty.call(stamps, id)) return false
      return !disabled.has(id)
    }
    const setEnabled = (id, on) => {
      if (!REGISTRY.has(id)) return
      const want = on === true
      /* 同值判定用「有效状态」（含 defOff 默认关语义）：defOff 功能从未动过
         时 off 集虽是开、有效却是关——此时 setEnabled(true) 不是同值早退，
         必须落意见时间戳，否则永远开不起来。 */
      if (want === (isEnabled(id) === true)) return
      if (want) disabled.delete(id)
      else disabled.add(id)
      stamps[id] = Date.now()
      persist()
      schedulePush()
      notify(id)
    }
    const toggle = (id) => setEnabled(id, !isEnabled(id))
    const reset = () => {
      /* 重置也是意见：被清掉的键打上时间戳，胜过远端更早的 off。 */
      const ts = Date.now()
      for (const id of disabled) stamps[id] = ts
      disabled = new Set()
      /* defOff 功能回到出厂默认关：清掉「被打开过」的意见时间戳。 */
      for (const f of FEATURES) {
        if (f.defOff === true) delete stamps[f.id]
      }
      persist()
      schedulePush()
      for (const key of Object.values(LEGACY_KEYS)) lsDel(key)
      notify(null)
    }
    const reload = () => {
      const stored = readStored()
      disabled = new Set(stored.off)
      stamps = { ...stored.stamps }
      notify(null)
    }
    const subscribe = (cb) => {
      listeners.add(cb)
      return () => { listeners.delete(cb) }
    }

    /* ── 跨端同步：功能开关是「服务级观点」，同一服务两端（origin 分区
       各有一份 localStorage，端口漂移桌面自己都丢）口径应一致。经宿主
       路由 /titlebar-tools/prefs 落同一份（与片段库同构）：
       - 推送：本地改动 600ms 防抖 POST 全量意见（id → { off, ts }）；
       - 拉取：resync() GET → 逐键 last-write-wins（远端 ts 严格更新才
         采纳；并集会复活已关的键，故不用），合并落盘 + 广播 null，合并
         期间回声抑制（不回推）；宿主为空且本地有意见时播种；
       - 时机：启动 + 设置面打开（无跨端推送通道，两端不同时开着改是
         常态）；fetch 失败静默——本地仍是事实源（离线纯本地）。
       时钟偏移：分钟级无害（旧意见偶尔获胜，下次改动自会纠正）。 ── */
    let syncPushTimer = 0
    let suppressPush = false
    const schedulePush = () => {
      if (suppressPush) return
      if (syncPushTimer !== 0) clearTimeout(syncPushTimer)
      syncPushTimer = setTimeout(() => {
        syncPushTimer = 0
        const opinions = {}
        for (const [id, ts] of Object.entries(stamps)) opinions[id] = { off: disabled.has(id), ts }
        try {
          void fetch('/titlebar-tools/prefs', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ prefs: opinions }),
          }).catch(() => { /* 失败静默 */ })
        } catch { /* fetch 不可用：纯本地 */ }
      }, 600)
    }
    const applyRemote = (remote) => {
      const next = new Set(disabled)
      for (const [id, op] of Object.entries(remote)) {
        if (!REGISTRY.has(id) || op === null || typeof op !== 'object') continue
        const ts = Number(op.ts)
        if (!Number.isFinite(ts) || ts <= (stamps[id] ?? 0)) continue
        stamps[id] = ts
        const wantOff = op.off === true
        if (wantOff) next.add(id)
        else next.delete(id)
      }
      disabled = next
      persist()
      notify(null)
    }
    const resync = async () => {
      try {
        const response = await fetch('/titlebar-tools/prefs', { cache: 'no-store' })
        if (response.ok !== true) return
        const data = await response.json()
        if (data === null || typeof data !== 'object') return
        const remote = data.prefs
        if (remote === null || remote === undefined) {
          /* 宿主还没有意见：本地有则播种过去。 */
          if (Object.keys(stamps).length > 0) schedulePush()
          return
        }
        if (typeof remote !== 'object' || Array.isArray(remote)) return
        suppressPush = true
        try { applyRemote(remote) } finally { suppressPush = false }
        /* 本地存在宿主没有 / 更新的意见（如离线时改过）：补推一次。 */
        let localNewer = false
        for (const [id, ts] of Object.entries(stamps)) {
          const r = remote[id]
          if (!(r !== null && typeof r === 'object' && Number.isFinite(r.ts) && r.ts >= ts)) { localNewer = true; break }
        }
        if (localNewer) schedulePush()
      } catch { /* 静默：本地仍是事实源 */ }
    }

    const label = (f) => f[lang()]
    const desc = (f) => f['desc' + (lang() === 'en' ? 'En' : 'Zh')]
    const groupLabel = (g) => g[lang()]

    return { STORAGE_KEY, FEATURES, GROUPS, isEnabled, setEnabled, toggle, reset, reload, resync, subscribe, lang, label, desc, groupLabel }
  },
})
