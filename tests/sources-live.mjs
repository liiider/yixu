import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { createSite } from '../server/start.ts'
import { toProduct, photosFor } from '../src/services/contracts.ts'

const pages = [
  {
    brand: 'ASKET',
    url: 'https://www.asket.com/en-fr/mens-t-shirt-white',
    category: '上装',
    titleCheck: true,
  },
  {
    brand: 'UNIQLO',
    url: 'https://www.uniqlo.com/us/en/products/E465185-000/00?colorDisplayCode=00&sizeDisplayCode=004',
    category: '上装',
    titleCheck: true,
  },
  {
    brand: 'Nike',
    url: 'https://www.nike.com/t/air-force-1-07-mens-shoes-DZejrQoC/CW2288-111',
    category: '鞋履',
  },
  {
    brand: 'COS',
    url: 'https://www.cos.com/en-us/women/womenswear/tshirts/regular/product/the-clean-cut-t-shirt-white-0960679001',
    category: '上装',
  },
]
const server = createSite()
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const root = `http://127.0.0.1:${server.address().port}`
const button = (scope, name) => scope.getByRole('button', { name, exact: true })

// Only the visible public heading is captured, in memory in an isolated browser.
// It is read by the real, same-origin OCR worker. Never save or commit site pixels.
async function headingTest(browser, entry) {
  const source = await browser.newPage({
    viewport: { width: 1200, height: 900 },
    deviceScaleFactor: 2,
    locale: 'en-US',
    serviceWorkers: 'block',
  })
  const app = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block' })
  const sent = []
  app.on('request', (req) => {
    if (req.method() === 'POST' || (req.url().startsWith('http') && new URL(req.url()).origin !== root))
      sent.push(req.method())
  })
  try {
    const page = await source.goto(entry.url, { waitUntil: 'domcontentloaded', timeout: 23000 })
    if (!page.ok()) return '不可访问'
    const heading = source.locator('h1:visible').first()
    await heading.waitFor({ timeout: 8500 })
    await source.evaluate(() => document.fonts.ready)
    const buffer = await heading.screenshot({ timeout: 8000 })
    await app.goto(root)
    await button(app, '衣橱').click()
    await button(app, '添加单品').click()
    const sheet = app.getByRole('dialog')
    await button(sheet, '照片或截图').click()
    await sheet
      .getByLabel('选择相册图片')
      .setInputFiles({ buffer, name: 'clip.png', mimeType: 'image/png' })
    await button(sheet, '在本机读截图').click()
    const result = sheet.locator('.draft-summary')
    await result.or(sheet.getByRole('alert')).first().waitFor({ timeout: 48000 })
    assert.deepEqual(sent, [])
    if (!(await result.isVisible())) return '留空，可选品类'
    const label = await result.locator('h3').innerText()
    assert.equal(label, 'T恤')
    assert.equal(await sheet.getByLabel('类别', { exact: true }).inputValue(), entry.category)
    assert.equal(await sheet.getByLabel('购入价 ¥').inputValue(), '')
    return `本机读出 ${label}，未上传`
  } catch (error) {
    if (error.name === 'AssertionError') throw error
    return `页面或识别暂不可用 · ${error.name}`
  } finally {
    await source.close()
    await app.close()
  }
}

try {
  const browser = await chromium.launch({ channel: process.env.YIXU_BROWSER ?? 'msedge', headless: true })
  let loaded = 0
  let read = 0
  try {
    for (const entry of pages) {
      const res = await fetch(`${root}/api/product`, {
        method: 'POST',
        headers: { origin: root, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: entry.url }),
      })
      const p = await res.json()
      if (!res.ok) {
        assert.ok([422, 502].includes(res.status))
        assert.match(p.error, /截图|截下/)
        console.log(entry.brand, res.status, '改用截图')
        continue
      }
      loaded++
      const draft = toProduct(p, p.selected ?? 0, -1)
      assert.equal(draft.category, entry.category)
      if (p.basis === 'preview') assert.equal(draft.source.imageUrl, undefined)
      assert.equal(draft.price, undefined)
      console.log(
        entry.brand,
        p.basis,
        p.variants.length,
        'entries,',
        photosFor(p, p.selected ?? 0).length,
        'views,',
        draft.source.sku ?? '无款号',
        draft.color || '颜色未确认',
      )
      if (entry.titleCheck) {
        const summary = await headingTest(browser, entry)
        console.log(entry.brand, summary)
        if (summary.includes('读出')) read++
      }
    }
    assert.ok(loaded, 'No sample site could be read')
    assert.ok(read, 'No live title was recognized in this run')
  } finally {
    await browser.close()
  }
} finally {
  await new Promise((resolve) => server.close(resolve))
}
