import {
  errors,
  fieldIds,
  lessonId,
  lessonVersion,
  type CoachRequest,
  type CoachResponse,
  type ErrorCode,
} from './contract'

export function localHint(request: CoachRequest, error: ErrorCode): CoachResponse {
  return {
    lessonId,
    lessonVersion,
    projectId: request.projectId,
    revision: request.revision,
    requestId: request.requestId,
    status: 'degraded',
    source: 'offline-hint',
    error,
  }
}
export async function coachFetch(
  request: CoachRequest,
  lookup: boolean,
  scope: string | null,
): Promise<CoachResponse> {
  try {
    const response = await fetch(lookup ? '/api/mochi/requests/' + request.requestId : '/api/mochi/coach', {
      credentials: 'same-origin',
      method: lookup ? 'GET' : 'POST',
      cache: 'no-store',
      headers: {
        'X-Lesson-Scope': scope ?? 'local-only',
        ...(lookup ? {} : { 'Content-Type': 'application/json' }),
      },
      body: lookup ? undefined : JSON.stringify(request),
      signal: AbortSignal.timeout(35000),
    })
    const body = await response.json()
    if (!validResult(request, body))
      return localHint(request, errors.includes(body?.error) ? body.error : 'invalid-output')
    return body
  } catch (error) {
    return localHint(
      request,
      error instanceof DOMException && error.name === 'TimeoutError' ? 'timeout' : 'unavailable',
    )
  }
}
export const sourceLabels = {
  'offline-hint': '课内离线提示',
  'live-mochi': '由 Kimi 提供建议',
  'simulated-mochi': '模拟 Mochi · 演练',
  'class-example': '课堂示例',
}
export const errorLabels: Record<ErrorCode, string> = {
  'invalid-request': '请求内容有误',
  'session-required': '还需课堂入场码',
  revoked: '会话已撤销',
  'id-conflict': '请求编号冲突',
  timeout: '等待超时',
  'rate-limit': '请求过于频繁',
  'budget-exhausted': '课堂额度已用完',
  'provider-error': '服务暂时异常',
  'invalid-output': '返回内容未通过校验',
  unavailable: '课堂服务暂不可用',
  'stale-revision': '项目已经改动',
}

export function validResult(request: CoachRequest, body: CoachResponse): boolean {
  if (
    !body ||
    body.requestId !== request.requestId ||
    body.projectId !== request.projectId ||
    body.revision !== request.revision ||
    body.lessonVersion !== lessonVersion ||
    body.lessonId !== lessonId
  )
    return false
  if (body.status === 'pending') return true
  if (body.status === 'degraded') return body.source === 'offline-hint' && errors.includes(body.error)
  if (body.status !== 'ready' || !['simulated-mochi', 'live-mochi'].includes(body.source)) return false
  const s = body.suggestion
  if (!s || s.kind !== request.kind || typeof s.reason !== 'string' || !s.reason.trim() || s.reason.length > 60)
    return false
  return s.kind === 'review'
    ? fieldIds.includes(s.questionId) && (request.kind !== 'review' || !request.design?.formEdit || request.design.formEdit.candidates.includes(s.questionId))
    : request.kind === 'rename' &&
        s.fieldId === request.fieldId &&
        typeof s.proposedLabel === 'string' &&
        s.proposedLabel.trim().length >= 2 &&
        s.proposedLabel.length <= 12
}
