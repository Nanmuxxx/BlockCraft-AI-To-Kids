import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { withClassroom } from './local-classroom.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
// This optional mode records the reported behavior on 58a2c1b; default runs the release assertions.
const baseline = process.env.LESSON_EXPECT_BASELINE === '1'
const folder = process.env.LESSON_EVIDENCE_DIR
const fields = { color: '颜色', pattern: '图案', opening: '款式', place: '发现地点' }
const fieldIds = Object.keys(fields)
const button = (page, name) => page.getByRole('button', { name })
const candidates = (page) => page.getByRole('region', { name: '筛选与候选清单' })
const ids = (region) =>
  region
    .locator('li b')
    .allTextContents()
    .then((labels) => labels.map((s) => s.split(' · ')[0]))

async function capture(page, name, focus) {
  if (!folder) return
  await focus?.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  await page.screenshot({ path: path.join(folder, name + '.png'), animations: 'disabled' })
}

async function saveEvidence(name, value) {
  if (folder) await writeFile(path.join(folder, name), JSON.stringify(value, null, 2) + '\n')
}

async function exportFile(page, type = 'learning') {
  const details = page.locator('details').filter({ has: page.getByText('作品与设计记录', { exact: true }) })
  const initiallyOpen = (await details.getAttribute('open')) !== null
  if (!initiallyOpen) await details.locator('summary').click()
  const downloading = page.waitForEvent('download')
  await details.getByRole('button', { name: type === 'learning' ? '导出设计记录' : '导出项目 JSON' }).click()
  const download = await downloading
  const body = JSON.parse(await readFile(await download.path(), 'utf8'))
  if (!initiallyOpen) await details.locator('summary').click()
  return body
}

async function enter(page, group) {
  const join = page.getByRole('region', { name: '课堂入场' })
  const input = join.getByLabel('小组入场码')
  if (!(await input.isVisible())) await join.getByRole('button', { name: /切换小组|输入组码/ }).click()
  await input.fill('DEMO-GROUP-' + String(group).padStart(2, '0'))
  const reply = page.waitForResponse(
    (r) => r.url().endsWith('/api/class/session') && r.request().method() === 'POST',
  )
  await join.getByRole('button', { name: '进入课堂' }).click()
  assert.equal((await reply).status(), 200)
  await join.getByText('已进入本组课堂。').waitFor()
}

async function open(browser, origin) {
  const context = await browser.newContext({
    viewport: { width: 1360, height: 920 },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
  })
  await context.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  )
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  await page.goto(origin + '/?edition=learn&lesson=lost-found-v1')
  await page.getByLabel('同学 1 的初判').waitFor()
  return { context, page }
}

async function groupSwitch(browser, origin) {
  const { context, page } = await open(browser, origin)
  try {
    await enter(page, 1)
    const reason = page.getByRole('textbox', { name: '我的理由', exact: true }).first()
    await reason.fill('甲组：保留两只。')
    const a = await exportFile(page)
    await enter(page, 2)
    const afterSwitch = await reason.inputValue()
    assert.equal(afterSwitch, baseline ? '甲组：保留两只。' : '')
    await page.reload()
    await page.getByText('已进入本组课堂。').waitFor()
    const firstView = await reason.inputValue()
    const b = await exportFile(page)
    await capture(page, '01-进入乙组并刷新', reason)
    await reason.fill('乙组：再问一条。')
    await enter(page, 1)
    await page.reload()
    await page.getByText('已进入本组课堂。').waitFor()
    const backA = await exportFile(page)
    assert.equal(backA.projectId, a.projectId)
    assert.equal(firstView, baseline ? '甲组：保留两只。' : '')
    assert.equal(backA.notes.reason, baseline ? '乙组：再问一条。' : '甲组：保留两只。')
    assert.equal(a.projectId === b.projectId, baseline)
    await capture(page, '02-切回甲组', reason)
    if (!baseline) {
      await page.route('**/api/class/session', (route) =>
        route.request().method() === 'GET'
          ? route.fulfill({ status: 503, json: { error: 'unavailable' } })
          : route.continue(),
      )
      await page.reload()
      await page.getByText(/会话待确认/).waitFor()
      assert.equal(await reason.inputValue(), '甲组：保留两只。')
      assert.equal(await page.getByText('已进入本组课堂。').isVisible(), false)
      await capture(page, '03-会话暂不可核实', page.getByRole('region', { name: '课堂入场' }))
      await page.unroute('**/api/class/session')
      await page.reload()
      await page.getByText('已进入本组课堂。').waitFor()
    }
    return {
      a: a.projectId,
      b: b.projectId,
      afterSwitchAndReload: firstView,
      restoredReason: backA.notes.reason,
    }
  } finally {
    await context.close()
  }
}

async function passReview(page, selected) {
  await page.getByLabel('同学 1 的初判').selectOption('两只都要核对')
  await page.getByLabel('同学 2 的初判').selectOption('A 号水杯')
  const reasons = page.getByRole('textbox', { name: /我的理由/ })
  await reasons.nth(0).fill('两只都是蓝色。')
  await reasons.nth(1).fill('两只都贴了猫。')
  await button(page, /提交两人判断/).click()
  await page.getByLabel(/你们想多问小满哪一句话/).fill('该比较哪一种特征？')
  await button(page, /选出要登记的线索/).click()
  for (const key of fieldIds)
    await page.getByRole('checkbox', { name: fields[key], exact: true }).setChecked(selected.includes(key))
  await button(page, baseline ? '请 Mochi 帮我检查' : '请 Mochi 看看我选的线索').click()
  await page.locator('[data-source="simulated-mochi"]').waitFor()
  await page.getByLabel(/你们怎样处理建议/).selectOption('改写')
  await page.getByLabel('我们的追问与取舍理由').fill('先核对我们实际登记的特征。')
  const region = candidates(page)
  assert.equal(await region.getByRole('combobox').count(), baseline ? 4 : 3)
  if (!baseline)
    for (const key of fieldIds)
      assert.equal(
        await region.getByRole('combobox', { name: new RegExp('^' + fields[key]) }).count(),
        selected.includes(key) ? 1 : 0,
      )
  await button(page, /开始搭建招领台/).click()
}

async function build(page, selected) {
  await button(page, '拼好三块积木（登记表 + 筛选 + 清单）').click()
  for (const [letter, opening] of [
    ['E', '拉链'],
    ['F', '按扣'],
  ]) {
    const form = page
      .locator('form')
      .filter({ has: page.getByRole('heading', { name: '登记 ' + letter + ' 号外套' }) })
    const values = { color: '绿', pattern: '纯色', opening, place: '教室' }
    for (const key of selected) await form.getByLabel(fields[key]).selectOption(values[key])
    await form.getByRole('button', { name: '登记这件失物' }).click()
  }
  const exported = await exportFile(page, 'project')
  const state = exported.project.base
  for (const block of state.spec.blocks)
    exactKeys(
      block.fieldIds.filter((k) => k !== 'name'),
      selected,
    )
  assert.equal(state.records.lostItems.length, 6)
  for (const row of state.records.lostItems.filter((r) => ['E', 'F'].includes(r.id)))
    exactKeys(
      Object.keys(row.values).filter((k) => k !== 'name'),
      selected,
    )
  await button(page, /保存并休息/).click()
  await button(page, /休息结束，交给同伴/).click()
}

function exactKeys(actual, expected) {
  assert.deepEqual([...actual].sort(), [...expected].sort())
}

function checkBlind(exported, cardId, selected, results) {
  const clues = cardId === 'unknown' ? { color: '蓝', pattern: '猫' } : { color: '黄', opening: '旋开' }
  const check = exported.notes.blindChecks[cardId]
  assert.equal(check.cardId, cardId)
  assert.ok(check.prediction.trim())
  assert.equal(check.revision, exported.revision)
  exactKeys(check.selectedFields, selected)
  const applied = Object.fromEntries(Object.entries(clues).filter(([key]) => selected.includes(key)))
  const missing = Object.fromEntries(Object.entries(clues).filter(([key]) => !selected.includes(key)))
  assert.deepEqual(check.applied, applied)
  assert.deepEqual(check.missing, missing)
  assert.deepEqual(check.incomplete, [])
  assert.deepEqual(check.candidateIds, results)
  return {
    cardId,
    selectedFields: check.selectedFields,
    applied: check.applied,
    missing: check.missing,
    candidateIds: check.candidateIds,
  }
}

async function importNotes(page, doc) {
  const details = page.locator('details').filter({ has: page.getByText('作品与设计记录', { exact: true }) })
  if ((await details.getAttribute('open')) === null) await details.locator('summary').click()
  await details.locator('input[type=file]').setInputFiles({
    name: '历史学习记录.learning.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  await details.getByRole('button', { name: '确认打开文件' }).click()
}

async function checkHistoricalShare(page, completed) {
  const nav = page.getByRole('navigation', { name: '课堂阶段' })
  await nav.getByRole('button', { name: '盲卡', exact: true }).click()
  await button(page, '核对未知卡').click()
  await candidates(page).getByLabel('颜色').selectOption('黄')
  assert.ok(await button(page, /准备分享作品/).isDisabled())
  await nav.getByRole('button', { name: '比较', exact: true }).click()
  assert.ok(await nav.getByRole('button', { name: '分享', exact: true }).isDisabled())
  const historical = structuredClone(completed)
  delete historical.notes.previousBlindChecks
  delete historical.notes.blindChecks
  delete historical.notes.activeBlindCard
  await importNotes(page, historical)
  await page.getByRole('heading', { name: '线索不足时怎么办？' }).waitFor()
  const top = page.getByRole('navigation', { name: '课堂阶段' })
  assert.ok(await top.getByRole('button', { name: '分享', exact: true }).isDisabled())
  assert.ok(await button(page, /准备分享作品/).isDisabled())
  await top.getByRole('button', { name: '比较', exact: true }).click()
  assert.ok(await top.getByRole('button', { name: '分享', exact: true }).isDisabled())
  assert.ok(!(await page.getByLabel('同学 1 的出口题').isVisible()))
  await capture(page, '06-旧档从前阶段不能跳过核对', top)
}

async function visitCards(page, selected) {
  const note = await exportFile(page)
  const region = candidates(page)
  if (selected.includes('opening')) await region.getByLabel('款式').selectOption('拉链')
  const peerCandidates = await ids(region)
  assert.deepEqual(peerCandidates, selected.includes('opening') ? ['C'] : ['C', 'D'])
  if (!baseline && !selected.includes('opening')) {
    await page
      .getByText(/未登记的线索/)
      .first()
      .waitFor()
    await capture(page, '04-同伴卡缺打开方式', region)
  }
  await button(page, '记录本次候选').click()
  await page.getByLabel(/同伴原话或花时间的位置/).fill('同伴：想知道怎么打开。')
  await button(page, /讨论一次改进/).click()
  await page.getByLabel(/我们为什么采纳/).fill('先保留原名，比较同一张卡。')
  await button(page, '从头复测同一张笔袋卡').click()
  if (selected.includes('opening')) await region.getByLabel('款式').selectOption('拉链')
  await button(page, '记录复测结果').click()
  await button(page, /抽取盲卡/).click()
  const blindBefore = await exportFile(page)
  assert.equal(blindBefore.projectId, note.projectId, 'same project after the peer changes seats')
  assert.equal(blindBefore.notes.peerQuote, '同伴：想知道怎么打开。')
  await page.getByLabel('我的预测').fill('先试未知卡和挑战卡。')
  await page.getByLabel(/结果怎样/).fill('保留候选并继续核对。')
  const share = button(page, /准备分享作品/)
  const couldShareBefore = await share.isEnabled()
  const draft = await exportFile(page)
  assert.equal(draft.notes.stage, 'blind')
  assert.equal(couldShareBefore, baseline)
  if (!baseline) {
    assert.ok(!draft.notes.activeBlindCard)
    const topShare = page
      .getByRole('navigation', { name: '课堂阶段' })
      .getByRole('button', { name: '分享', exact: true })
    assert.ok(await topShare.isDisabled())
    await capture(page, '05-草稿可导出但未核对不能分享', share)
  }
  await button(page, '核对未知卡').click()
  const unknown = await ids(region)
  assert.deepEqual(unknown, ['A', 'B'])
  let unknownEvidence
  if (!baseline) unknownEvidence = checkBlind(await exportFile(page), 'unknown', selected, unknown)
  await button(page, '核对挑战卡').click()
  const challenge = await ids(region)
  const expected = !selected.includes('opening') ? ['C', 'D'] : !selected.includes('color') ? ['A'] : []
  assert.deepEqual(challenge, expected)
  await capture(page, '挑战卡-未选' + fields[fieldIds.find((k) => !selected.includes(k))], region)
  let challengeEvidence, repairedChallenge
  if (!baseline) {
    const firstChallenge = await exportFile(page)
    challengeEvidence = checkBlind(firstChallenge, 'challenge', selected, challenge)
    if (Object.keys(challengeEvidence.missing).length)
      await page
        .getByText(/未登记的线索/)
        .first()
        .waitFor()
    if (!selected.includes('opening')) {
      const info = page.getByRole('complementary', { name: '挑战卡线索核对' })
      await info.locator('summary').click()
      await info.getByRole('checkbox', { name: '发现地点' }).uncheck()
      await info.getByRole('checkbox', { name: '款式' }).check()
      await button(page, '保存字段并复测本卡').click()
      assert.deepEqual(await ids(region), [], 'the existing challenge immediately changes C/D to 0')
      const actual = await exportFile(page)
      assert.equal(actual.notes.activeBlindCard, 'challenge')
      assert.deepEqual(actual.notes.previousBlindChecks.challenge, firstChallenge.notes.blindChecks.challenge)
      await page.getByText(/上次 r\d+：C、D.*本次 r\d+：0 件/).waitFor()
      await saveEvidence('挑战卡-调整前.learning.json', firstChallenge)
      await saveEvidence('挑战卡-同题复测.learning.json', actual)
      repairedChallenge = checkBlind(actual, 'challenge', ['color', 'pattern', 'opening'], [])
      await capture(page, '08-原挑战卡从CD到零', region)
    }
  }
  return {
    peerCandidates,
    unknown,
    challenge,
    couldShareBefore,
    projectId: draft.projectId,
    unknownEvidence,
    challengeEvidence,
    repairedChallenge,
  }
}

async function repairPeer(browser, origin) {
  const { context, page } = await open(browser, origin)
  try {
    await enter(page, 8)
    const initial = ['color', 'pattern', 'place']
    await passReview(page, initial)
    await build(page, initial)
    const region = candidates(page)
    assert.deepEqual(await ids(region), ['C', 'D'])
    await button(page, '记录本次候选').click()
    await page.getByLabel(/同伴原话或花时间的位置/).fill('两只叶片笔袋都留下了，少了打开方式。')
    await button(page, /讨论一次改进/).click()
    await button(page, '从头复测同一张笔袋卡').click()
    const info = page.getByRole('complementary', { name: '笔袋卡线索核对' })
    await info.getByText(/未登记的线索.*款式.*拉链/).waitFor()
    await info.locator('summary').click()
    await info.getByRole('checkbox', { name: '发现地点' }).uncheck()
    await info.getByRole('checkbox', { name: '款式' }).check()
    await button(page, '保存字段并复测本卡').click()
    assert.deepEqual(await ids(region), ['C'], 'the same card reapplies all of its clues after repair')
    const before = (await exportFile(page, 'project')).project.base.records.lostItems
    for (const row of before.slice(4))
      assert.ok(!Object.hasOwn(row.values, 'opening'), 'no inferred backfill')
    for (const [key, opening] of [
      ['E', '拉链'],
      ['F', '按扣'],
    ]) {
      const form = info.locator('form').filter({ has: button(page, '保存 ' + key + ' 号补录') })
      const control = form.getByRole('combobox')
      if (key === 'E') {
        await control.selectOption('旋开')
        await form.getByRole('button').click()
        await form.getByRole('alert').waitFor()
      }
      await control.selectOption(opening)
      await form.getByRole('button').click()
    }
    assert.deepEqual(await ids(region), ['C'])
    const after = (await exportFile(page, 'project')).project.base.records.lostItems
    const expected = structuredClone(before)
    expected.find((r) => r.id === 'E').values.opening = '拉链'
    expected.find((r) => r.id === 'F').values.opening = '按扣'
    assert.deepEqual(after, expected, 'all original ids/fields/values survive')
    await button(page, '记录复测结果').click()
    await page.getByText('改动前 C、D · 复测 C').waitFor()
    await capture(page, '07-补齐E和F后原题复测C', page.getByText('改动前 C、D · 复测 C'))
    const notes = (await exportFile(page)).notes
    assert.equal(notes.before, 'C、D')
    assert.equal(notes.after, 'C')
    await page
      .getByRole('navigation', { name: '课堂阶段' })
      .getByRole('button', { name: '审阅', exact: true })
      .click()
    const connectedProject = (await exportFile(page, 'project')).project.base
    await page.getByRole('checkbox', { name: '款式', exact: true }).uncheck()
    await page.getByRole('checkbox', { name: '发现地点', exact: true }).check()
    await capture(page, '09-返回审阅重新三选', region)
    assert.equal(
      await region.getByRole('combobox').count(),
      3,
      'reopened review previews the new three fields',
    )
    await region.getByLabel('发现地点').selectOption('图书角')
    assert.deepEqual(await ids(region), [])
    await region.getByLabel('发现地点').selectOption('操场')
    assert.deepEqual(await ids(region), ['A', 'B'])
    assert.deepEqual((await exportFile(page, 'project')).project.base, connectedProject)
    await capture(page, '10-审阅新增地点试选操场', region)
    return {
      before: notes.before,
      after: notes.after,
      entryE: after[4].values,
      entryF: after[5].values,
      selected: notes.selected,
    }
  } finally {
    await context.close()
  }
}

test('group isolation, peer handoff and four legitimate three-field designs', async (t) => {
  if (folder) await mkdir(folder, { recursive: true })
  const { origin, audit } = await withClassroom(t)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const report = {
    mode: baseline ? 'baseline-observations' : 'fixed-acceptance',
    browser: browser.version(),
    designs: [],
  }
  report.groups = await groupSwitch(browser, origin)
  for (const [i, omitted] of fieldIds.entries()) {
    const { context, page } = await open(browser, origin)
    try {
      const group = i + 3
      let sessions = 0
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().endsWith('/api/class/session')) sessions++
      })
      await enter(page, group)
      const selected = fieldIds.filter((k) => k !== omitted)
      await passReview(page, selected)
      await build(page, selected)
      const result = await visitCards(page, selected)
      assert.equal(sessions, 1, 'peer shares this device without entering another group')
      await button(page, /准备分享作品/).click()
      const completed = await exportFile(page)
      assert.equal(completed.notes.stage, 'export')
      if (!baseline) {
        await saveEvidence('未选' + fields[omitted] + '-分享学习记录.learning.json', completed)
        if (omitted === 'opening') await page.getByText(/上次 r\d+：C、D.*本次 r\d+：0 件/).waitFor()
        if (omitted === 'place') await checkHistoricalShare(page, completed)
      }
      report.designs.push({ omitted, selected, ...result, sessionEntries: sessions })
    } finally {
      await context.close()
    }
  }
  if (!baseline) report.repair = await repairPeer(browser, origin)
  const entries = await audit()
  assert.equal(entries.length, baseline ? 4 : 5)
  assert.ok(entries.every((r) => r.source === 'simulated-mochi' && r.chargeState === 'settled'))
  report.simulatedRequests = entries.length
  await saveEvidence('结果.json', report)
  console.log(JSON.stringify(report))
})
