const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { once } = require('node:events')
const { chromium, webkit } = require('playwright')

const build = path.resolve(process.env.LESSON_DIST || path.join(__dirname, '../../dist'))
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.webp': 'image/webp', '.svg': 'image/svg+xml' }

async function serveBuild() {
  await fs.access(path.join(build, 'index.html'))
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname === '/api/lesson/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ lessonId: 'lost-found-v1', lessonVersion: '1.0.0', mode: 'offline', available: false }))
    }
    if (url.pathname.startsWith('/api/')) {
      res.writeHead(503, { 'Content-Type': 'application/json' })
      return res.end(JSON.stringify({ error: 'unavailable' }))
    }
    const file = path.join(build, url.pathname === '/' ? 'index.html' : url.pathname)
    if (!file.startsWith(build + path.sep)) { res.writeHead(404); return res.end() }
    try {
      const data = await fs.readFile(file)
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' })
      res.end(data)
    } catch { res.writeHead(404); res.end() }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { server, url: 'http://127.0.0.1:' + server.address().port }
}

async function oldLesson(page) {
  await page.getByRole('button', { name: /加载离线模板/ }).click()
  await page.getByRole('button', { name: 'C 模式 · 运行应用' }).click()
  const form = page.getByRole('region', { name: '记一笔支出' })
  const notes = page.getByLabel('我的思考 / 测试记录')
  await notes.fill('5 加 8，两条支出共享同一份数据。')
  for (const amount of ['5', '8']) {
    await form.getByLabel(/备注/).fill('虚构记录' + amount)
    await form.getByLabel(/金额/).fill(amount)
    await form.getByLabel(/分类/).selectOption('文具')
    await form.getByRole('button', { name: '提交' }).click()
    await page.getByRole('cell', { name: '虚构记录' + amount }).waitFor()
  }
  const total = page.getByRole('region', { name: '累计支出' })
  await total.getByText('13', { exact: true }).waitFor()
  await page.getByText('作品已保存在本浏览器', { exact: true }).waitFor()
  await page.reload()
  await page.getByRole('button', { name: 'C 模式 · 运行应用' }).click()
  await total.getByText('13', { exact: true }).waitFor()
  assert.equal(await notes.inputValue(), '5 加 8，两条支出共享同一份数据。')
  return page.evaluate(() => [localStorage.getItem('blockcraft-learn:project:v1'), localStorage.getItem('blockcraft-learn:progress:v1')])
}

async function candidateIds(page, expected) {
  const region = page.getByRole('region', { name: '筛选与候选清单' })
  await region.getByText(expected.length + ' 件待核对', { exact: true }).waitFor()
  assert.deepEqual((await region.locator('li b').allTextContents()).map(label => label.split(' · ')[0]), expected)
}

async function classroom(page, ctx, base) {
  const button = text => page.getByRole('button', { name: text })
  await page.goto(base + '/?edition=learn')
  await page.getByRole('link', { name: /进入水杯课/ }).click()
  await page.getByLabel('同学 1 的初判').selectOption('两只都要核对')
  await page.getByLabel('同学 2 的初判').selectOption('A 号水杯')
  const reasons = page.getByRole('textbox', { name: /^我的理由/ })
  await reasons.nth(0).fill('两只都有猫。')
  await reasons.nth(1).fill('我先猜左边，再核对。')
  await button(/提交两人判断/).click()
  await page.getByText('课堂示例 · Mochi 的猜测').waitFor()
  await page.getByLabel(/你们想多问小满哪一句话/).fill('怎么打开？颜色相同。')
  await button(/选出要登记的线索/).click()
  const firstPost = page.waitForRequest(r => r.method()==='POST' && new URL(r.url()).pathname==='/api/mochi/coach')
  await button('请 Mochi 看看我选的线索').click()
  const review = (await firstPost).postDataJSON()
  await page.getByText(/本地提示/).waitFor()
  await page.getByLabel(/你们怎样处理建议/).selectOption('改写')
  await page.getByLabel('我们的追问与取舍理由').fill('两只都有猫，可以问怎么打开。')
  await candidateIds(page, ['A','B'])
  await page.getByRole('region',{name:'筛选与候选清单'}).getByRole('combobox', { name: /^款式/ }).selectOption('按扣')
  await candidateIds(page, ['B'])
  await button('清除「款式」条件').click()
  await candidateIds(page, ['A','B'])
  // Deliver an existing request’s late lookup only after a real project edit.
  // This controlled response is a browser simulation, never provider evidence.
  let completeLookup, lookupStarted
  const holding = new Promise(resolve => { completeLookup = resolve })
  const started = new Promise(resolve => { lookupStarted = resolve })
  const lookupPath = '/api/mochi/requests/' + review.requestId
  await page.route('**' + lookupPath, async route => {
    lookupStarted()
    await holding
    const { lessonId,lessonVersion,projectId,revision,requestId } = review
    await route.fulfill({ json: { lessonId,lessonVersion,projectId,revision,requestId,status:'ready',source:'simulated-mochi',
      suggestion:{ kind:'review',questionId:'opening',reason:'颜色与图案相同。' } } })
  })
  await button('查看这次回复').click()
  await started
  await button(/开始搭建招领台/).click()
  await button('拼好三块积木（登记表 + 筛选 + 清单）').click()
  const returned = page.waitForResponse(r => new URL(r.url()).pathname===lookupPath)
  completeLookup()
  await returned
  for (const [id, opening] of [['E','拉链'],['F','按扣']]) {
    const form = page.locator('form').filter({ has: page.getByRole('heading', { name: '登记 ' + id + ' 号外套' }) })
    await form.getByLabel('颜色').selectOption('绿')
    await form.getByLabel('图案').selectOption('纯色')
    await form.getByLabel('款式').selectOption(opening)
    await form.getByRole('button', { name: '登记这件失物' }).click()
  }
  await button(/保存并休息/).click()
  await page.reload()
  await page.getByRole('heading', { name: '保存作品，交换角色' }).waitFor()
  await page.getByText(/这份作品已有 6 件失物/).waitFor()
  const duplicate = await ctx.newPage()
  await duplicate.goto(page.url())
  await duplicate.getByText(/另一标签页编辑水杯课/).waitFor()
  assert.equal(await duplicate.getByLabel('同学 1 的初判').count(), 0)
  await duplicate.close()
  await button('审阅').click()
  await page.getByRole('status').filter({ hasText: '你刚刚调整了选项' }).waitFor()
  await page.locator('[data-request-id="' + review.requestId + '"][data-source="simulated-mochi"][data-result-state="stale"]').waitFor()
  await button('休息').click()
  await button(/休息结束，交给同伴/).click()
  await candidateIds(page, ['C','D'])
  await page.getByRole('region',{name:'筛选与候选清单'}).getByRole('combobox', { name: /^款式/ }).selectOption('拉链')
  await candidateIds(page, ['C'])
  await button('记录本次候选').click()
  await page.getByLabel(/同伴原话或花时间的位置/).fill('我不懂款式指什么。')
  await button(/讨论一次改进/).click()
  await button('请 Mochi 帮我想个更好懂的名字').click()
  await page.getByText(/本地提示/).waitFor()
  const label = page.getByLabel('新的字段名')
  async function rename() {
    await label.fill('怎么打开？')
    await button('预览改名').click()
    await page.getByText('款式 → 怎么打开？').waitFor()
    await button('确认改名').click()
    await page.getByText(/已把「款式」改为「怎么打开？」/).waitFor()
  }
  await rename()
  await button('撤销这次改名').click()
  await rename()
  await page.getByLabel(/我们为什么采纳/).fill('同伴需要知道打开方式。')
  await button('从头复测同一张笔袋卡').click()
  await page.getByRole('region',{name:'筛选与候选清单'}).getByLabel('怎么打开？').selectOption('拉链')
  await candidateIds(page, ['C'])
  await button('记录复测结果').click()
  await page.getByText('改动前 C · 复测 C').waitFor()
  await button(/抽取盲卡/).click()
  await page.getByLabel('我的预测').fill('未知有两件；挑战零件。')
  await button('核对未知卡').click()
  await candidateIds(page, ['A','B'])
  await button('核对挑战卡').click()
  await candidateIds(page, [])
  await page.getByLabel(/结果怎样/).fill('清除打开方式，再向失主补问。')
  await button(/准备分享作品/).click()
  await page.getByLabel('同学 1 的出口题').fill('保留两把伞，再去问失主。')
  await page.getByLabel('同学 2 的出口题').fill('两把都留着，请失主核对别的线索。')
}

async function download(page, label, folder) {
  const event = page.waitForEvent('download')
  await page.getByRole('button', { name: label }).click()
  const item = await event
  const file = path.join(folder, item.suggestedFilename())
  await item.saveAs(file)
  return { name: item.suggestedFilename(), body: JSON.parse(await fs.readFile(file,'utf8')), file }
}

async function importFile(page, file) {
  const details = page.locator('details').filter({ has: page.getByText('作品与设计记录', { exact: true }) })
  if (!(await details.getAttribute('open') === '')) await details.locator('summary').click()
  await details.getByLabel('打开本课项目或配套设计记录').setInputFiles(file)
  await details.getByRole('button', {name:'确认打开文件'}).click()
}

async function main() {
  const { server, url } = await serveBuild()
  const second = await serveBuild()
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'lesson-browser-check-'))
  const browser = await (process.env.LESSON_BROWSER === 'webkit' ? webkit : chromium).launch()
  let importBrowser
  try {
    const ctx = await browser.newContext({ viewport: { width: 1360, height: 920 }, acceptDownloads: true })
    let page = await ctx.newPage()
    page.setDefaultTimeout(9000)
    await page.goto(url + '/?edition=learn')
    await page.getByRole('link', { name: /打开零花钱课/ }).click()
    const legacy = await oldLesson(page)
    assert.ok(legacy.every(Boolean))
    console.log('PASS 旧课通过界面录入 5 和 8，刷新后合计 13 并保留学习笔记。')
    await classroom(page, ctx, url)
    const project = await download(page,'导出项目 JSON', folder)
    const notes = await download(page,'导出设计记录', folder)
    const a = notes.body
    const prefix = [a.lessonId, a.lessonVersion, a.projectId, 'r' + a.revision].join('_')
    assert.equal(notes.name, prefix + '.learning.json')
    assert.equal(project.name, prefix + '.project.json')
    assert.equal(project.body.project.base.records.lostItems.length, 6)
    assert.equal(a.notes.after,'C')
    assert.deepEqual([a.notes.coach.review.result.source,a.notes.coach.rename.result.source],['simulated-mochi','offline-hint'])
    assert.deepEqual(await page.evaluate(() => [localStorage.getItem('blockcraft-learn:project:v1'), localStorage.getItem('blockcraft-learn:progress:v1')]), legacy)
    console.log('PASS 双初判、课内提示、2→1→2、录入 E/F、休息刷新、拒绝双标签、旧版本提醒、改名/撤销/同题复测、未知与零匹配、出口题及两份导出。')
    // Transfer real download files to another engine when requested.
    if (process.env.LESSON_IMPORT_BROWSER) {
      const engines = { chromium, webkit }
      importBrowser = await engines[process.env.LESSON_IMPORT_BROWSER].launch()
      page = await importBrowser.newPage({acceptDownloads:true})
      page.setDefaultTimeout(9000)
    }
    // A fresh origin has no classroom progress until explicit import.
    await page.goto(second.url + '/?edition=learn&lesson=lost-found-v1')
    await page.getByLabel('同学 1 的初判').waitFor()
    await importFile(page,project.file)
    await page.waitForFunction(id => Object.values(localStorage).includes(id),a.projectId)
    await importFile(page,{name:'wrong-revision.learning.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...a,revision:a.revision+1}))})
    await page.getByText(/设计记录与当前作品的编号或版本不一致/).waitFor()
    const corrupted = structuredClone(a)
    corrupted.notes.coach.review = {result: {status:'ready'}}
    await importFile(page,{name:'corrupted.learning.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(corrupted))})
    await page.getByText(/设计记录无效/).waitFor()
    await importFile(page,notes.file)
    await page.getByLabel('同学 1 的出口题').waitFor()
    assert.equal(await page.getByLabel('同学 1 的出口题').inputValue(),a.notes.exitOne)
    await page.reload()
    await page.getByLabel('同学 2 的出口题').waitFor()
    assert.equal(await page.getByLabel('同学 2 的出口题').inputValue(),a.notes.exitTwo)
    const reopened = await download(page,'导出项目 JSON',folder)
    assert.deepEqual(reopened.body,project.body)
    await importFile(page, project.file)
    await page.getByLabel('同学 1 的初判').waitFor()
    await importFile(page, notes.file)
    await page.getByLabel('同学 2 的出口题').waitFor()
    assert.equal(await page.getByLabel('同学 2 的出口题').inputValue(),a.notes.exitTwo)
    console.log('PASS 新站点来源中导入同次作品和设计记录；错版本或损坏文件拒绝；刷新重导后六件与改名逐项一致。')
  } finally {
    await importBrowser?.close()
    await browser.close()
    server.close()
    server.closeAllConnections()
    second.server.close(); second.server.closeAllConnections()
    await fs.rm(folder, { recursive:true, force:true })
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
