import { exact, natural, limitedJson } from './protocol.mjs'
import { isPublicClassroom } from './public-classroom.mjs'
import { fieldIds } from '../src/learning/first-lesson/contract.ts'

export const limits = { input: 2048, output: 192 }
export const peakRates = { hit: 40, miss: 2000, output: 8000 } // nano-CNY per token
export const reservation = limits.input * peakRates.miss + limits.output * peakRates.output
const kimiModel = 'kimi-k3.1-pro'
const kimiLimits = { input: 2048, output: 1024 }
const kimiRates = { hit: 1300, write: 13000, miss: 13000, output: 68000 }
const kimiReservation =
  kimiLimits.input * Math.max(kimiRates.write, kimiRates.miss) + kimiLimits.output * kimiRates.output
export function hasProviderKey(env, tariff) {
  if (!tariff) return false
  return !!(tariff.model === kimiModel ? env.MOONSHOT_API_KEY : env.DEEPSEEK_API_KEY)
}
const labels = {
  color: ['颜色', '是什么颜色', '什么颜色？'],
  pattern: ['物品图案', '有什么图案', '什么图案？'],
  opening: ['打开方式', '怎么打开？', '怎样打开'],
  place: ['发现地点', '在哪里发现', '哪里找到的？'],
}
const reasons = {
  review: ['两只杯子已有相同的颜色和图案，再问另一项特征。', '比较两种问法，试试看哪条线索能缩小范围。'],
  rename: ['用同伴读得懂的话，再请同伴试一遍。', '把特征写成短问题，方便同伴选择。'],
}
function choices(r) {
  if (r.kind === 'review' && r.design) {
    const {blocks, customFields, mission = 'cup', clues = [], formEdit} = r.design
    if (formEdit) {
      const reason = {
        add:'我们给拾到失物的同学多留一道题，看看这个答案能不能帮忙认领。',
        first:'我们把这道题挪到开头。请同伴试填，看他能不能马上答出来。',
        last:'先把这道题留到最后，请同伴看看前面几题是不是容易一些。',
      }[formEdit.action]
      return {questionId:formEdit.candidates,reason:[reason]}
    }
    const reason = []
    if (mission === 'campus') {
      if (!blocks.includes('form')) reason.push('先放一块「登记表」。想想捡到东西的同学，第一眼能告诉你什么？')
      else if (!blocks.includes('list')) reason.push('再放一块「物品清单」，请同伴登记一件失物，看看它出现在哪里。')
      else if (!blocks.includes('filter')) reason.push('把「线索筛选」接到清单。请同伴登记两种失物，再用一条线索找找看。')
      else reason.push('试着登记两件颜色一样的失物。如果同伴只记得颜色，你还想给登记表加什么问题？')
    } else if (!blocks.includes('list')) {
      reason.push('我们先给失物找个展示的地方吧。拖一块「物品清单」到板上，点试用。你看见几只杯子？')
    } else if (mission === 'intake') {
      if (!blocks.includes('form')) reason.push('清单有啦！再拖一块「登记表」。请小禾写下“纸飞机”，提交后一起去清单里找找它。')
      else {
        reason.push('请把招领台借给小禾，让她登记一架纸飞机。看她在哪道题停了一下，你会怎样问她？')
        if (customFields) reason.push('你给失物想了新问题！请同伴读一读，猜猜他会怎么答。让他填完，再一起看看清单。')
      }
    } else if (!blocks.includes('filter')) {
      reason.push('清单里有两只杯子！拿一块「线索筛选」接到清单前面，再点试用。你想先用哪条线索找？')
    } else if (mission === 'unknown') {
      if (clues.includes('color')) reason.push('小满只记得蓝色。试用时只选「蓝」，数数留下几只。你还想问她什么，才敢把杯子交给她？')
      if (clues.includes('pattern')) reason.push('我们来当小侦探吧。只选「猫」，看看两张物品卡。它们都符合时，你会怎样跟小满说？')
      if (!reason.length) reason.push('点「线索筛选」，把「颜色」加进去。小满只记得蓝色，试试看，这样能认出一只杯子吗？')
    } else {
      if (clues.includes('opening')) reason.push('小满说杯盖按一下会弹开。点试用，在「款式」选「按扣」。哪只杯子留下了？你是怎么知道的？')
      else reason.push('小满记得杯盖怎么开。点筛选积木，把「款式」加进去，再试「按扣」。你猜会剩几只？')
      if (clues.includes('color')) reason.push('先在试用里只选「蓝」。两只杯子都在吗？听听小满说的杯盖线索，你接下来想试什么？')
    }
    return {questionId:fieldIds,reason}
  }
  return r.kind === 'review'
    ? { questionId: fieldIds, reason: reasons.review }
    : { fieldId: [r.fieldId], proposedLabel: labels[r.fieldId], reason: reasons.rename }
}
export function providerBody(r, model = 'deepseek-flash') {
  const context =
    r.kind === 'review'
      ? {
          task: r.design?.formEdit ? '孩子主动请你帮忙修改招领登记表。在候选字段中选一个最适合委托且符合改动意图的字段，供孩子确认后执行。' : r.design ? '你是温柔耐心的猫咪导师。根据孩子选的委托、已连接的线索与已有积木，选一条能亲手试、能观察到变化的提示。' : '两只水杯都是蓝色，有猫图案。孩子选了这些特征，请比较它们，选一个值得追问的特征。',
          ...(r.design ? { design:r.design } : {}),
          selectedFields: r.selectedFields,
        }
      : {
          task: '根据同伴试用笔袋的观察，只选择一个易懂的新标签。',
          fieldId: r.fieldId,
          observation: r.observation,
          intent: r.intent,
        }
  return {
    model,
    response_format: { type: 'json_object' },
    ...(model === kimiModel
      ? {
          reasoning_effort: 'low',
          max_completion_tokens: kimiLimits.output,
          prompt_cache_options: { mode: 'implicit', ttl: '5m' },
        }
      : { thinking: { type: 'disabled' }, max_tokens: limits.output }),
    messages: [
      {
        role: 'system',
        content:
          '你是课堂助手。输出单个JSON对象。每个键的值必须是给出的allowed列表中的一项；不增加键。opening指打开方式，place指发现地点。不要猜主人或公布隐藏答案。',
      },
      { role: 'user', content: JSON.stringify({ ...context, allowed: choices(r) }) },
    ],
  }
}
export function suggestion(r, raw) {
  let output
  try {
    output = JSON.parse(raw)
  } catch {
    return null
  }
  const allowed = choices(r)
  return exact(output, Object.keys(allowed)) &&
    Object.entries(allowed).every(([key, values]) => values.includes(output[key]))
    ? { kind: r.kind, ...output }
    : null
}
export function normalizedUsage(u) {
  const {
    prompt_tokens: input,
    completion_tokens: output,
    total_tokens: total,
    prompt_cache_hit_tokens: hit,
    prompt_cache_miss_tokens: miss,
  } = u || {}
  if (
    ![input, output, total, hit, miss].every(natural) ||
    input + output !== total ||
    hit + miss !== input ||
    input < 1 ||
    input > limits.input ||
    output > limits.output
  )
    return null
  return {
    prompt_tokens: input,
    completion_tokens: output,
    total_tokens: total,
    prompt_cache_hit_tokens: hit,
    prompt_cache_miss_tokens: miss,
  }
}
// K3 includes cache reads and writes in prompt_tokens, and reasoning in completion_tokens.
export function kimiUsage(u) {
  if (
    !u ||
    ![u.prompt_tokens, u.completion_tokens, u.total_tokens].every(natural) ||
    u.prompt_tokens < 1 ||
    u.prompt_tokens > kimiLimits.input ||
    u.completion_tokens > kimiLimits.output ||
    u.prompt_tokens + u.completion_tokens !== u.total_tokens
  )
    return null
  const d = u.prompt_tokens_details
  if (
    !d ||
    typeof d !== 'object' ||
    Array.isArray(d) ||
    !['cached_tokens', 'cache_write_tokens'].some((key) => Object.hasOwn(d, key)) ||
    Object.keys(d).some((key) => !['cached_tokens', 'cache_write_tokens'].includes(key) || !natural(d[key]))
  )
    return null
  const hit = d.cached_tokens ?? u.cached_tokens ?? 0
  const write = d.cache_write_tokens ?? 0
  if (Object.hasOwn(u, 'cached_tokens') && (!natural(u.cached_tokens) || u.cached_tokens !== hit)) return null
  const miss = u.prompt_tokens - hit - write
  if (miss < 0) return null
  const reasoning = u.completion_tokens_details?.reasoning_tokens
  if (reasoning !== undefined && (!natural(reasoning) || reasoning > u.completion_tokens)) return null
  return {
    prompt_tokens: u.prompt_tokens,
    completion_tokens: u.completion_tokens,
    total_tokens: u.total_tokens,
    prompt_cache_hit_tokens: hit,
    prompt_cache_write_tokens: write,
    prompt_cache_miss_tokens: miss,
    prompt_tokens_details: { ...d },
    ...(u.cached_tokens !== undefined ? { cached_tokens: u.cached_tokens } : {}),
    ...(reasoning !== undefined ? { completion_tokens_details: { reasoning_tokens: reasoning } } : {}),
  }
}
export function cost(u, rates) {
  return (
    u.prompt_cache_hit_tokens * rates.hit +
    (u.prompt_cache_write_tokens || 0) * (rates.write || 0) +
    u.prompt_cache_miss_tokens * rates.miss +
    u.completion_tokens * rates.output
  )
}
export function pricing(env, now = Date.now()) {
  if (isPublicClassroom(env)) {
    // Pin the standard (not high-speed) model and 5-minute cache contract.
    return {model:kimiModel, version:kimiModel, tier:'standard-5m', rates:kimiRates, limits:kimiLimits, reservation:kimiReservation}
  }
  // Operator supplies the time window after official RMB tariff and alias verification.
  let p
  try {
    p = JSON.parse(env.PRICE_WINDOW || '{}')
  } catch {
    return null
  }
  if (
    !exact(p, ['model', 'version', 'tier', 'start', 'end']) ||
    !natural(p.start) ||
    !natural(p.end) ||
    p.end - p.start > 86400000 ||
    p.start > now ||
    now + (p.model === kimiModel ? 29000 : 16000) >= p.end
  )
    return null
  if (p.model === kimiModel && p.version === kimiModel && p.tier === 'standard-5m')
    return { ...p, rates: kimiRates, limits: kimiLimits, reservation: kimiReservation }
  if (
    p.model === 'deepseek-flash' &&
    p.version === 'DeepSeek-V4.1-Flash-1017' &&
    ['peak', 'offpeak'].includes(p.tier)
  )
    return {
      ...p,
      rates: p.tier === 'peak' ? peakRates : { hit: 20, miss: 1000, output: 4000 },
      limits,
      reservation,
    }
  return null
}
const kimiErrorTypes = new Set([
  'invalid_request_error',
  'invalid_authentication_error',
  'authentication_error',
  'permission_denied_error',
  'rate_limit_reached_error',
  'rate_limit_error',
  'exceeded_current_quota_error',
  'insufficient_quota',
  'insufficient_balance',
  'insufficient_balance_error',
  'engine_overloaded_error',
  'server_error',
  'invalid_request',
  'content_filter',
  'organization_not_active',
])

// Keep only recognizable provider-generated identifiers. Free text, headers and error messages stay out of the ledger.
function providerRequestId(value) {
  if (typeof value !== 'string' || value.length > 100) return null
  return /^(?:(?:chatcmpl|req|request|cmpl)[-_])?(?:[0-9a-f]{12,64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(
    value,
  )
    ? value
    : null
}
export async function invoke(env, r, simulated, tariff = pricing(env)) {
  if (simulated) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    const fault = env.SIM_FAULT
    if (['timeout', 'rate-limit', 'provider-error'].includes(fault)) return { error: fault }
    const opts = choices(r)
    const answer =
      r.kind === 'review'
        ? { questionId: opts.questionId.includes('opening') ? 'opening' : opts.questionId[0], reason: opts.reason[0] }
        : { fieldId: r.fieldId, proposedLabel: opts.proposedLabel[1], reason: opts.reason[1] }
    return {
      model: 'simulator',
      providerId: 'sim-' + r.requestId,
      usage: normalizedUsage({
        prompt_tokens: 100,
        completion_tokens: 25,
        total_tokens: 125,
        prompt_cache_hit_tokens: 20,
        prompt_cache_miss_tokens: 80,
      }),
      suggestion: fault === 'invalid-output' ? null : suggestion(r, JSON.stringify(answer)),
    }
  }
  if (!tariff || !hasProviderKey(env, tariff)) return { error: 'unavailable' }
  const kimi = tariff.model === kimiModel
  const endpoint = kimi
    ? 'https://api.moonshot.cn/v1/chat/completions'
    : 'https://api.deepseek.com/chat/completions'
  const secret = kimi ? env.MOONSHOT_API_KEY : env.DEEPSEEK_API_KEY
  const signal = AbortSignal.timeout(kimi ? 28000 : 15000)
  // Only this numeric + enumerated summary crosses the operator diagnostics boundary.
  const diagnostic = { stage: 'network', httpStatus: null, errorType: null, requestId: null }
  let response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
      body: JSON.stringify(providerBody(r, tariff.model)),
    })
  } catch (error) {
    const timedOut = signal.aborted || error?.name === 'TimeoutError'
    diagnostic.stage = timedOut ? 'timeout' : 'network'
    return { error: timedOut ? 'timeout' : 'provider-error', diagnostic }
  }
  diagnostic.httpStatus = response.status
  for (const name of ['x-request-id', 'x-msh-request-id', 'request-id']) {
    diagnostic.requestId = providerRequestId(response.headers.get(name))
    if (diagnostic.requestId) break
  }
  // A manual redirect is the final response. Never forward the provider bearer to Location.
  if (response.status >= 300 && response.status < 400) {
    diagnostic.stage = 'redirect'
    return { error: 'provider-error', diagnostic }
  }
  let body
  try {
    body = await limitedJson(response, 32768)
  } catch {
    diagnostic.stage = signal.aborted ? 'timeout' : 'response-parse'
    return {
      error: signal.aborted ? 'timeout' : response.status === 429 ? 'rate-limit' : 'provider-error',
      halt: [401, 402, 403].includes(response.status),
      diagnostic,
    }
  }
  if (!response.ok) {
    diagnostic.stage = 'http'
    const type = body?.error?.type
    diagnostic.errorType = kimi && kimiErrorTypes.has(type) ? type : 'other'
    diagnostic.requestId ??= providerRequestId(body?.request_id) || providerRequestId(body?.error?.request_id)
    const noBalance = ['insufficient_balance', 'insufficient_balance_error'].includes(diagnostic.errorType)
    return {
      error: response.status === 429 ? 'rate-limit' : 'provider-error',
      halt: [401, 402, 403].includes(response.status) || noBalance,
      diagnostic,
    }
  }
  diagnostic.requestId ??= providerRequestId(body?.id)
  if (
    kimi
      ? body?.model !== kimiModel
      : !['deepseek-flash', 'DeepSeek-V4.1-Flash-1017', 'deepseek-v4.1-flash-1017'].includes(body?.model)
  ) {
    diagnostic.stage = 'response-model'
    return { error: 'provider-error', halt: true, diagnostic }
  }
  const usage = kimi ? kimiUsage(body.usage) : normalizedUsage(body.usage)
  const validated =
    body.choices?.[0]?.finish_reason === 'stop' ? suggestion(r, body.choices[0].message?.content) : null
  diagnostic.stage = !usage ? 'response-usage' : !validated ? 'response-output' : 'complete'
  return {
    model: body.model,
    providerId: providerRequestId(body.id) || diagnostic.requestId,
    usage,
    suggestion: validated,
    diagnostic,
  }
}
