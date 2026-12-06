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
  'offline-hint': '本地提示',
  'live-mochi': 'Mochi 老师（Kimi）',
  'simulated-mochi': 'Mochi 老师',
  'class-example': '课堂示例',
}
export const errorLabels: Record<ErrorCode, string> = {
  'invalid-request': '刚刚的问题没发出去，可以再试一次',
  'session-required': '需要重新进入课堂',
  revoked: '这次课堂连接已经结束',
  'id-conflict': '刚才那条请求重复了，请再点一次',
  timeout: 'Mochi 刚才想太久了，再点一次试试',
  'rate-limit': '问得太快啦，过几秒再喊 Mochi',
  'budget-exhausted': '今天课堂的 Mochi 提问次数用完啦，先和同伴一起试试',
  'provider-error': 'Mochi 暂时没连上，先和同伴动手试一试',
  'invalid-output': 'Mochi 刚才没说清楚，可以再问一次',
  unavailable: 'Mochi 暂时休息了，先和同伴一起动手试试',
  'stale-revision': '你刚刚改了作品，可以再问 Mochi 一次',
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
  if (!s || s.kind !== request.kind || typeof s.reason !== 'string' || !s.reason.trim() || s.reason.length > 200)
    return false
  return s.kind === 'review'
    ? fieldIds.includes(s.questionId) && (request.kind !== 'review' || !request.design?.formEdit || request.design.formEdit.candidates.includes(s.questionId))
    : request.kind === 'rename' &&
        s.fieldId === request.fieldId &&
        typeof s.proposedLabel === 'string' &&
        s.proposedLabel.trim().length >= 2 &&
        s.proposedLabel.length <= 12
}
