/**
 * 会话 Tab 条纯排布算法（client.tabs.js）的独立测试：
 *   node test/tabs.mjs
 * 覆盖：
 *   - reconcileQueues：三区归位、legacy active 迁移、消失/跨区清理、⋯ 打开未显示会话挪到区尾；
 *   - groupByWorkspace：运行/未读按工作区顺序稳定分组；
 *   - computeFrontFold：前排折叠嵌套规则（固定×运行/未读不折、当前保底不折、固定→运行→未读顺延）；
 *   - applyZoneAndFoldFilters：分区显示开关 + 前排折叠联动与保底策略。
 */
import assert from 'node:assert/strict'

globalThis.window = globalThis
let moduleDef = null
globalThis.__ModuleLoader__ = { load(def) { moduleDef = def } }

await import(new URL('../client.tabs.js', import.meta.url).href)
assert.ok(moduleDef !== null, 'client.tabs.js 必须向 __ModuleLoader__ 注册定义')
const tabs = moduleDef.factory()

/* ── 1. reconcileQueues：三区归位、跨区与 legacy 迁移 ──────────── */
{
  const zones = { s1: 'running', s2: 'unread', s3: 'read', s4: 'running', s5: 'read' }
  const zoneOf = (id) => zones[id] ?? 'read'

  /* 1a. legacy active 迁移 */
  const migrated = tabs.reconcileQueues({
    mains: ['s1', 's2', 's3'],
    runningQ: [],
    unreadQ: [],
    readQ: [],
    legacyActiveQ: ['s1', 's2', 's3', 'gone'],
    zoneOf,
    currentTabId: 's1',
    lastShownIds: new Set(),
  })
  assert.deepEqual(migrated.runningQ, ['s1'])
  assert.deepEqual(migrated.unreadQ, ['s2'])
  assert.deepEqual(migrated.readQ, ['s3'])

  /* 1b. 保留原队列顺序 + 追加新人 + 清理消失项 + ⋯ 点开未显示项挪到区尾 */
  const r2 = tabs.reconcileQueues({
    mains: ['s1', 's2', 's3', 's4', 's5'],
    runningQ: ['s4', 's1', 'gone'],
    unreadQ: ['s2'],
    readQ: ['s3', 's5'],
    zoneOf,
    currentTabId: 's3',
    lastShownIds: new Set(['s1', 's4']),
  })
  assert.deepEqual(r2.runningQ, ['s4', 's1'])
  assert.deepEqual(r2.unreadQ, ['s2'])
  assert.deepEqual(r2.readQ, ['s5', 's3'], '从 ⋯ 打开的未显示已读会话应挪到 readQ 末尾（显示最前）')

  /* 1c. 已在条子上的会话切换不重排 */
  const r3 = tabs.reconcileQueues({
    mains: ['s1', 's4'],
    runningQ: ['s4', 's1'],
    unreadQ: [],
    readQ: [],
    zoneOf,
    currentTabId: 's4',
    lastShownIds: new Set(['s1', 's4']),
  })
  assert.deepEqual(r3.runningQ, ['s4', 's1'], '已在可视区内的切换不得重排')
  console.log('ok  reconcileQueues')
}

/* ── 2. groupByWorkspace：按工作区稳定排序 ─────────────────────── */
{
  const wsOrder = new Map([['a1', 1], ['b1', 0], ['a2', 1], ['b2', 0]])
  const out = tabs.groupByWorkspace(['a1', 'b1', 'orphan', 'a2', 'b2'], wsOrder)
  assert.deepEqual(out, ['b1', 'b2', 'a1', 'a2', 'orphan'], '同工作区保持相对序，无归属排最后')
  assert.deepEqual(tabs.groupByWorkspace(['x', 'y'], new Map()), ['x', 'y'])
  console.log('ok  groupByWorkspace')
}

/* ── 3. computeFrontFold：前排折叠嵌套规则与优先级 ────────────── */
{
  const active = new Set(['p_run'])
  const isPinnedActive = (id) => active.has(id)

  /* 3a. 有安静固定项时优先折固定，活跃固定与当前绝不进可折集合 */
  const f1 = tabs.computeFrontFold({
    pinnedIds: ['p_quiet', 'p_run', 'p_cur'],
    pinnedSet: new Set(['p_quiet', 'p_run', 'p_cur']),
    runDisplay: ['p_quiet', 'p_run', 'p_cur', 'r1'],
    unreadDisplay: ['u1'],
    currentTabId: 'p_cur',
    isPinnedActive,
  })
  assert.equal(f1.target, 'pinned')
  assert.deepEqual(f1.foldable, ['p_quiet'])
  assert.equal(f1.count, 1)

  /* 3b. 固定全部活跃/当前时顺延折运行中（非固定、非当前） */
  const f2 = tabs.computeFrontFold({
    pinnedIds: ['p_run'],
    pinnedSet: new Set(['p_run']),
    runDisplay: ['p_run', 'r1', 'r2'],
    unreadDisplay: ['u1'],
    currentTabId: 'r1',
    isPinnedActive,
  })
  assert.equal(f2.target, 'running')
  assert.deepEqual(f2.foldable, ['r2'])

  /* 3c. 固定与运行中都无可折成员时顺延折未读 */
  const f3 = tabs.computeFrontFold({
    pinnedIds: ['p_run'],
    pinnedSet: new Set(['p_run']),
    runDisplay: ['p_run'],
    unreadDisplay: ['u1', 'u2'],
    currentTabId: 'u1',
    isPinnedActive,
  })
  assert.equal(f3.target, 'unread')
  assert.deepEqual(f3.foldable, ['u2'])

  /* 3d. 三组均无可折成员 → undefined（按钮隐藏） */
  const f4 = tabs.computeFrontFold({
    pinnedIds: ['p_run'],
    pinnedSet: new Set(['p_run']),
    runDisplay: ['p_run'],
    unreadDisplay: ['u1'],
    currentTabId: 'u1',
    isPinnedActive,
  })
  assert.equal(f4.target, undefined)
  assert.equal(f4.count, 0)
  console.log('ok  computeFrontFold')
}

/* ── 4. applyZoneAndFoldFilters：折叠 + 分区显示开关 + 保底 ─────── */
{
  const pinnedSet = new Set(['p_quiet', 'p_run'])
  const isPinnedActive = (id) => id === 'p_run'

  /* 4a. 折固定：安静固定收起，活跃固定保留，非固定运行保留 */
  const resPin = tabs.applyZoneAndFoldFilters({
    zoneRun: ['p_quiet', 'p_run', 'r1'],
    zoneUnread: ['u1'],
    pinnedIds: ['p_quiet', 'p_run'],
    pinnedSet,
    currentTabId: 'r1',
    currentZone: 'running',
    tabsShowRun: true,
    tabsShowUnread: true,
    frontFoldOn: true,
    foldTarget: 'pinned',
    isPinnedActive,
  })
  assert.deepEqual(resPin.runIds, ['p_run', 'r1'])
  assert.deepEqual(resPin.unreadIds, ['u1'])

  /* 4b. 折运行中：固定全保底 + 当前保底，其余运行收起 */
  const resRun = tabs.applyZoneAndFoldFilters({
    zoneRun: ['p_quiet', 'p_run', 'r1', 'r2'],
    zoneUnread: ['u1'],
    pinnedIds: ['p_quiet', 'p_run'],
    pinnedSet,
    currentTabId: 'r1',
    currentZone: 'running',
    tabsShowRun: true,
    tabsShowUnread: true,
    frontFoldOn: true,
    foldTarget: 'running',
    isPinnedActive,
  })
  assert.deepEqual(resRun.runIds, ['p_quiet', 'p_run', 'r1'])

  /* 4c. 关掉运行区与未读区显示：固定仍显，当前在未读时仍单显保底 */
  const resOff = tabs.applyZoneAndFoldFilters({
    zoneRun: ['p_quiet', 'p_run', 'r1'],
    zoneUnread: ['u1', 'u2'],
    pinnedIds: ['p_quiet', 'p_run'],
    pinnedSet,
    currentTabId: 'u2',
    currentZone: 'unread',
    tabsShowRun: false,
    tabsShowUnread: false,
    frontFoldOn: false,
    foldTarget: undefined,
    isPinnedActive,
  })
  assert.deepEqual(resOff.runIds, ['p_quiet', 'p_run'])
  assert.deepEqual(resOff.unreadIds, ['u2'])
  console.log('ok  applyZoneAndFoldFilters')
}

/* ── 5. computeTabsLeft：对齐侧栏右缘、钳制与防未就绪锁死 ───────── */
{
  /* 5a. 侧栏展开且工作区按钮可见：工作区按钮右缘对齐 sidebarRight - 8 */
  assert.deepEqual(
    tabs.computeTabsLeft({ sidebarRight: 260, menuLeft: 56, wsVisible: true, wsWidth: 92, collapsed: false }),
    { left: '160px', maxWidth: '196px' },
  )
  /* 5b. 侧栏较窄时钳制到 menuLeft，不压住左上角菜单 */
  assert.deepEqual(
    tabs.computeTabsLeft({ sidebarRight: 150, menuLeft: 56, wsVisible: true, wsWidth: 120, collapsed: false }),
    { left: '56px', maxWidth: '86px' },
  )
  /* 5c. 关闭工作区按钮时直接对齐 sidebarRight（不再虚扣 128px） */
  assert.deepEqual(
    tabs.computeTabsLeft({ sidebarRight: 260, menuLeft: 56, wsVisible: false, wsWidth: 0, collapsed: false }),
    { left: '260px', maxWidth: '140px' },
  )
  /* 5d. 侧栏折叠：回退 collapsedLeft 与 140px 上限 */
  assert.deepEqual(
    tabs.computeTabsLeft({ sidebarRight: 0, menuLeft: 56, wsVisible: true, wsWidth: 0, collapsed: true, collapsedLeft: 'calc(48px + 12px)' }),
    { left: 'calc(48px + 12px)', maxWidth: '140px' },
  )
  /* 5e. 侧栏或工作区按钮尚未完成布局时返回 null 触发重试 */
  assert.equal(tabs.computeTabsLeft({ sidebarRight: 0, menuLeft: 56, wsVisible: true, wsWidth: 80, collapsed: false }), null)
  assert.equal(tabs.computeTabsLeft({ sidebarRight: 260, menuLeft: 56, wsVisible: true, wsWidth: 0, collapsed: false }), null)
  console.log('ok  computeTabsLeft')
}

console.log('tabs: all tests passed')
