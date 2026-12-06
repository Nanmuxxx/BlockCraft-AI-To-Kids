import { initializeGeneratedProject } from '../../components/ai-create/generateApp'
import { assertProjectState } from '../../model/appSpecValidation'
import type { AppCommand, BlockSpec, ProjectState } from '../../model/appSpec'
import { createLessonState } from './data'

export const toolbox = {
  form: ['登记表', '让同学登记一件失物'],
  list: ['物品清单', '看见招领台有哪些物品'],
  filter: ['线索筛选', '把候选缩小到值得核对的几件'],
  metric: ['计数器', '数一数还有几件候选'],
} as const
export type Brick = keyof typeof toolbox
export const studioEntity = 'lostItems'
export function newStudio(id: string): ProjectState {
  const seed = createLessonState(id)
  const state = initializeGeneratedProject({
    version: 1,
    id: 'studio-' + id,
    name: '我的失物招领台',
    entities: seed.spec.entities,
    blocks: [],
    relations: [],
  })
  state.records.lostItems = seed.records.lostItems.slice(0, 2)
  return state
}
export function verifyStudio(value: unknown): asserts value is ProjectState {
  assertProjectState(value)
  if (
    !value.spec.id.startsWith('studio-') ||
    value.spec.entities.length !== 1 ||
    value.spec.entities[0].id !== studioEntity ||
    !value.spec.entities[0].fields.some((f) => f.id === 'name') ||
    value.spec.blocks.some((b) => !Object.prototype.hasOwnProperty.call(toolbox, b.type))
  )
    throw Error('请选择这节课导出的自由搭建作品。')
}
export function moved(ids: string[], id: string, before?: string) {
  if (before === id) return ids
  const next = ids.filter((x) => x !== id)
  const at = before ? next.indexOf(before) : -1
  next.splice(at < 0 ? next.length : at, 0, id)
  return next
}
export function newBrick(kind: Brick, state: ProjectState, before?: string) {
  const commands: AppCommand[] = []
  const ids = state.spec.blocks.map((b) => b.id)
  const fields = state.spec.entities[0].fields
  const display = fields
    .filter((f) => f.required || ['name', 'color', 'pattern'].includes(f.id) || (kind==='list' && f.id.startsWith('field-')))
    .map((f) => f.id)
  const add = (block: BlockSpec) => {
    const original = block.name
    let suffix = 2
    while (state.spec.blocks.some((b) => b.name === block.name)) block.name = original + ' ' + suffix++
    if (block.type === 'pomodoro' || block.type === 'gallery') return
    commands.push({
      type: 'addBlock',
      block,
      binding: { type: 'dataBinding', id: 'bind-' + block.id, entityId: studioEntity, blockId: block.id },
    })
    ids.push(block.id)
  }
  const id = kind + '-' + crypto.randomUUID()
  if (kind === 'filter') {
    const outputs = state.spec.blocks.filter((b) => b.type === 'list' || b.type === 'metric')
    let targetIds = outputs.map((b) => b.id)
    let anchor = outputs.find((b) => b.id === before)?.id ?? outputs[0]?.id
    if (!anchor) {
      anchor = 'list-' + crypto.randomUUID()
      add({ type: 'list', id: anchor, name: toolbox.list[0], fieldIds: display })
      targetIds = [anchor]
    }
    add({
      type: kind,
      id,
      name: toolbox[kind][0],
      fieldIds: fields.filter((f) => f.type === 'select').map((f) => f.id),
      targetBlockIds: targetIds,
    })
    commands.push({ type: 'reorderBlocks', blockIds: moved(ids, id, before ?? anchor) })
  } else {
    add(
      kind === 'metric'
        ? { type: kind, id, name: toolbox[kind][0], aggregation: 'count' }
        : { type: kind, id, name: toolbox[kind][0], fieldIds: display },
    )
    if (kind === 'metric' || kind === 'list') {
      for (const existing of state.spec.blocks) {
        if (existing.type === 'filter' && !existing.targetBlockIds.includes(id)) {
          commands.push({
            type: 'configureView',
            blockId: existing.id,
            block: { ...existing, targetBlockIds: [...existing.targetBlockIds, id] },
          })
        }
      }
    }
    if (before) commands.push({ type: 'reorderBlocks', blockIds: moved(ids, id, before) })
  }
  return { commands, id }
}
