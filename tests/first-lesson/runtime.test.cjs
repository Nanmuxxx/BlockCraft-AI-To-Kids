const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { createAppRuntime, assertProjectState } = require('../custom-block/fixtures.cjs')
const { createLessonState, items } = require('../../src/learning/first-lesson/data.ts')
const { archiveKey } = require('../../src/learning/first-lesson/contract.ts')
const { visibleRecords } = require('../../src/model/appInteractions.ts')
const { createCommandSession, processCommand } = require('../../src/model/appCommands.ts')
const { createProjectJson, serializeProjectJson, parseProjectJsonText } = require('../../src/integrations/project-json/format.ts')
const { createPocketMoneyProject, emptyProgress, parseProgress } = require('../../src/learning/course.ts')
const { createLatestSaver, restoreLearningProject, PROGRESS_KEY, PROJECT_KEY } = require('../../src/learning/storage.ts')
const { metricValue } = require('../../src/model/appRuntime.ts')

function filter(runtime, values) {
  assert.equal(runtime.interact({ type: 'filter', blockId: 'itemFilter', query: '', values }).ok, true)
  return visibleRecords(runtime.getSnapshot(), runtime.getInteractionSnapshot(), 'itemList').map(row => row.id)
}

function addCoats(runtime) {
  for (const { id, name, values } of items.slice(4)) {
    assert.equal(runtime.updateRecords({ type: 'create', entityId: 'lostItems', record: { id, values: { name, ...values } } }).ok, true)
  }
}

test('开场四条、稳定 ID、同实体三积木、候选 2 → 1 → 2', () => {
  const state = createLessonState('6527d27d-79fd-4e84-8ce0-9acb7524f467')
  assertProjectState(state)
  assert.deepEqual(state.records.lostItems.map(row => row.id), ['A', 'B', 'C', 'D'])
  assert.deepEqual(state.spec.blocks.map(b => [b.id, b.type]), [['itemForm', 'form'], ['itemFilter', 'filter'], ['itemList', 'list']])
  assert.deepEqual(state.spec.relations.map(r => r.entityId), ['lostItems', 'lostItems', 'lostItems'])
  const runtime = createAppRuntime(state)
  assert.deepEqual(filter(runtime, { color: '蓝', pattern: '猫' }), ['A', 'B'])
  assert.deepEqual(filter(runtime, { color: '蓝', pattern: '猫', place: '操场' }), ['A', 'B'])
  assert.deepEqual(filter(runtime, { color: '蓝', pattern: '猫', opening: '按扣' }), ['B'])
  assert.deepEqual(filter(runtime, { color: '蓝', pattern: '猫' }), ['A', 'B'])
  assert.equal(runtime.getSnapshot().revision, 0)
})

test('录入两件、未知线索、零匹配与清除单项、外套挑战', () => {
  const runtime = createAppRuntime(createLessonState(randomUUID()))
  addCoats(runtime)
  assert.deepEqual(filter(runtime, {}), ['A', 'B', 'C', 'D', 'E', 'F'])
  assert.equal(runtime.getSnapshot().revision, 2)
  assert.deepEqual(filter(runtime, { color: '黄', pattern: '叶', opening: '拉链' }), ['C'])
  assert.deepEqual(filter(runtime, { color: '黄', opening: '旋开' }), [])
  assert.deepEqual(filter(runtime, { color: '黄' }), ['C', 'D'])
  assert.deepEqual(filter(runtime, { color: '绿', opening: '按扣' }), ['F'])
  assert.deepEqual(filter(runtime, { color: '蓝', pattern: '猫' }), ['A', 'B'])
})

test('同题改名预览、保留六条、旧版本拒绝、复测、撤销、跨实例导入作品', async () => {
  const runtime = createAppRuntime(createLessonState(randomUUID()))
  addCoats(runtime)
  const current = runtime.getSnapshot()
  const fields = current.spec.entities[0].fields
  const opening = fields.find(f => f.id === 'opening')
  const request = { requestId: 'rename-opening', baseRevision: current.revision, commands: [
    { type: 'updateField', entityId: 'lostItems', fieldId: 'opening', field: { ...opening, name: '怎么打开？' } },
  ] }
  const clues = { color: '黄', pattern: '叶', opening: '拉链' }
  assert.deepEqual(filter(runtime, clues), ['C'])
  const preview = processCommand(createCommandSession(current), request)
  assert.equal(preview.ok, true)
  assert.equal(runtime.getSnapshot().spec.entities[0].fields.find(f => f.id === 'opening').name, '款式')
  assert.equal(runtime.executeCommand(request).ok, true)
  const renamed = runtime.getSnapshot()
  assert.deepEqual(renamed.spec.entities[0].fields, fields.map(f => f.id === 'opening' ? { ...f, name: '怎么打开？' } : f))
  assert.deepEqual(renamed.records, current.records)
  assert.equal(runtime.executeCommand({ ...request, requestId: 'late-suggestion' }).error.code, 'REVISION_CONFLICT')
  assert.deepEqual(filter(runtime, clues), ['C'])
  const exported = await createProjectJson(runtime.customProject.getSnapshot(), runtime.customProject.registry)
  const restored = await parseProjectJsonText(serializeProjectJson(exported))
  const imported = createAppRuntime(restored.base, restored.artifacts, restored.project)
  assert.deepEqual(imported.getSnapshot(), renamed)
  assert.deepEqual(filter(imported, clues), ['C'])
  assert.equal(runtime.executeCommand({ requestId: 'undo-rename', baseRevision: renamed.revision, commands: [{ type: 'undo' }] }).ok, true)
  assert.deepEqual(runtime.getSnapshot().spec, current.spec)
  assert.deepEqual(runtime.getSnapshot().records, current.records)
  assert.ok(runtime.getSnapshot().revision > renamed.revision)
  assert.deepEqual(filter(runtime, clues), ['C'])
})

test('旧课原有存档恢复，仍可录入 5+8 与计算 13，不碰首课同源键', async () => {
  const firstKey = archiveKey(randomUUID())
  assert.notEqual(firstKey, archiveKey(randomUUID()))
  const memory = new Map([[firstKey, '保留首课记录']])
  const storage = { setItem: (k, v) => memory.set(k, v), getItem: k => memory.get(k) ?? null }
  const old = createAppRuntime(createPocketMoneyProject())
  for (const [id, amount] of [['t1', 5], ['t2', 8]]) {
    assert.equal(old.updateRecords({ type: 'create', entityId: 'expenses', record: { id, values: { amount, note: '虚构支出', category: '文具' } } }).ok, true)
  }
  const states = []
  await createLatestSaver(s => states.push(s), storage).save(old)
  assert.deepEqual(states, ['pending', 'saved'])
  storage.setItem(PROGRESS_KEY, JSON.stringify({ ...emptyProgress(), step: 3 }))
  assert.equal(parseProgress(storage.getItem(PROGRESS_KEY)).step, 3)
  assert.ok(storage.getItem(PROJECT_KEY))
  const restored = await restoreLearningProject(storage)
  assert.deepEqual(restored.base, old.getSnapshot())
  assert.equal(metricValue(restored.base, restored.base.spec.blocks.find(b => b.id === 'total')), 13)
  assert.equal(storage.getItem(firstKey), '保留首课记录')
})
