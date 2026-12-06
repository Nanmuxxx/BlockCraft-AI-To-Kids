import { exact, natural, envelope, degraded, json, failure, uuid, smallId, normalize } from './protocol.mjs'
import { cost, hasProviderKey, invoke, limits, peakRates, pricing, providerBody, reservation } from './provider.mjs'

import { budgetNano, isPublicClassroom } from './public-classroom.mjs'

const positive = (n) => natural(n) && n > 0
export function grantValid(g) {
  return (
    exact(g, ['receipt', 'priorCalls', 'priorNano', 'maxCalls', 'maxNano']) &&
    typeof g.receipt === 'string' &&
    /^[a-f0-9]{64}$/.test(g.receipt) &&
    natural(g.priorCalls) &&
    natural(g.priorNano) &&
    positive(g.maxCalls) &&
    positive(g.maxNano) &&
    g.priorCalls <= g.maxCalls &&
    g.priorNano <= g.maxNano
  )
}
export function approvedGrant(env, input) {
  let allocation
  try {
    allocation = JSON.parse(env.APPROVED_GRANT || 'null')
  } catch {
    return null
  }
  if (
    !grantValid(input) ||
    !grantValid(allocation) ||
    !Object.keys(allocation).every((key) => input[key] === allocation[key])
  )
    return null
  if (env.GRANT_KIND === 'independent')
    return allocation.priorCalls === 0 && allocation.priorNano === 0 ? allocation : null
  if (env.GRANT_KIND === 'migration' && allocation.maxCalls <= 100 && allocation.maxNano <= 5e9)
    return allocation
  return null
}
const correctionKeys = ['receipt', 'grantReceipt', 'requestId', 'classId', 'groupId', 'started', 'reason']
function validCorrection(c) {
  const hash = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
  return (
    exact(c, correctionKeys) &&
    hash(c.receipt) &&
    hash(c.grantReceipt) &&
    typeof c.requestId === 'string' &&
    uuid.test(c.requestId) &&
    typeof c.classId === 'string' &&
    smallId.test(c.classId) &&
    typeof c.groupId === 'string' &&
    smallId.test(c.groupId) &&
    positive(c.started) &&
    c.reason === 'unsupported-redirect-mode'
  )
}
function matchingPrice(row) {
  const snapshot = JSON.parse(row.snapshot)
  if (
    !snapshot ||
    snapshot.model !== 'kimi-k3.1-pro' ||
    !exact(snapshot, ['model', 'version', 'tier', 'start', 'end', 'rates', 'limits', 'reservation'])
  )
    return false
  const { model, version, tier, start, end } = snapshot
  const tariff = pricing({ PRICE_WINDOW: JSON.stringify({ model, version, tier, start, end }) }, row.started)
  return (
    !!tariff &&
    row.tier === tariff.tier &&
    row.reservedNano === tariff.reservation &&
    snapshot.reservation === tariff.reservation &&
    exact(snapshot.rates, Object.keys(tariff.rates)) &&
    Object.keys(tariff.rates).every((k) => snapshot.rates[k] === tariff.rates[k]) &&
    exact(snapshot.limits, Object.keys(tariff.limits)) &&
    Object.keys(tariff.limits).every((k) => snapshot.limits[k] === tariff.limits[k])
  )
}
function historicalFailure(row, permit) {
  if (
    !row ||
    row.chargeState !== 'unknown' ||
    row.chargedNano !== null ||
    row.usage !== null ||
    row.model !== null ||
    row.providerId !== null ||
    row.diagnostic !== null ||
    row.started !== permit.started ||
    !natural(row.finished) ||
    row.finished < row.started
  )
    return false
  try {
    const r = normalize(JSON.parse(row.canonical)),
      response = JSON.parse(row.response)
    if (!r || r.kind !== 'review' || r.requestId !== permit.requestId || !matchingPrice(row)) return false
    const original = degraded(r, 'provider-error')
    return (
      exact(response, Object.keys(original)) &&
      Object.keys(original).every((key) => response[key] === original[key])
    )
  } catch {
    return false
  }
}
export class Book {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    this.sql = ctx.storage.sql
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), grantJson TEXT NOT NULL, halted INTEGER NOT NULL DEFAULT 0)',
    )
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS revoked (classId TEXT, groupId TEXT, PRIMARY KEY(classId,groupId))',
    )
    this.sql.exec(`CREATE TABLE IF NOT EXISTS calls (
      classId TEXT, groupId TEXT, requestId TEXT, canonical TEXT, response TEXT, started INTEGER, finished INTEGER,
      chargeState TEXT, reservedNano INTEGER, chargedNano INTEGER, usage TEXT, model TEXT, providerId TEXT, tier TEXT,
      PRIMARY KEY(classId,groupId,requestId))`)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS call_prices (
      classId TEXT, groupId TEXT, requestId TEXT, snapshot TEXT NOT NULL, PRIMARY KEY(classId,groupId,requestId))`)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS call_diagnostics (
      classId TEXT, groupId TEXT, requestId TEXT, diagnostic TEXT NOT NULL, PRIMARY KEY(classId,groupId,requestId))`)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS non_dispatch_corrections (
      slot INTEGER PRIMARY KEY CHECK(slot=1),classId TEXT NOT NULL,groupId TEXT NOT NULL,requestId TEXT NOT NULL,
      signedPermit TEXT NOT NULL,correctedAt INTEGER NOT NULL,UNIQUE(classId,groupId,requestId))`)
  }
  initializePublicAccount() {
    // Preserve historical grants, charges, pending reservations and the emergency stop.
    this.sql.exec('INSERT OR IGNORE INTO settings(id,grantJson) VALUES(1,?)', JSON.stringify({priorCalls:0, priorNano:0}))
  }
  first(query, ...bindings) {
    return this.sql.exec(query, ...bindings).toArray()[0]
  }
  configured() {
    return this.first('SELECT * FROM settings WHERE id=1')
  }
  provision(grant) {
    if (!grantValid(grant)) return failure('invalid-request', 400)
    const existing = this.configured()
    if (existing)
      return existing.grantJson === JSON.stringify(grant) ? json({ ok: true }) : failure('id-conflict', 409)
    this.sql.exec('INSERT INTO settings(id,grantJson) VALUES(1,?)', JSON.stringify(grant))
    return json({ ok: true }, 201)
  }
  // Single attested historical incident. Ordinary requests cannot create or modify this permit.
  correctPreDispatch(input) {
    let permit
    try {
      permit = JSON.parse(this.env.PRE_DISPATCH_CORRECTION || 'null')
    } catch {
      return failure('unavailable', 403)
    }
    if (
      this.env.MODE !== 'offline' ||
      this.env.ACCOUNT_KIND !== 'live' ||
      this.env.GRANT_KIND !== 'independent' ||
      !validCorrection(permit) ||
      permit.classId !== this.env.CLASS_ID
    )
      return failure('unavailable', 403)
    if (!validCorrection(input)) return failure('invalid-request', 400)
    if (!correctionKeys.every((key) => permit[key] === input[key])) return failure('id-conflict', 409)
    return this.ctx.storage.transactionSync(() => {
      const settings = this.configured()
      if (!settings) return failure('unavailable', 403)
      const grant = JSON.parse(settings.grantJson)
      if (
        !grantValid(grant) ||
        grant.receipt !== permit.grantReceipt ||
        grant.priorNano !== 0 ||
        grant.priorCalls !== 0
      )
        return failure('unavailable', 403)
      const prior = this.first('SELECT signedPermit,correctedAt FROM non_dispatch_corrections WHERE slot=1')
      if (prior) {
        const saved = JSON.parse(prior.signedPermit)
        return correctionKeys.every((key) => saved[key] === permit[key])
          ? json({
              ok: true,
              chargeState: 'not-dispatched',
              correction: { ...saved, correctedAt: prior.correctedAt },
            })
          : failure('id-conflict', 409)
      }
      const row = this.first(
        `SELECT calls.*,snapshot,diagnostic FROM calls LEFT JOIN call_prices USING(classId,groupId,requestId)
        LEFT JOIN call_diagnostics USING(classId,groupId,requestId) WHERE classId=? AND groupId=? AND requestId=?`,
        permit.classId,
        permit.groupId,
        permit.requestId,
      )
      if (!historicalFailure(row, permit)) return failure('id-conflict', 409)
      const correctedAt = Date.now()
      this.sql.exec(
        'INSERT INTO non_dispatch_corrections VALUES(1,?,?,?,?,?)',
        permit.classId,
        permit.groupId,
        permit.requestId,
        JSON.stringify(permit),
        correctedAt,
      )
      return json({ ok: true, chargeState: 'not-dispatched', correction: { ...permit, correctedAt } }, 201)
    })
  }
  isRevoked(cls, group) {
    return !!this.first('SELECT 1 FROM revoked WHERE classId=? AND groupId=?', cls, group)
  }
  entry(cls, group, id) {
    return this.first('SELECT * FROM calls WHERE classId=? AND groupId=? AND requestId=?', cls, group, id)
  }
  replay(row) {
    // A worker may have stopped after a successful reservation, including after egress.
    if (row.chargeState === 'reserved' && Date.now() - row.started > 30000) {
      const result = degraded(JSON.parse(row.canonical), 'timeout')
      this.sql.exec(
        "UPDATE calls SET response=?, chargeState='unknown', finished=? WHERE classId=? AND groupId=? AND requestId=? AND chargeState='reserved'",
        JSON.stringify(result),
        Date.now(),
        row.classId,
        row.groupId,
        row.requestId,
      )
      return json(result)
    }
    if (row.finished && Date.now() - row.finished > 10800000)
      return json(degraded(JSON.parse(row.canonical), 'unavailable'))
    return json(JSON.parse(row.response), row.chargeState === 'reserved' ? 202 : 200)
  }
  gc() {
    // Retain accounting and keys after the classroom result retention window.
    this.sql.exec(
      `UPDATE calls SET response=json_object('source',json_extract(response,'$.source'))
      WHERE finished IS NOT NULL AND finished<? AND json_extract(response,'$.status') IS NOT NULL`,
      Date.now() - 10800000,
    )
  }
  tariff() {
    return this.env.MODE === 'simulation'
      ? { tier: 'simulation', rates: peakRates, limits, reservation }
      : pricing(this.env)
  }
  providerReady(settings, tariff) {
    return (
      !!settings &&
      !settings.halted &&
      !!tariff &&
      (this.env.MODE === 'simulation' || (this.env.MODE === 'live' && hasProviderKey(this.env, tariff)))
    )
  }
  get available() {
    const settings = this.configured(),
      tariff = this.tariff()
    return (
      this.providerReady(settings, tariff) &&
      this.canReserve(JSON.parse(settings.grantJson), tariff, this.env.CLASS_ID)
    )
  }
  decline(cls, group, r, error) {
    const response = degraded(r, error)
    const now = Date.now()
    this.sql.exec(
      `INSERT INTO calls(classId,groupId,requestId,canonical,response,started,finished,chargeState,reservedNano,chargedNano)
      VALUES(?,?,?,?,?,?,?,'declined',0,0)`,
      cls,
      group,
      r.requestId,
      JSON.stringify(r),
      JSON.stringify(response),
      now,
      now,
    )
    return json(response)
  }
  canReserve(grant, tariff, cls, group) {
    const sums = `COUNT(CASE WHEN chargeState!='declined' THEN 1 END) AS calls,
      COALESCE(SUM(COALESCE(chargedNano,reservedNano)),0) AS nano`
    const admitted =
      `SELECT ` +
      sums +
      ` FROM calls LEFT JOIN non_dispatch_corrections USING(classId,groupId,requestId) WHERE correctedAt IS NULL`
    const account = this.first(admitted)
    if (isPublicClassroom(this.env)) {
      const cap = budgetNano(this.env.AI_BUDGET_CNY)
      return cap !== null && natural(grant.priorNano) && account.nano + grant.priorNano <= cap - tariff.reservation
    }
    const classroom = this.first(admitted + ' AND classId=?', cls)
    const max = (key) => Number(this.env[key])
    const caps = [
      [account, grant.maxCalls - grant.priorCalls, grant.maxNano - grant.priorNano],
      [classroom, max('CLASS_CALLS'), max('CLASS_NANO')],
    ]
    if (group) {
      const team = this.first(admitted + ' AND classId=? AND groupId=?', cls, group)
      caps.push([team, max('GROUP_CALLS'), max('GROUP_NANO')])
    }
    return caps.every(
      ([s, c, n]) => natural(c) && natural(n) && s.calls < c && s.nano <= n - tariff.reservation,
    )
  }
  reserve(cls, group, r, tariff) {
    const canonical = JSON.stringify(r)
    const row = this.entry(cls, group, r.requestId)
    if (row) return row.canonical === canonical ? this.replay(row) : failure('id-conflict', 409)
    const settings = this.configured()
    if (!this.providerReady(settings, tariff)) return this.decline(cls, group, r, 'unavailable')
    if (isPublicClassroom(this.env) && this.env.MODE === 'live') {
      // A UTF-8 byte bound plus framing keeps the allowed prompt inside the amount reserved.
      const messages = providerBody(r, tariff.model).messages
      if (new TextEncoder().encode(JSON.stringify(messages)).length + 256 > tariff.limits.input)
        return failure('invalid-request', 400)
    }
    if (!this.canReserve(JSON.parse(settings.grantJson), tariff, cls, group))
      return this.decline(cls, group, r, 'budget-exhausted')
    const response = JSON.stringify({ ...envelope(r), status: 'pending' })
    this.sql.exec(
      `INSERT INTO calls(classId,groupId,requestId,canonical,response,started,chargeState,reservedNano,tier)
        VALUES(?,?,?,?,?,?,'reserved',?,?)`,
      cls,
      group,
      r.requestId,
      canonical,
      response,
      Date.now(),
      tariff.reservation,
      tariff.tier,
    )
    this.sql.exec('INSERT INTO call_prices VALUES(?,?,?,?)', cls, group, r.requestId, JSON.stringify(tariff))
    return null
  }
  async coach(cls, group, r) {
    const sim = this.env.MODE === 'simulation'
    const tariff = this.tariff()
    const prior = this.ctx.storage.transactionSync(() => this.reserve(cls, group, r, tariff))
    if (prior) return prior
    const data = await invoke(this.env, r, sim, tariff)
    return this.ctx.storage.transactionSync(() => {
      if (data.diagnostic) {
        this.sql.exec(
          'INSERT INTO call_diagnostics VALUES(?,?,?,?)',
          cls,
          group,
          r.requestId,
          JSON.stringify(data.diagnostic),
        )
      }
      const usage = data.usage
      const charged = usage ? cost(usage, tariff.rates) : null
      const ready = usage && data.suggestion
      const response = ready
        ? {
            ...envelope(r),
            status: 'ready',
            source: sim ? 'simulated-mochi' : 'live-mochi',
            suggestion: data.suggestion,
          }
        : degraded(r, data.error || (usage ? 'invalid-output' : 'provider-error'))
      if (data.halt || (!usage && !data.error)) this.sql.exec('UPDATE settings SET halted=1 WHERE id=1')
      this.sql.exec(
        `UPDATE calls SET response=?,finished=?,chargeState=?,chargedNano=?,usage=?,model=?,providerId=?
        WHERE classId=? AND groupId=? AND requestId=?`,
        JSON.stringify(response),
        Date.now(),
        usage ? 'settled' : 'unknown',
        charged,
        usage ? JSON.stringify(usage) : null,
        data.model || null,
        data.providerId || null,
        cls,
        group,
        r.requestId,
      )
      return this.isRevoked(cls, group) ? failure('revoked', 403) : json(response)
    })
  }
  audit() {
    const entries = this.sql
      .exec(
        `SELECT classId,groupId,requestId,started,finished,chargeState,reservedNano,chargedNano,usage,model,providerId,tier,response,
        json_extract(canonical,'$.projectId') AS projectId,json_extract(canonical,'$.revision') AS revision,json_extract(canonical,'$.kind') AS kind,
        snapshot,diagnostic,signedPermit,correctedAt FROM calls LEFT JOIN call_prices USING(classId,groupId,requestId)
        LEFT JOIN call_diagnostics USING(classId,groupId,requestId)
        LEFT JOIN non_dispatch_corrections USING(classId,groupId,requestId) WHERE chargeState!='declined' ORDER BY started`,
      )
      .toArray()
    return json({
      mode: this.env.MODE,
      ...(isPublicClassroom(this.env) ? { policy:{maxNano:budgetNano(this.env.AI_BUDGET_CNY), maxCalls:null} } : {}),
      declinedCount: this.first("SELECT COUNT(*) AS n FROM calls WHERE chargeState='declined'").n,
      grant: this.configured() ? JSON.parse(this.configured().grantJson) : null,
      halted: !!this.configured()?.halted,
      entries: entries.map(
        ({ response, usage, snapshot, diagnostic, signedPermit, correctedAt, ...row }) => ({
          ...row,
          usage: usage ? JSON.parse(usage) : null,
          ...(signedPermit ? { chargeState: 'not-dispatched', chargedNano: 0 } : {}),
          correction: signedPermit ? { ...JSON.parse(signedPermit), correctedAt } : null,
          providerDiagnostic: diagnostic ? JSON.parse(diagnostic) : null,
          priceSnapshot: snapshot ? JSON.parse(snapshot) : null,
          source: JSON.parse(response)?.source || null,
        }),
      ),
    })
  }
}
