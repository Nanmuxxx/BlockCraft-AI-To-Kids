import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { verifySettlement } from '../../tools/first-lesson/verify-settlement.mjs'

function fixture() {
  const projectId = '4231c53b-b52c-49a6-b038-960a65668aff'
  const requestIds = ['a789f04f-aecb-41b3-9ecc-f40da8ce5c31', '71cfca33-cb6e-4129-a1af-ec0bbee9cc55']
  const observations = ['review', 'rename'].map((kind, i) => ({
    displayedSource: 'live-mochi',
    response: {
      lessonId: 'lost-found-v1',
      lessonVersion: '1.0.0',
      projectId,
      requestId: requestIds[i],
      revision: i,
      status: 'ready',
      source: 'live-mochi',
      suggestion: { kind },
    },
  }))
  const entries = observations.map(({ response }, i) => ({
    mode: 'live',
    source: 'live-mochi',
    model: 'kimi-k3.1-pro',
    providerId: 'offline-fixture-' + i,
    projectId,
    revision: i,
    kind: response.suggestion.kind,
    requestId: response.requestId,
    started: 1000 + i,
    finished: 1250 + i,
    chargeState: 'settled',
    tier: 'standard-5m',
    reservedNano: 96_256_000,
    priceSnapshot: {
      model: 'kimi-k3.1-pro',
      version: 'kimi-k3.1-pro',
      tier: 'standard-5m',
      start: 800,
      end: 2000,
      rates: { hit: 1300, write: 13000, miss: 13000, output: 68000 },
      limits: { input: 2048, output: 1024 },
      reservation: 96_256_000,
    },
    usage: {
      prompt_tokens: 120,
      completion_tokens: 30,
      total_tokens: 150,
      prompt_cache_hit_tokens: 0,
      prompt_cache_write_tokens: 90,
      prompt_cache_miss_tokens: 30,
      prompt_tokens_details: { cache_write_tokens: 90 },
      completion_tokens_details: { reasoning_tokens: 20 },
    },
    chargedNano: 3_600_000,
  }))
  const second = entries[1]
  Object.assign(second.usage, {
    prompt_cache_hit_tokens: 90,
    prompt_cache_write_tokens: 0,
    cached_tokens: 90,
    prompt_tokens_details: { cached_tokens: 90 },
  })
  second.chargedNano = 2_547_000
  const ledger = {
    mode: 'live',
    halted: false,
    entries,
    grant: { receipt: 'a'.repeat(64), priorCalls: 0, priorNano: 0, maxCalls: 2, maxNano: 1_000_000_000 },
  }
  return { observations, ledger }
}

test('Kimi 5m writes, hits, ordinary input and total output independently recompute the two-line grant', () => {
  const { observations, ledger } = fixture()
  const proof = verifySettlement('live', observations, ledger)
  assert.equal(proof.verifiedTotalNano, 6_147_000)
  assert.equal(proof.verifiedTotalCny, '0.006147000')
  assert.equal(proof.remainingNano, 993_853_000)
  assert.equal(proof.remainingCalls, 0)
})

test('rejects mismatched native usage, pricing, IDs, revisions, ceilings, and unaccounted admissions', () => {
  const errors = [
    (f) => {
      f.ledger.entries[1].usage.cached_tokens--
    },
    (f) => {
      f.ledger.entries[0].usage.prompt_cache_write_tokens--
    },
    (f) => {
      f.ledger.entries[0].usage.prompt_cache_miss_tokens++
    },
    (f) => {
      delete f.ledger.entries[0].usage.prompt_tokens_details
    },
    (f) => {
      f.ledger.entries[0].usage.completion_tokens_details.reasoning_tokens = 31
    },
    (f) => {
      f.ledger.entries[0].priceSnapshot.rates.write++
    },
    (f) => {
      f.ledger.entries[0].priceSnapshot.end = 999
    },
    (f) => {
      f.ledger.entries[0].providerId = f.ledger.entries[1].providerId
    },
    (f) => {
      f.ledger.entries[0].model = 'kimi-overridden'
    },
    (f) => {
      f.ledger.entries[0].revision++
    },
    (f) => {
      f.ledger.entries[0].kind = 'rename'
    },
    (f) => {
      f.ledger.entries[0].chargedNano++
    },
    (f) => {
      f.ledger.entries[0].chargeState = 'unknown'
    },
    (f) => {
      f.ledger.entries.push({ ...f.ledger.entries[0], chargeState: 'reserved' })
    },
    (f) => {
      f.ledger.grant.maxCalls = 3
    },
    (f) => {
      f.ledger.grant.maxNano++
    },
    (f) => {
      f.ledger.grant.priorCalls = 1
    },
    (f) => {
      f.ledger.halted = true
    },
    (f) => {
      f.observations[1].displayedSource = 'simulated-mochi'
    },
  ]
  for (const [i, mutate] of errors.entries()) {
    const fixtureData = fixture()
    mutate(fixtureData)
    assert.throws(
      () => verifySettlement('live', fixtureData.observations, fixtureData.ledger),
      undefined,
      'mismatch ' + i,
    )
  }
})

function correctedFixture() {
  const f = fixture()
  const row = structuredClone(f.ledger.entries[0])
  Object.assign(row, {
    classId: 'pilot-class',
    groupId: 'pilot-group',
    requestId: 'aaf06090-09ca-42cd-b903-acaf4d739be8',
    started: 850,
    finished: 860,
    model: null,
    usage: null,
    providerId: null,
    chargedNano: 0,
    source: 'offline-hint',
    chargeState: 'not-dispatched',
  })
  const identifiers = {
    classId: row.classId,
    groupId: row.groupId,
    requestId: row.requestId,
    started: row.started,
    reason: 'unsupported-redirect-mode',
    grantReceipt: f.ledger.grant.receipt,
  }
  const evidence = {
    ...identifiers,
    upstreamModel: 'kimi-k3.1-pro',
    originalWorkerCall: { method: 'POST', redirect: 'error' },
    localTransport: {
      error: { exception: 'TypeError', message: 'Invalid redirect value' },
      manual: { status: 200 },
    },
    syntheticReceiverArrivals: 1,
    pilotProbe: { acceptsErrorRedirect: false },
    accountBalanceChangeDuringFailureCny: '0',
  }
  const bytes = Buffer.from(JSON.stringify(evidence))
  row.correction = {
    ...identifiers,
    correctedAt: 880,
    receipt: createHash('sha256').update(bytes).digest('hex'),
  }
  f.ledger.entries.unshift(row)
  return { ...f, bytes, row }
}

test('retains the audited zero-charge first admission without consuming a provider call', () => {
  const { observations, ledger, bytes, row } = correctedFixture()
  const result = verifySettlement('live', observations, ledger, bytes)
  assert.equal(result.notDispatchedCount, 1)
  assert.deepEqual(result.notDispatchedRequestIds, [row.requestId])
  assert.equal(result.remainingCalls, 0)
  assert.equal(result.remainingNano, 993_853_000)
})

test('rejects incomplete or misbound corrections, extra admissions, retained charges and altered evidence', () => {
  const cases = [
    (f) => {
      f.bytes = undefined
    },
    (f) => {
      f.bytes = Buffer.concat([f.bytes, Buffer.from('\n')])
    },
    (f) => {
      f.row.correction.receipt = 'b'.repeat(64)
    },
    (f) => {
      f.row.correction.grantReceipt = 'c'.repeat(64)
    },
    (f) => {
      f.row.correction.reason = 'network-timeout'
    },
    (f) => {
      f.row.requestId = '6ff609cd-eab9-4635-932e-dd319c265a01'
    },
    (f) => {
      f.row.groupId = f.row.correction.groupId = 'changed'
    },
    (f) => {
      f.row.correction.correctedAt = f.row.started - 1
    },
    (f) => {
      f.row.started = f.row.correction.started = f.row.finished = f.ledger.entries[1].started
    },
    (f) => {
      f.row.chargeState = 'unknown'
    },
    (f) => {
      f.row.chargeState = 'reserved'
    },
    (f) => {
      f.row.chargeState = 'settled'
    },
    (f) => {
      f.row.chargedNano = 1
    },
    (f) => {
      f.row.model = 'kimi-k3.1-pro'
    },
    (f) => {
      f.row.providerId = 'recorded-upstream-id'
    },
    (f) => {
      f.row.usage = {}
    },
    (f) => {
      f.row.reservedNano--
    },
    (f) => {
      f.row.priceSnapshot.rates.miss++
    },
    (f) => {
      f.ledger.entries.push({ ...f.row, requestId: '6ff609cd-eab9-4635-932e-dd319c265a01' })
    },
    (f) => {
      f.ledger.entries[1].correction = f.row.correction
    },
  ]
  for (const [i, mutate] of cases.entries()) {
    const f = correctedFixture()
    mutate(f)
    assert.throws(
      () => verifySettlement('live', f.observations, f.ledger, f.bytes),
      undefined,
      'invalid correction ' + i,
    )
  }
})
