import { fieldIds, lessonId, lessonVersion } from '../src/learning/first-lesson/contract.ts'

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export const smallId = /^[a-zA-Z0-9_-]{1,64}$/
export const natural = (n) => Number.isSafeInteger(n) && n >= 0
export const exact = (value, keys) =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === [...keys].sort().join(',')
export const json = (body, status = 200, headers = {}) =>
  Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  })
export const failure = (error, status) => json({ error }, status)
export async function limitedJson(message, limit) {
  if (!message.body || Number(message.headers.get('content-length')) > limit) throw Error('body size')
  const reader = message.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let size = 0,
    text = ''
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      size += next.value.byteLength
      if (size > limit) {
        await reader.cancel()
        throw Error('body size')
      }
      text += decoder.decode(next.value, { stream: true })
    }
    return JSON.parse(text + decoder.decode())
  } finally {
    reader.releaseLock()
  }
}
export function envelope(r) {
  return { lessonId, lessonVersion, projectId: r.projectId, revision: r.revision, requestId: r.requestId }
}
export function normalize(r) {
  if (
    !r ||
    r.lessonId !== lessonId ||
    r.lessonVersion !== lessonVersion ||
    typeof r.requestId !== 'string' ||
    !uuid.test(r.requestId) ||
    typeof r.projectId !== 'string' ||
    !uuid.test(r.projectId) ||
    !natural(r.revision)
  )
    return null
  const base = envelope(r),
    keys = [...Object.keys(base), 'kind', 'stage', 'caseId']
  const design = r.design
  const hasDesign = design !== undefined
  const edit = design?.formEdit
  const editKeys = edit === undefined ? [] : ['formEdit']
  const validEdit = edit === undefined || (exact(edit, ['action','candidates']) &&
    ['add','first','last'].includes(edit.action) && Array.isArray(edit.candidates) &&
    edit.candidates.length > 0 && edit.candidates.length <= fieldIds.length &&
    edit.candidates.every(k=>fieldIds.includes(k)) && new Set(edit.candidates).size === edit.candidates.length)
  const validDesign = !hasDesign || ((exact(design, ['blocks','customFields','formSize']) || (exact(design,['blocks','customFields','formSize','mission','clues',...editKeys]) && validEdit && ['cup','intake','unknown','campus'].includes(design.mission) && Array.isArray(design.clues) && design.clues.length <= 4 && new Set(design.clues).size === design.clues.length && design.clues.every(k=>fieldIds.includes(k)))) &&
    Array.isArray(design.blocks) && design.blocks.length <= 4 && new Set(design.blocks).size === design.blocks.length &&
    design.blocks.every(x => ['form','list','filter','metric'].includes(x)) &&
    [design.customFields,design.formSize].every(n => natural(n) && n <= 50))
  if (
    r.kind === 'review' &&
    r.stage === 'review' &&
    r.caseId === 'cup' &&
    validDesign && exact(r, [...keys, 'selectedFields', ...(hasDesign ? ['design'] : [])]) &&
    Array.isArray(r.selectedFields) &&
    (hasDesign || r.selectedFields.length >= 1) &&
    r.selectedFields.length <= fieldIds.length &&
    new Set(r.selectedFields).size === r.selectedFields.length &&
    r.selectedFields.every((f) => fieldIds.includes(f))
  ) {
    return {
      ...base,
      kind: r.kind,
      stage: r.stage,
      caseId: r.caseId,
      selectedFields: [...r.selectedFields].sort(),
      ...(hasDesign ? { design: {blocks:[...design.blocks].sort(),customFields:design.customFields,formSize:design.formSize,...(design.mission ? {mission:design.mission,clues:[...design.clues].sort(),...(edit ? {formEdit:{action:edit.action,candidates:[...edit.candidates].sort()}} : {})}: {})} } : {}),
    }
  }
  if (
    r.kind === 'rename' &&
    r.stage === 'revise' &&
    r.caseId === 'pouch' &&
    exact(r, [...keys, 'fieldId', 'observation', 'intent']) &&
    fieldIds.includes(r.fieldId) &&
    ['unclear-label', 'slow-choice'].includes(r.observation) &&
    ['simplify', 'ask-question'].includes(r.intent)
  ) {
    return {
      ...base,
      kind: r.kind,
      stage: r.stage,
      caseId: r.caseId,
      fieldId: r.fieldId,
      observation: r.observation,
      intent: r.intent,
    }
  }
  return null
}
export const degraded = (r, error) => ({ ...envelope(r), status: 'degraded', source: 'offline-hint', error })
