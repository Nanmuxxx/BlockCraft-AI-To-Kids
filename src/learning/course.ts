import type { AppSpec } from '../model/appSpec'
import { initializeGeneratedProject } from '../components/ai-create/generateApp'

export const LESSON_ID = 'pocket-money-v1'
export const STEPS = [
  { title: '想', label: '先说清楚问题', task: '谁会使用这个 App？你想帮助他解决什么问题？', hint: '例如：帮助自己看清零花钱花在哪里。先使用虚构数据，不填写姓名、电话或真实财务信息。' },
  { title: '搭', label: '认识功能积木', task: '在 B 模式选择表单、列表和统计积木。它们各自负责什么？', hint: '表单收集数据，列表展示记录，统计把金额相加；三者需要连接同一份支出数据。点击积木可查看或调整字段。' },
  { title: '说', label: '表达一次修改', task: '先写下你的修改要求，再到 Mochi 对话中提出；没有解锁 AI 时，可以在右侧面板手动调整。', hint: '例如：把备注字段改名为“买了什么”，我需要在录入和列表中都看到它。确认修改预览后，再检查实际效果。这里的提示是课程预设内容。' },
  { title: '测', label: '验证你的作品', task: '到 C 模式录入两笔虚构支出 5 元和 8 元，合计是否为 13 元？遗漏必填金额时会怎样？', hint: '分别记录：操作、预期结果、实际结果。再修改一笔金额，观察列表和总额是否同步；有差异就回到 B 模式继续检查。' },
  { title: '讲', label: '解释设计和改进', task: '用自己的话解释数据怎样从表单流向列表和统计。你改了什么？怎样证明修改有效？', hint: '最后下载项目 JSON 或 ZIP 保存作品。步骤完成只是自己的学习记录，不能代替教师评价或能力认证。' },
] as const

export function createPocketMoneyProject() {
  const spec: AppSpec = { version: 1, id: 'pocket-money', name: '我的零花钱记录',
    entities: [{ id: 'expenses', name: '支出', fields: [
      { id: 'note', name: '备注', type: 'text', required: true },
      { id: 'amount', name: '金额', type: 'number', required: true },
      { id: 'category', name: '分类', type: 'select', required: true, options: ['食品', '文具', '娱乐'] },
    ] }], blocks: [
      { id: 'entry', type: 'form', name: '记一笔支出', fieldIds: ['note', 'amount', 'category'] },
      { id: 'history', type: 'list', name: '支出清单', fieldIds: ['note', 'amount', 'category'] },
      { id: 'total', type: 'metric', name: '累计支出', aggregation: 'sum', fieldId: 'amount' },
    ], relations: ['entry', 'history', 'total'].map(blockId => ({ id: `bind-${blockId}`, type: 'dataBinding', blockId, entityId: 'expenses' })) }
  return initializeGeneratedProject(spec)
}

export type LearningProgress = { version: 1; lesson: typeof LESSON_ID; step: number; notes: string[]; completed: boolean[] }
export const emptyProgress = (): LearningProgress => ({ version: 1, lesson: LESSON_ID, step: 0, notes: STEPS.map(() => ''), completed: STEPS.map(() => false) })
export function parseProgress(text: string): LearningProgress {
  const v = JSON.parse(text)
  if (v?.version !== 1 || v.lesson !== LESSON_ID || !Number.isInteger(v.step) || v.step < 0 || v.step >= STEPS.length ||
    !Array.isArray(v.notes) || v.notes.length !== STEPS.length || !v.notes.every((n: unknown) => typeof n === 'string' && n.length <= 2000) ||
    !Array.isArray(v.completed) || v.completed.length !== STEPS.length || !v.completed.every((b: unknown) => typeof b === 'boolean')) throw new Error('学习记录版本不兼容或已损坏。')
  return { version: 1, lesson: LESSON_ID, step: v.step, notes: v.notes, completed: v.completed }
}
