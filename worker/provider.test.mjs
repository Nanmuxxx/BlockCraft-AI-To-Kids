import test from 'node:test'
import assert from 'node:assert/strict'
import { normalize } from './protocol.mjs'
import { grantValid, approvedGrant } from './ledger.mjs'
import {
  cost,
  invoke,
  limits,
  normalizedUsage,
  peakRates,
  pricing,
  providerBody,
  reservation,
  suggestion,
} from './provider.mjs'
import { makeCookie, readGroup } from './session.mjs'
const base = {
  lessonId: 'lost-found-v1',
  lessonVersion: '1.0.0',
  projectId: crypto.randomUUID(),
  revision: 1,
  requestId: crypto.randomUUID(),
}
const review = {
  ...base,
  kind: 'review',
  stage: 'review',
  caseId: 'cup',
  selectedFields: ['place', 'color', 'pattern'],
}
const rename = {
  ...base,
  kind: 'rename',
  stage: 'revise',
  caseId: 'pouch',
  fieldId: 'opening',
  observation: 'slow-choice',
  intent: 'ask-question',
}
test('whitelisted envelope normalizes key order and rejects private text, hidden fields and non-string IDs', () => {
  assert.deepEqual(normalize(review).selectedFields, ['color', 'pattern', 'place'])
  assert.deepEqual(normalize(rename), rename)
  for (const extra of [
    { speech: 'private' },
    { caseId: 'challenge' },
    { requestId: [base.requestId] },
    { revision: -1 },
    { selectedFields: ['opening', 'opening'] },
  ]) {
    assert.equal(normalize({ ...review, ...extra }), null)
  }
  assert.equal(normalize({ ...rename, observation: 'child quote' }), null)
})
test('only the public fictional task and controlled categories leave the Worker', () => {
  for (const r of [review, rename]) {
    const body = providerBody(r),
      payload = JSON.stringify(body)
    assert.equal(body.model, 'deepseek-flash')
    assert.equal(body.max_tokens, limits.output)
    assert.equal(body.thinking.type, 'disabled')
    assert.ok(Buffer.byteLength(payload) + 256 < limits.input)
    for (const secret of [base.projectId, base.requestId, 'DEMO-GROUP', '按扣', '拉链', '旋开', '候选B'])
      assert.ok(!payload.includes(secret))
  }
})
test('only the age-appropriate choices matching the requested field can reach the browser', () => {
  const output = {
    fieldId: 'opening',
    proposedLabel: '怎么打开？',
    reason: '把特征写成短问题，方便同伴选择。',
  }
  assert.deepEqual(suggestion(rename, JSON.stringify(output)), { kind: 'rename', ...output })
  for (const changes of [
    { fieldId: 'color' },
    { proposedLabel: '按扣就是答案' },
    { reason: '请填写真实姓名' },
    { owner: 'B' },
  ]) {
    assert.equal(suggestion(rename, JSON.stringify({ ...output, ...changes })), null)
  }
})
test('no stale pricing or non-reconciled grants can be admitted', () => {
  const now = Date.now(),
    p = {
      model: 'deepseek-flash',
      version: 'DeepSeek-V4.1-Flash-1017',
      tier: 'offpeak',
      start: now - 60000,
      end: now + 60000,
    }
  assert.deepEqual(pricing({ PRICE_WINDOW: JSON.stringify(p) }, now).rates, {
    hit: 20,
    miss: 1000,
    output: 4000,
  })
  for (const invalid of [
    { end: now + 1000 },
    { start: now + 1 },
    { version: 'other' },
    { tier: 'other' },
    { end: now + 86400001 },
  ]) {
    assert.equal(pricing({ PRICE_WINDOW: JSON.stringify({ ...p, ...invalid }) }, now), null)
  }
  const g = { receipt: '1'.repeat(64), priorCalls: 12, priorNano: 1e8, maxCalls: 100, maxNano: 5e9 }
  assert.equal(grantValid(g), true)
  for (const invalid of [{ priorCalls: -1 }, { priorNano: 6e9 }, { receipt: 'unknown' }, { maxCalls: 0 }])
    assert.equal(grantValid({ ...g, ...invalid }), false)
})
test('cache buckets, total and bounds must reconcile before charging; invalid output still has usage', async () => {
  const bad = await invoke({ SIM_FAULT: 'invalid-output' }, rename, true)
  assert.equal(bad.suggestion, null)
  assert.equal(cost(bad.usage, peakRates), 360800)
  assert.ok(cost(bad.usage, peakRates) < reservation)
  for (const patch of [{ total_tokens: 0 }, { prompt_cache_hit_tokens: 90 }, { completion_tokens: 300 }]) {
    assert.equal(normalizedUsage({ ...bad.usage, ...patch }), null)
  }
})
test('signed session binds the group, class, expiry and signing key', async () => {
  const env = { SESSION_SECRET: 's'.repeat(40), CLASS_ID: 'a' }
  const cookie = (await makeCookie(env, 'team')).split(';')[0]
  const req = (raw) => new Request('https://class.invalid', { headers: { cookie: raw } })
  assert.equal(await readGroup(env, req(cookie)), 'team')
  assert.equal(await readGroup(env, req(cookie.replace('team', 'other'))), null)
  assert.equal(await readGroup({ ...env, CLASS_ID: 'b' }, req(cookie)), null)
  assert.equal(await readGroup({ ...env, SESSION_SECRET: 'z'.repeat(40) }, req(cookie)), null)
})

test('new allocations require independently approved bounds and fresh opening balances', () => {
  const g = { receipt: 'c'.repeat(64), priorCalls: 0, priorNano: 0, maxCalls: 120, maxNano: 8e9 }
  const env = { APPROVED_GRANT: JSON.stringify(g), GRANT_KIND: 'independent' }
  assert.deepEqual(approvedGrant(env, g), g)
  assert.equal(approvedGrant(env, { ...g, maxNano: 9e9 }), null)
  assert.equal(approvedGrant({ ...env, APPROVED_GRANT: undefined }, g), null)
  assert.equal(approvedGrant({ ...env, GRANT_KIND: 'migration' }, g), null)
  const old = { ...g, priorCalls: 8, maxCalls: 100, maxNano: 5e9 }
  assert.equal(approvedGrant({ ...env, APPROVED_GRANT: JSON.stringify(old) }, old), null)
  assert.deepEqual(approvedGrant({ GRANT_KIND: 'migration', APPROVED_GRANT: JSON.stringify(old) }, old), old)
})

test('K3.1 domestic pricing, endpoint, JSON mode, low reasoning and usage buckets match the official five-minute contract', async (t) => {
  const now = Date.now(),
    window = {
      model: 'kimi-k3.1-pro',
      version: 'kimi-k3.1-pro',
      tier: 'standard-5m',
      start: now - 1000,
      end: now + 100000,
    }
  const env = {
    MOONSHOT_API_KEY: 'synthetic-kimi-test-only',
    DEEPSEEK_API_KEY: 'synthetic-deepseek-test-only',
    PRICE_WINDOW: JSON.stringify(window),
  }
  const tariff = pricing(env)
  assert.equal(tariff.reservation, 96256000)
  let usage = {
    prompt_tokens: 309,
    completion_tokens: 82,
    total_tokens: 391,
    prompt_tokens_details: { cache_write_tokens: 256 },
    completion_tokens_details: { reasoning_tokens: 60 },
  }
  let model = window.model
  const transport = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.moonshot.cn/v1/chat/completions')
    assert.equal(init.redirect, 'manual')
    assert.equal(init.headers.Authorization, 'Bearer synthetic-kimi-test-only')
    const body = JSON.parse(init.body)
    assert.equal(body.model, 'kimi-k3.1-pro')
    assert.equal(body.reasoning_effort, 'low')
    assert.equal(body.max_completion_tokens, 1024)
    assert.equal(body.thinking, undefined)
    assert.deepEqual(body.prompt_cache_options, { mode: 'implicit', ttl: '5m' })
    assert.deepEqual(body.response_format, { type: 'json_object' })
    return Response.json({
      model,
      usage,
      id: 'synthetic-provider-id',
      choices: [
        {
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              questionId: 'opening',
              reason: '两只杯子已有相同的颜色和图案，再问另一项特征。',
            }),
          },
        },
      ],
    })
  })
  const first = await invoke(env, review, false)
  assert.equal(first.suggestion.kind, 'review')
  assert.equal(first.usage.prompt_cache_hit_tokens, 0)
  assert.equal(first.usage.prompt_cache_write_tokens, 256)
  assert.equal(first.usage.prompt_cache_miss_tokens, 53)
  assert.equal(first.usage.completion_tokens_details.reasoning_tokens, 60)
  assert.equal(cost(first.usage, tariff.rates), 309 * 13000 + 82 * 68000)
  usage = {
    ...usage,
    cached_tokens: 100,
    prompt_tokens_details: { cached_tokens: 100, cache_write_tokens: 180 },
  }
  const cached = await invoke(env, review, false)
  assert.equal(cost(cached.usage, tariff.rates), 100 * 1300 + 180 * 13000 + 29 * 13000 + 82 * 68000)
  for (const invalid of [
    { cached_tokens: 12 },
    { prompt_tokens_details: { cached_tokens: 100, cache_write_tokens: 210 } },
    { total_tokens: 392 },
    { completion_tokens_details: { reasoning_tokens: 200 } },
    { prompt_tokens_details: {} },
    { prompt_tokens_details: { foo: 22 } },
  ]) {
    const prior = usage
    usage = { ...prior, ...invalid }
    assert.equal((await invoke(env, review, false)).usage, null)
    usage = prior
  }
  model = 'kimi-k3.1-pro-highspeed'
  assert.equal((await invoke(env, review, false)).halt, true)
  const calls = transport.mock.callCount()
  for (const change of [
    { tier: '1h' },
    { model: 'kimi-k2.6' },
    { version: 'other' },
    { rates: { output: 1 } },
    { end: now + 10000 },
  ]) {
    const wrong = { ...env, PRICE_WINDOW: JSON.stringify({ ...window, ...change }) }
    assert.equal((await invoke(wrong, review, false)).error, 'unavailable')
  }
  assert.equal((await invoke({ ...env, MOONSHOT_API_KEY: '' }, review, false)).error, 'unavailable')
  assert.equal(transport.mock.callCount(), calls)
})

test('every upstream redirect stops at the original vendor; Location is neither followed nor recorded', async (t) => {
  const now = Date.now(),
    env = {
      MOONSHOT_API_KEY: 'synthetic',
      PRICE_WINDOW: JSON.stringify({
        model: 'kimi-k3.1-pro',
        version: 'kimi-k3.1-pro',
        tier: 'standard-5m',
        start: now - 1000,
        end: now + 60000,
      }),
    }
  let status = 300
  const sent = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    sent.push(url)
    assert.equal(init.redirect, 'manual')
    return new Response(null, { status, headers: { Location: 'https://example.invalid/private' } })
  })
  for (const code of [300, 301, 302, 303, 304, 307, 308, 399]) {
    status = code
    const before = sent.length,
      result = await invoke(env, review, false)
    assert.equal(result.error, 'provider-error')
    assert.equal(result.diagnostic.stage, 'redirect')
    assert.equal(result.diagnostic.httpStatus, code)
    assert.equal(JSON.stringify(result).includes('example.invalid'), false)
    assert.deepEqual(sent.slice(before), ['https://api.moonshot.cn/v1/chat/completions'])
  }
})

test('studio mentor suggests an available child-sized experiment for the selected mission',()=>{
  const make = (mission,blocks,clues=[])=>({...review, design:{mission,blocks,clues,customFields:0,formSize:0}})
  const hints = r=>JSON.parse(providerBody(normalize(r)).messages[1].content).allowed.reason
  assert.match(hints(make('intake',['list']))[0],/登记表.*纸飞机/)
  assert.match(hints(make('cup',['list','filter'],[]))[0],/款式.*加进去/)
  assert.match(hints(make('cup',['list','filter'],['opening']))[0],/试用.*按扣/)
  assert.match(hints(make('unknown',['list','filter'],['color']))[0],/只选.*蓝.*几只/)
  assert.equal(normalize(make('cup',['list'],['arbitrary'])),null)
  for(const mission of ['intake','cup','unknown']) {
    for(const reason of hints(make(mission,['list','filter','form'],['color','opening']))) assert.ok(reason.length<=60)
  }
})

test('a requested form edit only proposes one of the available fields', () => {
  const design = { mission:'intake', blocks:['form'], clues:[], formSize:2, customFields:1 }
  const request = edit => ({...review, design:{...design, formEdit:edit}})
  for (const action of ['add','first','last']) {
    const r = normalize(request({action,candidates:['place','opening']}))
    assert.ok(r)
    const allowed = JSON.parse(providerBody(r).messages[1].content).allowed
    assert.deepEqual(allowed.questionId,['opening','place'])
    assert.ok(suggestion(r,JSON.stringify({questionId:'place',reason:allowed.reason[0]})))
    assert.equal(suggestion(r,JSON.stringify({questionId:'color',reason:allowed.reason[0]})),null)
  }
  for (const edit of [{action:'add',candidates:[]},{action:'add',candidates:['private text']},{action:'remove',candidates:['place']},{action:'add',candidates:['place'],text:'private text'}]) {
    assert.equal(normalize(request(edit)),null)
  }
})

test('live Kimi mentor replies accept warm original Chinese guidance while blocking spoilers and PII', () => {
  const warm = {
    questionId: 'opening',
    reason: '你已经细心地把颜色和图案都记下来啦！因为两只杯子都是蓝色猫咪，试着多问一句杯盖怎么打开，猜猜清单会留下几只？',
  }
  assert.deepEqual(suggestion(review, JSON.stringify(warm)), { kind: 'review', ...warm })
  for (const unsafe of [
    '直接选 B 号杯就行，答案是 B。',
    '请把你的真实姓名和手机号填进登记表。',
    '太短',
    '访问 https://example.com 看答案。',
  ]) {
    assert.equal(suggestion(review, JSON.stringify({ questionId: 'opening', reason: unsafe })), null)
  }
})

test('public Kimi requests fit the actual ledger reservation preflight for every lesson action', () => {
  const all = ['opening','place','pattern','color']
  const requests = [rename, {...review, selectedFields:all}]
  for (const mission of ['campus','cup','unknown','intake']) {
    for (const blocks of [[],['list'],['form','list','filter','metric']]) {
      const design = {mission, blocks, formSize:50, customFields:50, clues:all}
      for (const formEdit of [undefined,...['first','last','add'].map(action=>({action,candidates:all}))])
        requests.push({...review, selectedFields:all, design:{...design,...(formEdit?{formEdit}:{})}})
    }
  }
  for (const req of requests) {
    const bytes = Buffer.byteLength(JSON.stringify(providerBody(req,'kimi-k3.1-pro').messages))+256
    assert.ok(bytes<=pricing({PUBLIC_CLASSROOM:'1'}).limits.input, 'request outside reservation: '+bytes)
  }
})
