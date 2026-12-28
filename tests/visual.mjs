import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const base = `.local/visual-${Date.now()}`
await mkdir(base, { recursive: true })
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
try {
  const browser = await chromium.launch({ channel: process.env.YIXU_BROWSER ?? 'msedge', headless: true })
  try {
    const page = await browser.newPage({
      reducedMotion: 'reduce',
      locale: 'zh-CN',
      serviceWorkers: 'block',
    })
    await page.route('**/api/library*', (r) =>
      r.fulfill({
        json: {
          checked: new Date().toISOString(),
          notices: [],
          articles: [],
          open: [],
          brand: [],
          stale: false,
        },
      }),
    )
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    console.log('screenshots', base)
    await page.goto(server.resolvedUrls.local[0])
    await page.locator('[aria-busy="false"]').waitFor()
    for (const [width, height] of [
      [1440, 900],
      [390, 884],
      [375, 667],
      [320, 568],
      [768, 1024],
      [1024, 768],
      [1366, 768],
    ]) {
      await page.setViewportSize({ width, height })
      for (const name of ['今日', '衣橱', '买不买', '旅行', '我的']) {
        await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
        await page.evaluate(() => document.fonts.ready)
        const dims = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
        assert.equal(dims[0], dims[1], `${name} ${width} 水平溢出`)
        if (name === '今日' || [390, 1440].includes(width)) {
          await page.screenshot({
            path: `${base}/${width}-${name}.png`,
            fullPage: name !== '今日',
          })
        }
        if (name === '今日' && [390, 1440].includes(width)) {
          await page.getByRole('button', { name: '查看模特示意' }).click()
          await page.getByRole('button', { name: '查看单品组合' }).waitFor()
          await page.screenshot({ path: `${base}/${width}-model.png` })
          await page.getByRole('button', { name: '查看单品组合' }).click()
        }
      }
    }
    await page.getByRole('navigation').getByRole('button', { name: '衣橱' }).click()
    const dialog = page.getByRole('dialog')
    for (const [category, name, color] of [
      ['上装', '圆领针织', '米白'],
      ['外套', '羊毛短外套', '深蓝'],
      ['下装', '棉质休闲裤', '沙色'],
      ['鞋履', '帆布鞋', '白色'],
    ]) {
      await page.getByRole('button', { name: '添加单品' }).click()
      await dialog.getByText('手动填写单品资料').click()
      await dialog.getByLabel('类别', { exact: true }).selectOption(category)
      await dialog.getByLabel('单品名称').fill(name)
      await dialog.getByLabel('颜色', { exact: true }).fill(color)
      await dialog.getByRole('button', { name: '我有这件，确认入橱' }).click()
      await dialog.waitFor({ state: 'hidden' })
    }
    for (const [width, height] of [
      [1440, 900],
      [390, 884],
      [320, 568],
    ]) {
      await page.setViewportSize({ width, height })
      for (const name of ['衣橱', '今日']) {
        await page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
        assert.equal(await page.locator('main .silhouette').count(), 4)
        await page.screenshot({ path: `${base}/${width}-${name}-manual.png` })
        if (name === '今日') {
          await page.getByRole('button', { name: '查看模特示意' }).click()
          await page.getByRole('button', { name: '对照单品' }).click()
          const group = page.getByRole('group', { name: '对照本套单品' })
          assert.equal(await group.getByRole('button').count(), 4)
          assert.equal(await page.locator('.model-view > .sketch [data-shape]').count(), 4)
          if (width < 760) {
            const drawing = await page.locator('.model-view > .sketch').boundingBox()
            const tabs = await page.locator('.scene-box').boundingBox()
            const credit = await page.locator('.model-info').boundingBox()
            assert.ok(drawing.y >= tabs.y + tabs.height - 1, 'scene tabs cover the model')
            assert.ok(drawing.y + drawing.height <= credit.y + 1, 'credits cover the model')
          }
          await page.screenshot({ path: `${base}/${width}-model-personal.png` })
          await group.getByRole('button').first().click()
          await dialog.getByRole('button', { name: '关闭' }).click()
          await page.getByRole('button', { name: '查看单品组合' }).click()
        }
      }
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
