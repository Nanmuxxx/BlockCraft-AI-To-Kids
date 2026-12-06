import { initializeGeneratedProject } from '../../components/ai-create/generateApp'
import type { AppSpec, FieldSpec, ProjectState } from '../../model/appSpec'
import { fieldIds, type FieldId, type ItemId } from './contract'

export const fieldLabels: Record<FieldId, string> = {
  color: '颜色', pattern: '图案', opening: '款式', place: '发现地点',
}

interface LessonItem {
  id: ItemId
  name: string
  values: Record<FieldId, string>
}

export const items: readonly LessonItem[] = [
  { id: 'A', name: '水杯', values: { color: '蓝', pattern: '猫', opening: '旋开', place: '操场' } },
  { id: 'B', name: '水杯', values: { color: '蓝', pattern: '猫', opening: '按扣', place: '操场' } },
  { id: 'C', name: '笔袋', values: { color: '黄', pattern: '叶', opening: '拉链', place: '图书角' } },
  { id: 'D', name: '笔袋', values: { color: '黄', pattern: '叶', opening: '搭扣', place: '图书角' } },
  { id: 'E', name: '外套', values: { color: '绿', pattern: '纯色', opening: '拉链', place: '教室' } },
  { id: 'F', name: '外套', values: { color: '绿', pattern: '纯色', opening: '按扣', place: '教室' } },
]

export function createLessonState(projectId: string): ProjectState {
  const fields: FieldSpec[] = fieldIds.map(id => ({
    id, name: fieldLabels[id], type: 'select', required: false,
    options: [...new Set(items.map(item => item.values[id]))],
  }))
  const display = ['name', ...fieldIds]
  const spec: AppSpec = {
    version: 1,
    id: 'lesson-' + projectId,
    name: '失物招领台',
    entities: [{
      id: 'lostItems', name: '失物', fields: [
        { id: 'name', name: '物品名称', type: 'text', required: true }, ...fields,
      ],
    }],
    blocks: [
      { id: 'itemForm', type: 'form', name: '登记失物', fieldIds: [...display] },
      { id: 'itemFilter', type: 'filter', name: '按线索筛选', fieldIds: [...fieldIds], targetBlockIds: ['itemList'] },
      { id: 'itemList', type: 'list', name: '待核对的物品', fieldIds: [...display] },
    ],
    relations: ['itemForm', 'itemFilter', 'itemList'].map(blockId => ({
      id: 'bind-' + blockId, type: 'dataBinding', blockId, entityId: 'lostItems',
    })),
  }
  const state = initializeGeneratedProject(spec)
  state.records.lostItems = items.slice(0, 4).map(({ id, name, values }) => ({ id, values: { name, ...values } }))
  return state
}
