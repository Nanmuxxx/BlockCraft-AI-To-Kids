import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {withClassroom} from './local-classroom.mjs'
const {chromium} = createRequire(import.meta.url)('playwright')
test('two public visitors can use Mochi without codes and get separate receipts', async t => {
  const {origin,audit} = await withClassroom(t,['--public'])
  const browser = await chromium.launch()
  t.after(()=>browser.close())
  const page = await browser.newPage()
  await page.goto(origin+'/?edition=learn&lesson=lost-found-v1&practice=pouch')
  let failedId
  await page.route('**/api/mochi/coach', async route => {
    failedId = route.request().postDataJSON().requestId
    await route.abort()
  }, { times: 1 })
  await page.getByRole('button',{name:'请 Mochi 看看我的作品'}).click()
  await page.locator('[data-source="offline-hint"]').waitFor()
  await page.getByRole('button',{name:'再问 Mochi 一次'}).click()
  await page.locator('[data-source="simulated-mochi"]').waitFor()
  const getSession=p=>p.evaluate(async()=>await (await fetch('/api/class/session')).json())
  const visitor=await getSession(page)
  assert.ok(visitor.guest)
  const id=page.locator('[data-request-id]')
  const receipt=await id.getAttribute('data-request-id')
  assert.ok(failedId)
  assert.notEqual(receipt,failedId)
  await page.reload()
  assert.equal((await getSession(page)).scope,visitor.scope)
  const other=await browser.newPage()
  await other.goto(origin+'/?edition=learn&lesson=lost-found-v1&mode=studio')
  await other.getByText('公开课堂',{exact:true}).waitFor()
  assert.equal(await other.getByLabel('小组入场码').count(),0)
  assert.notEqual((await getSession(other)).scope,visitor.scope)
  assert.equal(await other.evaluate(async id=>(await fetch('/api/mochi/requests/'+id)).status,receipt),404)
  assert.equal((await audit()).length,1)
})
