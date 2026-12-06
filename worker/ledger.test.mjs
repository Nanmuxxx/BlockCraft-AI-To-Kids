import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { Book } from './ledger.mjs'
import { reservation } from './provider.mjs'

// Implements only the synchronous SQLite and transaction surface used by Book.
function context(db) {
  return {
    storage: {
      sql: {
        exec(query, ...bindings) {
          const result = db.prepare(query).all(...bindings)
          return { toArray: () => result }
        },
      },
      transactionSync(fn) {
        db.exec('BEGIN')
        try {
          const value = fn()
          db.exec('COMMIT')
          return value
        } catch (e) {
          db.exec('ROLLBACK')
          throw e
        }
      },
    },
  }
}
const request = () => ({
  lessonId: 'lost-found-v1',
  lessonVersion: '1.0.0',
  revision: 1,
  projectId: crypto.randomUUID(),
  requestId: crypto.randomUUID(),
  kind: 'review',
  stage: 'review',
  caseId: 'cup',
  selectedFields: ['opening'],
})
const env = { MODE: 'simulation', CLASS_CALLS: '24', GROUP_CALLS: '2', CLASS_NANO: 5e9, GROUP_NANO: 5e9 }
const grant = { receipt: 'a'.repeat(64), priorCalls: 99, priorNano: 100, maxCalls: 100, maxNano: 5e9 }
test('account history survives class changes, restarts, and disabled live intake; accepted queries still replay', async () => {
  const db = new DatabaseSync(':memory:'),
    ctx = context(db),
    b = new Book(ctx, env)
  const req = request(),
    offline = request()
  assert.equal((await (await b.coach('class', 'team', offline)).json()).error, 'unavailable')
  assert.equal(b.provision(grant).status, 201)
  assert.equal((await (await b.coach('class', 'team', offline)).json()).error, 'unavailable')
  const first = b.coach('class', 'team', req)
  assert.equal((await b.coach('class', 'team', req)).status, 202)
  assert.equal((await b.coach('class', 'team', { ...req, revision: 2 })).status, 409)
  const ready = await (await first).json()
  assert.equal(ready.source, 'simulated-mochi')
  const restarted = new Book(ctx, { ...env, MODE: 'offline' })
  assert.deepEqual(await (await restarted.coach('class', 'team', req)).json(), ready)
  assert.deepEqual(await restarted.replay(restarted.entry('class', 'team', req.requestId)).json(), ready)
  assert.equal((await (await restarted.coach('class', 'team', request())).json()).error, 'unavailable')
  assert.equal(b.provision({ ...grant, priorCalls: 0 }).status, 409)
  assert.equal((await (await b.coach('other', 'team', request())).json()).error, 'budget-exhausted')
  assert.equal((await b.audit().json()).entries.filter((e) => e.chargeState === 'settled').length, 1)
  db.close()
})
test('unknown egress keeps its full reservation and prevents a second paid dispatch after restart', async () => {
  const db = new DatabaseSync(':memory:'),
    book = new Book(context(db), { ...env, SIM_FAULT: 'timeout' })
  book.provision({ ...grant, priorCalls: 0, maxNano: reservation + 100 })
  const req = request()
  assert.equal((await (await book.coach('one', 'a', req)).json()).error, 'timeout')
  const entry = (await book.audit().json()).entries[0]
  assert.equal(entry.reservedNano, reservation)
  assert.equal(entry.chargeState, 'unknown')
  assert.equal(entry.chargedNano, null)
  assert.equal((await (await book.coach('two', 'b', request())).json()).error, 'budget-exhausted')
  db.close()
})

test('expiry discards classroom suggestions but preserves the original accounting source', async () => {
  const db = new DatabaseSync(':memory:')
  const book = new Book(context(db), env)
  book.provision(grant)
  const req = request()
  await book.coach('one', 'a', req)
  db.prepare('UPDATE calls SET finished=?').run(Date.now() - 4 * 3600000)
  book.gc()
  const row = book.entry('one', 'a', req.requestId)
  assert.deepEqual(JSON.parse(row.response), { source: 'simulated-mochi' })
  assert.equal((await book.replay(row).json()).error, 'unavailable')
  const receipt = (await book.audit().json()).entries[0]
  assert.equal(receipt.source, 'simulated-mochi')
  assert.equal(receipt.chargeState, 'settled')
  db.close()
})

test('Kimi settles actual native usage once, stores its rate snapshot and closes status when account or class is full', async (t) => {
  const db = new DatabaseSync(':memory:')
  const now = Date.now()
  const config = {
    ...env,
    MODE: 'live',
    CLASS_ID: 'class',
    MOONSHOT_API_KEY: 'synthetic-placeholder',
    PRICE_WINDOW: JSON.stringify({
      model: 'kimi-k3.1-pro',
      version: 'kimi-k3.1-pro',
      tier: 'standard-5m',
      start: now - 1000,
      end: now + 120000,
    }),
  }
  const requestId = 'chatcmpl-1234567890abcdef'
  const transport = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      model: 'kimi-k3.1-pro',
      id: requestId,
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              questionId: 'opening',
              reason: '比较两种问法，试试看哪条线索能缩小范围。',
            }),
          },
        },
      ],
      usage: {
        prompt_tokens: 300,
        completion_tokens: 150,
        total_tokens: 450,
        prompt_tokens_details: { cached_tokens: 120, cache_write_tokens: 150 },
      },
    }),
  )
  const book = new Book(context(db), config),
    r = request()
  book.provision({ ...grant, priorCalls: 0, priorNano: 0, maxCalls: 1, maxNano: 180000000 })
  assert.equal(book.available, true)
  assert.equal((await (await book.coach('class', 'g', r)).json()).status, 'ready')
  assert.equal(book.available, false)
  const [e] = (await book.audit().json()).entries
  assert.equal(e.providerId, requestId)
  assert.equal(e.model, 'kimi-k3.1-pro')
  assert.equal(e.reservedNano, 96256000)
  assert.equal(e.chargedNano, 120 * 1300 + 150 * 13000 + 30 * 13000 + 150 * 68000)
  assert.equal(e.priceSnapshot.tier, 'standard-5m')
  assert.equal(e.priceSnapshot.rates.write, 13000)
  assert.equal(e.projectId, r.projectId)
  assert.equal(e.kind, 'review')
  assert.equal(e.revision, r.revision)
  assert.equal((await (await book.coach('class', 'g', r)).json()).status, 'ready')
  assert.equal(transport.mock.callCount(), 1)
  db.close()
  const secondDb = new DatabaseSync(':memory:')
  const byClass = new Book(context(secondDb), { ...config, CLASS_CALLS: 1 })
  byClass.provision({ ...grant, priorCalls: 0, priorNano: 0, maxCalls: 2 })
  await byClass.coach('class', 'g', request())
  assert.equal(byClass.available, false)
  secondDb.close()
})

test('operator diagnostics distinguish HTTP, network, timeout and decoding while protecting classroom text', async (t) => {
  const now = Date.now()
  const config = {
    ...env,
    MODE: 'live',
    CLASS_ID: 'class',
    MOONSHOT_API_KEY: 'unused-synthetic-key',
    PRICE_WINDOW: JSON.stringify({
      model: 'kimi-k3.1-pro',
      version: 'kimi-k3.1-pro',
      tier: 'standard-5m',
      start: now - 1000,
      end: now + 120000,
    }),
  }
  const opaque = '01234567-89ab-4def-9abc-0123456789ab'
  const pii = 'private learner text or credential'
  let next
  t.mock.method(globalThis, 'fetch', async () => next())
  const cases = [
    [
      () =>
        Response.json(
          { error: { type: 'invalid_authentication_error', message: pii } },
          { status: 401, headers: { 'X-Request-ID': opaque } },
        ),
      'http',
      401,
      'invalid_authentication_error',
      opaque,
      true,
    ],
    [
      () => Response.json({ error: { type: pii } }, { status: 403, headers: { 'X-Request-ID': pii } }),
      'http',
      403,
      'other',
      null,
      true,
    ],
    [
      () =>
        Response.json({ error: { type: 'insufficient_balance_error', request_id: opaque } }, { status: 429 }),
      'http',
      429,
      'insufficient_balance_error',
      opaque,
      true,
    ],
    [
      () => Response.json({ error: { type: 'rate_limit_reached_error' } }, { status: 429 }),
      'http',
      429,
      'rate_limit_reached_error',
      null,
      false,
    ],
    [() => new Response(pii, { status: 401 }), 'response-parse', 401, null, null, true],
    [() => new Response(pii), 'response-parse', 200, null, null, false],
    [
      () => {
        throw new TypeError(pii)
      },
      'network',
      null,
      null,
      null,
      false,
    ],
    [
      () => {
        throw new DOMException(pii, 'TimeoutError')
      },
      'timeout',
      null,
      null,
      null,
      false,
    ],
  ]
  for (const [upstream, stage, httpStatus, errorType, requestId, halt] of cases) {
    const db = new DatabaseSync(':memory:'),
      b = new Book(context(db), config)
    next = upstream
    b.provision({ ...grant, priorCalls: 0 })
    const r = request(),
      reply = await (await b.coach('class', 'g', r)).json()
    assert.equal(reply.status, 'degraded')
    assert.equal(reply.providerDiagnostic, undefined)
    const audit = await b.audit().json()
    assert.equal(audit.halted, halt)
    assert.deepEqual(audit.entries[0].providerDiagnostic, { stage, httpStatus, errorType, requestId })
    assert.equal(audit.entries[0].chargeState, 'unknown')
    assert.equal(audit.entries[0].chargedNano, null)
    assert.ok(!JSON.stringify(audit).includes(pii))
    assert.equal(b.available, !halt)
    if (halt) assert.equal((await (await b.coach('class', 'g', request())).json()).error, 'unavailable')
    db.close()
  }
})

test('one operator-attested legacy pre-dispatch failure can release capacity offline without rewriting a historical row', async (t) => {
  const config = {
    ...env,
    MODE: 'live',
    ACCOUNT_KIND: 'live',
    GRANT_KIND: 'independent',
    CLASS_ID: 'class',
    MOONSHOT_API_KEY: 'fixture',
    PRICE_WINDOW: JSON.stringify({
      model: 'kimi-k3.1-pro',
      version: 'kimi-k3.1-pro',
      tier: 'standard-5m',
      start: Date.now() - 1000,
      end: Date.now() + 60000,
    }),
  }
  const db = new DatabaseSync(':memory:'),
    ctx = context(db),
    b = new Book(ctx, config),
    r = request()
  const transport = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('test only')
  })
  b.provision({ ...grant, priorCalls: 0, priorNano: 0, maxCalls: 1 })
  const original = await (await b.coach('class', 'g', r)).json()
  const row = b.entry('class', 'g', r.requestId)
  const permit = {
    receipt: 'b'.repeat(64),
    grantReceipt: grant.receipt,
    requestId: r.requestId,
    started: row.started,
    classId: 'class',
    groupId: 'g',
    reason: 'unsupported-redirect-mode',
  }
  config.PRE_DISPATCH_CORRECTION = JSON.stringify(permit)
  assert.equal(b.correctPreDispatch(permit).status, 403, 'live mode is closed')
  config.MODE = 'offline'
  assert.equal(b.correctPreDispatch(permit).status, 409, 'a traced call cannot be corrected')
  // Reconstruct the legacy schema state before provider diagnostics were introduced.
  b.sql.exec('DELETE FROM call_diagnostics')
  assert.equal(
    b.correctPreDispatch({ ...permit, requestId: crypto.randomUUID() }).status,
    409,
    'no caller-selected target',
  )
  for (const extra of [
    { MODE: 'simulation' },
    { GRANT_KIND: 'migration' },
    { ACCOUNT_KIND: 'simulation' },
    { PRE_DISPATCH_CORRECTION: '{}' },
  ]) {
    assert.equal(new Book(ctx, { ...config, ...extra }).correctPreDispatch(permit).status, 403)
  }
  const incorrectReceipt = { ...permit, grantReceipt: 'f'.repeat(64) }
  assert.equal(
    new Book(ctx, {
      ...config,
      PRE_DISPATCH_CORRECTION: JSON.stringify(incorrectReceipt),
    }).correctPreDispatch(incorrectReceipt).status,
    403,
  )
  db.exec('CREATE TEMP TABLE original_calls AS SELECT * FROM calls')
  db.exec('CREATE TEMP TABLE original_prices AS SELECT * FROM call_prices')
  for (const statement of [
    "UPDATE calls SET model='kimi-k3.1-pro'",
    "UPDATE calls SET providerId='received'",
    "UPDATE calls SET usage='{}'",
    'UPDATE calls SET chargedNano=0',
    "UPDATE calls SET response=json_set(response,'$.error','timeout')",
    "UPDATE calls SET response=json_object('source','offline-hint')",
    'UPDATE calls SET reservedNano=1',
    "UPDATE calls SET chargeState='reserved'",
    "UPDATE call_prices SET snapshot=json_set(snapshot,'$.rates.output',1)",
    'UPDATE calls SET started=started+1',
  ]) {
    db.exec(statement)
    assert.equal(b.correctPreDispatch(permit).status, 409, statement)
    db.exec('INSERT OR REPLACE INTO calls SELECT * FROM original_calls')
    db.exec('INSERT OR REPLACE INTO call_prices SELECT * FROM original_prices')
  }
  const result = b.correctPreDispatch(permit)
  assert.equal(result.status, 201)
  const receipt = await result.json()
  const restarted = new Book(ctx, config)
  assert.deepEqual(await restarted.correctPreDispatch(permit).json(), receipt)
  const different = { ...permit, receipt: 'c'.repeat(64) }
  assert.equal(
    new Book(ctx, { ...config, PRE_DISPATCH_CORRECTION: JSON.stringify(different) }).correctPreDispatch(
      different,
    ).status,
    409,
  )
  assert.deepEqual(restarted.entry('class', 'g', r.requestId), row, 'original row is fully preserved')
  const [audit] = (await restarted.audit().json()).entries
  assert.deepEqual(audit.correction, receipt.correction)
  assert.equal(audit.chargeState, 'not-dispatched')
  assert.equal(audit.chargedNano, 0)
  assert.equal(audit.reservedNano, row.reservedNano)
  assert.equal(audit.finished, row.finished)
  assert.equal(audit.source, 'offline-hint')
  config.MODE = 'live'
  assert.equal(restarted.available, true, 'restores one actual call')
  assert.deepEqual(
    await (await restarted.coach('class', 'g', r)).json(),
    original,
    'replay remains unchanged',
  )
  assert.equal(transport.mock.callCount(), 1)
  await restarted.coach('class', 'g', request())
  assert.equal(transport.mock.callCount(), 2, 'a distinct ID can spend capacity once')
  assert.equal(restarted.available, false)
  assert.equal((await restarted.audit().json()).entries.length, 2)
  db.close()
})

test('public yuan cap counts history and in-flight requests across visitors, survives edits and ignores call quotas', async () => {
  const db = new DatabaseSync(':memory:')
  const publicEnv = {...env, PUBLIC_CLASSROOM:'1', AI_BUDGET_CNY:'0.01', CLASS_CALLS:'1', GROUP_CALLS:'1'}
  const book = new Book(context(db), publicEnv)
  book.provision({...grant, priorCalls:1, maxCalls:1, priorNano:100, maxNano:100})
  book.initializePublicAccount()
  const first = book.coach('school','guest-one',request())
  assert.equal((await (await book.coach('school','guest-two',request())).json()).error,'budget-exhausted')
  assert.equal((await (await first).json()).status,'ready')
  for (let n=0;n<3;n++) assert.equal((await (await book.coach('school','guest-one',request())).json()).status,'ready')
  for (const value of ['0','0.00','NaN','-1','',undefined]) {
    const closed = new Book(context(db),{...publicEnv, AI_BUDGET_CNY:value})
    assert.equal(closed.available,false)
  }
  const raised = new Book(context(db),{...publicEnv, AI_BUDGET_CNY:'100'})
  assert.equal((await raised.audit().json()).policy.maxNano,100e9)
  assert.equal((await raised.audit().json()).entries.length,4)
  assert.equal((await (await raised.coach('school','guest-two',request())).json()).status,'ready')
  db.close()
})
