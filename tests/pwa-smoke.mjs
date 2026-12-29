import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createSite } from '../server/start.ts'

// Verify the built app on loopback without touching a user's browser profile.
const channel = process.env.YIXU_BROWSER ?? 'msedge'
const server = createSite()
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
try {
  const origin = `http://127.0.0.1:${server.address().port}`
  const health = await fetch(`${origin}/api/capabilities`)
  assert.equal(health.headers.get('cache-control'), 'no-store')
  assert.equal((await health.json()).sync, false)
  for (const path of ['/.env', '/.local/yixu.sqlite', '/server/start.ts', '/docs/PRD.md']) {
    assert.equal((await fetch(origin + path)).status, 404)
  }
  // Chromium does not allow installation in a private browser context.
  const profile = resolve('.local', `pwa-${Date.now()}`)
  await mkdir(profile, { recursive: true })
  const context = await chromium.launchPersistentContext(profile, { channel, headless: true })
  try {
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    const entry = await page.goto(origin)
    assert.equal(entry.status(), 200)
    assert.match(entry.headers()['content-security-policy'], /frame-ancestors 'none'/)
    const heading = page.getByRole('heading', { level: 1, name: '衣序 Yixu' })
    await heading.waitFor({ timeout: 10000 })
    await page.waitForFunction(
      async () => {
        const registration = await navigator.serviceWorker.getRegistration()
        return registration?.active?.state === 'activated' && navigator.serviceWorker.controller != null
      },
      undefined,
      { timeout: 15000 },
    )

    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
      await (await fetch('/')).text()
    })
    await page.getByRole('button', { name: '衣橱', exact: true }).click()
    await page.getByRole('button', { name: '挑选基础款', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: '灰针织', exact: true }).click()
    await dialog.getByRole('button', { name: /确认拥有并入橱/ }).click()
    await page.getByText('1 件单品', { exact: true }).waitFor()
    const sample = await context.newPage()
    await sample.setContent('<p style="font:44px Arial;width:530px;padding:25px">White Oxford Shirt</p>')
    const buffer = await sample.locator('p').screenshot()
    await sample.close()
    async function scan() {
      await page.getByRole('button', { name: '添加单品', exact: true }).click()
      await dialog.getByRole('button', { name: '照片或截图', exact: true }).click()
      await dialog
        .getByLabel('选择相册图片')
        .setInputFiles({ buffer, mimeType: 'image/png', name: 'clip.png' })
      await dialog.getByRole('button', { name: '在本机读截图' }).click()
      await dialog.getByRole('heading', { name: '牛津纺衬衫' }).waitFor({ timeout: 30000 })
      await dialog.getByRole('button', { name: '关闭', exact: true }).click()
    }
    await scan()
    await context.setOffline(true)
    const offline = await page.reload()
    assert.equal(offline?.fromServiceWorker(), true)
    await heading.waitFor({ timeout: 10000 })
    await page
      .getByRole('region', { name: '单品组合' })
      .getByRole('button', { name: '灰针织', exact: true })
      .waitFor({ timeout: 5000 })
    await page.getByRole('button', { name: '换一套' }).click()
    await page.getByRole('status').waitFor()
    for (const status of ['待洗', '可穿', '收纳', '可穿']) {
      await page.getByRole('button', { name: '衣橱', exact: true }).click()
      const item = page.getByRole('button', { name: /灰针织/ })
      await item.click()
      await dialog.getByRole('button', { name: status, exact: true }).click()
      await dialog.waitFor({ state: 'hidden' })
      const reload = await page.reload()
      assert.equal(reload?.fromServiceWorker(), true)
      await page.getByRole('button', { name: '衣橱', exact: true }).click()
      await page.getByLabel('可穿状态', { exact: true }).selectOption(status)
      await item.waitFor({ timeout: 5000 })
    }
    await scan()
    await page.getByText('离线', { exact: true }).waitFor()
    const add = page.getByRole('button', { name: '添加单品', exact: true })
    await add.focus()
    await page.keyboard.press('Enter')
    await dialog.waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await add.evaluate((el) => el === document.activeElement))
    await add.click()
    await dialog.getByLabel('描述这件衣服').fill('天蓝衬衫 M码 399元')
    await dialog.getByRole('button', { name: '本机整理' }).click()
    await dialog.getByRole('button', { name: '暂存文字，稍后继续' }).click()
    const saved = await page.reload()
    assert.equal(saved?.fromServiceWorker(), true)
    await page.getByRole('button', { name: /继续整理.*衬衫/ }).click()
    assert.equal(await dialog.getByLabel('标码', { exact: true }).inputValue(), 'M')
    await dialog.getByRole('button', { name: '我有这件，确认入橱' }).click()
    await page.getByText('2 件单品', { exact: true }).waitFor()
    await page.locator('[data-saving=false]').waitFor()
    assert.equal(await page.evaluate(() => sessionStorage.getItem('yixu:entry-v1')), null)
    await page.keyboard.press('Control+z')
    await page.getByText('1 件单品', { exact: true }).waitFor()
    const paths = await page.evaluate(async () => {
      const cache = await caches.open('yixu-ocr-v7')
      return (await cache.keys()).map((req) => new URL(req.url).pathname).sort()
    })
    assert.deepEqual(paths, [
      '/ocr-v7/chi_sim.traineddata.gz',
      '/ocr-v7/core.js',
      '/ocr-v7/eng.traineddata.gz',
      '/ocr-v7/worker.js',
    ])
    await context.setOffline(false)
    await page.getByText('离线', { exact: true }).waitFor({ state: 'hidden' })
    const client = await context.newCDPSession(page)
    const { manifest, errors: manifestErrors } = await client.send('Page.getAppManifest')
    assert.deepEqual(manifestErrors, [])
    // Chromium versions differ in whether CDP serializes DisplayMode as an enum.
    assert.match(manifest.display, /^(standalone|kStandalone)$/)
    const raw = await page.request.get(new URL('/manifest.webmanifest', page.url()).href)
    assert.equal((await raw.json()).display, 'standalone')
    const { installabilityErrors } = await client.send('Page.getInstallabilityErrors')
    assert.deepEqual(installabilityErrors, [])

    assert.deepEqual(errors, [])
    console.log(
      `${channel}: installability, 6 offline reloads, draft, focus, undo, online and offline OCR passed`,
    )
  } finally {
    await context.close()
  }
} finally {
  await new Promise((resolve) => server.close(resolve))
}
