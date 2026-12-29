import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createSite } from '../server/start.ts'

// The photos are the project's own flat lays. This test performs real WASM OCR
// on a browser screenshot, with no credential and no mocked recognition.
const channel = process.env.YIXU_BROWSER ?? 'msedge'
const folder = `.local/wardrobe-${Date.now()}`
await mkdir(folder, { recursive: true })
console.log(folder)
const server = createSite()
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const root = `http://127.0.0.1:${server.address().port}`
const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' })
async function readLocal(count) {
  const open = indexedDB.open('yixu-local-v1')
  const db = await new Promise((resolve) => {
    open.onsuccess = () => resolve(open.result)
  })
  try {
    const read = db.transaction('user').objectStore('user').get('data')
    const data = await new Promise((resolve) => {
      read.onsuccess = () => resolve(read.result)
    })
    if (count === 'trip') return !!data?.trip
    return count === undefined ? data : data?.items.length === count
  } finally {
    db.close()
  }
}
const stored = (page) => page.evaluate(readLocal)
async function fixtures(browser) {
  const scene = await browser.newPage({ viewport: { width: 800, height: 980 }, locale: 'zh-CN' })
  await scene.goto(root)
  await scene.setContent(`
  <style>
    body {margin:0;font: 36px/1.65 "Microsoft YaHei", sans-serif;}
    main {background:white;padding:44px}
    #tee {width:540px;height:540px;margin:auto;background:url("${root}/looks/core.webp") 0 0 / 200% 200% no-repeat;}
    strong {display:block;font-size:48px}article {padding:20px 12px;border-top:2px solid #eee;}
    div {font-size:38px;}
  </style><main>
    <div id="tee"></div>
    <article><strong>深灰色短外套</strong><div>尺码 M</div><div>售价 399元</div></article>
  </main>`)
  await scene.evaluate(() => document.fonts.ready)
  const listing = await scene.locator('main').screenshot({ path: `${folder}/sample.png` })
  const garment = await scene.locator('#tee').screenshot()
  const album = []
  const names = [
    'IMG_2001',
    '浅灰针织衫',
    '靛蓝牛仔裤',
    '灰白德训鞋',
    '驼色风衣',
    'IMG_2006',
    '深咖西装裤',
    '黑色乐福鞋',
    '橄榄绿防雨夹克',
    '米白条纹衬衫',
  ]
  for (const [index, title] of names.entries()) {
    const grid = ['core', 'date', 'relaxed'][Math.floor(index / 4)]
    await scene.locator('#tee').evaluate(
      async (element, { url, i }) => {
        const image = new Image()
        image.src = url
        await image.decode()
        element.style.backgroundImage = `url("${url}")`
        element.style.backgroundPosition = `${i % 2 ? 'right' : 'left'} ${i % 4 < 2 ? 'top' : 'bottom'}`
      },
      { url: `${root}/looks/${grid}.webp`, i: index },
    )
    album.push({
      buffer: await scene.locator('#tee').screenshot(),
      name: `${title}.png`,
      mimeType: 'image/png',
    })
  }
  await scene.setContent(`<style>main{background:white;padding:46px;font:42px/1.9 'Microsoft YaHei',sans-serif}</style><main>
    <div>目的地 杭州</div><div>2027年1月3日</div><div>三天两晚</div>
    <div>第一天 见客户</div><div>第二天 步行</div><div>第三天 聚餐</div><div>只带一双鞋</div>
  </main>`)
  const itinerary = await scene.locator('main').screenshot()
  await scene.close()
  return { listing, garment, album, itinerary }
}
async function multiPhoto(browser, album) {
  const page = await browser.newPage({
    viewport: { width: 390, height: 884 },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(12000)
  const sheet = page.getByRole('dialog')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.name))
  page.on('request', (request) => {
    if (request.method() === 'POST') errors.push(new URL(request.url()).pathname)
  })
  try {
    await page.goto(root)
    await button(page.getByRole('navigation'), '衣橱').click()
    await button(page, '添加单品').click()
    await button(sheet, '照片或截图').click()
    const start = Date.now()
    await sheet.getByLabel('选择相册图片').setInputFiles(album)
    await button(sheet, '每张一件，在本机挑选品类').click()
    const rows = sheet.locator('.batch-piece')
    await button(sheet, '确认拥有并加入 8 件').waitFor()
    assert.equal(await rows.count(), 10)
    await button(rows.nth(0), '外套').click()
    await button(rows.nth(5), '上装').click()
    const save = button(sheet, '确认拥有并加入 10 件')
    await save.waitFor()
    assert.equal((await stored(page))?.items?.length ?? 0, 0)
    const optIn = sheet.getByLabel(/预览小图一起/)
    assert.equal(await optIn.isChecked(), false)
    await optIn.check()
    const previews = await rows.locator('img').evaluateAll((images) => images.map((image) => image.src))
    assert.equal(new Set(previews).size, 10)
    await page.screenshot({ path: `${folder}/390-album.png` })
    await save.click()
    await page.getByText('10 件单品', { exact: true }).waitFor()
    const elapsed = Date.now() - start
    await page.waitForFunction(readLocal, 10, { timeout: 4000 })
    const items = (await stored(page)).items
    assert.deepEqual(
      items.map((i) => i.category),
      ['外套', '上装', '下装', '鞋履', '外套', '上装', '下装', '鞋履', '外套', '上装'],
    )
    assert.ok(items.every((item, i) => item.photo === previews[i] && item.source.photoKind === '单品照'))
    await button(page, '撤销').click()
    await page.getByText('已撤销', { exact: true }).waitFor()
    await page.waitForFunction(readLocal, 0)
    await page.reload()
    await button(page.getByRole('navigation'), '衣橱').click()
    assert.equal((await stored(page)).items.length, 0)
    await button(page, '添加单品').click()
    await button(sheet, '照片或截图').click()
    await sheet
      .getByLabel('选择相册图片')
      .setInputFiles(album.map((photo, i) => ({ ...photo, name: `IMG_${i + 101}.png` })))
    await button(sheet, '每张一件，在本机挑选品类').click()
    await button(sheet, '确认拥有并加入 0 件').waitFor()
    for (const [i, item] of items.entries()) await button(rows.nth(i), item.category).click()
    await optIn.check()
    await save.click()
    await page.waitForFunction(readLocal, 10)
    await page.reload()
    const outfit = page.getByRole('region', { name: '单品组合' })
    const images = outfit.locator('.garment-photo')
    await images.nth(3).waitFor()
    assert.equal(await images.count(), 4)
    assert.ok(
      await images.evaluateAll((imgs) =>
        imgs.every((img) => img.src.startsWith('data:image/webp;base64,')),
      ),
      'flat lays on a simple backdrop should have transparent, standardized previews',
    )
    assert.ok(
      (await images.evaluateAll((imgs) => imgs.map((img) => img.src))).every((photo) =>
        previews.includes(photo),
      ),
    )
    await page.screenshot({ path: `${folder}/390-album-outfit.png` })
    assert.deepEqual(errors, [])
    console.log(
      channel,
      '10 local photos, 8 file hints, 2 category choices, previews match, undo persists',
      elapsed,
      'ms (automation only). A second batch without hints returned a complete personal outfit.',
      items.map((item) => item.color),
    )
  } catch (error) {
    console.log((await sheet.innerText({ timeout: 1200 }).catch(() => '')).slice(0, 500))
    await page.screenshot({ path: `${folder}/390-album-error.png` })
    throw error
  } finally {
    await page.close()
  }
}
async function run(browser, width, height, sample) {
  const page = await browser.newPage({
    viewport: { width, height },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  page.setDefaultTimeout(8000)
  const sheet = page.getByRole('dialog')
  const nav = page.getByRole('navigation')
  const sent = []
  const errors = []
  page.on('pageerror', (e) => errors.push(e.name))
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Parameter not found|status of 422/.test(m.text()))
      console.log('Browser diagnostics', m.text().slice(0, 230))
  })
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol === 'data:') return
    if (url.origin !== root || request.method() === 'POST')
      sent.push([request.method(), url.hostname, url.pathname])
  })
  const shot = async (name) => {
    const overflowing = await page.evaluate(() =>
      [document.documentElement, document.querySelector('.sheet-body')].some(
        (el) => el && el.scrollWidth > el.clientWidth + 1,
      ),
    )
    assert.equal(overflowing, false, `overflow ${name}`)
    await page.screenshot({ path: `${folder}/${width}-${name}.png` })
  }
  const add = () => button(page, '添加单品').click()
  const pick = async (buffer, name) =>
    sheet.getByLabel('选择相册图片').setInputFiles({ buffer, name, mimeType: 'image/png' })
  const save = () => button(sheet, '我有这件，确认入橱').click()
  try {
    await page.goto(root)
    await button(nav, '衣橱').click()
    await add()
    await shot('entry')
    await sheet.getByLabel('描述这件衣服').fill('https://item.taobao.com/item.htm?id=123&token=sample')
    await button(sheet, '读取商品链接').click()
    await button(sheet, '改用商品截图').waitFor()
    await shot('blocked')
    await button(sheet, '改用商品截图').click()
    await pick(sample.listing, 'screenshot.png')
    await button(sheet, '在本机读截图').click()
    const result = sheet.locator('.draft-summary')
    await result.or(sheet.getByRole('alert')).first().waitFor({ timeout: 50000 })
    if (!(await result.isVisible())) throw new Error(await sheet.getByRole('alert').innerText())
    console.log('Local OCR', width, await result.innerText())
    await result.scrollIntoViewIfNeeded()
    await button(sheet, '只保留这张裁剪图').waitFor()
    await shot('reading')
    assert.equal((await stored(page))?.items?.length ?? 0, 0)
    await save()
    await page.getByText('1 件单品', { exact: true }).waitFor()
    await page.reload()
    await button(nav, '衣橱').click()
    const first = (await stored(page)).items[0]
    assert.equal(first.category, '外套')
    assert.equal(first.name, '短外套')
    assert.equal(first.color, '深灰色')
    assert.equal(first.size, 'M')
    assert.equal(first.price, 399)
    assert.equal(first.source.kind, '商品截图')
    assert.equal(first.source.url, 'https://item.taobao.com/item.htm?id=123')
    assert.equal(first.photo, undefined)
    await add()
    await button(sheet, '照片或截图').click()
    await sheet.getByLabel('图片用途').selectOption('单品照')
    await pick(sample.garment, 'photo.png')
    await button(sheet, '用原图').waitFor()
    await button(sheet, '外套').click()
    await shot('cutout')
    await button(sheet, '裁剪图片').click()
    await sheet.getByRole('button', { name: '调整左上角' }).press('ArrowRight')
    await shot('crop')
    await button(sheet, '用这个区域').click()
    await button(sheet, '还原选区').click()
    await save()
    await page.getByText('2 件单品', { exact: true }).waitFor()
    const photo = (await stored(page)).items[0]
    assert.ok(photo.photo?.startsWith('data:image/webp;base64,'))
    assert.equal(photo.source.photoKind, '单品照')
    await add()
    await sheet
      .getByLabel('描述这件衣服')
      .fill(
        '白色衬衫，蓝色牛仔裤，白色运动鞋，灰色卫衣，卡其色风衣，黑色西裤，绿色毛衣，棕色乐福鞋，红色连衣裙，米白针织衫',
      )
    await button(sheet, '本机整理').click()
    const confirm = button(sheet, '确认拥有并加入 10 件')
    await confirm.waitFor()
    await shot('batch10')
    await confirm.click()
    await page.getByText('12 件单品', { exact: true }).waitFor()
    await button(page, /蓝色/).first().click()
    await button(sheet, '围绕它搭配').click()
    await page.getByRole('region', { name: '单品组合' }).waitFor()
    await shot('outfit')
    if (width === 390) {
      await button(nav, '旅行').click()
      await page
        .getByLabel('选择行程截图')
        .setInputFiles({ buffer: sample.itinerary, name: 'itinerary.png', mimeType: 'image/png' })
      await button(page, '在本机读行程').click()
      const apply = button(page, '按这个安排行李')
      await apply.waitFor({ timeout: 50000 })
      assert.equal((await stored(page))?.trip, undefined)
      await shot('itinerary')
      await apply.click()
      await page.waitForFunction(readLocal, 'trip')
      const route = (await stored(page)).trip
      console.log(
        'Local itinerary',
        route.city,
        route.start,
        route.days.map((d) => d.scene),
        route.oneShoe,
      )
      assert.equal(route.city, '杭州')
      assert.equal(route.start, '2027-01-03')
      assert.deepEqual(
        route.days.map((d) => d.scene),
        ['见客', '步行', '聚餐'],
      )
      assert.equal(route.oneShoe, true)
      assert.deepEqual(route.packed, [])
    }
    assert.deepEqual(errors, [])
    assert.deepEqual(sent, [['POST', '127.0.0.1', '/api/product']])
    console.log(
      channel,
      width,
      'OK real screenshot OCR, local cutout, safe URL, 10-item batch, outfit; no external requests',
    )
  } catch (error) {
    await page.screenshot({ path: `${folder}/${width}-error.png` })
    throw error
  } finally {
    await page.close()
  }
}
try {
  const browser = await chromium.launch({ channel, headless: true })
  try {
    const sample = await fixtures(browser)
    await multiPhoto(browser, sample.album)
    for (const [width, height] of [
      [390, 884],
      [1440, 900],
      [320, 568],
    ])
      await run(browser, width, height, sample)
  } finally {
    await browser.close()
  }
} finally {
  await new Promise((resolve) => server.close(resolve))
}
