;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.modulesdiag.js',
  factory() {
    /* ============ 客户端模块诊断（设置中心「诊断」页签 / 手机独立模态）============
       背景：客户端引导对每个模块逐条容错（dsh-client-modules 的
       ClientEntries.reconcile：单条 import / 激活失败只记入 failures，其余
       功能照常），于是「缺哪个模块哪个功能坏」，页面上却没有任何提示。
       典型症状：手机端文件预览提示「文件资源服务不可用」——
       @deepseek-ai/dsh-api-workspace-files 的 client 半未装载，
       `file` 资源提供方缺位，useResource 恒为 none；文件树因为只走
       remote.workspaceFiles.list/changes（不需要提供方）而完全正常。
       本模块把失败摆到明面：
       - 数据面 ctx.modules（宿主 client.js 的 inject 必须声明 'modules'，
         cordis 服务属性铁律——未声明直接抛错）：
         · manifest —— 宿主下发的 BootManifest（模块清单 + release/rev）
         · entries.state —— { syncing, failures: [{ id, message }] }
         · entries.retry() —— 按最新清单对失败项重试装载
         · importError(id) —— 引导期（reconcile 之外）的最后一次装载失败
       - 入口：桌面嵌入设置中心「诊断」页签（client.js embed，功能开关
         只藏页签内容）；手机长按输入药丸（mobileShell 递出的
         window.__dshMobilePill，长按抑制一次 click）、会话头 ⚙ 设置
         抽屉的「诊断」行，或 URL #dsh-ctb-diag 开独立模态。
       - 纯函数 summarize / diagnosticText 导出供测试直接导入
         （test/modulesdiag.mjs，无 DOM 依赖）。 */

    /* ───────────────────────── 纯函数（供测试直接导入） ───────────────────────── */

    /**
     * 模块清单 + entry 协调状态 → 渲染与复制共用的最小摘要。
     * 全字段容错：宿主面缺席（ctx.modules 不可达）时给空摘要，绝不抛。
     * @param {object | undefined} manifest ctx.modules.manifest（BootManifest 形状）
     * @param {object | undefined} state ctx.modules.entries.state.getSnapshot()
     * @param {((id: string) => Error | undefined) | undefined} importErrorOf
     *        ctx.modules.importError——补齐引导期失败（state.failures 之外，
     *        按 manifest 逐行询问，已列出的行跳过）。
     * @returns {{ total: number, entries: number, release?: string, rev?: string,
     *            syncing: boolean, failures: {id: string, message: string}[], allOk: boolean }}
     */
    const summarize = (manifest, state, importErrorOf) => {
      const modules = Array.isArray(manifest?.modules) ? manifest.modules : []
      const plugins = Array.isArray(manifest?.plugins) ? manifest.plugins : []
      const raw = Array.isArray(state?.failures) ? state.failures : []
      const failures = []
      const seen = new Set()
      for (const item of raw) {
        if (item === null || typeof item !== 'object') continue
        if (typeof item.id !== 'string' || item.id === '') continue
        if (seen.has(item.id)) continue
        seen.add(item.id)
        failures.push({ id: item.id, message: typeof item.message === 'string' ? item.message : String(item.message ?? '') })
      }
      if (typeof importErrorOf === 'function') {
        for (const row of modules) {
          if (row === null || typeof row !== 'object' || typeof row.id !== 'string' || row.id === '') continue
          if (seen.has(row.id)) continue
          let err
          try { err = importErrorOf(row.id) } catch { err = undefined }
          if (err !== undefined && err !== null) {
            seen.add(row.id)
            failures.push({ id: row.id, message: typeof err.message === 'string' ? err.message : String(err) })
          }
        }
      }
      return {
        total: modules.length,
        entries: plugins.length,
        release: typeof manifest?.release?.version === 'string' && manifest.release.version !== '' ? manifest.release.version : undefined,
        rev: typeof manifest?.rev === 'string' && manifest.rev !== '' ? manifest.rev.slice(0, 8) : undefined,
        syncing: state?.syncing === true,
        failures,
        /* 同步中不算就绪：摘要行给同步态、重试按钮禁用。 */
        allOk: state?.syncing !== true && failures.length === 0,
      }
    }

    /** 摘要 → 可粘贴的诊断文本（发给开发者 / issue 的最小事实集，键名用英文便于检索）。 */
    const diagnosticText = (summary, compatSnapshot) => {
      const s = summary ?? summarize(undefined, undefined)
      const lines = [
        'DSH client module diagnostics',
        'release: ' + (s.release ?? 'unknown') + (s.rev !== undefined ? ' (rev ' + s.rev + ')' : ''),
        'entries: ' + String(s.entries) + ', failures: ' + String(s.failures.length),
      ]
      if (s.syncing === true) lines.push('state: syncing')
      for (const f of s.failures) lines.push('- ' + f.id + ': ' + f.message)
      if (s.failures.length === 0) lines.push('- (no failures)')
      /* 官方能力探测快照（client.compat.init 写入的 window.__dshCtbCompat）：
         三条判定线一眼可见，排查「官方在场与否」类反馈直接复制即可。 */
      const c = compatSnapshot !== null && typeof compatSnapshot === 'object' ? compatSnapshot : undefined
      if (c !== undefined) {
        lines.push('compat: viewer=' + (c.viewer === true ? 'yes' : 'no')
          + ' / officialRemoteConnection=' + (c.official === true ? 'yes' : 'no')
          + ' / liveshare=' + (c.liveshare === true ? 'yes' : 'no'))
      }
      return lines.join('\n')
    }

    /* ───────────────────────── DOM 半 ───────────────────────── */

    let Ctx = null
    let Settings = null
    let panel = null
    let mountEl = null
    let embedded = false
    let onShow = null
    let stopState = null
    let stopSettings = null
    let summary = null
    let retryBusy = false
    let backdrop = null
    let onDocKeyDown = null
    let pillEl = null
    let pressTimer = null
    const DIAG_HASH = '#dsh-ctb-diag'
    const PRESS_MS = 550

    /* ---- i18n：沿用 settings 模块的尽力判定 ---- */
    const lang = () => {
      try { if (typeof Settings?.lang === 'function') return Settings.lang() } catch { /* 忽略 */ }
      const tag = typeof navigator === 'object' && navigator !== null ? navigator.language : ''
      return typeof tag === 'string' && tag !== '' && !tag.toLowerCase().startsWith('zh') ? 'en' : 'zh'
    }
    const L = (zh, en) => (lang() === 'en' ? en : zh)

    const toast = (msg) => {
      const el = document.createElement('div')
      el.className = 'dsh-ctb-toast'
      el.textContent = msg
      document.body.appendChild(el)
      setTimeout(() => { el.remove() }, 2600)
    }

    /* 复制（clipboard API 优先，非安全上下文 execCommand 兜底）——与 client.js 分享链接同款。 */
    const copyText = async (text) => {
      try { await navigator.clipboard.writeText(text); return true } catch { /* 走兜底 */ }
      try {
        const helper = document.createElement('textarea')
        helper.value = text
        helper.setAttribute('readonly', '')
        helper.style.position = 'fixed'
        helper.style.opacity = '0'
        document.body.appendChild(helper)
        helper.select()
        const ok = document.execCommand('copy')
        helper.remove()
        return ok
      } catch { return false }
    }

    /* ctx.modules 访问统一走这里：cordis 服务属性未声明时是抛错不是 undefined
       （client.js 已声明 'modules'，这里只为极端环境降级成「不可达」空态）。 */
    const modulesFace = () => {
      try { return Ctx?.modules } catch { return undefined }
    }

    const refresh = () => {
      const modules = modulesFace()
      let manifest
      let state
      try {
        manifest = modules?.manifest
        state = modules?.entries?.state?.getSnapshot?.()
      } catch { manifest = undefined; state = undefined }
      const importErrorOf = typeof modules?.importError === 'function'
        ? (id) => { try { return modules.importError(id) } catch { return undefined } }
        : undefined
      summary = summarize(manifest, state, importErrorOf)
    }

    const el = (tag, cls, text) => {
      const node = document.createElement(tag)
      if (cls !== undefined) node.className = cls
      if (text !== undefined) node.textContent = text
      return node
    }

    const render = () => {
      if (panel === null) return
      const s = summary ?? summarize(undefined, undefined)
      /* 摘要行 */
      const sum = panel.querySelector('.dsum')
      sum.replaceChildren()
      if (s.syncing) {
        sum.appendChild(el('span', 'spin'))
        sum.appendChild(el('span', undefined, L('正在同步模块清单…', 'Syncing module graph…')))
      } else if (s.failures.length > 0) {
        sum.appendChild(el('span', 'mark bad', '⚠'))
        sum.appendChild(el('span', undefined, L('模块未就绪 ', 'Modules not ready ') + String(s.failures.length) + ' / ' + String(s.total)))
      } else {
        sum.appendChild(el('span', 'mark ok', '✓'))
        sum.appendChild(el('span', undefined, L('模块全部就绪 ', 'All modules ready ') + String(s.total)))
      }
      if (s.release !== undefined) {
        sum.appendChild(el('span', 'rev', s.release + (s.rev !== undefined ? ' · ' + s.rev : '')))
      }
      /* compat 快照行：官方能力探测三态（观看页 / 官方远程连接 / LiveShare）。 */
      const compatSnap = typeof window === 'object' && window !== null ? window.__dshCtbCompat : undefined
      if (compatSnap !== null && typeof compatSnap === 'object') {
        const parts = ['官方远程连接 ' + (compatSnap.official === true ? '✓' : '—'), 'LiveShare ' + (compatSnap.liveshare === true ? '✓' : '—')]
        if (compatSnap.viewer === true) parts.push('👁 观看页')
        sum.appendChild(el('span', 'rev', parts.join(' · ')))
      }
      /* 失败列表 */
      const list = panel.querySelector('.dfail')
      list.replaceChildren()
      for (const f of s.failures) {
        const row = el('div', 'frow')
        row.appendChild(el('div', 'fid', f.id))
        row.appendChild(el('div', 'fmsg', f.message === '' ? '—' : f.message))
        list.appendChild(row)
      }
      /* 提示行：就绪时解释这里平时为什么安静，失败时给下一步。 */
      const hint = panel.querySelector('.dhint')
      if (s.syncing) hint.textContent = ''
      else if (s.failures.length > 0) hint.textContent = L(
        '对应功能会缺失（如文件预览提示「文件资源服务不可用」）。重试仍失败时复制诊断排查，或重启宿主后重开页面。',
        'Affected features go missing (e.g. the file preview says the file resource service is unavailable). Copy the diagnostics if retry keeps failing, or restart the host and reload the page.')
      else hint.textContent = L(
        '某功能莫名缺失时先看这里：客户端单个模块装载失败不打扰其余功能，只有此处留痕。',
        'If a feature is mysteriously missing, check here: a failed client module never disturbs the rest of the page, it only leaves a trace here.')
      /* 按钮态 */
      const retry = panel.querySelector('.retry')
      const entries = (() => { try { return modulesFace()?.entries } catch { return undefined } })()
      retry.disabled = s.syncing || retryBusy || typeof entries?.retry !== 'function'
      retry.querySelector('span').textContent = retryBusy ? L('重试中…', 'Retrying…') : L('重试装载', 'Retry')
    }

    const ensurePanel = () => {
      if (panel !== null) return
      panel = el('div', 'dsh-ctb-diag')
      panel.innerHTML = [
        '<div class="dhead">',
        '  <div class="t"></div>',
        '  <button type="button" class="x">✕</button>',
        '</div>',
        '<div class="dsum"></div>',
        '<div class="dfail"></div>',
        '<div class="dhint"></div>',
        '<div class="dbtns">',
        '  <button type="button" class="retry"><span></span></button>',
        '  <button type="button" class="copyd"></button>',
        '</div>',
      ].join('')
      panel.querySelector('.dhead .t').textContent = L('客户端模块诊断', 'Client module diagnostics')
      panel.querySelector('.dhead .x').title = L('关闭', 'Close')
      panel.querySelector('.dhead .x').addEventListener('click', () => { close() })
      panel.querySelector('.copyd').textContent = L('复制诊断', 'Copy diagnostics')
      panel.querySelector('.copyd').addEventListener('click', async () => {
        refresh()
        render()
        if (await copyText(diagnosticText(summary, typeof window === 'object' && window !== null ? window.__dshCtbCompat : undefined))) toast(L('诊断已复制', 'Diagnostics copied'))
        else toast(L('复制失败', 'Copy failed'))
      })
      panel.querySelector('.retry').addEventListener('click', async () => {
        const entries = (() => { try { return modulesFace()?.entries } catch { return undefined } })()
        if (entries === undefined || retryBusy || typeof entries.retry !== 'function') return
        retryBusy = true
        render()
        try { await entries.retry() } catch (error) { toast(L('重试失败：', 'Retry failed: ') + String(error?.message ?? error)) }
        finally { retryBusy = false; refresh(); render() }
      })
    }

    /* 独立模态（手机 / 未嵌入环境）：透明背板 + 居中面板 + Esc 关闭。 */
    const openStandalone = () => {
      ensurePanel()
      if (backdrop !== null) return
      panel.setAttribute('data-standalone', '')
      refresh()
      render()
      backdrop = el('div', 'dsh-ctb-diag-backdrop')
      backdrop.addEventListener('click', () => { close() })
      document.body.appendChild(backdrop)
      document.body.appendChild(panel)
      onDocKeyDown = (event) => { if (event.key === 'Escape') close() }
      document.addEventListener('keydown', onDocKeyDown)
    }

    /** 关独立模态：嵌入形态把面板放回宿主页签，未嵌入则拆掉下次重建。 */
    const close = () => {
      if (backdrop === null) return
      document.removeEventListener('keydown', onDocKeyDown)
      onDocKeyDown = null
      backdrop.remove()
      backdrop = null
      panel?.removeAttribute('data-standalone')
      if (embedded && mountEl !== null) mountEl.appendChild(panel)
      else { panel?.remove(); panel = null }
    }

    /* 外部入口：桌面（已嵌入）经 onShow 让宿主打开设置中心并跳诊断页；
       手机 / 未嵌入环境直接开独立模态。 */
    const open = () => {
      if (embedded && typeof onShow === 'function') { onShow(); return }
      openStandalone()
    }

    /** 连接中心开合回调：仅即时刷新渲染（数据由 entries 状态订阅维持）。 */
    const activate = () => {
      if (panel === null) return
      refresh()
      render()
    }

    /* ---- 手机长按输入药丸（mobileShell 递出 window.__dshMobilePill）。幂等。 ---- */
    const onPillDown = () => {
      /* 上一次长按若被系统手势打断（click 未补发），残留的 suppress 标记
         在新按下时清掉，不吞正常点击。 */
      try { pillEl?.removeAttribute('data-suppress-click') } catch { /* 忽略 */ }
      if (pressTimer !== null) clearTimeout(pressTimer)
      pressTimer = setTimeout(() => {
        pressTimer = null
        /* 长按松手手机会补发一次 click——让 mobileShell 的点击处理器跳过。 */
        try { pillEl?.setAttribute('data-suppress-click', '1') } catch { /* 忽略 */ }
        try { navigator.vibrate?.(15) } catch { /* 无振动能力忽略 */ }
        open()
      }, PRESS_MS)
    }
    const onPillCancel = () => {
      if (pressTimer !== null) { clearTimeout(pressTimer); pressTimer = null }
    }
    const onPillMenu = (event) => { event.preventDefault() }
    const attachPill = () => {
      const pill = typeof window === 'object' ? window.__dshMobilePill : undefined
      if (pill === undefined || pill === null || pill === pillEl) return
      detachPill()
      pillEl = pill
      pill.addEventListener('pointerdown', onPillDown)
      pill.addEventListener('pointerup', onPillCancel)
      pill.addEventListener('pointercancel', onPillCancel)
      pill.addEventListener('pointerleave', onPillCancel)
      pill.addEventListener('contextmenu', onPillMenu)
    }
    const detachPill = () => {
      const pill = pillEl
      if (pill === null) return
      pill.removeEventListener('pointerdown', onPillDown)
      pill.removeEventListener('pointerup', onPillCancel)
      pill.removeEventListener('pointercancel', onPillCancel)
      pill.removeEventListener('pointerleave', onPillCancel)
      pill.removeEventListener('contextmenu', onPillMenu)
      pillEl = null
      if (pressTimer !== null) { clearTimeout(pressTimer); pressTimer = null }
    }

    /* ---- 开关联动：只控制设置中心诊断页签内容的显隐；药丸长按 / hash
       入口不受控（诊断入口不该被功能开关锁死）。 ---- */
    const syncEnabled = () => {
      if (mountEl === null) return
      mountEl.hidden = !(Settings?.isEnabled('module-diag') ?? true)
    }

    const onHash = () => {
      try { if (typeof location === 'object' && location.hash.startsWith(DIAG_HASH)) open() } catch { /* 忽略 */ }
    }

    const init = (ctx, settings) => {
      Ctx = ctx
      Settings = settings
      ctx.effect(() => {
        /* entries 状态订阅：失败列表 / syncing 变化即刷新（面板未挂载时只更新摘要）。 */
        let state
        try { state = modulesFace()?.entries?.state } catch { state = undefined }
        if (state !== undefined && typeof state.subscribe === 'function') {
          stopState = state.subscribe(() => { refresh(); if (panel !== null) render() })
        }
        refresh()
        attachPill()
        if (typeof settings?.subscribe === 'function') {
          const stop = settings.subscribe(() => { syncEnabled() })
          stopSettings = typeof stop === 'function' ? stop : null
        }
        window.addEventListener('hashchange', onHash)
        onHash()
        return () => {
          if (typeof stopState === 'function') stopState()
          stopState = null
          if (typeof stopSettings === 'function') stopSettings()
          stopSettings = null
          window.removeEventListener('hashchange', onHash)
          detachPill()
          close()
          if (panel !== null) { panel.remove(); panel = null }
          mountEl = null
          embedded = false
          onShow = null
        }
      }, 'module-diagnostics: entries watch + panel')
    }

    /** 嵌入宿主容器（设置中心「诊断」页签）：分区容器由宿主提供；此后
        外部 open()（药丸长按 / hash / 设置抽屉）一律经 onShow 请求宿主
        打开设置中心并跳到诊断页。若独立模态已开着（如带 #dsh-ctb-diag
        直开、桌面控件条后到），收掉模态并经 onShow 把打开请求转交给
        宿主——否则面板会挪进一个还藏着的面板里。 */
    const embed = (opts) => {
      const wasStandalone = backdrop !== null
      if (wasStandalone) close()
      mountEl = opts?.mount ?? null
      onShow = typeof opts?.onShow === 'function' ? opts.onShow : null
      embedded = mountEl !== null
      if (mountEl !== null) {
        ensurePanel()
        panel?.removeAttribute('data-standalone')
        mountEl.appendChild(panel)
        syncEnabled()
        refresh()
        render()
        if (wasStandalone && typeof onShow === 'function') onShow()
      }
    }

    return { init, embed, open, close, activate, summarize, diagnosticText }
  },
})
