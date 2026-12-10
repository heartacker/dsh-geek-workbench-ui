import test from 'node:test'
import assert from 'node:assert/strict'
import { ctbTurnEndDefinition } from '../index.js'

const { apply, init, stateSchema, key, wire } = ctbTurnEndDefinition

test('ctbTurnEnd: 键名与初始状态契约', () => {
  assert.equal(key, 'ctbTurnEnd')
  const state = init({}, 0)
  assert.deepEqual(state, { turn: -1, seq: 0, time: 0, truncated: false })
  assert.equal(stateSchema.parse(state), state)
})

test('ctbTurnEnd: 无关事件零下游工作（同引用直返）', () => {
  const state = init({}, 0)
  assert.equal(apply(state, { type: 'user/message', seq: 1, data: { content: [] } }), state)
  assert.equal(apply(state, { type: 'tool/result', seq: 2, data: {} }), state)
  assert.equal(apply(state, { type: 'assistant/message', seq: 3, data: { message: { content: [{ type: 'text', text: 'hi' }] } } }), state)
})

test('ctbTurnEnd: 正常收尾 → 截断收尾 → 续上清除', () => {
  let state = init({}, 0)
  state = apply(state, { type: 'turn/start', seq: 1, time: 100, data: { turn: 1 } })
  assert.equal(state.truncated, false)
  state = apply(state, { type: 'turn/end', seq: 2, time: 200, data: { turn: 1, reason: { kind: 'completed' } } })
  assert.deepEqual(state, { turn: 1, seq: 2, time: 200, truncated: false })
  state = apply(state, { type: 'turn/start', seq: 3, time: 300, data: { turn: 2 } })
  state = apply(state, { type: 'turn/end', seq: 4, time: 400, data: { turn: 2, reason: { kind: 'max-tokens' } } })
  assert.deepEqual(state, { turn: 2, seq: 4, time: 400, truncated: true })
  /* 同轮重复收尾：同引用（变更馈送保持安静） */
  assert.equal(apply(state, { type: 'turn/end', seq: 4, time: 400, data: { turn: 2, reason: { kind: 'max-tokens' } } }), state)
  /* 继续（新轮次开始）清除截断标记 */
  state = apply(state, { type: 'turn/start', seq: 5, time: 500, data: { turn: 3 } })
  assert.equal(state.truncated, false)
  assert.equal(state.turn, 2)
})

test('ctbTurnEnd: wire 恒等视图且不进会话列表摘要', () => {
  const state = { turn: 7, seq: 9, time: 123, truncated: true }
  assert.deepEqual(wire.view(state), state)
  assert.deepEqual(wire.viewSchema.parse(wire.view(state)), state)
  assert.equal(wire.summary, false)
})
