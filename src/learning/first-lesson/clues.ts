import { visibleRecords, type InteractionState } from '../../model/appInteractions'
import type { ProjectState } from '../../model/appSpec'
import { fieldIds, type CaseId, type FieldId } from './contract'

export type Clues = Partial<Record<FieldId, string>>
export type BlindId = 'unknown' | 'challenge'
export const cards: Record<CaseId, { name: string; clues: Clues }> = {
  cup: { name: '水杯卡', clues: { color: '蓝', pattern: '猫', opening: '按扣' } },
  pouch: { name: '笔袋卡', clues: { color: '黄', pattern: '叶', opening: '拉链' } },
  unknown: { name: '未知卡', clues: { color: '蓝', pattern: '猫' } },
  challenge: { name: '挑战卡', clues: { color: '黄', opening: '旋开' } },
}

export function activeFields(state: ProjectState) {
  const filter = state.spec.blocks.find((b) => b.type === 'filter' && b.id === 'itemFilter')
  return fieldIds.filter((key) => filter?.type === 'filter' && filter.fieldIds.includes(key))
}
export function usableClues(clues: Clues, allowed: readonly FieldId[]): Clues {
  return Object.fromEntries(allowed.filter((key) => clues[key]).map((key) => [key, clues[key]]))
}
export function missingClues(card: CaseId, allowed: readonly FieldId[]): Clues {
  return usableClues(
    cards[card].clues,
    fieldIds.filter((key) => !allowed.includes(key)),
  )
}
function filterView(values: Clues): InteractionState {
  return { filters: { itemFilter: { query: '', values } }, chartSelections: {}, records: {} }
}
// The question review previews proposed fields without changing a connected block or its history.
export function previewRecords(state: ProjectState, selected: FieldId[], values: Clues) {
  const blocks = state.spec.blocks.map((block) =>
    block.id === 'itemFilter' && block.type === 'filter' ? { ...block, fieldIds: selected } : block,
  )
  const preview = { ...state, spec: { ...state.spec, blocks } }
  return visibleRecords(preview, filterView(usableClues(values, selected)), 'itemList')
}
export interface IncompleteItem {
  id: string
  fields: FieldId[]
}
export function incompleteRecords(state: ProjectState, applied: Clues): IncompleteItem[] {
  const keys = fieldIds.filter((key) => applied[key])
  return state.records.lostItems.flatMap((row) => {
    const missing = keys.filter((key) => row.values[key] === undefined || row.values[key] === '')
    const compatible = keys.every((key) => missing.includes(key) || row.values[key] === applied[key])
    return missing.length && compatible ? [{ id: row.id, fields: missing }] : []
  })
}
export interface BlindCheck {
  cardId: BlindId
  prediction: string
  revision: number
  selectedFields: FieldId[]
  applied: Clues
  missing: Clues
  candidateIds: string[]
  incomplete: IncompleteItem[]
}
export function checkBlindCard(
  state: ProjectState,
  cardId: BlindId,
  prediction: string,
  actualView?: InteractionState,
): BlindCheck {
  const selectedFields = activeFields(state)
  const applied = usableClues(cards[cardId].clues, selectedFields)
  return {
    cardId,
    prediction: prediction.trim(),
    revision: state.revision,
    selectedFields,
    applied,
    missing: missingClues(cardId, selectedFields),
    candidateIds: visibleRecords(state, actualView ?? filterView(applied), 'itemList').map((row) => row.id),
    incomplete: incompleteRecords(state, applied),
  }
}
export function sameClues(left: Clues, right: Clues): boolean {
  return Object.keys(left).length === Object.keys(right).length && fieldIds.every((k) => left[k] === right[k])
}
const plain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const fields = (v: unknown): v is FieldId[] =>
  Array.isArray(v) && v.length <= 4 && v.every((k) => fieldIds.includes(k)) && new Set(v).size === v.length
const id = (v: unknown) => typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,127}$/.test(v)
const equalList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i])
export function differentCheck(before: BlindCheck, after: BlindCheck): boolean {
  return (
    before.prediction !== after.prediction ||
    !equalList(before.selectedFields, after.selectedFields) ||
    !sameClues(before.applied, after.applied) ||
    !sameClues(before.missing, after.missing) ||
    !equalList(before.candidateIds, after.candidateIds) ||
    before.incomplete.length !== after.incomplete.length ||
    before.incomplete.some(
      (row, i) => row.id !== after.incomplete[i].id || !equalList(row.fields, after.incomplete[i].fields),
    )
  )
}
export function validBlindCheck(value: unknown, cardId: BlindId, state: ProjectState): value is BlindCheck {
  if (
    !plain(value) ||
    Object.keys(value).sort().join(',') !==
      'applied,candidateIds,cardId,incomplete,missing,prediction,revision,selectedFields' ||
    value.cardId !== cardId ||
    typeof value.prediction !== 'string' ||
    !value.prediction.trim() ||
    value.prediction.length > 120 ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 0 ||
    Number(value.revision) > state.revision ||
    !fields(value.selectedFields) ||
    !value.selectedFields.length || value.selectedFields.length > fieldIds.length ||
    !plain(value.applied) ||
    !plain(value.missing) ||
    !Array.isArray(value.candidateIds) ||
    !value.candidateIds.every(id) ||
    new Set(value.candidateIds).size !== value.candidateIds.length ||
    !Array.isArray(value.incomplete) ||
    !value.incomplete.every((row) => plain(row) && id(row.id) && fields(row.fields) && row.fields.length > 0)
  )
    return false
  const e = value as unknown as BlindCheck
  if (
    !sameClues(e.applied, usableClues(cards[cardId].clues, e.selectedFields)) ||
    !sameClues(e.missing, missingClues(cardId, e.selectedFields))
  )
    return false
  const possibleIds = new Set(e.candidateIds)
  for (const row of e.incomplete) {
    if (
      Object.keys(row).length !== 2 ||
      possibleIds.has(row.id) ||
      !row.fields.every((f) => Object.prototype.hasOwnProperty.call(e.applied, f))
    )
      return false
    possibleIds.add(row.id)
  }
  if (e.revision !== state.revision) return true
  const actual = checkBlindCard(state, cardId, e.prediction)
  return (
    equalList(e.selectedFields, actual.selectedFields) &&
    equalList(e.candidateIds, actual.candidateIds) &&
    actual.incomplete.length === e.incomplete.length &&
    actual.incomplete.every(
      (row, i) => row.id === e.incomplete[i].id && equalList(row.fields, e.incomplete[i].fields),
    )
  )
}
