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
      if (!blocks.includes('form')) reason.push('先放一块「登记表」。捡到东西的同学，第一眼最容易告诉你什么？')
      else if (!blocks.includes('list')) reason.push('再放一块「物品清单」，登记一件失物，看看它会出现在哪里。')
      else if (!blocks.includes('filter')) reason.push('把「线索筛选」接到清单上。登记两种失物，再用一条线索找找看。')
      else if (customFields) reason.push('你给登记表加了新问题。请同伴填一件失物，看看答案会出现在哪里。')
      else reason.push('试着登记两件颜色一样的失物。只看颜色分不清时，你想多问哪一句？')
    } else if (!blocks.includes('list')) {
      reason.push('先给失物找个展示位置吧。放一块「物品清单」到板上，点试用看看。')
    } else if (mission === 'intake') {
      if (!blocks.includes('form')) reason.push('清单有啦！再放一块「登记表」，请小禾写下“纸飞机”试试看。')
      else {
        reason.push('把招领台交给小禾登记纸飞机。看看她在哪道题停了一下？')
        if (customFields) reason.push('你加了新问题！请同伴填完看看，答案会出现在清单的哪里？')
      }
    } else if (!blocks.includes('filter')) {
      reason.push('清单里有两只杯子。放一块「线索筛选」接到清单，你想先用哪条线索找？')
    } else if (mission === 'unknown') {
      if (clues.includes('color')) reason.push('小满只记得蓝色。试用时只选「蓝」看剩几只，你还想问她什么？')
      if (clues.includes('pattern')) reason.push('试用时只选「猫」，两只杯子都符合时，你会怎么跟小满说？')
      if (!reason.length) reason.push('点「线索筛选」，把「颜色」加进去。只选蓝色能认出一只杯子吗？')
    } else {
      if (clues.includes('opening')) reason.push('小满说杯盖按一下会弹开。点试用，选「按扣」看看哪只杯子留下了。')
      else reason.push('小满记得杯盖怎么开。点筛选积木，把「款式」加进去再试试看。')
      if (clues.includes('color')) reason.push('先在试用里只选「蓝」，两只杯子都在时，接下来你想试哪条线索？')
    }
    return {questionId:fieldIds,reason}
  }
  return r.kind === 'review'
    ? { questionId: fieldIds, reason: reasons.review }
    : { fieldId: [r.fieldId], proposedLabel: labels[r.fieldId], reason: reasons.rename }
}
const fieldNames = {
  color: '颜色',
  pattern: '图案',
  opening: '款式（打开方式）',
  place: '发现地点',
}
const blockNames = {
  form: '登记表',
  list: '物品清单',
  filter: '线索筛选',
  metric: '计数器',
}
const missionDescriptions = {
  cup: '帮失主小满从两只蓝色猫咪水杯中找出她的那只（她记得杯盖按一下就会弹开）',
  intake: '帮捡到纸飞机的小禾搭一个登记台，让同伴能登记并从清单里找到它',
  unknown: '小满只记得杯子是蓝色的、有猫贴纸，记不清别的特征；思考线索不够时为什么还不能把杯子交还',
  campus: '课后迁移练习：开一家校园失物招领处，把学到的方法用到雨伞、笔袋、钥匙串等多种失物上',
}
const normalizeReason = (text) => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '')
const safeMentorReason = (text) => {
  const clean = normalizeReason(text)
  if (clean.length < 12 || clean.length > 180) return false
  if (/`/.test(clean) || /https?:\/\/|www\./i.test(clean)) return false
  if (!/[\u4e00-\u9fff]/.test(clean)) return false
  if (/(真实姓名|真名|手机号|电话号码|家庭住址|身份证|微信号|QQ号|密码|账号)/i.test(clean)) return false
  if (/(答案是\s*[AB]|就是\s*[AB]\s*号|直接选\s*[AB]\s*号|候选\s*B)/i.test(clean)) return false
  return true
}
function describeDesign(design, selectedFields) {
  const mission = design.mission || 'cup'
  const placed = design.blocks.map((b) => blockNames[b] || b)
  const missingBlocks = Object.keys(blockNames)
    .filter((b) => !design.blocks.includes(b))
    .map((b) => blockNames[b])
  const clues = (design.clues || []).map((k) => fieldNames[k] || k)
  return {
    当前课堂任务: missionDescriptions[mission] || missionDescriptions.cup,
    孩子已放好的积木: placed.length ? placed.join('、') : '还没有放积木',
    积木盒里还没放的积木: missingBlocks.join('、') || '全都放好啦',
    已接入筛选的线索: clues.length ? clues.join('、') : '还没有接入筛选线索',
    已用到的预设线索: selectedFields.map((k) => fieldNames[k] || k).join('、') || '暂无',
    孩子自己新设计的问题数量: design.customFields,
    登记表当前题目数: design.formSize,
    ...(design.formEdit
      ? {
          孩子委托的改表方向: {
            add: '想给登记表多加一道有用的问题',
            first: '想把一道最容易回答的题挪到登记表最前面',
            last: '想把一道可以稍后再答的题挪到最后面',
          }[design.formEdit.action],
          可调整的候选题目: design.formEdit.candidates.map((k) => `${k}（${fieldNames[k] || k}）`),
        }
      : {}),
  }
}
export function providerBody(r, model = 'deepseek-flash') {
  const kimi = model === kimiModel
  const context =
    r.kind === 'review'
      ? r.design
        ? {
            场景: r.design.formEdit
              ? '孩子主动请你帮忙优化招领登记表。请从候选题目里选一个最符合当前任务和改表方向的 questionId，再用 Mochi 的口吻说明为什么这样改对同伴更友好，并邀请他改完后请同伴试填看看。'
              : '孩子正在自己搭建失物招领台。请先看见并肯定他已经放好的积木或选好的线索，再用清晰易懂的小逻辑给出一个马上能动手试的建议，最后留一个温和的开放小问题激发他的好奇心。',
            作品现状: describeDesign(r.design, r.selectedFields),
            参考思路: choices(r).reason,
          }
        : {
            场景: '水杯课堂审阅环节：桌上有两只都是蓝色、都贴着猫贴纸的水杯。孩子刚刚挑出了想记录的线索，请结合他已选的线索，肯定他的观察，再从逻辑上引导他思考还有哪项特征最能把两只相似的杯子分开。',
            孩子已勾选的线索: r.selectedFields.map((k) => fieldNames[k] || k),
            尚未勾选的线索: fieldIds.filter((k) => !r.selectedFields.includes(k)).map((k) => fieldNames[k] || k),
            参考思路: choices(r).reason,
          }
      : {
          场景: '同伴试用后改进环节：孩子观察了同伴试用招领台时卡住的地方，想把一个字段名改得更让同伴一看就懂。请从 allowed.proposedLabel 中挑一个最贴合意图的名称，并用 Mochi 的口吻肯定他注意到了同伴的感受，说明为什么这个新问法更好懂，再鼓励他改完请同伴再试一次。',
          要改的题目: `${r.fieldId}（${fieldNames[r.fieldId] || r.fieldId}）`,
          同伴卡住的现象: r.observation === 'unclear-label' ? '原来的词不太好懂，同伴停下来想了一会儿' : '同伴找选项花了不少时间',
          孩子想改的方向: r.intent === 'ask-question' ? '把名词换成一句好懂的小问题' : '改得更简短好读',
        }
  const schemaRule =
    r.kind === 'review'
      ? '请输出单个 JSON 对象，且严格只包含两个键："questionId" 和 "reason"（严禁输出 fieldId、proposedLabel 或其他任何多余的键）。其中 questionId 必须严格从 allowed.questionId 中选一项。'
      : '请输出单个 JSON 对象，且严格只包含三个键："fieldId"、"proposedLabel" 和 "reason"（严禁输出 questionId 或其他任何多余的键）。其中 fieldId 和 proposedLabel 必须严格从 allowed 对应数组中选一项。'
  const systemPrompt = kimi
    ? [
        '你是 Mochi，一位温柔、耐心、善于鼓励和启发思考的小猫导师，正陪 8–12 岁的孩子一起搭建「失物招领台」。',
        schemaRule,
        'reason 请你亲自用 Mochi 的口吻写 2–3 句自然温暖的中文（严格控制在 50–120 字以内，单段不换行），遵循三步节奏：',
        '1) 真诚看见并肯定孩子已经做出的具体行动（不空洞夸奖）；',
        '2) 用孩子听得懂的因果逻辑，给出一个眼前就能动手试的小动作；',
        '3) 结尾留 1 个温和的好奇心小问题，把发现和决定权留给孩子。',
        '风格要求：像真人面对面轻声说话，不用软件术语，不每句加“喵”，不连续发问，绝不提前剧透隐藏答案，绝不索要任何真实个人信息。如果孩子有自己新设计的问题，你看不到题目文字，只能诚实地鼓励他请同伴试填观察效果。',
      ].join('\n')
    : '你是课堂助手。输出单个JSON对象。每个键的值必须是给出的allowed列表中的一项；不增加键。opening指打开方式，place指发现地点。不要猜主人或公布隐藏答案。'
  return {
    model,
    response_format: { type: 'json_object' },
    ...(kimi
      ? {
          reasoning_effort: 'low',
          max_completion_tokens: kimiLimits.output,
          prompt_cache_options: { mode: 'implicit', ttl: '5m' },
        }
      : { thinking: { type: 'disabled' }, max_tokens: limits.output }),
    messages: [
      {
        role: 'system',
        content: systemPrompt,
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
  if (!exact(output, Object.keys(allowed))) return null
  for (const [key, values] of Object.entries(allowed)) {
    if (key === 'reason') {
      if (!values.includes(output.reason) && !safeMentorReason(output.reason)) return null
    } else if (!values.includes(output[key])) {
      return null
    }
  }
  return { kind: r.kind, ...output, reason: normalizeReason(output.reason) }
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
