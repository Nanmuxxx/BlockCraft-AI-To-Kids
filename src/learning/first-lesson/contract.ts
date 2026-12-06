// Shared by the lesson UI, Worker and acceptance fixtures.
export const lessonId = 'lost-found-v1' as const
export const lessonVersion = '1.0.0' as const
export const itemIds = ['A', 'B', 'C', 'D', 'E', 'F'] as const
export const fieldIds = ['color', 'pattern', 'opening', 'place'] as const
export const stages = ['predict', 'compare', 'review', 'build', 'break', 'peer', 'revise', 'blind', 'export'] as const
export type ItemId = typeof itemIds[number]
export type FieldId = typeof fieldIds[number]
export type Stage = typeof stages[number]
export const cases = ['cup', 'pouch', 'unknown', 'challenge'] as const
export type CaseId = typeof cases[number]
export interface Envelope {
  lessonId: typeof lessonId
  lessonVersion: typeof lessonVersion
  projectId: string
  revision: number
  requestId: string
}
export type CoachRequest = Envelope & (
  | { kind: 'review'; stage: 'review'; caseId: 'cup'; selectedFields: FieldId[]; design?: { blocks: ('form'|'list'|'filter'|'metric')[]; customFields: number; formSize: number; mission?: 'cup'|'intake'|'unknown'|'campus'; clues?: FieldId[]; formEdit?: { action: 'add' | 'first' | 'last'; candidates: FieldId[] } } }
  | { kind: 'rename'; stage: 'revise'; caseId: 'pouch'; fieldId: FieldId; observation: 'unclear-label' | 'slow-choice'; intent: 'simplify' | 'ask-question' }
)
export type Suggestion =
  | { kind: 'review'; questionId: FieldId; reason: string }
  | { kind: 'rename'; fieldId: FieldId; proposedLabel: string; reason: string }
export type Source = 'class-example' | 'live-mochi' | 'simulated-mochi' | 'offline-hint'
export const errors = ['invalid-request', 'session-required', 'revoked', 'id-conflict', 'timeout', 'rate-limit', 'budget-exhausted', 'provider-error', 'invalid-output', 'unavailable', 'stale-revision'] as const
export type ErrorCode = typeof errors[number]
export type CoachResponse = Envelope & (
  | { status: 'ready'; source: 'live-mochi' | 'simulated-mochi'; suggestion: Suggestion }
  | { status: 'pending' }
  | { status: 'degraded'; source: 'offline-hint'; error: ErrorCode }
  | { status: 'stale'; source: Source; error: 'stale-revision' }
)
export function archiveKey(projectId: string) {
  return ['blockcraft', lessonId, lessonVersion, encodeURIComponent(projectId)].join(':')
}

export interface LessonStatus {
  lessonId: typeof lessonId
  lessonVersion: typeof lessonVersion
  mode: 'offline' | 'simulation' | 'live'
  available: boolean
}
