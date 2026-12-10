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
         框无草稿且未聚焦（用户在打字 = 想自己说话，绝不代发）；
       - 发送通路与官方 forge 插件同款：ctx.sessions.scope(sid)
         .get('conversation').send('继续')——原文进对话当用户消息，与手动
         发送完全同路（mode=queue，失败落 promptError）；
       - 防误触发三重新鲜度：① 会话切换 / 首次绑定时，把距内容末尾远的
         已存在通知行（翻旧史懒加载的历史通知）记「旧」，贴着末尾的保持
         可触发——重启 / 重开页面正好停在截断处是最需要继续的场景，每个
         绑定至多触发一次；② 只处理此后新出现的通知行；③ 通知行必须贴近
         滚动内容末尾；
       - 防循环：同一会话连续自动继续最多 10 次；轮次正常收尾（转空闲且
         无新通知）、切会话即清零；到顶只提示一次，手动发送可接着跑；
       - 延迟 1.6s 发送，发送前复核全部守卫——延迟窗口内用户打字 / 聚焦
         输入框 / 会话恢复运行 / 切会话都静默取消；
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
        const MAX_CHAIN = 10        /* 单轮链最多自动继续次数 */
        const DELAY_MS = 1600       /* 通知出现 → 发送的延迟 */
        const POLL_MS = 700         /* 轮询周期（通知行常驻，轮询不会漏） */
        const TAIL_GAP_PX = 800     /* 通知行距内容末尾超过此值 = 历史通知 */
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
        const composerFocused = () => {
          try {
            const editor = document.querySelector('[data-lexical-editor]')
            return editor !== null && editor.contains(document.activeElement)
          } catch { return false }
        }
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

        /* ---- 跟踪态：当前会话 / 连击计数 / 通知基线 ---- */
        let sid
        let count = 0
        let capToasted = false
        let consumed = new WeakSet()
        let lastRunning = false
        let pending = 0

        const cancelPending = () => {
          if (pending !== 0) { clearTimeout(pending); pending = 0 }
        }
        /* 绑定 / 切会话：连击清零；现存通知行只把「距末尾远的历史通知」
           记「旧」，贴着末尾的保持可触发——重启 / 重开页面停在截断处，
           正是重启后最需要自动继续的场景（每个绑定至多触发一次）。 */
        const rebase = (next) => {
          cancelPending()
          sid = next
          count = 0
          capToasted = false
          consumed = new WeakSet()
          for (const row of notices()) {
            if (tailGap(row) > TAIL_GAP_PX) consumed.add(row)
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
        const sendContinue = (nth) => {
          try {
            if (!settings.isEnabled('auto-continue')) return
            if (currentSid() !== sid) return
            if (draftText() !== '' || composerFocused()) return
            const lastSentAt = lastAutoSend.get(sid)
            if (lastSentAt !== undefined && Date.now() - lastSentAt < SEND_DEDUPE_MS) return
            if (!sessionIdle(sessionSnap(sid))) return
            const actx = ctx.sessions.scope(sid)
            const conversation = actx === undefined ? undefined : actx.get('conversation')
            if (conversation === undefined || conversation === null || typeof conversation.send !== 'function') {
              toast('自动继续失败：conversation 服务不可用')
              return
            }
            void Promise.resolve(conversation.send('继续')).then(
              () => {
                lastAutoSend.set(sid, Date.now())
                toast('已自动发送「继续」（第 ' + nth + ' 次）')
              },
              (error) => {
                count = Math.max(0, nth - 1)
                toast('自动继续失败：' + String(error?.message ?? error))
              },
            )
          } catch (error) {
            count = Math.max(0, nth - 1)
            toast('自动继续失败：' + String(error?.message ?? error))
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
            /* 新通知行（观察期内新挂载的）；逐条记「旧」，每条至多触发一次。 */
            const fresh = notices().filter(row => !consumed.has(row))
            for (const row of fresh) consumed.add(row)
            if (running) { lastRunning = true; return }
            if (lastRunning) {
              /* 刚从运行转空闲：无新通知 = 轮次正常收尾，连击清零。 */
              lastRunning = false
              if (fresh.length === 0) { count = 0; capToasted = false; return }
            }
            if (fresh.length === 0 || snap === null) return
            if (count >= MAX_CHAIN) {
              if (!capToasted) {
                capToasted = true
                toast('已连续自动继续 ' + MAX_CHAIN + ' 次，先停一停——手动发送「继续」可接着跑')
              }
              return
            }
            if (!sessionIdle(snap)) return
            /* 取最新一条新通知，且必须贴近内容末尾。 */
            const notice = fresh[fresh.length - 1]
            if (tailGap(notice) > TAIL_GAP_PX) return
            if (draftText() !== '' || composerFocused()) return
            count += 1
            const nth = count
            cancelPending()
            pending = setTimeout(() => {
              pending = 0
              sendContinue(nth) /* 发送前复核全部守卫（延迟窗口内用户可能已介入） */
            }, DELAY_MS)
          } catch { /* 轮询失败：下轮再试 */ }
        }

        const poll = setInterval(tick, POLL_MS)

        /* 诊断面：控制台 window.__dshAutoContinueStatus() 查看当前判定
           状态（绑定会话 / 连击 / 待发 / 通知行 tailGap 与消费标记）。 */
        window.__dshAutoContinueStatus = () => ({
          sid,
          count,
          pending: pending !== 0,
          background: Object.fromEntries([...bg].map(([key, st]) => [key, { ...st }])),
          titles: liveTitles(),
          notices: notices().map(row => ({
            tailGap: tailGap(row),
            consumed: consumed.has(row),
            text: String(row.textContent ?? '').slice(0, 48),
          })),
        })

        return () => {
          clearInterval(poll)
          cancelPending()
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
