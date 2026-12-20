;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.compat.js',
  factory() {
    /* ============ 官方能力探测（连接中心官方整合层）============
       判定三条线，全部「按运行时能力、不按版本号/产品名」：
       1. 观看页（LiveShare viewer）：官方中继把 carrier 脚本插在壳入口
          之前，注入页面全局 __DSH_LIVESHARE_VIEWER__（{ basePath, shareId,
          sessionId }）——官方 client 也用它分流主/客两半。观看页上连接
          中心、「在手机打开」等宿主本地能力一律让位。
       2. 官方「远程连接」（@deepseek-ai/dsh-client-remote-connection）：
          从 ctx.modules.manifest 的 modules/plugins 两列清单里找包 id
          （与诊断页同源）。在场时连接中心显示官方状态行；通告地址可达
          （宿主半随 web-server 响应带 advertised.loopback）且设置开关
          「官方能力优先」开启时，临时 token 二维码收起让位（官方一次性
          码/配对批准覆盖该场景），内网转发、稳定收藏设备钥匙、授权接入
          保留——这些官方没有。
       3. LiveShare 主人半：官方 client 挂载 liveshareShares Remote 后
          ctx.remote.liveshareShares 才存在——缺席即未启用，一切照旧。
       纯函数（isViewerPage / manifestHasId / officialRemoteConnection /
       liveshareActive / sharePolicy / summarizeShares）导出供测试直接导入
       （test/compat.mjs）；
       init 后的运行态经 isViewer() / official() / liveshare() 读取
       （manifest 懒取——服务迟到 / cordis 守卫拒绝都容错为缺席）。 */

    const LIVESHARE_VIEWER_GLOBAL = '__DSH_LIVESHARE_VIEWER__'
    const OFFICIAL_REMOTE_CONN = '@deepseek-ai/dsh-client-remote-connection'

    /** 观看页判定：中继 carrier 注入的页面全局是否存在（全 try 容错）。 */
    const isViewerPage = () => {
      try { return globalThis[LIVESHARE_VIEWER_GLOBAL] !== undefined } catch { return false }
    }

    /** BootManifest 清单（modules / plugins 两列）里是否出现某包 id。
     *  行形宽容错：对象行读 id、字符串行直用，其余忽略；前缀必须完整
     *  （含 /client、@版本 后缀都算同包）。 */
    const manifestHasId = (manifest, prefix) => {
      if (manifest === null || typeof manifest !== 'object') return false
      for (const key of ['modules', 'plugins']) {
        const rows = manifest[key]
        if (!Array.isArray(rows)) continue
        for (const row of rows) {
          const id = row !== null && typeof row === 'object' ? row.id : row
          if (typeof id !== 'string' || id === '') continue
          if (id === prefix || id.startsWith(prefix + '/') || id.startsWith(prefix + '@')) return true
        }
      }
      return false
    }

    /** 官方「远程连接」客户端模块是否在清单中。 */
    const officialRemoteConnection = (manifest) => manifestHasId(manifest, OFFICIAL_REMOTE_CONN)

    /** LiveShare 主人半是否已挂载（client Remote 命名空间存在性；未启用
     *  或 cordis 守卫拒绝访问时一律 false——缺席即照旧）。 */
    const liveshareActive = (ctx) => {
      try { return ctx?.remote?.liveshareShares !== undefined } catch { return false }
    }

    /**
     * 手机访问半区让位策略（纯函数，决策矩阵见 test/compat.mjs）：
     * - 'hide'：观看页——连接中心整体不可用（优先级最高）；
     * - 'trim'：官方远程连接在场 + 宿主半给了 advertised + 通告地址非
     *   回环 + 开关开启 → 临时 token 二维码收起（官方扫码/配对覆盖），
     *   稳定收藏与授权接入保留；
     * - 'full'：其余全部照旧（官方缺席 / 地址回环官方二维码自身不可用 /
     *   旧宿主半无 advertised 字段 / 开关关闭）。
     */
    const sharePolicy = ({ viewer = false, official = false, loopback = false, officialFirst = true, hostAware = false } = {}) => {
      if (viewer === true) return 'hide'
      if (official === true && hostAware === true && loopback === false && officialFirst === true) return 'trim'
      return 'full'
    }

    /**
     * DSH NEXT 内建 LAN HTTPS 状态解析（纯函数，决策输入用）：
     * 桌面壳 renderer 桥 `desktopNext.state()`（preferences + lan 快照）与
     * `desktopNext.browserLinks()`（localUrl + lanUrls）的组合裁剪。全字段
     * 容错：任何形状不符 / 未就绪都返回 null——调用方视同「无内建 LAN」，
     * 一切走原始兜底。web / PWA / 旧壳根本没有 desktopNext 全局，天然 null。
     * @param {unknown} state desktopNext.state() 的返回（NextDesktopRuntime.state() 快照）
     * @param {unknown} links desktopNext.browserLinks() 的返回（{ localUrl, lanUrls }）
     * @returns {{ ready: true, urls: string[], addresses: string[], port: number, fingerprint: string } | null}
     */
    const nextLanFromState = (state, links) => {
      try {
        if (state === null || typeof state !== 'object') return null
        const prefs = state.preferences
        if (prefs === null || typeof prefs !== 'object') return null
        const lan = state.lan
        if (lan === null || typeof lan !== 'object') return null
        if (prefs.browserAccess !== true || prefs.networkExposure !== 'lan') return null
        if (lan.state !== 'ready') return null
        const port = lan.actualPort
        if (!Number.isSafeInteger(port) || port <= 0 || port > 65535) return null
        const urls = links !== null && typeof links === 'object' && Array.isArray(links.lanUrls)
          ? links.lanUrls.filter((u) => typeof u === 'string' && u.startsWith('https://'))
          : []
        if (urls.length === 0) return null
        const addresses = Array.isArray(lan.addresses)
          ? lan.addresses.filter((a) => typeof a === 'string' && a !== '')
          : []
        const fingerprint = typeof lan.caFingerprint === 'string' ? lan.caFingerprint : ''
        return { ready: true, urls, addresses, port, fingerprint }
      } catch { return null }
    }

    /**
     * 内建 LAN 让位策略（纯函数）：只有「内建 LAN 已就绪 + 用户开关打开」
     * 才收起临时 token 二维码改出引导卡；缺一不可——默认（开关关 / 探测
     * 不到 / 形状不符）一律 'full'，原始兜底（转发器 + 临时码）原样保留。
     * @param {{ ready?: boolean, yieldOn?: boolean }} input
     * @returns {'guide' | 'full'}
     */
    const nextLanPolicy = ({ ready = false, yieldOn = false } = {}) => {
      if (ready === true && yieldOn === true) return 'guide'
      return 'full'
    }

    /** 官方 liveshare client 会话头分享按钮的八语 aria-label（官方
     *  locales.ts 的 header.action，0.3.0-rc.3）：命令面板直连的定位文案。 */
    const LS_SHARE_LABELS = ['分享', 'Share', '共有', 'Compartir', 'Partager', 'Teilen', 'Поделиться', 'Compartilhar']

    /**
     * 分享清单摘要（🌐 徽章与连接中心官方状态行共用；主人页专用）。
     * 全字段容错：非数组 / 畸形行丢弃，绝不抛。
     * @param {readonly unknown[]} shares liveshareShares.list() 的 value.shares（OwnerShareView[]）
     * @param {number | undefined} now 当前时刻（缺省 Date.now()），过期判定用
     * @returns {{ total: number, online: number, expired: number, writing: number }}
     */
    const summarizeShares = (shares, now) => {
      const at = typeof now === 'number' && Number.isFinite(now) ? now : Date.now()
      const rows = Array.isArray(shares) ? shares : []
      let online = 0
      let expired = 0
      let writing = 0
      for (const share of rows) {
        if (share === null || typeof share !== 'object') continue
        if (share.online === true) online++
        const expiresAt = Date.parse(String(share.expiresAt ?? ''))
        if (Number.isFinite(expiresAt) && expiresAt <= at) expired++
        if (share.sessionMode === 'write') writing++
      }
      return { total: rows.length, online, expired, writing }
    }

    let viewer = false
    let ctxRef = null
    const official = () => { try { return officialRemoteConnection(ctxRef?.modules?.manifest) } catch { return false } }
    const liveshare = () => { try { return liveshareActive(ctxRef) } catch { return false } }
    const init = (ctx) => {
      ctxRef = ctx !== null && typeof ctx === 'object' ? ctx : null
      viewer = isViewerPage()
      try { globalThis.__dshCtbCompat = { viewer, official: official(), liveshare: liveshare() } } catch { /* 诊断面缺席不影响 */ }
      return viewer
    }

    return { init, isViewerPage, isViewer: () => viewer, manifestHasId, officialRemoteConnection, official, liveshareActive, liveshare, sharePolicy, nextLanFromState, nextLanPolicy, summarizeShares, LS_SHARE_LABELS }
  },
})
