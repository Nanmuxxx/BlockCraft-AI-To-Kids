import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { withClassroom, operator } from './local-classroom.mjs'
import { lessonId, lessonVersion } from '../../src/learning/first-lesson/contract.ts'

function task(projectId = randomUUID(), kind = 'review') {
  const envelope = { lessonId, lessonVersion, projectId, requestId: randomUUID(), revision: kind === 'review' ? 0 : 2 }
  return kind === 'review' ? { ...envelope, kind, stage: 'review', caseId: 'cup', selectedFields: ['pattern', 'color', 'opening'] }
    : { ...envelope, kind, stage: 'revise', caseId: 'pouch', fieldId: 'opening', observation: 'unclear-label', intent: 'ask-question' }
}

test('12 组各两类共 24 笔；同时重放、查询和撤销', async t => {
  const { send, login, audit, coach } = await withClassroom(t)
  const cookies = await Promise.all(Array.from({ length: 12 }, (_, i) => login(i + 1)))
  const plans = cookies.flatMap(cookie => {
    const project = randomUUID()
    return ['review', 'rename'].map(kind => ({ cookie, request: task(project, kind) }))
  })
  const sends = [...plans, plans[0]]
  const responses = await Promise.all(sends.map(({ cookie, request }) => coach(cookie, request)))
  for (let i = 0; i < responses.length; i++) {
    const { cookie, request } = sends[i]
    const r = responses[i]
    assert.ok([200, 202].includes(r.status))
    assert.equal(r.json.requestId, request.requestId)
    assert.equal(r.json.revision, request.revision)
    assert.equal(r.json.projectId, request.projectId)
    const confirmed = await send('/api/mochi/requests/' + request.requestId, { cookie })
    assert.equal(confirmed.status, 200)
    assert.equal(confirmed.json.status, 'ready')
    assert.equal(confirmed.json.source, 'simulated-mochi')
    assert.equal(confirmed.json.suggestion.kind, request.kind)
  }
  const entries = await audit()
  assert.equal(entries.length, 24)
  assert.equal(new Set(entries.map(e => e.requestId)).size, 24)
  assert.equal(new Set(entries.map(e => e.groupId)).size, 12)
  for (const e of entries) {
    assert.equal(e.chargeState, 'settled')
    assert.equal(e.source, 'simulated-mochi')
    assert.ok(e.usage.total_tokens > 0)
    assert.ok(e.chargedNano > 0 && e.chargedNano <= e.reservedNano)
  }
  const { cookie, request } = plans[0]
  const anonymous = await send('/api/class/session')
  assert.deepEqual(anonymous.json, { joined: false })
  assert.equal(anonymous.headers.get('Cache-Control'), 'no-store')
  const session = (await send('/api/class/session', { cookie })).json
  assert.equal(session.joined,true)
  assert.match(session.scope,/^[a-f0-9]{64}$/)
  assert.equal(session.scope,(await send('/api/class/session',{cookie:await login(1)})).json.scope)
  const otherScope=(await send('/api/class/session',{cookie:cookies[1]})).json.scope
  assert.notEqual(otherScope,session.scope)
  assert.equal((await send('/api/mochi/coach',{cookie,body:task(),headers:{'X-Lesson-Scope':otherScope}})).status,403)
  assert.equal((await coach(cookie, { ...request, selectedFields: ['color'] })).status, 409)
  assert.equal((await send('/api/mochi/requests/' + request.requestId, { cookie: cookies[1] })).status, 404)
  assert.equal((await coach(cookie, task())).json.error, 'budget-exhausted')
  const replay = await coach(cookie, request)
  assert.equal(replay.json.source, 'simulated-mochi')
  assert.equal(replay.json.requestId, request.requestId)
  const revoke = await send('/api/teacher/revoke', { headers: operator, body: { groupId: 'group-01' } })
  assert.ok(revoke.status >= 200 && revoke.status < 300)
  assert.deepEqual((await send('/api/class/session', { cookie })).json, { joined: false })
  assert.equal((await send('/api/mochi/requests/' + request.requestId, { cookie })).status, 403)
  assert.equal((await coach(cookie, request)).status, 403)
  assert.equal((await audit()).length, 24)
})

test('共享账户上限 3；12 组同时准入，仅三笔外发', async t => {
  const { login, coach, audit } = await withClassroom(t, ['--account-limit', '3'])
  const cookies = await Promise.all(Array.from({ length: 12 }, (_, i) => login(i + 1)))
  const results = await Promise.all(cookies.map(c => coach(c, task())))
  assert.equal(results.filter(r => r.json.source === 'simulated-mochi').length, 3)
  assert.equal(results.filter(r => r.json.error === 'budget-exhausted').length, 9)
  assert.equal((await audit()).length, 3)
})

for (const fault of ['timeout', 'rate-limit', 'invalid-output', 'provider-error']) {
  test('故障降级与幂等回查 · ' + fault, async t => {
    const { send, login, audit, coach } = await withClassroom(t, ['--fault', fault])
    const cookie = await login(1), request = task()
    const result = await coach(cookie, request)
    assert.equal(result.json.status, 'degraded')
    assert.equal(result.json.source, 'offline-hint')
    assert.equal(result.json.error, fault)
    assert.deepEqual((await coach(cookie, request)).json, result.json)
    assert.deepEqual((await send('/api/mochi/requests/' + request.requestId, { cookie })).json, result.json)
    const entries = await audit()
    assert.equal(entries.length, 1)
    const [e] = entries
    assert.equal(e.requestId, request.requestId)
    if (fault === 'invalid-output') {
      assert.equal(e.chargeState, 'settled')
      assert.ok(e.usage.total_tokens > 0 && e.chargedNano > 0)
    } else {
      assert.equal(e.chargeState, 'unknown')
      assert.ok(e.reservedNano > 0)
      assert.equal(e.chargedNano, null)
    }
  })
}
