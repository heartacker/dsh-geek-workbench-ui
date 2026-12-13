;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.autocontinue.js',
  factory() {
    /* ============ 输出截断自动继续（auto-continue）============
       官方行为：输出达到 token 上限时本轮收尾，并在对话尾部合成一条
       turn-max-tokens 通知行（div[role=status]：「已达到输出 token 上限 /
       发送"继续"可让模型接着输出」）。本模块监控该通知行并自动补发：
       - 触发条件（全部满足）：设置开启；正在观看的会话；通知行是观察期
         内新出现且贴近内容末尾（翻旧史懒加载出的历史通知不触发）；会话
         空闲（不 running / 未移除 / 打开态 / 非子智能体 / 无待提交）；输入
         框无草稿且最近 8 秒无敲键（用户在打字 = 想自己说话，绝不代发——
         但「聚焦」本身不算打字：官方 composer 发送后焦点常驻输入框，滞留
         焦点不是意图信号，只认 composer 内真实的 keydown / input 事件）；
       - 发送通路与官方 forge 插件同款：ctx.sessions.scope(sid)
         .get('conversation').send('继续')——原文进对话当用户消息，与手动
         发送完全同路（mode=queue，失败落 promptError）；
       - 防误触发新鲜度：① 会话切换 / 首次绑定时，把距内容末尾远的
         已存在通知行（翻旧史懒加载的历史通知）记「旧」，贴着末尾的保持
         可触发——重启 / 重开页面正好停在截断处是最需要继续的场景，每个
         绑定至多触发一次（宿主 ctbTurnEnd 投影可用时按其截断时间复核
         5 分钟新鲜度，与后台通路同规则）；② 通知行必须贴近滚动内容末尾；
       - 守卫暂不满足不吞通知：通知行进「待决」而非即记「已消费」——被
         敲键 / 空闲守卫拦下的通知保持待决、每轮重试，直至发送成功 /
         新轮开跑（已被人工续上）/ 超过 5 分钟时效 / 沉底成历史；运行中
         新挂载的通知直接记旧（其截断已被排队消息续上）；
       - 防循环：同一会话连续自动继续最多 10 次（仅发送成功才计数）；
         轮次正常收尾（转空闲且无可续通知）、切会话即清零；到顶只提示
         一次，手动发送可接着跑；
       - 延迟 1.6s 发送，发送前复核全部守卫——延迟窗口内用户打字 / 会话
         恢复运行 / 切会话都静默取消（取消后通知仍待决，停手即续）；
       - 通知识别不硬编码文案：优先经 ctx.locale.bind('chat') 实时取
         message.maxTokens / .hint 的当前语言官方译文（随界面语言与官方
         改词自动跟随，未命中 key 自动剔除），官方 8 语标题仅作老运行时
         无 locale 服务时的兜底；
         - 后台会话监控（v1.27.0 重写 / v1.29.3 加固）：旧通路（v1.23.0）读
           projectionsBySession 并用 binding()/scope() 取会话与发送——但
           后台会话没有存活 scope（两者只借用已有 generation、从不物
           化），空闲判定恒假、发送拿不到 conversation，后台「继续」从未
           真正发出过。新通路：① 触发 = ctx.uiSession.sessionStatus
           （官方 tab 徽标同款全局状态线 api-session/status，广播每个
           会话的 running 变化、不依赖视图）——后台会话 running→false
           的瞬间即「一轮收尾」；② 判定 = ctbTurnEnd 投影：轻读
           （refreshProjections，未装载过的会话是新鲜 RPC）优先，store
           陈旧（曾播种 / 开过视图）则经 sessions.using 打开会话实读
           （binding.session.projections 的 faceOf 与列表 store 双源，
           按 fold 的 time 取最新——using 打开会话时宿主随 open 基线
           下发全部客户端可见投影，ctbTurnEnd 必在其中）；③ 发送同经
           sessions.using（后台会话唯一合法通路），发送后保持 using 到
           本轮收尾（≤30 分钟），链式截断逐轮可续；④ 空闲判定不依赖
           binding：列表行 running / blank / origin + sessionStatus 的
           pendingInteraction（问答 / 审批待交互绝不代发）。启动期对空闲
           后台会话播种一次（重开页面正停在 5 分钟内截断上的常态；运行
           中的不播——留给 flip 时的新鲜读）。
           v1.29.3 加固（0.3.0-rc.1 实测后台零动作的教训）：a) 翻转评估
           从「一次性」改为「有界重试」——但重试是**零 RPC** 的：只重查
           客户端内存 store（等控制流帧自己送达），绝不 refreshProjections、
           绝不 using（v1.29.3 初版的重试曾每 5 秒完整打开巨会话，制造
           16:16-16:23 的内存锯齿波 + agent 进程 churn，已撤）；b) using
           全程挂看门狗（链内单轮上限 + 60s 宽限），挂起即放链并留痕；
           c) 全链路留痕（bgLog 环 + console 打点），任何一步失败都可见。
           链上限 / 与前台 DOM 通路 10 秒去重窗保留；后台发送不弹 toast
           （标签条「运行中」分区即反馈）。当前观看的会话仍由 DOM 逻辑
           独占（有输入框守卫）；
       - 纯观察（前台 700ms 轮询 DOM + 后台状态线订阅 + 官方 send），
         不改官方 DOM；设置中心「输出截断自动继续」即时启停。 */
    const init = (ctx, settings) => {
      ctx.effect(() => {
        const MAX_CHAIN = 10        /* 单轮链最多自动继续次数（仅成功发送计数） */
        const DELAY_MS = 1600       /* 通知出现 → 发送的延迟 */
        const POLL_MS = 700         /* 轮询周期（通知行常驻，轮询不会漏） */
        const TAIL_GAP_PX = 800     /* 通知行距内容末尾超过此值 = 历史通知 */
        const TYPING_FRESH_MS = 8000 /* 敲键后此窗口内视为「用户在打字」 */
        const NOTICE_TTL_MS = 300000 /* 待决通知的可续时效（与后台 5 分钟同规则） */
        const BG_FRESH_MS = 300000  /* 后台截断的可续时效（5 分钟内的才算新鲜） */
        const SEND_DEDUPE_MS = 10000 /* 前台 / 后台两通路的发送去重窗 */
        const CTB_TURN_END_KEY = 'ctbTurnEnd' /* 与宿主半投影 key 保持一致 */
        /* 通知标题的 i18n key（chat 命名空间）：运行时经 ctx.locale 实时取
           当前语言译文做匹配 needle——官方改词 / 切语言 / 新增语言都跟随。
           key 未注册时 bind() 会原样返回 key 本身，据此剔除，绝不拿「键名」
           去匹配 DOM。 */
        const TITLE_KEYS = ['message.maxTokens', 'message.maxTokens.hint']
        const liveTitles = () => {
          const out = []
          try {
            const t = ctx.locale.bind('chat')
            if (typeof t === 'function') {
              for (const key of TITLE_KEYS) {
                const text = t(key)
                if (typeof text === 'string' && text !== '' && text !== key) out.push(text)
              }
            }
          } catch { /* 老运行时无 locale 服务：走静态兜底 */ }
          return out
        }
        /* 兜底：官方 8 种界面语言的通知标题（老运行时 / locale 服务异常）。 */
        const TITLES = [
          '已达到输出 token 上限',
          'Output token limit reached',
          '出力トークンの上限に達しました',
          'Se alcanzó el límite del token de salida',
          'Limite de jetons de sortie atteinte',
          'Ausgabe-Token-Limit erreicht',
          'Достигнут предел выходных токенов',
          'Limite de token de saída atingido',
        ]

        /* ---- 轻提示（自包含小 toast，底部居中，3.2s 自动隐去）---- */
        let toastEl = null
        let toastTimer = 0
        const toast = (msg) => {
          try {
            if (toastEl === null) {
              toastEl = document.createElement('div')
              toastEl.setAttribute('data-dsh-autocontinue-toast', '')
              toastEl.style.cssText = 'position:fixed;left:50%;bottom:72px;transform:translateX(-50%);'
                + 'z-index:2147483000;max-width:min(86vw,460px);padding:8px 14px;border-radius:10px;'
                + 'background:var(--dsw-alias-bg-layer-2,rgba(30,30,30,.92));'
                + 'color:var(--dsw-alias-label-primary,#e8e8e8);'
                + 'font:12px/1.5 var(--dsw-font-family,system-ui,sans-serif);'
                + 'box-shadow:0 4px 18px rgba(0,0,0,.25);pointer-events:none;opacity:0;transition:opacity .18s ease;'
              document.body.appendChild(toastEl)
            }
            toastEl.textContent = msg
            toastEl.style.opacity = '1'
            if (toastTimer !== 0) clearTimeout(toastTimer)
            toastTimer = setTimeout(() => { if (toastEl !== null) toastEl.style.opacity = '0' }, 3200)
          } catch { /* 忽略 */ }
        }

        /* ---- 官方面读取（全部兜底，异常 = 本轮跳过）---- */
        const currentSid = () => {
          try {
            const list = ctx.sessions.list.getSnapshot()
            for (const id of list.ids) {
              if ((list.byId[id]?.retainedBy?.mainView ?? 0) > 0) return id
            }
          } catch { /* 忽略 */ }
          return undefined
        }
        const sessionSnap = (id) => {
          try {
            const snap = ctx.sessions.binding(id)?.session?.getSnapshot?.()
            return typeof snap === 'object' && snap !== null ? snap : null
          } catch { return null }
        }
        const notices = () => {
          const found = []
          try {
            const needles = [...liveTitles(), ...TITLES]
            if (needles.length === 0) return found
            for (const row of document.querySelectorAll('div[role="status"]')) {
              const text = row.textContent ?? ''
              for (const title of needles) {
                if (text.includes(title)) { found.push(row); break }
              }
            }
          } catch { /* 忽略 */ }
          return found
        }
        const draftText = () => {
          try { return String(document.querySelector('[data-lexical-editor]')?.textContent ?? '').trim() } catch { return '' }
        }
        /* 敲键跟踪：composer 内的 keydown / input 才刷新时间戳。官方
           composer 发送后焦点常驻输入框——「聚焦」不是意图信号（把滞留
           焦点当打字，曾让观看中的会话在被盯着的整段时间永不自动继续）；
           真实敲键后 TYPING_FRESH_MS 窗口内视为「用户在打字」，绝不代发。
           捕获阶段监听 document、纯观察不拦截不改行为。 */
        let lastTypedAt = 0
        const onComposerKey = (event) => {
          try {
            const target = event.target
            if (target instanceof Element && target.closest('[data-lexical-editor]') !== null) lastTypedAt = Date.now()
          } catch { /* 忽略 */ }
        }
        document.addEventListener('keydown', onComposerKey, true)
        document.addEventListener('input', onComposerKey, true)
        const composerBusy = () => draftText() !== ''
          || (lastTypedAt !== 0 && Date.now() - lastTypedAt < TYPING_FRESH_MS)
        /* 通知行到滚动内容末尾的距离（视口无关）：翻旧史懒加载出的老通知
           距末尾很远，绝不触发。 */
        const tailGap = (notice) => {
          try {
            const scroller = notice.closest('[data-conversation-scroll]')
              ?? notice.closest('[data-conversation-content]')
            if (scroller === null) return 0
            const nr = notice.getBoundingClientRect()
            const sr = scroller.getBoundingClientRect()
            /* 内容坐标系：通知行底部到内容末尾的距离 = 总内容长 - 通知底
               偏移（视口无关；此前公式混用视口坐标，滚动器顶上有头部时
               会少算一段，偏保守方向）。 */
            return Math.max(0, (scroller.scrollHeight - scroller.scrollTop) - (nr.bottom - sr.top))
          } catch { return 0 }
        }

        /* ---- 后台会话通路（v1.27.0 重写 / v1.29.3 加固：状态线触发 + using 持有 scope）----
           官方 tab 徽标同款数据源：ctx.uiSession.sessionStatus 由全局
           api-session/status 广播驱动（每个会话的 running 变化，不依赖
           视图）——后台会话 running→false 的瞬间即「一轮收尾」。
           bg: sid → { seenTurn, sentTurn, count }（去重 / 连击 / 诊断）；
           bgBusy: 链进行中（防重入）；bgWaiters: 链内等收尾的等待者；
           bgRetry: 翻转评估的有界重试定时器；lastAutoSend: 前台 / 后台
           共用的发送去重。bgLog: 链路留痕环（任何一步失败都可见）。 */
        const bg = new Map()
        const bgBusy = new Set()
        const bgWaiters = new Map()
        const bgLastRunning = new Map()
        const bgRetry = new Map()
        const lastAutoSend = new Map()
        const TURN_TIMEOUT_MS = 30 * 60_000 /* 链内单轮等待上限：超时放链（下个 flip 重新武装） */
        const RETRY_MS = 5000           /* 翻转评估未定时的重读间隔 */
        const USING_WATCHDOG_MS = TURN_TIMEOUT_MS + 60_000 /* using 挂起看门狗 */
        let disposed = false
        /* 链路留痕：环形缓冲 + 失败上控制台（后台通路的每一拍都可查）。 */
        const bgLog = []
        const bgNote = (msg, error) => {
          const entry = { t: Date.now(), msg: String(msg) }
          if (error !== undefined) entry.error = String(error?.message ?? error)
          bgLog.push(entry)
          if (bgLog.length > 60) bgLog.splice(0, bgLog.length - 60)
          if (error !== undefined) { try { console.error('[autocontinue]', msg, entry.error) } catch { /* 忽略 */ } }
        }
        const clearRetry = (key) => {
          const timer = bgRetry.get(key)
          if (timer !== undefined) { clearInterval(timer); bgRetry.delete(key) }
        }
        const runningOf = (key) => {
          try {
            if (ctx.uiSession.sessionStatus.getSnapshot().get(key)?.running === true) return true
            return ctx.sessions.list.getSnapshot().byId[key]?.running === true
          } catch { return false }
        }
        /* 空闲判定（不依赖 binding 快照——后台会话没有）：列表行
           running / blank / origin + sessionStatus 的 pendingInteraction
           （问答 / 审批待交互绝不代发）。 */
        const bgIdle = (key) => {
          try {
            const summary = ctx.sessions.list.getSnapshot().byId[key]
            if (summary === undefined || summary.running === true || summary.blank === true || summary.origin === 'subagent') return false
            const st = ctx.uiSession.sessionStatus.getSnapshot().get(key)
            if (st?.running === true || st?.pendingInteraction !== undefined) return false
            return true
          } catch { return false }
        }
        const readTurn = (key) => {
          try {
            const value = ctx.sessions.list.getSnapshot()?.projectionsBySession?.[key]?.values?.[CTB_TURN_END_KEY]
            return value === null || typeof value !== 'object' ? null : value
          } catch { return null }
        }
        /* 链内实读（scope 存活）：binding.session.projections 的 faceOf
           与 .get 直读 + 列表 store 三源，按 fold 的 time 取最新——
           using 打开会话时宿主随 open 基线下发全部客户端可见投影，
           ctbTurnEnd 必在其中；陈旧 store 不会赢。 */
        const readTurnLive = (key) => {
          const candidates = []
          try {
            const store = ctx.sessions.binding(key)?.session?.projections
            const face = store?.faceOf?.(CTB_TURN_END_KEY)
            const viaFace = face?.getSnapshot?.()
            if (viaFace !== null && typeof viaFace === 'object') candidates.push(viaFace)
            const viaGet = store?.get?.(CTB_TURN_END_KEY)
            if (viaGet !== null && typeof viaGet === 'object') candidates.push(viaGet)
          } catch { /* binding 缺席：走列表 store */ }
          const listed = readTurn(key)
          if (listed !== null) candidates.push(listed)
          let best = null
          for (const value of candidates) {
            if (value.truncated !== true && value.truncated !== false) continue
            if (best === null || (value.time ?? 0) > (best.time ?? 0)) best = value
          }
          return best
        }
        const wakeBg = (key) => {
          const set = bgWaiters.get(key)
          if (set !== undefined) for (const check of [...set]) check()
        }
        /* 全局状态线：比对 running，捕捉 true→false 的收尾沿（列表与
           sessionStatus 双订阅——列表 mutation 与状态广播都携带 running）。 */
        const observeFlips = () => {
          try {
            const ids = new Set(ctx.sessions.list.getSnapshot().ids ?? [])
            try { for (const key of ctx.uiSession.sessionStatus.getSnapshot().keys()) ids.add(key) } catch { /* 忽略 */ }
            for (const key of ids) {
              const running = runningOf(key)
              const prev = bgLastRunning.get(key)
              bgLastRunning.set(key, running)
              wakeBg(key)
              if (prev === true && running === false) {
                bgNote(key + ' running→false 翻转：评估起链')
                void tryArmBackground(key)
              }
            }
          } catch { /* 下轮再试 */ }
        }
        /* 链内等本轮收尾：先见 running（我们发的「继续」开跑），再见
           空闲；超时 / 卸载放链。 */
        const waitNextIdle = (key, timeoutMs) => new Promise(resolve => {
          let sawRunning = runningOf(key)
          const timer = setTimeout(() => { cleanup(); resolve(false) }, timeoutMs)
          const check = () => {
            if (disposed) { cleanup(); resolve(false); return }
            const running = runningOf(key)
            if (running) { sawRunning = true; return }
            if (sawRunning) { cleanup(); resolve(true) }
          }
          const cleanup = () => {
            clearTimeout(timer)
            const set = bgWaiters.get(key)
            if (set !== undefined) { set.delete(check); if (set.size === 0) bgWaiters.delete(key) }
          }
          let set = bgWaiters.get(key)
          if (set === undefined) { set = new Set(); bgWaiters.set(key, set) }
          set.add(check)
          check()
        })
        /* 翻转评估的有界重试：刷新读 / 实读失败或投影暂缺（宿主 HMR
           重载、open 竞态等瞬时态）时每 RETRY_MS 重评估，直至拿到
           可判定状态或超过 BG_FRESH_MS 时效——一击不中不再静默放弃。 */
        /* 重试是**零 RPC** 的：只重查客户端内存 store（列表快照），
            绝不 refreshProjections、绝不 using——0.3.0 上巨会话的一次
            投影折叠 / 完整打开就是数百 MB 的分配尖峰（16:16-16:23 内存
            锯齿波的元凶），重试循环只等控制流帧自己送达。 */
        const scheduleRetry = (key, why) => {
          if (bgRetry.has(key)) return
          const started = Date.now()
          const timer = setInterval(() => {
            if (disposed || !settings.isEnabled('auto-continue')) { clearRetry(key); return }
            if (Date.now() - started > BG_FRESH_MS) { clearRetry(key); bgNote(key + ' 重试超 5 分钟时效：放手'); return }
            if (bgBusy.has(key)) return
            /* 零 RPC 重查：store 有值才进链；没有就继续等下一拍。 */
            const value = readTurn(key)
            if (value === null) return
            if (value.truncated !== true) { clearRetry(key); bgNote(key + ' 重试读到正常收尾：放手'); return }
            if (key === currentSid() || !bgIdle(key)) { clearRetry(key); return }
            clearRetry(key)
            bgNote(key + ' 重试读到截断（' + why + '）→ 起链')
            void runBgChain(key)
          }, RETRY_MS)
          bgRetry.set(key, timer)
          bgNote(key + ' 翻转评估未定，进零 RPC 重试（' + why + '）')
        }
        /* flip / 播种 → 评估起链。轻读优先：未装载过的会话此刻是新鲜
           RPC（store 从无到有 = 真读了）；store 已存在（曾播种 / 开过
           视图）则值可能陈旧——不轻信，进链实读。firstSeed（播种）只认
           新鲜读 + 5 分钟内的截断（老截断绝不误发）。 */
        const tryArmBackground = async (key, firstSeed = false) => {
          if (disposed || !settings.isEnabled('auto-continue')) { clearRetry(key); return }
          if (key === currentSid() || bgBusy.has(key)) { clearRetry(key); return }
          const known = bg.get(key)
          if (known !== undefined && known.count >= MAX_CHAIN) { clearRetry(key); return }
          if (!bgIdle(key)) { clearRetry(key); return }
          let value = readTurn(key)
          let fresh = false
          if (value === null) {
            try {
              await ctx.sessions.refreshProjections(key)
            } catch (error) { bgNote(key + ' refreshProjections 失败', error) }
            value = readTurn(key)
            fresh = value !== null
          }
          if (firstSeed) {
            if (!fresh || value.truncated !== true
              || typeof value.time !== 'number' || Date.now() - value.time > BG_FRESH_MS) return
          } else if (fresh && value.truncated !== true) { clearRetry(key); return }
          if (value === null || value.truncated !== true) {
            /* 判定不可得：绝不盲开 using（一次完整打开 = 数百 MB 尖峰），
               交给零 RPC 重试等控制流帧；链只认 store 里已有的截断值。 */
            scheduleRetry(key, value === null ? '判定不可得' : '非截断收尾')
            return
          }
          clearRetry(key)
          await runBgChain(key)
        }
        /* 后台链：sessions.using 打开会话（后台会话没有 scope——
           binding()/scope() 只借用已有 generation，发送与实读都必须在
           using 内）。首圈实读判定；发送后保持 using 到本轮收尾，期间
           投影帧实时刷新，链式截断逐轮可续。全程留痕 + 挂起看门狗：
           using 永不落定（0.3 竞态假说）时到期放链留痕，不再无声卡死。 */
        const runBgChain = async (key) => {
          bgBusy.add(key)
          let watchdog = 0
          try {
            bgNote(key + ' 起链（using 打开会话）')
            const operation = ctx.sessions.using(key, { source: 'dsh-autocontinue' }, async () => {
              let n = bg.get(key)?.count ?? 0
              while (n < MAX_CHAIN) {
                if (disposed || !settings.isEnabled('auto-continue')) { bgNote(key + ' 链退出：停用/卸载'); return }
                if (key === currentSid()) { bgNote(key + ' 链退出：前台接管'); return }
                if (!bgIdle(key)) { bgNote(key + ' 链退出：不空闲'); return }
                const value = readTurnLive(key)
                if (value === null) { bgNote(key + ' 链退出：实读不可得'); scheduleRetry(key, '实读不可得'); return }
                if (value.truncated !== true) {
                  const known0 = bg.get(key)
                  if (known0 !== undefined) known0.count = 0 /* 正常收尾：连击清零 */
                  bgNote(key + ' 链退出：正常收尾（turn ' + value.turn + '）')
                  return
                }
                if (typeof value.turn !== 'number') { bgNote(key + ' 链退出：turn 字段缺失'); return }
                const known = bg.get(key)
                if (known !== undefined && known.sentTurn === value.turn) { bgNote(key + ' 链退出：本轮已发过'); return }
                const conversation = ctx.sessions.scope(key)?.get('conversation')
                if (conversation === undefined || conversation === null || typeof conversation.send !== 'function') {
                  bgNote(key + ' 链退出：conversation 不可得（using 内 scope 缺席）')
                  scheduleRetry(key, 'conversation 缺席')
                  return
                }
                const lastSentAt = lastAutoSend.get(key)
                if (lastSentAt !== undefined && Date.now() - lastSentAt < SEND_DEDUPE_MS) { bgNote(key + ' 链退出：发送去重窗内'); return }
                try {
                  await conversation.send('继续')
                } catch (error) {
                  bgNote(key + ' 发送失败：放链', error)
                  scheduleRetry(key, '发送失败')
                  return
                }
                n += 1
                lastAutoSend.set(key, Date.now())
                bg.set(key, { seenTurn: value.turn, sentTurn: value.turn, count: n })
                bgNote(key + ' 已发送「继续」（第 ' + n + ' 次，turn ' + value.turn + '）')
                /* 持有 scope 等本轮收尾（≤30 分钟）：期间投影实时，
                   下一圈顶部重新实读判定。 */
                const ended = await waitNextIdle(key, TURN_TIMEOUT_MS)
                if (!ended) { bgNote(key + ' 链退出：等收尾超时/卸载'); return }
              }
            })
            watchdog = setTimeout(() => {
              bgNote(key + ' using 看门狗到期（>' + USING_WATCHDOG_MS + 'ms 未落定）——放链防卡死', new Error('using watchdog'))
            }, USING_WATCHDOG_MS)
            await operation
          } catch (error) { bgNote(key + ' using 失败：放链', error) }
          finally {
            if (watchdog !== 0) clearTimeout(watchdog)
            bgBusy.delete(key)
          }
        }

        /* ---- 跟踪态：当前会话 / 连击计数 / 通知待决表 ----
           pendingRows: 通知行 → 首见时刻（待决 = 守卫暂不满足仍可重试）；
           consumed: 已落定（发送过 / 已被续上 / 超时 / 历史化）的通知行。 */
        let sid
        let count = 0
        let capToasted = false
        let consumed = new WeakSet()
        let pendingRows = new Map()
        let lastRunning = false
        let armed = 0

        const cancelSend = () => {
          if (armed !== 0) { clearTimeout(armed); armed = 0 }
        }
        const settle = (row) => {
          pendingRows.delete(row)
          consumed.add(row)
        }
        const settleAll = () => {
          for (const row of pendingRows.keys()) consumed.add(row)
          pendingRows.clear()
        }
        /* 绑定 / 切会话：连击清零；现存通知行只把「距末尾远的历史通知」
           记「旧」，贴着末尾的进待决——重启 / 重开页面停在截断处，
           正是重启后最需要自动继续的场景（每个绑定至多触发一次）。
           宿主 ctbTurnEnd 投影可用时复核新鲜度：正停的截断超过 5 分钟、
           或末轮非截断收尾 → 只记基线不种子（与后台通路同规则）；投影
           缺席（老运行时）维持纯 DOM 判定。 */
        const rebase = (next) => {
          cancelSend()
          sid = next
          count = 0
          capToasted = false
          consumed = new WeakSet()
          pendingRows = new Map()
          let stale = false
          try {
            const value = ctx.sessions.list.getSnapshot()
              ?.projectionsBySession?.[next]?.values?.[CTB_TURN_END_KEY]
            if (value !== null && typeof value === 'object') {
              if (value.truncated !== true) stale = true
              else if (typeof value.time === 'number' && Date.now() - value.time > BG_FRESH_MS) stale = true
            }
          } catch { /* 忽略：走纯 DOM 判定 */ }
          for (const row of notices()) {
            if (stale || tailGap(row) > TAIL_GAP_PX) consumed.add(row)
            else pendingRows.set(row, Date.now())
          }
        }
        const sessionIdle = (snap) => {
          if (snap === null) return false
          if (snap.running === true || snap.removed === true) return false
          if (typeof snap.openState === 'string' && snap.openState !== 'open') return false
          if (snap.subagent !== null && snap.subagent !== undefined) return false
          if (Array.isArray(snap.pendingSubmissions) && snap.pendingSubmissions.length > 0) return false
          return true
        }
        const sendContinue = () => {
          try {
            if (!settings.isEnabled('auto-continue')) return
            if (currentSid() !== sid) return
            if (composerBusy()) return
            const lastSentAt = lastAutoSend.get(sid)
            if (lastSentAt !== undefined && Date.now() - lastSentAt < SEND_DEDUPE_MS) return
            if (!sessionIdle(sessionSnap(sid))) return
            const actx = ctx.sessions.scope(sid)
            const conversation = actx === undefined ? undefined : actx.get('conversation')
            if (conversation === undefined || conversation === null || typeof conversation.send !== 'function') {
              toast('自动继续失败：conversation 服务不可用')
              settleAll()
              return
            }
            void Promise.resolve(conversation.send('继续')).then(
              () => {
                lastAutoSend.set(sid, Date.now())
                count += 1 /* 仅成功发送计数：中止 / 失败不占连击额度 */
                toast('已自动发送「继续」（第 ' + count + ' 次）')
                settleAll()
              },
              (error) => {
                toast('自动继续失败：' + String(error?.message ?? error))
                settleAll() /* 放弃本次截断，防每 2 秒重试刷屏 */
              },
            )
          } catch (error) {
            toast('自动继续失败：' + String(error?.message ?? error))
            settleAll()
          }
        }

        const tick = () => {
          try {
            if (!settings.isEnabled('auto-continue')) return
            const next = currentSid()
            if (next !== sid) {
              /* 会话列表瞬时抖动会让 currentSid() 短暂返回 undefined：
                 不重置基线、本轮跳过——重置会把刚出现的新通知误标「旧」，
                 表现为「时灵时不灵」。 */
              if (next === undefined) return
              rebase(next)
              lastRunning = false
              return
            }
            if (sid === undefined) return
            const snap = sessionSnap(sid)
            const running = snap !== null && snap.running === true
            const live = notices()
            /* 新通知行入待决（不再即记「已消费」：守卫暂不满足时保留重试
               资格，停手即续）；运行中新挂载的通知直接落定——它的截断已被
               排队消息续上（turn/end → turn/start 同拍），绝不能触发。 */
            for (const row of live) {
              if (consumed.has(row) || pendingRows.has(row)) continue
              if (running) settle(row)
              else pendingRows.set(row, Date.now())
            }
            if (running) {
              /* 新轮开跑（含自动续上的下一轮）：此前待决的截断通知全部
                 落定，并撤下待发送定时器（发送前守卫也会复核兜底）。 */
              if (!lastRunning) { settleAll(); cancelSend() }
              lastRunning = true
              return
            }
            /* 待决维护：已卸载（DOM 回收 / 翻走）、超时、沉底的通知落定。 */
            const liveSet = new Set(live)
            const now = Date.now()
            for (const row of [...pendingRows.keys()]) {
              if (!liveSet.has(row)
                || now - pendingRows.get(row) > NOTICE_TTL_MS
                || tailGap(row) > TAIL_GAP_PX) settle(row)
            }
            const eligible = live.filter(row => pendingRows.has(row))
            if (lastRunning) {
              /* 刚从运行转空闲：无可续通知 = 轮次正常收尾，连击清零。 */
              lastRunning = false
              if (eligible.length === 0) { count = 0; capToasted = false; return }
            }
            if (eligible.length === 0 || snap === null) return
            if (count >= MAX_CHAIN) {
              if (!capToasted) {
                capToasted = true
                toast('已连续自动继续 ' + MAX_CHAIN + ' 次，先停一停——手动发送「继续」可接着跑')
              }
              return
            }
            if (!sessionIdle(snap)) return
            /* 敲键守卫不满足就等下一轮（通知仍待决，用户停手 8 秒后自动
               续上——不再一次拦定、永久吞掉）。通知保持待决期间不得反复
               重置发送定时器（否则 700ms 轮询会让 1.6s 永远到不了期）。 */
            if (composerBusy()) return
            if (armed !== 0) return
            armed = setTimeout(() => {
              armed = 0
              sendContinue() /* 发送前复核全部守卫（延迟窗口内用户可能已介入） */
            }, DELAY_MS)
          } catch { /* 轮询失败：下轮再试 */ }
        }

        /* 后台通路接线：状态线双订阅（sessionStatus 广播 + 列表 mutation）
           驱动 flip 检测；列表就绪后播种一次（空闲后台会话轻读——运行中
           的不播，留给 flip 时的新鲜 RPC）。 */
        const stopFlipsStatus = ctx.uiSession.sessionStatus.subscribe(observeFlips)
        const stopFlipsList = ctx.sessions.list.subscribe(observeFlips)
        let bgSeeded = false
        const stopBgSeed = ctx.sessions.list.subscribe(() => {
          if (bgSeeded) return
          let snap
          try { snap = ctx.sessions.list.getSnapshot() } catch { return }
          if ((snap.ids ?? []).length === 0) return
          bgSeeded = true
          /* 零 RPC 播种：只认列表 store 里已有的 ctbTurnEnd（控制流基线
             连接时即送达全部会话）——绝不逐会话 refreshProjections。 */
          for (const key of snap.ids ?? []) {
            if (key === currentSid() || runningOf(key)) continue
            const value = snap.projectionsBySession?.[key]?.values?.[CTB_TURN_END_KEY]
            if (value === null || typeof value !== 'object' || value.truncated !== true) continue
            if (typeof value.time !== 'number' || Date.now() - value.time > BG_FRESH_MS) continue
            bgNote(key + ' 播种命中（store 内 5 分钟内截断）→ 起链')
            void runBgChain(key)
          }
        })
        observeFlips()
        const poll = setInterval(tick, POLL_MS)

        /* 诊断面：控制台 window.__dshAutoContinueStatus() 查看当前判定
           状态（绑定会话 / 连击 / 待发 / 敲键新鲜度 / 通知行待决与消费
           标记 / 后台链路留痕 bgLog 与重试清单）。 */
        window.__dshAutoContinueStatus = () => ({
          sid,
          count,
          armed: armed !== 0,
          typingAgeMs: lastTypedAt === 0 ? null : Date.now() - lastTypedAt,
          background: Object.fromEntries([...bg].map(([key, st]) => [key, { ...st }])),
          bgBusy: [...bgBusy],
          bgRunning: Object.fromEntries([...bgLastRunning]),
          bgRetry: [...bgRetry.keys()],
          bgLog: bgLog.slice(-24).map(e => ({ ...e, ageMs: Date.now() - e.t })),
          titles: liveTitles(),
          notices: notices().map(row => ({
            tailGap: tailGap(row),
            pendingAgeMs: pendingRows.has(row) ? Date.now() - pendingRows.get(row) : null,
            consumed: consumed.has(row),
            text: String(row.textContent ?? '').slice(0, 48),
          })),
        })

        return () => {
          disposed = true
          clearInterval(poll)
          cancelSend()
          document.removeEventListener('keydown', onComposerKey, true)
          document.removeEventListener('input', onComposerKey, true)
          pendingRows.clear()
          stopFlipsStatus()
          stopFlipsList()
          stopBgSeed()
          for (const set of bgWaiters.values()) for (const check of [...set]) check()
          bgWaiters.clear()
          for (const timer of bgRetry.values()) clearInterval(timer)
          bgRetry.clear()
          bgBusy.clear()
          bg.clear()
          bgLastRunning.clear()
          lastAutoSend.clear()
          try { delete window.__dshAutoContinueStatus } catch { /* 忽略 */ }
          if (toastTimer !== 0) clearTimeout(toastTimer)
          if (toastEl !== null) { try { toastEl.remove() } catch { /* 忽略 */ } toastEl = null }
        }
      }, 'auto-continue: auto send 继续 on max-tokens notice')
    }

    return { init }
  },
})
