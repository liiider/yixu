import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
const dir = `.local/quick-${Date.now()}`
await mkdir(dir, { recursive: true })
const service = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const channel = process.env.YIXU_BROWSER ?? 'msedge'
console.log('screenshots', dir)
const button = (root, name) => root.getByRole('button', { name, exact: typeof name === 'string' })
async function check(browser, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6500)
  const errors = []
  const sent = []
  const shot = async (name) => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.screenshot({ path: `${dir}/${width}-${name}.png` })
  }
  page.on('pageerror', (e) => errors.push(e.name))
  const goto = (name) => button(page.getByRole('navigation'), name).click()
  const sheet = page.getByRole('dialog')
  await page.route('**/api/library*', (r) =>
    r.fulfill({
      json: {
        checked: new Date().toISOString(),
        open: [],
        brand: [],
        articles: [],
        notices: [],
        stale: false,
      },
    }),
  )
  await page.route('**/api/capabilities', (r) =>
    r.fulfill({
      json: { assistant: true, provider: 'mock.example', sync: false, render: false, brand: false },
    }),
  )
  await page.route('**/api/recognize', (r) => {
    const payload = r.request().postDataJSON()
    sent.push(Object.keys(payload).sort())
    return r.fulfill({
      json: payload.photo
        ? {
            kind: '穿搭照',
            items: [
              { name: '短外套', category: '外套', color: '炭灰', crop: { x: 0, y: 0, w: 0.5, h: 0.5 } },
              { name: '牛仔裤', category: '下装', color: '靛蓝', crop: { x: 0, y: 0.5, w: 0.48, h: 0.5 } },
              {
                name: '德训鞋',
                category: '鞋履',
                color: '灰白',
                crop: { x: 0.51, y: 0.54, w: 0.49, h: 0.46 },
              },
            ],
          }
        : {
            items: [
              {
                name: '蓝衬衫',
                color: '浅蓝',
                category: '上装',
                size: 'M',
                price: 499,
                fit: { method: '成衣围度', chest: 112.5 },
              },
            ],
          },
    })
  })
  await page.route('**/api/itinerary', (r) => {
    const payload = r.request().postDataJSON()
    sent.push(Object.keys(payload).sort())
    return r.fulfill({
      json: {
        city: '杭州',
        start: payload.today,
        oneShoe: true,
        days: [{ scene: '见客' }, { walk: true, scene: '步行' }],
      },
    })
  })
  const stored = () =>
    page.evaluate(async () => {
      const request = indexedDB.open('yixu-local-v1')
      const db = await new Promise((resolve) => {
        request.onsuccess = () => resolve(request.result)
      })
      try {
        return await new Promise((resolve) => {
          const req = db.transaction('user').objectStore('user').get('data')
          req.onsuccess = () => resolve(req.result)
        })
      } finally {
        db.close()
      }
    })
  try {
    await page.goto(service.resolvedUrls.local[0])
    await page.locator('[aria-busy="false"]').waitFor()
    await goto('衣橱')
    await button(page, '添加单品').click()
    await shot('add')
    await button(sheet, '照片或截图').click()
    await sheet.getByLabel('选择相册图片').setInputFiles('public/looks/core.webp')
    await button(sheet, '同意并在线识别').waitFor()
    assert.equal(sent.length, 0)
    await shot('consent')
    await button(sheet, '同意并在线识别').click()
    const confirm = button(sheet, '确认拥有并加入 3 件')
    await confirm.waitFor()
    assert.equal(await sheet.locator('.batch-line img').count(), 3)
    assert.equal(await sheet.getByLabel(/预览小图一起/).isChecked(), false)
    assert.deepEqual(sent, [['kind', 'photo', 'size']])
    assert.equal((await stored())?.items?.length ?? 0, 0)
    await confirm.scrollIntoViewIfNeeded()
    await shot('batch')
    await confirm.click()
    await page.getByText('3 件单品', { exact: true }).waitFor()
    await page.reload()
    await page.locator('[aria-busy="false"]').waitFor()
    const saved = await stored()
    assert.equal(saved.items.length, 3)
    assert.equal(JSON.stringify(saved).includes('base64'), false)
    await goto('我的')
    await page.getByText(/合身参照 ·/).click()
    await button(page, '添加最合身的一件').click()
    await sheet.getByLabel('描述这件衣服').fill('白色牛津衬衫 M码，成衣胸围112cm')
    await button(sheet, '本机整理').click()
    await button(sheet, '我有这件，确认入橱').click()
    await goto('买不买')
    await page.getByLabel('描述这件衣服').fill('天蓝衬衫，M码，499元，预算600元')
    await button(page, '发给 AI 整理').click()
    await page.locator('.fitting-note').getByText(/接近/).waitFor()
    assert.deepEqual(sent.at(-1), ['description'])
    assert.equal(/厘米|\bcm\b|0\.5/i.test(await page.locator('#decision').innerText()), false)
    assert.ok((await page.locator('#decision h2').boundingBox()).y < height - 50)
    await shot('fitting')
    await page.getByText('查看尺寸依据').click()
    await page.getByText('多 0.5 cm', { exact: true }).waitFor()
    await goto('旅行')
    await page.getByLabel('选择行程截图').setInputFiles('public/icon-192.png')
    await button(page, '同意并识别截图').waitFor()
    assert.equal(sent.length, 2)
    await button(page, '同意并识别截图').click()
    await button(page, '按这个安排行李').waitFor()
    assert.equal((await stored()).trip, undefined)
    assert.deepEqual(sent.at(-1), ['photo', 'today'])
    await button(page, '按这个安排行李').click()
    await page.getByRole('heading', { name: /杭州/ }).waitFor()
    await shot('travel')
    await page.reload()
    await page.locator('[aria-busy="false"]').waitFor()
    const latest = await stored()
    assert.equal(latest.trip.city, '杭州')
    assert.equal(latest.trip.packed.length, 0)
    assert.equal(latest.items.length, 4)
    assert.equal(JSON.stringify(latest).includes('base64'), false)
    assert.deepEqual(errors, [])
    console.log(channel, width, 'ok · private previews, batch, text, fit, itinerary')
  } catch (error) {
    await page.screenshot({ path: `${dir}/${width}-error.png` })
    throw error
  } finally {
    await context.close()
  }
}
try {
  const browser = await chromium.launch({ channel, headless: true })
  try {
    for (const [w, h] of [
      [1440, 900],
      [390, 884],
      [320, 568],
    ])
      await check(browser, w, h)
  } finally {
    await browser.close()
  }
} finally {
  await service.close()
}
