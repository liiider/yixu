// Opt-in personal trial. Only the isolated browser receives these ten items.
// Original brand JPEGs and evidence stay in the ignored local directory.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { catalog, initialData } from '../src/domain/defaults.ts'
import { lookPhotoSchema } from '../src/domain/looks.ts'
import { dataSchema } from '../src/domain/schema.ts'

const address = 'http://127.0.0.1:4826'
const path = '.local/mvp-looks'
const run = `${path}/run-${Date.now()}`
const flat = `${path}/piece-01.jpg`
const product =
  'https://www.weekday.com/en-ww/p/women/jackets-and-coats/jackets/cropped-wool-blend-bomber-jacket-grey-melange-herringbone-1359862001/'
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const file = await readFile('tests/grey-jacket.inventory.json')
assert.equal(hash(file), '04325272a45bf95b4e5ebc7fb915ed8af7b9048761b44e8f66221cbcdafe7bc0')
assert.equal(hash(await readFile(flat)), 'c98693b1489040924ff80258378e61dc44717706fc1a206f23d65b93e8901acb')
const frozen = JSON.parse(file)
const caps = await (await fetch(`${address}/api/capabilities`, { redirect: 'error' })).json()
assert(caps.localLooks && !caps.assistant && !caps.cloud && !caps.sync)
await mkdir(run)
console.log('本轮证据', run)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
const issues = []
const observed = new Map()
const calls = []
const reviews = []
const times = {}
const started = Date.now()
async function session() {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    locale: 'zh-CN',
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  page.on('pageerror', (e) => issues.push(e.message.slice(0, 100)))
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (![address, 'null'].includes(url.origin)) issues.push(`Unexpected origin ${url.origin}`)
    if (url.pathname.startsWith('/api/look-')) {
      const name = url.pathname.split('/').at(-1)
      const body = r.postDataJSON()
      calls.push({ name, keys: Object.keys(body), query: name === 'look-search' ? body : undefined })
      if (
        name === 'look-search' &&
        !Object.keys(body).every((key) => ['product', 'features'].includes(key))
      )
        issues.push('Unnecessary query')
      if (name === 'look-piece' && (!body.consent || !body.photo.startsWith('data:image/jpeg;base64,')))
        issues.push('Permission missing')
      if (r.postData().includes('private-token')) issues.push('Tracking token sent')
    }
  })
  page.on('response', async (r) => {
    if (r.url().includes('/api/look-') && !r.ok()) issues.push(`${r.url()} ${r.status()}`)
    if (!r.url().endsWith('/api/look-review') || !r.ok()) return
    try {
      const { photo, examined, failed } = await r.json()
      reviews.push({ sku: photo?.sku, source: photo?.author, examined, failed: !!failed })
      if (photo) observed.set(photo.preview, lookPhotoSchema.parse(photo))
      console.log(
        `${Math.round((Date.now() - started) / 1000)}s`,
        photo?.sku ?? '跳过',
        examined,
        failed ?? '',
        photo?.tip ?? '',
      )
    } catch (e) {
      issues.push(e.message.slice(0, 100))
    }
  })
  await page.goto(`${address}/?looks`)
  await page.locator('dialog .look-input').waitFor()
  return page
}
function button(page, name) {
  return page.getByRole('button', { name, exact: typeof name === 'string' })
}
async function shot(page, name) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all([...document.querySelectorAll('dialog img')].map((img) => img.decode()))
  })
  await page.screenshot({ path: `${run}/${name}.png`, animations: 'disabled' })
}
async function inventory(page, write) {
  return page.evaluate(
    async (payload) =>
      new Promise((resolve, reject) => {
        const opening = indexedDB.open('yixu-local-v1', 1)
        opening.onerror = () => reject(new Error('No test storage'))
        opening.onsuccess = () => {
          const db = opening.result
          const tx = db.transaction('user', payload ? 'readwrite' : 'readonly')
          const store = tx.objectStore('user')
          const existing = store.get('data')
          existing.onsuccess = () => {
            if (!payload) return
            if (existing.result?.items?.length) {
              tx.abort()
              return
            }
            store.put(payload, 'data')
          }
          tx.oncomplete = () => {
            db.close()
            resolve(existing.result?.items?.length ?? 0)
          }
          tx.onabort = () => reject(new Error('Refusing to overwrite a nonempty test closet'))
        }
      }),
    write,
  )
}
async function search(page, tag) {
  const before = Date.now()
  await button(page, '用这件找穿搭').click()
  const result = page.locator('.look-result')
  try {
    await result
      .or(page.locator('.look-finder [role=alert],.look-options'))
      .first()
      .waitFor({ timeout: 450000 })
    if (!(await result.count())) throw new Error('没有进入结果')
    times[tag] = { firstMs: Date.now() - before }
    console.log(tag, '首张', `${times[tag].firstMs / 1000}s`)
    await shot(page, `${tag}-first`)
    await page
      .locator('.look-result .look-progress')
      .filter({ hasText: '核对全身造型' })
      .waitFor({ state: 'hidden', timeout: 550000 })
    times[tag].completeMs = Date.now() - before
    console.log(tag, '完成', `${times[tag].completeMs / 1000}s`)
  } catch (e) {
    await shot(page, `${tag}-issue`)
    throw new Error(
      `${e.message.slice(0, 115)} ${(await page.locator('.look-finder').innerText()).slice(0, 200)}`,
    )
  }
}
async function seed(page) {
  const album = page.getByLabel('选择单品照片')
  await album.setInputFiles(flat)
  const capture = await page.getByAltText('选中的单品').getAttribute('src')
  assert(capture.startsWith('data:image/jpeg;base64,'))
  const data = initialData()
  data.items = frozen.items.map((p, i) => ({
    ...catalog[p.art],
    ...p,
    id: `frozen-${i}`,
    scenes: [],
    source: { ...catalog[p.art].source, verified: true },
    ...(i === 0 ? { art: undefined, photo: capture } : {}),
  }))
  assert.equal(await inventory(page, dataSchema.parse(data)), 0)
  await page.reload()
  await page.locator('.look-grid button').first().waitFor()
  assert.equal(await page.locator('.look-grid button').count(), 10)
  await shot(page, 'entry')
  await album.setInputFiles(flat)
  await page.getByAltText('选中的单品').waitFor()
  await shot(page, 'photo')
}
async function swipe(page) {
  await page.locator('.look-picture').evaluate((node) => {
    const point = (x) => new Touch({ identifier: 0, target: node, clientX: x, clientY: 250 })
    node.dispatchEvent(new TouchEvent('touchstart', { touches: [point(310)], bubbles: true }))
    node.dispatchEvent(new TouchEvent('touchend', { changedTouches: [point(32)], bubbles: true }))
  })
}
async function record(page) {
  const photos = []
  const counter = page.locator('.look-page span')
  const count = (await counter.count()) ? Number((await counter.textContent()).split('/')[1]) : 1
  assert(count >= 1 && count <= 3)
  for (let i = 0; i < count; i++) {
    const tag = String.fromCharCode(65 + i)
    await page.locator('.look-picture img').evaluate((i) => i.decode())
    const preview = await page.locator('.look-picture img').getAttribute('src')
    const photo = observed.get(preview)
    assert(photo && photo.frame === '全身' && !photo.official)
    assert.equal(await page.locator('.look-lock .look-name').innerText(), '灰色短夹克')
    const labels = await page
      .locator('.look-pieces .look-name')
      .evaluateAll((nodes) =>
        nodes.map((node) => (node.closest('.is-missing') ? '还差' : '') + node.textContent),
      )
    const status = await page.locator('.look-heading h3').textContent()
    const tip = await page.locator('.look-tip').textContent()
    assert.notEqual(status, '如果有这件')
    assert.equal(photo.pieces.length, labels.length)
    const { preview: bytes, ...source } = photo
    await writeFile(`${run}/${tag}.jpg`, Buffer.from(bytes.split(',')[1], 'base64'), { flag: 'wx' })
    await shot(page, `look-${tag}`)
    photos.push({ tag, source, labels, status, tip })
    console.log(tag, photo.sku, status, labels.join(' / '), tip)
    await swipe(page)
  }
  assert.equal(new Set(photos.map((p) => p.source.image)).size, count)
  await writeFile(
    `${run}/result.json`,
    JSON.stringify(
      { inventory: hash(file), product, photos, query: calls.find((c) => c.query)?.query },
      null,
      2,
    ),
    { flag: 'wx' },
  )
  return photos
}
async function live() {
  const page = await session()
  await seed(page)
  await search(page, 'photo')
  const originalRequests = calls.length
  const photos = await record(page)
  if (photos.length < 3) console.warn('图册当前合格数量不足三张，如实记录。')
  const image = page.locator('.look-picture img')
  const previous = await image.getAttribute('src')
  const pants = button(page, /更换.*(裤|牛仔)/)
  if (await pants.count()) {
    await pants.click()
    await shot(page, 'swap')
    const options = page.locator('.look-swap .look-grid [aria-pressed=false]')
    if (await options.count()) {
      const name = await options.first().locator('small').innerText()
      await options.first().click()
      assert.equal(await image.getAttribute('src'), previous)
      if (photos.length > 1) {
        await button(page, '下一套').click()
        await button(page, '上一套').click()
      }
      assert((await page.locator('.look-pieces .look-name').allInnerTexts()).includes(name))
      await shot(page, 'swapped')
    } else await button(page, '返回这套').click()
  }
  assert.equal(calls.length, originalRequests)
  assert.equal(await inventory(page), 10)
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [430, 932],
    [1280, 860],
  ]) {
    await page.setViewportSize({ width, height })
    await shot(page, `result-${width}`)
    const metrics = await page.locator('dialog').evaluate((node) => ({
      visible: node.clientWidth,
      body: node.scrollWidth,
      photoHeight: node.querySelector('.look-picture').clientHeight,
      tip: node.querySelector('.look-tip').getBoundingClientRect().bottom,
    }))
    console.log(width, metrics)
    assert(metrics.visible >= metrics.body && metrics.photoHeight >= 225)
  }
  const target = photos.at(-1)
  const referral = new URLSearchParams({ product, reference: target.source.image })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${address}/?looks#${referral}`)
  await page.reload()
  await button(page.getByRole('dialog'), '灰色短夹克').click()
  await search(page, 'owned')
  assert.equal(await page.getByRole('link', { name: '原图' }).getAttribute('href'), target.source.image)
  assert.equal(await page.locator('.look-heading h3').innerText(), target.status)
  assert.deepEqual(
    calls.slice(originalRequests).map((call) => call.name),
    ['look-search', 'look-review'],
  )
  assert.equal(await inventory(page), 10)
  await shot(page, 'owned-reference')
  await page.context().close()

  const linkPage = await session()
  await button(linkPage, '商品链接').click()
  await linkPage.getByLabel('商品链接', { exact: true }).fill(`${product}?utm_source=private-token`)
  await shot(linkPage, 'link')
  await search(linkPage, 'link')
  assert.equal(await inventory(linkPage), 0)
  assert.equal(await linkPage.locator('.look-heading h3').innerText(), '如果有这件')
  const selected = observed.get(await linkPage.locator('.look-picture img').getAttribute('src'))
  assert(selected?.official && selected.productUrl === product)
  assert.equal(calls.filter((x) => x.query).at(-1).query.product.sku, '1359862001')
  await shot(linkPage, 'official')
  await linkPage.context().close()
  assert.deepEqual(issues, [])
  await writeFile(
    `${run}/verification.json`,
    JSON.stringify({ issues, calls, reviews, times, exact: selected.sku, trial: photos.length }, null, 2),
    { flag: 'wx' },
  )
  console.log('已验证', run)
}
try {
  await live()
} finally {
  await browser.close()
}
