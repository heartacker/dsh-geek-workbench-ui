/**
 * 片段库跨端同步纯函数（client.snippets.js 的 merge + index.js 的
 * sanitizeSnippets）的独立测试：
 *   node test/snippet-sync.mjs
 */
import assert from 'node:assert/strict'

/* ── 宿主半：sanitizeSnippets（白名单化，宁缺毋滥）──────────────── */
{
  const { sanitizeSnippets } = await import(new URL('../index.js', import.meta.url).href)

  /* 合法项通过，category 缺省补「默认」。 */
  const ok = sanitizeSnippets([{ title: ' 代码审查 ', text: '请审查', category: ' 运维 ' }])
  assert.equal(ok.length, 1)
  assert.equal(ok[0].title, '代码审查')
  assert.equal(ok[0].category, '运维')

  /* category 空 / 缺失 → 「默认」。 */
  assert.equal(sanitizeSnippets([{ title: 't', text: 'x' }])[0].category, '默认')
  assert.equal(sanitizeSnippets([{ title: 't', text: 'x', category: '   ' }])[0].category, '默认')

  /* 畸形项丢弃：非对象 / 空 title / 空 text / 非字符串字段。 */
  assert.deepEqual(sanitizeSnippets([null, 42, { text: 'no title' }, { title: 'no text' }, { title: '', text: 'x' }, 's']), [])
  assert.deepEqual(sanitizeSnippets([{ title: 1, text: 'x' }]), [])

  /* 截断封顶：title 120 / text 20000 / 条数 500。 */
  const long = { title: 't'.repeat(500), text: 'x'.repeat(99999) }
  const capped = sanitizeSnippets([long])
  assert.equal(capped[0].title.length, 120)
  assert.equal(capped[0].text.length, 20000)
  const many = Array.from({ length: 600 }, (_, i) => ({ title: 't' + i, text: 'x' }))
  assert.equal(sanitizeSnippets(many).length, 500)

  /* 非数组 → null（调用方区分「无库」与「空库」）。 */
  assert.equal(sanitizeSnippets(undefined), null)
  assert.equal(sanitizeSnippets('nope'), null)
  assert.deepEqual(sanitizeSnippets([]), [])
  console.log('ok  sanitizeSnippets（宿主半白名单）')
}

/* ── 客户端半：snMergeSnippets（并集去重合并）──────────────────── */
{
  globalThis.window = globalThis
  let moduleDef = null
  globalThis.__ModuleLoader__ = { load(def) { moduleDef = def } }
  await import(new URL('../client.snippets.js', import.meta.url).href)
  assert.ok(moduleDef !== null, 'client.snippets.js 必须向 __ModuleLoader__ 注册定义')
  const ms = moduleDef.factory((spec) => {
    if (spec === 'react') return { createElement: () => null, useEffect: () => {}, useState: () => [undefined, () => {}] }
    throw new Error('测试 shim 未预期的 require：' + String(spec))
  })
  assert.equal(typeof ms.merge, 'function', '导出必须包含 merge')

  /* 并集：两端各有新增全保留；重复（title+text 全同）去重；先 a 后 b 保序。 */
  const local = [
    { title: '审查', text: '请审查改动', category: '默认' },
    { title: '总结', text: '请总结', category: '默认' },
  ]
  const remote = [
    { title: '总结', text: '请总结', category: '默认' },
    { title: '日报', text: '写日报', category: '工作' },
  ]
  const merged = ms.merge(local, remote)
  assert.deepEqual(merged.map(s => s.title), ['审查', '总结', '日报'])

  /* 同名不同文（编辑冲突）两版并存——由用户删一份，绝不静默丢内容。 */
  const conflict = ms.merge([{ title: 't', text: 'v1' }], [{ title: 't', text: 'v2' }])
  assert.equal(conflict.length, 2)

  /* 畸形项丢弃 + category 规范化（缺失补「默认」）。 */
  const messy = ms.merge([{ title: 'a', text: 'x' }, null, { title: 'b' }], [{ title: 'c', text: 'y' }])
  assert.deepEqual(messy.map(s => s.title), ['a', 'c'])
  assert.equal(messy[0].category, '默认')

  /* 非数组容错。 */
  assert.deepEqual(ms.merge(undefined, remote).map(s => s.title), ['总结', '日报'])
  assert.deepEqual(ms.merge([], []), [])
  console.log('ok  snMergeSnippets（客户端并集合并）')
}

console.log('snippet-sync: all tests passed')
