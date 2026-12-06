import { createAppRuntime } from '../../model/appRuntime'
import { assertProjectState } from '../../model/appSpecValidation'
import type { ProjectState } from '../../model/appSpec'
import {
  createProjectJson,
  parseProjectJsonText,
  serializeProjectJson,
} from '../../integrations/project-json/format'
import {
  archiveKey,
  lessonId,
  lessonVersion,
  stages,
  fieldIds,
  type CoachRequest,
  type CoachResponse,
  type FieldId,
  type Stage,
} from './contract'
import { createLessonState, items } from './data'
import { activeFields, differentCheck, sameClues, validBlindCheck, type BlindCheck, type BlindId } from './clues'
import { verifyStudio } from './studioModel'
import { validResult } from './coach'

export const storageKey = (scope: string | null, id: string) =>
  scope === null ? archiveKey(id) : archiveKey('group-' + scope + '/' + id)
export const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
export type CoachEntry = { request: CoachRequest; result?: CoachResponse }
export const studioPhases = ['build', 'break', 'peer', 'revise', 'blind', 'export'] as const
export type StudioPhase = typeof studioPhases[number]
export interface Notes {
  studioRoute: boolean
  studioBlindResult: string
  studioPhase: StudioPhase
  studioReached: number
  studioPeer: string
  studioBefore: string
  studioRevisionAdvice: string
  studioCupStep: 'look' | 'ask' | 'choose' | 'found'
  studioAfter: string
  studioPrediction: string
  studioFinding: string
  studio: ProjectState | null
  registrationDraft: Partial<Record<FieldId, string>>
  studioPaused: boolean
  studioOpen: boolean
  studioMission: 'cup' | 'intake' | 'unknown'
  stage: Stage
  reached: number
  vote: string
  reason: string
  partnerVote: string
  partnerReason: string
  compare: string
  selected: FieldId[]
  reviewDecision: string
  reviewReason: string
  configured: boolean
  peerQuote: string
  obstacle: 'unclear-label' | 'slow-choice'
  target: FieldId
  intent: 'simplify' | 'ask-question'
  before: string
  after: string
  renameReason: string
  revisionChange?: { fieldId: FieldId; old: string; label: string; revision: number }
  blindChecks: Partial<Record<BlindId, BlindCheck>>
  previousBlindChecks: Partial<Record<BlindId, BlindCheck>>
  activeBlindCard: BlindId | null
  blindPrediction: string
  blindReason: string
  exitOne: string
  exitTwo: string
  filters: Partial<Record<FieldId, string>>
  coach: Partial<Record<CoachRequest['kind'], CoachEntry>>
}
export const freshNotes = (): Notes => ({
  studioRoute: false, studioBlindResult: '', studioPhase: 'build', studioReached: 0, studioPeer: '', studioRevisionAdvice: '', studioCupStep: 'look', studioBefore: '', studioAfter: '', studioPrediction: '', studioFinding: '',
  registrationDraft: {}, studio: null, studioPaused: false, studioOpen: false, studioMission: 'cup',
  stage: 'predict',
  reached: 0,
  vote: '',
  reason: '',
  partnerVote: '',
  partnerReason: '',
  compare: '',
  selected: ['color', 'pattern', 'opening'],
  reviewDecision: '',
  reviewReason: '',
  configured: false,
  peerQuote: '',
  obstacle: 'unclear-label',
  target: 'opening',
  intent: 'ask-question',
  before: '',
  after: '',
  renameReason: '',
  blindChecks: {},
  previousBlindChecks: {},
  activeBlindCard: null,
  blindPrediction: '',
  blindReason: '',
  exitOne: '',
  exitTwo: '',
  filters: { color: '蓝', pattern: '猫' },
  coach: {},
})
export function validateProject(state: ProjectState) {
  assertProjectState(state)
  const id = state.spec.id.slice('lesson-'.length)
  const [entity] = state.spec.entities
  if (
    !uuid.test(id) ||
    state.spec.id !== 'lesson-' + id ||
    entity?.id !== 'lostItems' ||
    state.spec.entities.length !== 1 ||
    !['name', ...fieldIds].every((key) => entity.fields.some((f) => f.id === key)) ||
    !(['form', 'filter', 'list'] as const).every((type, i) =>
      state.spec.blocks.some((b) => b.type === type && b.id === ['itemForm', 'itemFilter', 'itemList'][i]),
    ) ||
    state.spec.blocks.length !== 3
  )
    throw new Error('请选择本课的招领台项目文件。')
  return id
}
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
export function recordBlindCheck(
  notes: Notes,
  check: BlindCheck,
): Pick<Notes, 'blindChecks' | 'previousBlindChecks' | 'activeBlindCard'> {
  const key = check.cardId,
    prior = notes.blindChecks[key]
  const previousBlindChecks =
    prior && differentCheck(prior, check)
      ? { ...notes.previousBlindChecks, [key]: prior }
      : notes.previousBlindChecks
  return { activeBlindCard: key, blindChecks: { ...notes.blindChecks, [key]: check }, previousBlindChecks }
}
export function hasCurrentCheck(notes: Notes, state: ProjectState): boolean {
  const e = notes.activeBlindCard && notes.blindChecks[notes.activeBlindCard]
  const selected = activeFields(state)
  return (
    !!e &&
    notes.configured &&
    notes.selected.length > 0 &&
    notes.selected.every((k) => selected.includes(k)) &&
    e.revision === state.revision &&
    e.prediction === notes.blindPrediction.trim() &&
    sameClues(notes.filters, e.applied)
  )
}
export function guardShare(notes: Notes, state: ProjectState): Notes {
  const checked = hasCurrentCheck(notes, state)
  if (checked && notes.blindReason.trim()) return notes
  const blind = stages.indexOf('blind')
  if (notes.reached < stages.indexOf('export') && (!notes.activeBlindCard || checked)) return notes
  return {
    ...notes,
    activeBlindCard: checked ? notes.activeBlindCard : null,
    stage: notes.stage === 'export' ? 'blind' : notes.stage,
    reached: Math.min(notes.reached, blind),
  }
}
function checkedNotes(value: unknown, projectId: string, state: ProjectState): Notes {
  const revision = state.revision
  const invalid = () => {
    throw new Error('设计记录无效，当前作品已保留。')
  }
  if (!plain(value)) return invalid()
  const n = { studioRoute: false, studioBlindResult: '', studioPhase: value.studioPaused ? 'break' : 'build', studioReached: value.studioPaused ? 1 : 0, studioPeer: '', studioRevisionAdvice: '', studioCupStep: 'look', studioBefore: '', studioAfter: '', studioPrediction: '', studioFinding: '', registrationDraft: {}, studio: null, studioPaused: false, studioOpen: false, studioMission: 'cup', blindChecks: {}, previousBlindChecks: {}, activeBlindCard: null, ...value } as unknown as Notes,
    defaults = freshNotes()
  const uniqueFields = (v: unknown): v is FieldId[] =>
    Array.isArray(v) &&
    v.length <= fieldIds.length &&
    v.every((k) => fieldIds.includes(k)) &&
    new Set(v).size === v.length
  if (!['look','ask','choose','found'].includes(n.studioCupStep) || typeof n.studioRoute !== 'boolean' || !studioPhases.includes(n.studioPhase) || !Number.isInteger(n.studioReached) ||
      n.studioReached < studioPhases.indexOf(n.studioPhase) || n.studioReached >= studioPhases.length) return invalid()
  if (n.studio !== null) verifyStudio(n.studio)
  if (typeof n.studioPaused !== 'boolean' || typeof n.studioOpen !== 'boolean' || !['cup','intake','unknown'].includes(n.studioMission)) return invalid()
  if (
    Object.keys(value).some((k) => !Object.prototype.hasOwnProperty.call(defaults, k) && k !== 'revisionChange') ||
    !plain(n.blindChecks) ||
    Object.keys(n.blindChecks).some(
      (key) =>
        !['unknown', 'challenge'].includes(key) ||
        !validBlindCheck(n.blindChecks[key as BlindId], key as BlindId, state),
    ) ||
    !plain(n.previousBlindChecks) ||
    Object.keys(n.previousBlindChecks).some((key) => {
      if (key !== 'unknown' && key !== 'challenge') return true
      const previous = n.previousBlindChecks[key],
        latest = n.blindChecks[key]
      return (
        !latest ||
        !validBlindCheck(previous, key, state) ||
        previous.revision > latest.revision ||
        !differentCheck(previous, latest)
      )
    }) ||
    (n.activeBlindCard !== null &&
      (!['unknown', 'challenge'].includes(n.activeBlindCard) || !n.blindChecks[n.activeBlindCard])) ||
    !stages.includes(n.stage) ||
    !Number.isInteger(n.reached) ||
    n.reached < stages.indexOf(n.stage) ||
    n.reached >= stages.length ||
    !uniqueFields(n.selected) ||
    typeof n.configured !== 'boolean' ||
    (n.configured && !n.selected.length) ||
    !fieldIds.includes(n.target) ||
    !['simplify', 'ask-question'].includes(n.intent) ||
    !['unclear-label', 'slow-choice'].includes(n.obstacle) ||
    !plain(n.registrationDraft) || Object.entries(n.registrationDraft).some(([k,v])=>!fieldIds.includes(k as FieldId) || !items.some(i=>i.values[k as FieldId]===v)) ||
    !plain(n.filters) ||
    Object.entries(n.filters).some(
      ([k, v]) => !fieldIds.includes(k as FieldId) || !items.some((i) => i.values[k as FieldId] === v),
    ) ||
    Object.entries(defaults).some(
      ([k, v]) => typeof v === 'string' && (typeof n[k as keyof Notes] !== 'string' || (n[k as keyof Notes] as string).length > 500),
    ) ||
    !plain(n.coach) ||
    Object.keys(n.coach).some((k) => !['review', 'rename'].includes(k))
  )
    return invalid()
  for (const [key, entry] of Object.entries(n.coach)) {
    const r = entry?.request
    if (
      !plain(entry) ||
      !r ||
      r.kind !== key ||
      r.projectId !== projectId ||
      r.lessonId !== lessonId ||
      r.lessonVersion !== lessonVersion ||
      Object.keys(r).some(
        (k) =>
          ![
            'lessonId',
            'lessonVersion',
            'requestId',
            'projectId',
            'revision',
            'kind',
            'stage',
            'caseId',
            ...(r.kind === 'review' ? ['selectedFields'] : ['fieldId', 'observation', 'intent']),
          ].includes(k),
      ) ||
      typeof r.requestId !== 'string' ||
      !uuid.test(r.requestId) ||
      !Number.isSafeInteger(r.revision) ||
      r.revision < 0 ||
      r.revision > revision ||
      (r.kind === 'review'
        ? r.stage !== 'review' ||
          r.caseId !== 'cup' ||
          !uniqueFields(r.selectedFields) ||
          !r.selectedFields.length
        : r.stage !== 'revise' ||
          r.caseId !== 'pouch' ||
          !fieldIds.includes(r.fieldId) ||
          !['simplify', 'ask-question'].includes(r.intent) ||
          !['unclear-label', 'slow-choice'].includes(r.observation)) ||
      !entry.result ||
      !validResult(r, entry.result)
    )
      return invalid()
  }
  const c = n.revisionChange
  if (
    c !== undefined &&
    (!plain(c) ||
      !fieldIds.includes(c.fieldId) ||
      typeof c.old !== 'string' ||
      !c.old ||
      c.old.length > 120 ||
      typeof c.label !== 'string' ||
      c.label.length < 2 ||
      c.label.length > 12 ||
      !Number.isSafeInteger(c.revision) ||
      c.revision < 0 ||
      c.revision > revision)
  )
    return invalid()
  return guardShare(n, state)
}
export function learningRecord(projectId: string, revision: number, notes: Notes) {
  return { lessonId, lessonVersion, projectId, revision, notes }
}
export function persist(projectId: string, state: ProjectState, notes: Notes, scope: string | null = null) {
  localStorage.setItem(
    storageKey(scope, projectId),
    JSON.stringify({ ...learningRecord(projectId, state.revision, notes), state }),
  )
  localStorage.setItem(storageKey(scope, 'active'), projectId)
}
export function openLesson(scope: string | null = null) {
  const pointer = storageKey(scope, 'active')
  const projectId = localStorage.getItem(pointer) || crypto.randomUUID()
  if (!uuid.test(projectId)) throw new Error('学习存档索引无效。')
  const saved = localStorage.getItem(storageKey(scope, projectId))
  if (saved === null && localStorage.getItem(pointer)) throw new Error('当前作品的存档缺失。')
  if (saved === null)
    return { projectId, runtime: createAppRuntime(createLessonState(projectId)), notes: freshNotes() }
  const a = JSON.parse(saved)
  if (
    a.projectId !== projectId ||
    a.lessonId !== lessonId ||
    a.lessonVersion !== lessonVersion ||
    a.revision !== a.state?.revision ||
    validateProject(a.state) !== projectId
  )
    throw new Error('存档版本不匹配。')
  return { projectId, runtime: createAppRuntime(a.state), notes: checkedNotes(a.notes, projectId, a.state) }
}
export type Workbook = ReturnType<typeof openLesson>
export async function importedProject(text: string) {
  const p = await parseProjectJsonText(text)
  if (p.project.custom.instances.length || p.artifacts.length) throw new Error('请选择本课的三积木作品。')
  const projectId = validateProject(p.base)
  return { projectId, runtime: createAppRuntime(p.base, p.artifacts, p.project), notes: freshNotes() }
}
export function importedNotes(text: string, book: Workbook) {
  const a = JSON.parse(text)
  if (
    a.lessonId !== lessonId ||
    a.lessonVersion !== lessonVersion ||
    a.projectId !== book.projectId ||
    a.revision !== book.runtime.getSnapshot().revision
  )
    throw new Error('设计记录与当前作品的编号或版本不一致。请先打开同次导出的项目。')
  return checkedNotes(a.notes, book.projectId, book.runtime.getSnapshot())
}
export async function downloadProject(book: Workbook) {
  const snapshot = book.runtime.customProject.getSnapshot()
  const doc = await createProjectJson(snapshot, book.runtime.customProject.registry)
  download(book.projectId, snapshot.revision, 'project', serializeProjectJson(doc))
}
export function download(id: string, revision: number, kind: 'learning' | 'project', text: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  link.download = [lessonId, lessonVersion, id, 'r' + revision].join('_') + '.' + kind + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}
