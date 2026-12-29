import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { createSite } from '../server/start.ts'
import { settings } from '../server/api.ts'
import { acquire, products } from './real-products.mjs'

const online = process.argv.includes('--openai')
const photoOnly = process.argv.includes('--photos-only')
const provider = online ? settings(process.env).ai : undefined
if (
  online &&
  (!provider?.key || provider.base !== 'https://api.openai.com/v1' || process.env.YIXU_AI_BASE_URL?.trim())
) {
  console.log('SKIPPED · 请仅为本机提供官方 OpenAI 密钥，图片未发送。')
  process.exit(2)
}
const server = createSite({ ai: provider })
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const root = `http://127.0.0.1:${server.address().port}`
const btn = (scope, name) => scope.getByRole('button', { name, exact: true })
const folder = `.local/accuracy-${Date.now()}`
await mkdir(folder, { recursive: true })
console.log(folder, online ? 'OpenAI' : '本机')
const records = []
const calls = []

async function savedItem() {
  const open = indexedDB.open('yixu-local-v1')
  const db = await new Promise((resolve, reject) => {
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
  try {
    const req = db.transaction('user').objectStore('user').get('data')
    const record = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    if (record?.items?.length === 1) {
      const { name, category, color, brand, size, price, source } = record.items[0]
      return { name, category, color, brand, size, price, source: source.kind, sku: source.sku }
    }
  } finally {
    db.close()
  }
}
async function enter(browser, sample, photo, buffer) {
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 390, height: 844 },
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  })
  const sent = []
  const sheet = page.getByRole('dialog')
  const summary = sheet.locator('.draft-summary')
  const amount = sheet.getByLabel('购入价 ¥', { exact: true })
  let manual = false,
    raw,
    stage = '打开'
  page.setDefaultTimeout(9000)
  page.on('request', (req) => {
    if (req.method() === 'POST') sent.push(new URL(req.url()).pathname)
  })
  try {
    await page.goto(root)
    await btn(page.getByRole('navigation'), '衣橱').click()
    await btn(page, '添加单品').click()
    await btn(sheet, '照片或截图').click()
    stage = '读取'
    // Space out paid calls before timing the user-visible recognition step.
    if (online && calls.length >= 10) await delay(Math.max(0, 60500 - (Date.now() - calls.at(-10))))
    const started = performance.now()
    if (!online) await sheet.getByLabel('图片用途').selectOption(photo ? '单品照' : '商品截图')
    await sheet
      .getByLabel('选择相册图片')
      .setInputFiles({ name: 'image.png', mimeType: 'image/png', buffer })
    if (online || !photo) {
      const scan = btn(sheet, online ? '同意并在线识别' : '在本机读截图')
      await scan.waitFor()
      if (online) {
        calls.push(Date.now())
        const response = page.waitForResponse((r) => r.url() === `${root}/api/recognize`, {
          timeout: 69000,
        })
        await scan.click()
        const res = await response
        if (!res.ok()) throw new Error(`识别接口 ${res.status()}`)
        raw = await res.json()
      } else await scan.click()
      if (!raw || raw.items.length === 1)
        await summary
          .or(sheet.getByRole('alert'))
          .or(sheet.getByText(/选.*品类/).filter({ visible: true }))
          .first()
          .waitFor({ timeout: 55000 })
      await page.waitForFunction(
        () =>
          !document.querySelector('dialog button.primary[disabled]:not([type=submit])') ||
          !!document.querySelector('.draft-summary,dialog [role=alert]'),
        null,
        { timeout: 58000 },
      )
    }
    stage = '核对'
    const recognitionMs = Math.round(performance.now() - started)
    if (!(await summary.isVisible())) {
      manual = true
      if (raw?.items.length > 1)
        return { manual, multiple: raw.items.length, saved: false, detected: raw?.kind }
      await btn(sheet, sample.category).first().click()
    }
    await summary.waitFor()
    await amount.inputValue()
    assert.deepEqual(sent, online ? ['/api/recognize'] : [])
    assert.equal(await page.evaluate(savedItem), undefined)
    stage = '确认'
    await btn(sheet, '我有这件，确认入橱').click()
    await page.getByText('1 件单品', { exact: true }).waitFor()
    await page.waitForFunction(savedItem)
    await page.reload()
    stage = '重开'
    await btn(page.getByRole('navigation'), '衣橱').click()
    const item = await page.evaluate(savedItem)
    assert.ok(item?.name)
    const color = item.color === '颜色待确认' ? '' : item.color
    return {
      saved: true,
      recognitionMs,
      typing: 0,
      confirmations: 1,
      manual,
      detected: raw?.kind,
      modelColor: raw?.items.length === 1 ? raw.items[0].color : undefined,
      name: manual ? '' : item.name,
      category: manual ? '' : item.category,
      color,
      brand: item.brand,
      size: item.size,
      price: item.price,
      sku: item.sku,
      categoryOK: !manual && item.category === sample.category,
      styleOK: !manual && sample.style.test(item.name),
      colorOK: sample.color.test(color),
      brandOK:
        !photo &&
        item.brand.toUpperCase().replace('优衣库', 'UNIQLO').replace('耐克', 'NIKE') === sample.brand,
      sizeOK: (item.size || '') === ((!photo && sample.size) || ''),
    }
  } catch (e) {
    return { error: `${stage} · ${e.message.startsWith('识别接口') ? e.message : e.name}` }
  } finally {
    await page.close()
  }
}
const browserEnv = { ...process.env }
delete browserEnv.OPENAI_API_KEY
delete browserEnv.YIXU_AI_KEY
const browser = await chromium.launch({
  channel: process.env.YIXU_BROWSER ?? 'msedge',
  headless: true,
  env: browserEnv,
})
try {
  for (const photo of photoOnly ? [true] : [false, true]) {
    for (const product of products) {
      if (photo && product.listingOnly) continue
      if (process.env.YIXU_TEST_PRODUCT && product.slug !== process.env.YIXU_TEST_PRODUCT) continue
      let result, buffer
      let acquisitionCount = 0
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          acquisitionCount++
          try {
            buffer = await acquire(browser, product, photo)
            break
          } catch (error) {
            if (attempt > 0) throw error
            await delay(1100)
          }
        }
        result = await enter(browser, product, photo, buffer)
      } catch (e) {
        result = { error: `公开素材 · ${e.status ?? e.name}` }
      }
      const record = { sample: product.slug, photo, acquisitionCount, ...result }
      records.push(record)
      console.log(
        photo ? '照片' : '截图',
        product.slug,
        result.error ??
          [
            result.detected,
            result.manual ? '需点选' : result.name,
            result.category,
            result.color,
            result.brand,
            result.size,
            result.price,
            result.multiple,
          ].join(' / '),
      )
      await writeFile(`${folder}/report.json`, JSON.stringify(records, null, 2))
      if (result.error === '识别接口 429') break
    }
  }
  for (const photo of [false, true]) {
    const rows = records.filter((row) => row.photo === photo)
    if (rows.length === 0) continue
    const score = (key) => rows.filter((row) => row[key]).length
    const times = rows
      .map((row) => row.recognitionMs)
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
    console.log(
      photo ? '照片' : '截图',
      JSON.stringify({
        total: rows.length,
        saved: score('saved'),
        manual: score('manual'),
        medianMs: times.length
          ? Math.round(
              (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2,
            )
          : null,
        sourceKind: online
          ? rows.filter((row) => row.detected === (photo ? '单品照' : '商品截图')).length
          : null,
        category: score('categoryOK'),
        style: score('styleOK'),
        color: score('colorOK'),
        correctedColor: rows.filter((row) => row.modelColor && row.modelColor !== row.color).length,
        brand: score('brandOK'),
        unexpectedBrand: rows.filter((r) => photo && r.brand).length,
        unexpectedSize: rows.filter((r) => r.size && !r.sizeOK).length,
        sizeValidOrAbsent: score('sizeOK'),
        foreignPriceErrors: rows.filter((r) => r.price !== undefined).length,
      }),
    )
  }
  if (
    !records.length ||
    records.some((r) => !r.saved || r.price !== undefined || (r.photo && (r.brand || r.size || r.sku)))
  )
    process.exitCode = 1
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}
