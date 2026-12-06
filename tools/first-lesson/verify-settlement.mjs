// Compare locally exported browser replies and teacher ledger rows. No network access.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { lessonId, lessonVersion } from '../../src/learning/first-lesson/contract.ts'

const natural = (n) => Number.isSafeInteger(n) && n >= 0
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const pilotNano = 1_000_000_000

function verifyPilot(ledger, evidenceBytes) {
  const { grant } = ledger
  assert.ok(
    grant && /^[a-f0-9]{64}$/.test(grant.receipt) && !/^0+$/.test(grant.receipt),
    'independent grant receipt',
  )
  assert.equal(grant.priorCalls, 0)
  assert.equal(grant.priorNano, 0)
  assert.equal(grant.maxCalls, 2, 'pilot call ceiling')
  assert.equal(grant.maxNano, pilotNano, 'pilot currency ceiling')
  assert.equal(ledger.halted, false, 'halted account requires reconciliation')
  const settlements = ledger.entries.filter((row) => row.chargeState === 'settled')
  const corrections = ledger.entries.filter((row) => row.chargeState === 'not-dispatched')
  assert.equal(settlements.length, 2, 'two completed paid calls')
  assert.ok(corrections.length <= 1, 'at most the first admission can have this correction')
  assert.equal(
    ledger.entries.length,
    settlements.length + corrections.length,
    'unknown or unaccounted admission',
  )
  assert.ok(
    settlements.every((row) => row.correction == null),
    'paid rows cannot carry a pre-dispatch correction',
  )
  assert.equal(
    new Set(ledger.entries.map((row) => row.requestId)).size,
    ledger.entries.length,
    'unique admissions',
  )
  if (!corrections.length) return []
  const [row] = corrections
  assert.equal(row.source, 'offline-hint')
  assert.equal(row.kind, 'review')
  assert.ok(uuid.test(row.projectId) && uuid.test(row.requestId) && natural(row.revision))
  assert.ok(
    typeof row.classId === 'string' &&
      row.classId.length &&
      typeof row.groupId === 'string' &&
      row.groupId.length,
  )
  assert.ok(natural(row.started) && natural(row.finished) && row.started <= row.finished)
  assert.ok(
    settlements.every((s) => s.started > row.finished),
    'only the first admission was corrected',
  )
  assert.equal(row.chargedNano, 0)
  assert.equal(row.usage, null)
  assert.equal(row.model, null)
  assert.equal(row.providerId, null)
  verifyReservation(row)
  const c = row.correction
  assert.equal(c?.reason, 'unsupported-redirect-mode')
  assert.equal(c.grantReceipt, grant.receipt)
  for (const k of ['requestId', 'classId', 'groupId', 'started']) assert.equal(c[k], row[k], 'corrected ' + k)
  assert.ok(natural(c.correctedAt) && c.correctedAt >= row.finished)
  assert.ok(
    Buffer.isBuffer(evidenceBytes) && evidenceBytes.length > 0,
    'provide the original pre-dispatch evidence file',
  )
  const receipt = createHash('sha256').update(evidenceBytes).digest('hex')
  assert.equal(c.receipt, receipt, 'hash of original pre-dispatch evidence')
  const evidence = JSON.parse(evidenceBytes.toString('utf8'))
  for (const key of ['reason', 'requestId', 'classId', 'groupId', 'started', 'grantReceipt']) {
    assert.equal(evidence[key], c[key], 'evidence bound to corrected admission: ' + key)
  }
  assert.equal(evidence.upstreamModel, kimiModel)
  assert.deepEqual(evidence.originalWorkerCall, { method: 'POST', redirect: 'error' })
  assert.equal(evidence.localTransport.error.exception, 'TypeError')
  assert.match(evidence.localTransport.error.message, /Invalid redirect value/i)
  assert.equal(evidence.localTransport.manual.status, 200)
  assert.equal(evidence.syntheticReceiverArrivals, 1)
  assert.equal(evidence.pilotProbe.acceptsErrorRedirect, false)
  assert.equal(evidence.accountBalanceChangeDuringFailureCny, '0')
  return [row.requestId]
}

// Kimi's 5-minute write rate is separate from cache hits and ordinary input.
// Snapshots are supplied by the Worker. The expected rates below are independent
// integers, in nano-CNY/token, from the 2026-12-06 official price table.
const kimiModel = 'kimi-k3.1-pro'
const kimiRates = { hit: 1300, write: 13000, miss: 13000, output: 68000 }
const kimiLimits = { input: 2048, output: 1024 }
const priceSource = 'https://www.kimi.com/resources/model-api'
const usageSource = 'https://platform.kimi.com/docs/guide/context-caching'

function verifyReservation(row) {
  assert.equal(row.tier, 'standard-5m')
  const p = row.priceSnapshot
  assert.ok(p, 'tariff at reservation')
  assert.equal(p.model, kimiModel)
  assert.equal(p.version, kimiModel)
  assert.equal(p.tier, row.tier)
  assert.ok(
    natural(p.start) && natural(p.end) && p.start <= row.started && row.started < p.end,
    'admission inside tariff window',
  )
  assert.deepEqual(p.rates, kimiRates)
  assert.deepEqual(p.limits, kimiLimits)
  const reservation =
    kimiLimits.input * Math.max(kimiRates.hit, kimiRates.write, kimiRates.miss) +
    kimiLimits.output * kimiRates.output
  assert.equal(p.reservation, reservation)
  assert.equal(row.reservedNano, reservation)
}

function kimiCost(row, response) {
  assert.equal(row.model, kimiModel, 'model on the provider response')
  assert.equal(row.projectId, response.projectId, 'audited project')
  assert.equal(row.revision, response.revision, 'audited project revision')
  assert.equal(row.kind, response.suggestion.kind, 'audited task')
  assert.ok(
    !row.providerId.startsWith('sim-') && row.providerId !== response.requestId,
    'provider response ID',
  )
  verifyReservation(row)
  const u = row.usage
  assert.ok(u.prompt_tokens <= kimiLimits.input && u.completion_tokens <= kimiLimits.output)
  const d = u.prompt_tokens_details
  assert.ok(d !== null && typeof d === 'object' && !Array.isArray(d), 'native Kimi input details')
  assert.ok(
    Object.hasOwn(d, 'cache_write_tokens') || Object.hasOwn(d, 'cached_tokens'),
    'native input buckets',
  )
  assert.ok(
    Object.keys(d).every((k) => ['cache_write_tokens', 'cached_tokens'].includes(k) && natural(d[k])),
    'unrecognized input charge bucket',
  )
  const hitFields = []
  if (Object.hasOwn(u, 'cached_tokens')) hitFields.push(u.cached_tokens)
  if (Object.hasOwn(d, 'cached_tokens')) hitFields.push(d.cached_tokens)
  const hasWrite = Object.hasOwn(d, 'cache_write_tokens')
  const hit = hitFields.length ? hitFields[0] : 0
  const write = hasWrite ? d.cache_write_tokens : 0
  assert.ok(natural(hit) && hitFields.every((v) => v === hit) && natural(write))
  const miss = u.prompt_tokens - hit - write
  assert.ok(natural(miss), 'non-overlapping native input buckets')
  assert.equal(u.prompt_cache_hit_tokens, hit)
  assert.equal(u.prompt_cache_write_tokens, write)
  assert.equal(u.prompt_cache_miss_tokens, miss)
  if (u.completion_tokens_details !== undefined) {
    const reasoning = u.completion_tokens_details?.reasoning_tokens
    assert.ok(natural(reasoning) && reasoning <= u.completion_tokens, 'reasoning is a subset of output')
  }
  return (
    hit * kimiRates.hit +
    write * kimiRates.write +
    miss * kimiRates.miss +
    u.completion_tokens * kimiRates.output
  )
}

function sampleCost(row, simulation) {
  const u = row.usage
  assert.ok(natural(u.prompt_cache_hit_tokens) && natural(u.prompt_cache_miss_tokens))
  assert.equal(u.prompt_tokens, u.prompt_cache_hit_tokens + u.prompt_cache_miss_tokens)
  if (simulation) {
    assert.equal(row.tier, 'simulation')
    assert.equal(row.model, 'simulator')
  } else {
    assert.ok(['offpeak', 'peak'].includes(row.tier))
    assert.ok(['deepseek-flash', 'DeepSeek-V4.1-Flash-1017', 'deepseek-v4.1-flash-1017'].includes(row.model))
  }
  const multiplier = row.tier === 'offpeak' ? 1 : 2
  return (
    multiplier *
    (20 * u.prompt_cache_hit_tokens + 1000 * u.prompt_cache_miss_tokens + 4000 * u.completion_tokens)
  )
}

export function verifySettlement(mode, observations, ledger, evidenceBytes) {
  assert.ok(['live', 'simulation', 'legacy-deepseek'].includes(mode), 'unknown audit mode')
  const live = mode === 'live'
  const simulation = mode === 'simulation'
  const source = simulation ? 'simulated-mochi' : 'live-mochi'
  assert.equal(ledger.mode, simulation ? 'simulation' : 'live')
  const correctedIds = live ? verifyPilot(ledger, evidenceBytes) : []
  assert.equal(observations.length, 2)
  assert.deepEqual(observations.map((o) => o.response.suggestion.kind).sort(), ['rename', 'review'])
  assert.equal(new Set(observations.map((o) => o.response.requestId)).size, 2)
  const observed = observations.map(({ response, displayedSource }) => {
    assert.equal(displayedSource, source, 'rendered source')
    assert.equal(response.source, source)
    assert.equal(response.lessonId, lessonId)
    assert.equal(response.lessonVersion, lessonVersion)
    assert.equal(response.status, 'ready')
    assert.ok(uuid.test(response.requestId) && uuid.test(response.projectId) && natural(response.revision))
    const rows = ledger.entries.filter((e) => e.requestId === response.requestId)
    assert.equal(rows.length, 1, 'one ledger row per displayed request')
    const [row] = rows
    assert.equal(row.source, source)
    assert.equal(row.chargeState, 'settled')
    assert.ok(typeof row.providerId === 'string' && row.providerId.trim().length > 0)
    assert.ok(natural(row.started) && natural(row.finished) && row.finished >= row.started)
    const u = row.usage
    assert.ok(u && [u.prompt_tokens, u.completion_tokens, u.total_tokens].every(natural))
    assert.ok(u.prompt_tokens > 0 && u.completion_tokens > 0)
    assert.equal(u.total_tokens, u.prompt_tokens + u.completion_tokens)
    const expected = live ? kimiCost(row, response) : sampleCost(row, simulation)
    assert.ok(natural(expected))
    assert.equal(row.chargedNano, expected)
    assert.ok(natural(row.reservedNano) && expected <= row.reservedNano)
    return {
      ...(live ? { priceSnapshot: row.priceSnapshot, projectId: row.projectId, revision: row.revision } : {}),
      kind: response.suggestion.kind,
      requestId: response.requestId,
      displayedSource,
      model: row.model,
      providerId: row.providerId,
      usage: u,
      tier: row.tier,
      reservedNano: row.reservedNano,
      chargedNano: expected,
      elapsedMs: row.finished - row.started,
    }
  })
  assert.equal(new Set(observed.map((row) => row.providerId)).size, 2, 'distinct provider receipts')
  const verifiedTotalNano = observed.reduce((sum, row) => sum + row.chargedNano, 0)
  const result = { mode, observed, verifiedTotalNano }
  if (live) {
    assert.ok(verifiedTotalNano <= pilotNano)
    result.notDispatchedCount = correctedIds.length
    result.notDispatchedRequestIds = correctedIds
    result.priceSource = priceSource
    result.usageSource = usageSource
    result.grantReceipt = ledger.grant.receipt
    result.remainingCalls = 0
    result.remainingNano = pilotNano - verifiedTotalNano
    result.verifiedTotalCny = (verifiedTotalNano / 1e9).toFixed(9)
  }
  return result
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [mode, browserFile, ledgerFile, correctionFile] = process.argv.slice(2)
  assert.ok(
    mode && browserFile && ledgerFile,
    'Usage: node tools/first-lesson/verify-settlement.mjs live|simulation|legacy-deepseek browser.json ledger.json [pre-dispatch-evidence.json]',
  )
  const load = async (path) => JSON.parse(await readFile(path, 'utf8'))
  const [observations, ledger] = await Promise.all([load(browserFile), load(ledgerFile)])
  const evidenceBytes = correctionFile ? await readFile(correctionFile) : undefined
  console.log(JSON.stringify(verifySettlement(mode, observations, ledger, evidenceBytes), null, 2))
}
