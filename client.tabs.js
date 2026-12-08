;window.__ModuleLoader__.load({
  id: 'dsh-geek-workbench-ui/client.tabs.js',
  factory() {
    /* ============ 会话 Tab 条纯排布算法（三区队列 / 工作区分组 / 前排折叠） ============
       与 DOM / localStorage 解耦，供 client.js 与 test/tabs.mjs 共用。 */

    const reconcileQueues = ({
      mains,
      runningQ,
      unreadQ,
      readQ,
      legacyActiveQ,
      zoneOf,
      currentTabId,
      lastShownIds,
    }) => {
      let runQ = Array.isArray(runningQ) ? runningQ.slice() : []
      let unQ = Array.isArray(unreadQ) ? unreadQ.slice() : []
      let rQ = Array.isArray(readQ) ? readQ.slice() : []
      /* 旧双区数据迁移：active 队列按现状拆进三区。 */
      if (runQ.length === 0 && unQ.length === 0 && Array.isArray(legacyActiveQ)) {
        for (const id of legacyActiveQ) {
          const z = zoneOf(id)
          if (z === 'running') runQ.push(id)
          else if (z === 'unread') unQ.push(id)
          else if (!rQ.includes(id)) rQ.push(id)
        }
      }
      const known = new Set(mains)
      runQ = runQ.filter(id => known.has(id) && zoneOf(id) === 'running')
      unQ = unQ.filter(id => known.has(id) && zoneOf(id) === 'unread')
      rQ = rQ.filter(id => known.has(id) && zoneOf(id) === 'read')
      const placed = new Set([...runQ, ...unQ, ...rQ])
      for (const id of mains) {
        if (placed.has(id)) continue
        const z = zoneOf(id)
        ;(z === 'running' ? runQ : z === 'unread' ? unQ : rQ).push(id)
      }
      /* ⋯ 打开未显示的会话 → 挪到所属区末尾（首帧未测量完时不误触）。 */
      if (currentTabId !== undefined && known.has(currentTabId)
        && lastShownIds !== undefined && lastShownIds.size > 0 && !lastShownIds.has(currentTabId)) {
        runQ = runQ.filter(id => id !== currentTabId)
        unQ = unQ.filter(id => id !== currentTabId)
        rQ = rQ.filter(id => id !== currentTabId)
        const z = zoneOf(currentTabId)
        ;(z === 'running' ? runQ : z === 'unread' ? unQ : rQ).push(currentTabId)
      }
      return { runningQ: runQ, unreadQ: unQ, readQ: rQ }
    }

    const groupByWorkspace = (queue, wsOrder) => {
      if (wsOrder === undefined || wsOrder === null || wsOrder.size === 0) return queue
      return queue
        .map((id, i) => ({ id, i }))
        .sort((a, b) => (wsOrder.get(a.id) ?? Infinity) - (wsOrder.get(b.id) ?? Infinity) || a.i - b.i)
        .map(e => e.id)
    }

    const computeFrontFold = ({
      pinnedIds,
      pinnedSet,
      runDisplay,
      unreadDisplay,
      currentTabId,
      isPinnedActive,
    }) => {
      const foldableOf = (target) => {
        if (target === 'pinned') return pinnedIds.filter(id => id !== currentTabId && !isPinnedActive(id))
        if (target === 'running') return runDisplay.filter(id => id !== currentTabId && !pinnedSet.has(id))
        if (target === 'unread') return unreadDisplay.filter(id => id !== currentTabId && !pinnedSet.has(id))
        return []
      }
      const p = foldableOf('pinned')
      if (p.length > 0) return { target: 'pinned', foldable: p, count: p.length }
      const r = foldableOf('running')
      if (r.length > 0) return { target: 'running', foldable: r, count: r.length }
      const u = foldableOf('unread')
      if (u.length > 0) return { target: 'unread', foldable: u, count: u.length }
      return { target: undefined, foldable: [], count: 0 }
    }

    const applyZoneAndFoldFilters = ({
      zoneRun,
      zoneUnread,
      pinnedIds,
      pinnedSet,
      currentTabId,
      currentZone,
      tabsShowRun,
      tabsShowUnread,
      frontFoldOn,
      foldTarget,
      isPinnedActive,
    }) => {
      const baseR = currentZone === 'running' && currentTabId !== undefined ? [currentTabId] : []
      const baseU = currentZone === 'unread' && currentTabId !== undefined ? [currentTabId] : []
      const baseB = currentZone === 'read' && currentTabId !== undefined ? [currentTabId] : []
      let runIds = tabsShowRun ? zoneRun.slice() : [...new Set([...pinnedIds, ...baseR])]
      let unreadIds = tabsShowUnread ? zoneUnread.slice() : baseU.slice()
      if (frontFoldOn && foldTarget === 'pinned') {
        runIds = runIds.filter(id => id === currentTabId || !pinnedSet.has(id) || isPinnedActive(id))
      } else if (frontFoldOn && foldTarget === 'running') {
        runIds = [...new Set([...pinnedIds, ...baseR])]
      } else if (frontFoldOn && foldTarget === 'unread') {
        unreadIds = baseU.slice()
      }
      return { runIds, unreadIds, baseR, baseU, baseB }
    }

    const computeTabsLeft = ({
      sidebarRight,
      menuLeft,
      wsVisible,
      wsWidth,
      collapsed,
      collapsedLeft,
    }) => {
      if (collapsed === true) {
        return { left: collapsedLeft ?? (String(menuLeft) + 'px'), maxWidth: '140px' }
      }
      if (!Number.isFinite(sidebarRight) || sidebarRight <= 0) return null
      const rightEdge = Math.round(sidebarRight)
      if (wsVisible === true) {
        const availWs = Math.max(80, rightEdge - menuLeft - 8)
        if (!Number.isFinite(wsWidth) || wsWidth <= 0) return null
        const wsSpan = Math.ceil(wsWidth) + 8
        return {
          left: String(Math.max(menuLeft, rightEdge - wsSpan)) + 'px',
          maxWidth: String(availWs) + 'px',
        }
      }
      return {
        left: String(Math.max(menuLeft, rightEdge)) + 'px',
        maxWidth: '140px',
      }
    }

    return {
      reconcileQueues,
      groupByWorkspace,
      computeFrontFold,
      applyZoneAndFoldFilters,
      computeTabsLeft,
    }
  },
})
