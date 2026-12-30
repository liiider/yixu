import { strict as assert } from 'node:assert'
import { mkdir, readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:4826'
const path = '.local/mvp-looks'
const run = `${path}/screenshot-${Date.now()}`
const input = await readFile(`${path}/piece-01.jpg`)
const browser = await chromium.launch({ channel: 'msedge', headless: true })
await mkdir(run)
console.log(run)
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  serviceWorkers: 'block',
})
const shot = (name) => page.screenshot({ path: `${run}/${name}.png`, animations: 'disabled' })
const button = (name) => page.getByRole('button', { name, exact: true })
const requests = []
const bad = []
try {
  // Synthetic shopping chrome surrounds the public flat photo. No live order data.
  await page.setContent(
    '<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:15px/1.6 sans-serif;margin:0}header,p{padding:12px 20px}img{width:100%;height:520px;object-fit:contain;background:#f5f6f9}</style><header>模拟商品页 · 截图测试</header><img alt="商品主图"><p>灰色短夹克<br>颜色已选 · 灰色<br>尺码选项　S　 M　 L</p>',
  )
  await page.locator('img').evaluate(
    async (node, src) => {
      node.src = src
      await node.decode()
    },
    `data:image/jpeg;base64,${input.toString('base64')}`,
  )
  const demo = await shot('fixture')
  page.on('pageerror', (e) => bad.push(e.message.slice(0, 65)))
  page.on('request', (r) => {
    if (new URL(r.url()).origin !== base) bad.push('external request')
    if (r.url().includes('/api/')) {
      if (/private-token|tb\.cn|taobao|tmall|淘宝/.test(r.postData() ?? '')) bad.push('shared link leak')
      requests.push(r.url().split('/').at(-1))
    }
  })
  await page.goto(`${base}/?looks`)
  await page.locator('dialog .look-input').waitFor()
  await shot('empty')
  await button('商品链接').click()
  await page
    .getByLabel('商品链接', { exact: true })
    .fill('【淘宝】分享示例 https://e.tb.cn/h.test?code=private-token')
  await page.getByText(/链接无法读取/).waitFor()
  assert.equal(await button('用这件找穿搭').count(), 0)
  await shot('share')
  const picker = page.waitForEvent('filechooser')
  await button('上传商品截图').click()
  await (await picker).setFiles({ name: 'selection.png', mimeType: 'image/png', buffer: demo })
  await button('裁剪').click()
  await page.locator('.photo-crop').waitFor()
  const box = await page.locator('.photo-crop').boundingBox()
  const handle = await button('调整右下角').boundingBox()
  await page.mouse.move(handle.x + 22, handle.y + 22)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.945, box.y + box.height * 0.68, { steps: 6 })
  await page.mouse.up()
  await shot('crop')
  await button('用这个区域').click()
  await page.getByAltText('选中的单品').waitFor()
  await shot('cropped')
  assert.equal(requests.filter((r) => r.startsWith('look-') || r === 'product').length, 0)
  const found = page.waitForRequest((r) => r.url().endsWith('/api/look-search'), { timeout: 110000 })
  await button('用这件找穿搭').click()
  const query = (await found).postDataJSON()
  assert.equal(query.features.kind, '夹克')
  assert.equal(query.features.color, '灰')
  assert.equal(query.product, undefined)
  console.log('截图识别', query)
  await page.locator('.look-result .look-picture img').waitFor({ timeout: 180000 })
  await page.locator('.look-result .look-picture img').evaluate((i) => i.decode())
  assert.equal(await page.locator('.look-heading h3').innerText(), '如果有这件')
  assert.equal(await page.locator('.look-source span').innerText(), '相似穿法')
  const keep = page.getByRole('checkbox', { name: '保留商品截图' })
  assert.equal(await keep.isChecked(), false)
  await shot('look')
  const reference = await page.getByRole('link', { name: '原图' }).getAttribute('href')
  await button('我有这件，加入衣橱').click()
  await keep.waitFor({ state: 'hidden' })
  assert.equal(await page.getByRole('link', { name: '原图' }).getAttribute('href'), reference)
  await page.waitForFunction(async () => {
    const db = await new Promise((resolve, reject) => {
      const open = indexedDB.open('yixu-local-v1', 1)
      open.onsuccess = () => resolve(open.result)
      open.onerror = () => reject(open.error)
    })
    const result = await new Promise((resolve, reject) => {
      const get = db.transaction('user').objectStore('user').get('data')
      get.onsuccess = () => resolve(get.result)
      get.onerror = () => reject(get.error)
    })
    db.close()
    return (
      result?.items.length === 1 && !result.items[0].photo && !JSON.stringify(result).includes('data:image')
    )
  })
  await button('关闭').click()
  await button('从一件找穿搭').click()
  await page.locator('.look-input').waitFor()
  await page.evaluate((text) => {
    const transfer = new DataTransfer()
    const file = new File([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))], 'screenshot.png', {
      type: 'image/png',
    })
    transfer.items.add(file)
    document.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }),
    )
  }, demo.toString('base64'))
  await page.getByAltText('选中的单品').waitFor()
  await shot('paste')
  await button('关闭').click()
  await shot('today')
  assert.equal(requests.filter((v) => v === 'look-piece').length, 1)
  assert.deepEqual(bad, [])
  console.log('截图入口通过，未上传分享文字，手动确认后仅保存了单品信息')
} finally {
  await browser.close()
}
