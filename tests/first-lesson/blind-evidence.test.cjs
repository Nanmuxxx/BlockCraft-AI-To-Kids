const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { createAppRuntime } = require('../custom-block/fixtures.cjs')
const { fieldIds } = require('../../src/learning/first-lesson/contract.ts')
const { createLessonState, items } = require('../../src/learning/first-lesson/data.ts')
const { checkBlindCard, validBlindCheck, incompleteRecords } = require('../../src/learning/first-lesson/clues.ts')
const {
  freshNotes,
  learningRecord,
  importedNotes,
  guardShare,
} = require('../../src/learning/first-lesson/workbook.ts')

function fixture(omitted) {
  const projectId = randomUUID()
  const state = createLessonState(projectId)
  const selected = fieldIds.filter((key) => key !== omitted)
  for (const block of state.spec.blocks)
    block.fieldIds = block.type === 'filter' ? [...selected] : ['name', ...selected]
  state.records.lostItems.push(
    ...items.slice(4).map((item) => ({
      id: item.id,
      values: {
        name: item.name,
        ...Object.fromEntries(selected.map((k) => [k, item.values[k]])),
      },
    })),
  )
  return { projectId, runtime: createAppRuntime(state), notes: { ...freshNotes(), selected, configured: true } }
}

for (const [omitted, expected, missing] of [
  ['color', ['A'], { color: '黄' }],
  ['pattern', [], {}],
  ['opening', ['C', 'D'], { opening: '旋开' }],
  ['place', [], {}],
]) {
  test('三个登记字段未选 ' + omitted + ' 时，按当前作品复算挑战卡与未知卡', () => {
    const book = fixture(omitted),
      state = book.runtime.getSnapshot()
    const challenge = checkBlindCard(state, 'challenge', '我预计还有两个候选')
    assert.deepEqual(challenge.candidateIds, expected)
    assert.deepEqual(challenge.missing, missing)
    assert.equal(validBlindCheck(challenge, 'challenge', state), true)
    const unknown = checkBlindCard(state, 'unknown', '两件')
    assert.deepEqual(unknown.candidateIds, ['A', 'B'])
    assert.deepEqual(
      unknown.missing,
      omitted === 'color' ? { color: '蓝' } : omitted === 'pattern' ? { pattern: '猫' } : {},
    )
  })
}

test('补字段后保留空值与旧记录，区分精确结果和仍需查证的物品', () => {
  const book = fixture('opening')
  const before = book.runtime.getSnapshot()
  const filter = before.spec.blocks.find((b) => b.id === 'itemFilter')
  assert.equal(
    book.runtime.executeCommand({
      requestId: 'add-back-opening',
      baseRevision: 0,
      commands: [
        {
          type: 'configureView',
          blockId: filter.id,
          block: { ...filter, fieldIds: ['color', 'pattern', 'opening'] },
        },
      ],
    }).ok,
    true,
  )
  const after = book.runtime.getSnapshot()
  assert.deepEqual(after.records, before.records)
  assert.equal(after.records.lostItems[4].values.opening, undefined)
  assert.deepEqual(incompleteRecords(after, { color: '绿', opening: '按扣' }), [
    { id: 'E', fields: ['opening'] },
    { id: 'F', fields: ['opening'] },
  ])
  assert.deepEqual(incompleteRecords(after, { color: '黄', opening: '按扣' }), [])
})

test('旧档保留出口题并回到盲卡。填字、构造不符的回执或改变条件都不能开放分享', () => {
  const book = fixture('opening'),
    state = book.runtime.getSnapshot()
  const legacy = {
    ...book.notes,
    stage: 'export',
    reached: 8,
    exitOne: '保留两把伞',
    blindPrediction: '2',
    blindReason: '去现场核对',
  }
  delete legacy.blindChecks
  delete legacy.activeBlindCard
  const restore = (notes) => importedNotes(JSON.stringify(learningRecord(book.projectId, 0, notes)), book)
  const old = restore(legacy)
  assert.equal(old.stage, 'blind')
  assert.equal(old.reached, 7)
  assert.equal(old.exitOne, '保留两把伞')
  const check = checkBlindCard(state, 'challenge', '2')
  const verified = {
    ...old,
    stage: 'export',
    reached: 8,
    filters: check.applied,
    activeBlindCard: 'challenge',
    blindChecks: { challenge: check },
  }
  assert.equal(restore(verified).stage, 'export')
  assert.throws(
    () => restore({ ...verified, blindChecks: { challenge: { ...check, candidateIds: [] } } }),
    /设计记录无效/,
  )
  assert.throws(
    () => restore({ ...verified, blindChecks: { challenge: { ...check, missing: {} } } }),
    /设计记录无效/,
  )
  assert.equal(guardShare({ ...verified, blindPrediction: '1' }, state).stage, 'blind')
  assert.equal(guardShare({ ...verified, filters: {} }, state).activeBlindCard, null)
  assert.equal(guardShare(verified, { ...state, revision: 1 }).stage, 'blind')
})

test('同卡保留最近两次实质不同的核对。重复核对及后续单纯版本变化仍保留比较', () => {
  const { recordBlindCheck } = require('../../src/learning/first-lesson/workbook.ts')
  const book = fixture('opening'),
    oldState = book.runtime.getSnapshot()
  const initial = checkBlindCard(oldState, 'challenge', '2')
  const notes = { ...book.notes, ...recordBlindCheck(book.notes, initial) }
  const filter = oldState.spec.blocks.find((b) => b.id === 'itemFilter')
  const selected = ['color', 'pattern', 'opening']
  assert.equal(
    book.runtime.executeCommand({
      requestId: 'repair',
      baseRevision: 0,
      commands: [{ type: 'configureView', blockId: filter.id, block: { ...filter, fieldIds: selected } }],
    }).ok,
    true,
  )
  const state = book.runtime.getSnapshot(),
    latest = checkBlindCard(state, 'challenge', '2')
  const repaired = {
    ...notes,
    ...recordBlindCheck(notes, latest),
    filters: latest.applied,
    selected,
    blindPrediction: '2',
    blindReason: '先问颜色',
    stage: 'export',
    reached: 8,
  }
  assert.deepEqual(repaired.previousBlindChecks.challenge.candidateIds, ['C', 'D'])
  assert.deepEqual(repaired.blindChecks.challenge.candidateIds, [])
  const repeated = { ...repaired, ...recordBlindCheck(repaired, { ...latest, revision: 2 }) }
  assert.deepEqual(repeated.previousBlindChecks.challenge.candidateIds, ['C', 'D'])
  const txt = (n) => JSON.stringify(learningRecord(book.projectId, state.revision, n))
  assert.deepEqual(importedNotes(txt(repaired), book).previousBlindChecks, repaired.previousBlindChecks)
  assert.throws(
    () =>
      importedNotes(txt({ ...repaired, previousBlindChecks: { challenge: { ...initial, missing: {} } } }), book),
    /设计记录无效/,
  )
  assert.throws(
    () => importedNotes(txt({ ...repaired, previousBlindChecks: { challenge: latest } }), book),
    /设计记录无效/,
  )
})

test('重新审阅时预览新选择的未连接字段，保留原积木、业务数据、视图与版本', () => {
  const { previewRecords, activeFields } = require('../../src/learning/first-lesson/clues.ts')
  const { runtime } = fixture('place')
  const state = runtime.getSnapshot(),
    oldState = structuredClone(state),
    view = runtime.getInteractionSnapshot()
  const selected = ['color', 'pattern', 'place']
  assert.deepEqual(previewRecords(state, selected, { color: '蓝', place: '图书角' }), [])
  assert.deepEqual(
    previewRecords(state, selected, { color: '蓝', place: '操场', opening: '按扣' }).map((r) => r.id),
    ['A', 'B'],
  )
  assert.deepEqual(activeFields(state), ['color', 'pattern', 'opening'])
  assert.deepEqual(state, oldState)
  assert.deepEqual(runtime.getInteractionSnapshot(), view)
})
