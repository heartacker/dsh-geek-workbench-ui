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
        - 后台会话监控（v1.23.0）：宿主半注册 ctbTurnEnd 会话投影（折叠
          turn/end 的 reason.kind === 'max-tokens'），经 session-projection
          seam 下发到所有挂载会话——客户端对「非当前观看」的会话按投影
          信号补发「继续」，无 DOM 依赖（后台会话没有对话视图）。首见
          会话仅当正停在 5 分钟内的截断上才视为可续（页面重开 / 刚重启
          的常态），更早的历史截断只记基线；链上限 / 空闲守卫与前台共用，
          后台发送不弹 toast（标签条「运行中」分区即反馈）。当前观看的
          会话仍由 DOM 逻辑独占（有输入框守卫），两条通路以 10 秒去重窗
          互斥；
       - 纯观察（700ms 轮询 + 官方 send），不改官方 DOM；设置中心「输出
         截断自动继续」即时启停。 */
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

        /* ---- 后台会话簿记（ctbTurnEnd 投影驱动）----
           bg: sid → { seenTurn, sentTurn, count }；lastAutoSend: sid → ts
           （前台 / 后台两通路共用的发送去重）；bgTimers: sid → 定时器。 */
        const bg = new Map()
        const bgTimers = new Map()
        const lastAutoSend = new Map()
        const scheduleBg = (key, turn, nth) => {
          const timer = setTimeout(() => {
            bgTimers.delete(key)
            try {
              if (!settings.isEnabled('auto-continue')) return
              if (key === currentSid()) return /* 已切到前台：DOM 逻辑接管 */
              const value = ctx.sessions.list.getSnapshot()
                ?.projectionsBySession?.[key]?.values?.[CTB_TURN_END_KEY]
              if (value === null || typeof value !== 'object') return
              if (value.truncated !== true || value.turn !== turn) return
              if (!sessionIdle(sessionSnap(key))) return
              const actx = ctx.sessions.scope(key)
              const conversation = actx === undefined ? undefined : actx.get('conversation')
              if (conversation === undefined || conversation === null || typeof conversation.send !== 'function') return
              void Promise.resolve(conversation.send('继续')).then(
                () => {
                  lastAutoSend.set(key, Date.now())
                  if (key === currentSid()) toast('已自动发送「继续」（第 ' + nth + ' 次）')
                },
                () => { const st = bg.get(key); if (st !== undefined) st.count = Math.max(0, nth - 1) },
              )
            } catch { /* 下轮再试 */ }
          }, DELAY_MS)
          bgTimers.set(key, timer)
        }
        const scanBackground = () => {
          let listSnap
          try { listSnap = ctx.sessions.list.getSnapshot() } catch { return }
          const projections = listSnap?.projectionsBySession
          if (projections === null || typeof projections !== 'object') return
          for (const key of Object.keys(projections)) {
            if (key === sid) continue /* 观看中的会话：DOM 逻辑独占 */
            const value = projections[key]?.values?.[CTB_TURN_END_KEY]
            if (value === null || typeof value !== 'object') continue
            const turn = value.turn
            if (typeof turn !== 'number') continue
            const known = bg.get(key)
            if (known === undefined) {
              /* 首见：正停在 5 分钟内的截断上（页面重开 / 刚重启的常态）
                 视为可续；更早的历史截断只记基线，绝不误发。 */
              const actionable = value.truncated === true
                && typeof value.time === 'number'
                && Date.now() - value.time <= BG_FRESH_MS
              bg.set(key, { seenTurn: turn, sentTurn: actionable ? -1 : turn, count: 0 })
              if (!actionable) continue
            } else if (turn === known.seenTurn) {
              continue /* 无变化 */
            } else {
              known.seenTurn = turn
              if (value.truncated !== true) { known.count = 0; continue } /* 正常收尾：连击清零 */
            }
            const st = bg.get(key)
            if (turn === st.sentTurn || st.count >= MAX_CHAIN) continue
            if (!sessionIdle(sessionSnap(key))) continue
            st.count += 1
            st.sentTurn = turn
            scheduleBg(key, turn, st.count)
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
            scanBackground()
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

        const poll = setInterval(tick, POLL_MS)

        /* 诊断面：控制台 window.__dshAutoContinueStatus() 查看当前判定
           状态（绑定会话 / 连击 / 待发 / 敲键新鲜度 / 通知行待决与消费标记）。 */
        window.__dshAutoContinueStatus = () => ({
          sid,
          count,
          armed: armed !== 0,
          typingAgeMs: lastTypedAt === 0 ? null : Date.now() - lastTypedAt,
          background: Object.fromEntries([...bg].map(([key, st]) => [key, { ...st }])),
          titles: liveTitles(),
          notices: notices().map(row => ({
            tailGap: tailGap(row),
            pendingAgeMs: pendingRows.has(row) ? Date.now() - pendingRows.get(row) : null,
            consumed: consumed.has(row),
            text: String(row.textContent ?? '').slice(0, 48),
          })),
        })

        return () => {
          clearInterval(poll)
          cancelSend()
          document.removeEventListener('keydown', onComposerKey, true)
          document.removeEventListener('input', onComposerKey, true)
          pendingRows.clear()
          for (const timer of bgTimers.values()) clearTimeout(timer)
          bgTimers.clear()
          bg.clear()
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
