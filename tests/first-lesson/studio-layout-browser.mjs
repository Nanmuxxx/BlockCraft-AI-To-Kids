import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { withClassroom } from './local-classroom.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
test('the classroom entry, workspace and navigation share a gutter at five widths', async (t) => {
  const { origin } = await withClassroom(t)
  const browser = await chromium.launch()
  t.after(() => browser.close())
  for (const [width, height] of [
    [320, 720],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1440, 900],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' })
    await page.goto(origin + '/?edition=learn&lesson=lost-found-v1&mode=studio')
    const start = page.getByRole('link', { name: '开始搭建' })
    await start.waitFor()
    const metrics = await page.evaluate(() => {
      const bounds = (selector) => document.querySelector(selector).getBoundingClientRect()
      const nav = bounds('.lf-nav-inner'),
        hero = bounds('.studio-entry-grid'),
        workspace = bounds('.studio-work-inner')
      return {
        left: [nav.left, hero.left, workspace.left],
        right: [nav.right, hero.right, workspace.right],
        workY: bounds('#studio-work').top,
        leftPanel: bounds('.studio-palette').height,
        rightPanel: bounds('.studio-grid>section:last-child').height,
        overflow: document.documentElement.scrollWidth - innerWidth,
      }
    })
    for (const edges of [metrics.left, metrics.right])
      assert.ok(Math.max(...edges) - Math.min(...edges) < 2, JSON.stringify(metrics))
    assert.ok(metrics.overflow <= 0, JSON.stringify(metrics))
    assert.ok(metrics.workY >= height - 1, JSON.stringify(metrics))
    if (width >= 768)
      assert.ok(Math.abs(metrics.leftPanel - metrics.rightPanel) < 2, JSON.stringify(metrics))
    await start.click()
    assert.equal(await page.locator(':focus').getAttribute('id'), 'studio-work')
    await page.getByRole('button', { name: '添加物品清单' }).click()
    await page.getByRole('button', { name: '交给同伴试一试 →' }).click()
    await page.getByRole('region', { name: '物品清单', exact: true }).waitFor()
    await page.close()
  }
})
