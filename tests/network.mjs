// Opt-in smoke test. Only public samples in an isolated profile are used.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createSite } from '../server/start.ts'
const server = createSite()
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const root = `http://127.0.0.1:${server.address().port}`
try {
  const browser = await chromium.launch({ channel: process.env.YIXU_BROWSER ?? 'msedge', headless: true })
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      serviceWorkers: 'block',
    })
    page.setDefaultTimeout(26000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(root)
    const button = (name, scope = page) =>
      scope.getByRole('button', { name, exact: typeof name === 'string' })
    const dialog = page.getByRole('dialog')
    await button('衣橱').click()
    await button('添加单品').click()
    await button('官网链接', dialog).click()
    await dialog.getByLabel('品牌官网商品页').fill('https://www.asket.com/en-fr/mens-t-shirt-white')
    const incoming = page.waitForResponse((r) => r.url().endsWith('/api/product'))
    await button('读取商品', dialog).click()
    const metadata = await (await incoming).json()
    assert.ok(
      metadata.variants?.some((v) => v.sku === 'TEE-MA-WHI'),
      metadata.error,
    )
    console.log('ASKET', metadata.name, 'variants', metadata.variants.length)
    await dialog.getByLabel('选择目标款').selectOption({ index: 0 })
    await dialog.getByText('指定官网上身图（可选）', { exact: true }).click()
    const pics = dialog.locator('.thumbs').first()
    await pics.getByRole('button').first().click()
    const gallery = await pics.locator('img').evaluateAll((frames) =>
      Promise.all(
        frames.map(async (f) => {
          f.loading = 'eager'
          try {
            await f.decode()
            return [f.naturalWidth, f.naturalHeight]
          } catch {
            return null
          }
        }),
      ),
    )
    console.log('Gallery sizes', gallery)
    const index = Number(process.env.YIXU_TEST_MODEL_INDEX ?? 1)
    assert.ok(gallery[index], 'Selected reference failed to load')
    await dialog.locator('.thumbs').last().getByRole('button').nth(index).click()
    await dialog.getByLabel('颜色', { exact: true }).fill('白色')
    await dialog.getByLabel('我已核对类别和颜色，确实拥有这件衣物').check()
    await button('确认入橱', dialog).click()
    await button(/The T-Shirt/)
      .first()
      .click()
    await button('围绕它搭配', dialog).click()
    await button('查看模特示意').click()
    await button(/官网实拍/).click()
    const photo = page.getByRole('img', { name: /官网单件上身参考/ })
    await photo.waitFor()
    assert.ok(
      await photo.evaluate(async (el) => {
        await el.decode()
        return el.naturalWidth
      }),
    )
    await button('返回整套').click()
    await button('时尚图册').click()
    const ref = dialog.locator('.street-grid img').first()
    await ref.waitFor()
    console.log('Openverse images', await dialog.locator('.street-grid img').count())
    console.log(
      'Openverse thumbnail',
      await ref.evaluate(async (img) => {
        try {
          await img.decode()
          return img.naturalWidth
        } catch {
          return 'source link only'
        }
      }),
    )
    await button('时尚报道', dialog).click()
    assert.ok(await dialog.locator('a[href^="https://www.vogue.com/"]').count())
    await button('关闭', dialog).click()
    await button(/天气与场合/).click()
    await button('更新天气', dialog).click()
    await dialog
      .getByText(/更新于|未能获取天气/)
      .first()
      .waitFor()
    console.log(
      'Shanghai forecast',
      (await dialog.getByText(/更新于/).count()) ? 'available' : 'manual fallback',
    )
    assert.deepEqual(errors, [])
    console.log('Public sources, matching and provenance passed')
  } finally {
    await browser.close()
  }
} finally {
  await new Promise((resolve) => server.close(resolve))
}
