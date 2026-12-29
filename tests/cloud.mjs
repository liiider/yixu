import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createSite } from '../server/start.ts'

// Use a fresh, synthetic wardrobe. No saved browser login, personal images,
// deployment credentials or AI connection are needed.
const folder = `.local/cloud-${Date.now()}`
await mkdir(folder, { recursive: true })
const channel = process.env.YIXU_BROWSER ?? 'msedge'
const live = process.env.YIXU_TEST_ORIGIN
if (live && (!live.startsWith('https://') || new URL(live).origin !== live))
  throw new Error('Expected a dedicated HTTPS origin')
const site = live ? null : createSite({ cloud: { database: `${folder}/test.sqlite` } })
if (site) await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve))
const root = live ?? `http://127.0.0.1:${site.address().port}`
const user = `try_${randomBytes(12).toString('hex')}`
const password = randomBytes(24).toString('base64url')
const button = (scope, name) => scope.getByRole('button', { name, exact: typeof name === 'string' })
const go = (page, name) => button(page.getByRole('navigation'), name).click()
const dialog = (page) => page.getByRole('dialog')
const close = (page) => button(dialog(page), '关闭').click()
const cloud = (page) => button(page, '衣橱同步')
const details = []
const faults = []
let stage = 'start'
console.log(folder)
const browser = await chromium.launch({ channel, headless: true })
let offlineProfile
async function device(width) {
  const options = {
    viewport: { width, height: width < 500 ? 844 : 900 },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
  }
  const context =
    !live && width === 1280
      ? await chromium.launchPersistentContext(`${folder}/offline`, { ...options, channel, headless: true })
      : await browser.newContext(options)
  if (!live && width === 1280) offlineProfile = context
  const page = await context.newPage()
  page.setDefaultTimeout(live ? 40000 : 12000)
  page.on('pageerror', (error) => faults.push(error.name))
  page.on('request', (req) => {
    if (req.method() !== 'POST') return
    const path = new URL(req.url()).pathname
    if (!['/api/identity', '/api/cloud'].includes(path)) return faults.push('unexpected POST')
    const body = req.postDataJSON()
    if (
      path === '/api/cloud' &&
      (/device-only|apiKey|weather|"profile"|password/.test(req.postData()) ||
        (body.action === 'push' && req.postData().includes('base64,')))
    )
      faults.push('unexpected payload')
    details.push({ width, action: body.action })
  })
  page.on('response', (res) => {
    if (res.request().method() === 'POST' && !res.ok())
      faults.push([res.request().postDataJSON().action, res.status()])
  })
  await page.goto(root)
  await page.locator('[aria-busy=false]').waitFor()
  return page
}

async function state(page) {
  return page.evaluate(async () => {
    const request = (req) =>
      new Promise((resolve, reject) => {
        req.onsuccess = () => resolve(req.result)
        req.onerror = () => reject(req.error)
      })
    const db = await request(indexedDB.open('yixu-local-v1'))
    try {
      const tx = db.transaction('user')
      const [data, link] = await Promise.all(
        ['data', 'sync'].map((key) => request(tx.objectStore('user').get(key))),
      )
      return {
        synced: link?.base?.revision,
        personal: data?.profile.name,
        items: await Promise.all(
          (data?.items ?? []).map(async ({ name, id, photo }) => ({
            id,
            name,
            size: photo ? atob(photo.split(',')[1]).length : 0,
            image: photo
              ? Array.from(
                  new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(photo))),
                ).join('-')
              : null,
          })),
        ),
      }
    } finally {
      db.close()
    }
  })
}
async function checkLayout(page, name) {
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector('.sheet-body')].some(
      (el) => el && el.scrollWidth > el.clientWidth + 1,
    ),
  )
  assert.equal(overflow, false, `overflow ${name}`)
  await page.screenshot({ path: `${folder}/${name}.png` })
}
async function enter(page, register = false) {
  await go(page, '我的')
  await button(page, '登录同步').click()
  const sheet = dialog(page)
  if (register) await button(sheet, '创建账号').click()
  const size = String(page.viewportSize().width)
  await checkLayout(page, register ? '390-register' : `${size}-login`)
  await sheet.getByLabel('衣序账号', { exact: true }).fill(user)
  await sheet.getByLabel('密码', { exact: true }).fill(password)
  await button(sheet, register ? '创建并同步' : '登录并同步').click()
  await sheet.getByText('衣橱已同步', { exact: true }).waitFor()
  const session = (await page.context().cookies(root)).find((cookie) => cookie.name.endsWith('yixu-closet'))
  assert.ok(session?.httpOnly && session.sameSite === 'Strict' && (!live || session.secure))
  await checkLayout(page, `${size}-synced`)
  await close(page)
}
async function addText(page, text) {
  await go(page, '衣橱')
  await button(page, '添加单品').click()
  const sheet = dialog(page)
  await sheet.getByLabel('描述这件衣服').fill(text)
  await button(sheet, '本机整理').click()
  await button(sheet, '我有这件，确认入橱').click()
  await sheet.waitFor({ state: 'hidden' })
  await page.locator('[data-saving=false]').waitFor()
}
async function refresh(page) {
  await go(page, '我的')
  await cloud(page).click()
  const sheet = dialog(page)
  const pull = page.waitForResponse(
    (res) => res.url() === `${root}/api/cloud` && res.request().postDataJSON().action === 'pull',
  )
  await button(sheet, '立即同步').click()
  await pull
  await sheet.getByText('衣橱已同步', { exact: true }).waitFor()
  await close(page)
}
async function remove(page, name) {
  await go(page, '衣橱')
  await button(page, new RegExp(`^${name}`)).click()
  await button(dialog(page), '移除单品').click()
  await button(dialog(page), '确认移除').click()
  await dialog(page).waitFor({ state: 'hidden' })
  await page.locator('[data-saving=false]').waitFor()
}
async function exit(page) {
  await go(page, '我的')
  await cloud(page).click()
  await button(dialog(page), '退出登录').click()
  await dialog(page).waitFor({ state: 'hidden' })
  assert.equal((await state(page)).items.length, 0)
}
async function addAlbum(page) {
  const scene = await browser.newPage({ viewport: { width: 720, height: 720 } })
  await scene.goto(root)
  const titles = [
    '深灰夹克',
    '浅灰针织衫',
    '靛蓝牛仔裤',
    '灰白德训鞋',
    '驼色风衣',
    '白色衬衫',
    '深咖西装裤',
    '黑色乐福鞋',
    '橄榄绿防雨夹克',
    '米白条纹衬衫',
  ]
  const files = []
  for (const [index, name] of titles.slice(0, live ? 2 : 10).entries()) {
    const url = `${root}/looks/${['core', 'date', 'relaxed'][Math.floor(index / 4)]}.webp`
    await scene.setContent(
      `<style>body{margin:0}img{width:1440px;height:1440px;position:absolute;top:${index % 4 < 2 ? '0' : '-720px'};left:${index % 2 ? '-720px' : '0'}}</style><img src="${url}" alt="单品照">`,
    )
    await scene.locator('img').evaluate((img) => img.decode())
    files.push({ name: `${name}.png`, mimeType: 'image/png', buffer: await scene.screenshot() })
  }
  await scene.close()
  await go(page, '衣橱')
  await button(page, '添加单品').click()
  const sheet = dialog(page)
  await button(sheet, '照片或截图').click()
  await sheet.getByLabel('选择相册图片').setInputFiles(files)
  await button(sheet, '每张一件，在本机挑选品类').click()
  await sheet.getByLabel(/预览小图一起/).check()
  await button(sheet, `确认拥有并加入 ${files.length} 件`).click()
  await sheet.waitFor({ state: 'hidden' })
  await page.locator('[data-saving=false]').waitFor()
  const initial = (await state(page)).items
  assert.equal(initial.length, files.length)
  assert.ok(initial.every((item) => item.size > 0))
  assert.equal(new Set(initial.map((item) => item.image)).size, initial.length)
  return initial
}
try {
  assert.equal((await (await fetch(`${root}/api/capabilities`)).json()).cloud, true)
  stage = 'guest wardrobe'
  const a = await device(390)
  const initial = await addAlbum(a)
  const bytes = initial.map((item) => item.size)
  console.log(
    channel,
    initial.length,
    'local photos (bytes)',
    Math.min(...bytes),
    Math.round(bytes.reduce((a, b) => a + b) / bytes.length),
    Math.max(...bytes),
  )
  await go(a, '我的')
  await a.getByLabel('称呼').fill('device-only')
  await a.locator('[data-saving=false]').waitFor()
  await a.reload()
  await a.locator('[aria-busy=false]').waitFor()
  assert.deepEqual((await state(a)).items, initial)
  assert.equal(details.length, 0)
  stage = 'register and upload'
  await enter(a, true)
  assert.equal(details.filter((e) => e.action === 'upload').length, initial.length)
  stage = 'merge second guest'
  const b = await device(1280)
  await addText(b, '白色棉质连衣裙，M 码')
  const guest = (await state(b)).items[0]
  await enter(b)
  const restored = await state(b)
  assert.deepEqual(restored.items, [guest, ...initial])
  assert.equal(restored.personal, '')
  await go(b, '衣橱')
  await checkLayout(b, 'desktop-restored')
  const renders = b.locator('.garment-photo')
  await renders.first().waitFor()
  assert.ok(await renders.evaluateAll((nodes) => nodes.every((img) => img.naturalWidth > 0)))
  stage = 'sync to first device'
  await refresh(a)
  assert.deepEqual((await state(a)).items, restored.items)
  assert.equal((await state(a)).personal, 'device-only')
  stage = 'offline edit'
  if (offlineProfile) await b.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
  await b.context().setOffline(true)
  await addText(b, '米色长裤，L 码')
  assert.equal((await state(b)).items.length, initial.length + 2)
  await b.getByText('已存本机，联网后继续', { exact: true }).waitFor()
  if (offlineProfile) {
    stage = 'reopen offline'
    const before = await state(b)
    const offline = await b.reload()
    assert.equal(offline.fromServiceWorker(), true)
    await b.locator('[aria-busy=false]').waitFor()
    await go(b, '衣橱')
    await b.getByText('已存本机，联网后继续', { exact: true }).waitFor()
    assert.deepEqual(await state(b), before)
    await checkLayout(b, 'offline-reload')
    console.log(channel, 'offline PWA reload kept pending changes and all photos')
  }
  stage = 'remove while other offline'
  await remove(a, initial[0].name)
  await a.getByText('衣橱已同步', { exact: true }).waitFor()
  stage = 'reconnect'
  await b.context().setOffline(false)
  await b.getByText('衣橱已同步', { exact: true }).waitFor()
  await refresh(a)
  const final = await state(a)
  assert.equal(final.items.length, initial.length + 1)
  assert.ok(!final.items.some((row) => row.id === initial[0].id))
  assert.deepEqual(final.items, (await state(b)).items)
  assert.equal(details.filter((e) => e.action === 'upload').length, initial.length)
  await go(a, '衣橱')
  await checkLayout(a, '390-merged')
  stage = 'logout and fresh restore'
  const tab = await b.context().newPage()
  await tab.goto(root)
  await tab.locator('[aria-busy=false]').waitFor()
  await go(tab, '衣橱')
  await tab.getByText('衣橱已同步', { exact: true }).waitFor()
  await exit(b)
  await button(tab.getByRole('navigation'), '今日').and(tab.locator('[aria-current="page"]')).waitFor()
  await go(tab, '衣橱')
  await tab.getByText('从手边的一件开始').waitFor()
  await tab.close()
  await b.reload()
  await b.locator('[aria-busy=false]').waitFor()
  assert.equal((await state(b)).items.length, 0)
  const c = await device(360)
  await enter(c)
  assert.deepEqual((await state(c)).items, final.items)
  await checkLayout(c, '360-logged-in')
  stage = 'remove synthetic test records'
  for (const item of final.items) await remove(c, item.name)
  await c.getByText('衣橱已同步', { exact: true }).waitFor()
  await refresh(a)
  assert.equal((await state(a)).items.length, 0)
  await exit(a)
  await exit(c)
  assert.deepEqual(faults, [])
  console.log(
    channel,
    'passed • 3 isolated devices, photo digests match, offline reconciliation, deletion, private session, logout',
    details.length,
    'requests',
  )
} catch (error) {
  console.error(
    'Failed at',
    stage,
    String(error.message).replaceAll(password, '[redacted]').slice(0, 330),
    JSON.stringify(faults.slice(-5)),
    details.slice(-4),
  )
  process.exitCode = 1
} finally {
  await offlineProfile?.close()
  await browser.close()
  site?.close()
}
