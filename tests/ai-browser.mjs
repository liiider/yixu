import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { createSite } from '../server/start.ts'

// Browser cookie, dialog and storage checks use disposable credentials and a local model stub.
const secret = randomUUID()
const native = globalThis.fetch
const requests = []
globalThis.fetch = async (url, init) => {
  if (new URL(url).hostname !== 'api.openai.com') return native(url, init)
  assert.ok(new Headers(init.headers).get('Authorization') === `Bearer ${secret}`)
  if (init.method === 'GET') return Response.json({ id: 'gpt-5.4-mini' })
  const body = JSON.parse(init.body)
  requests.push({
    detail: body.messages[1].content[1].image_url.detail,
    prompt: body.messages[0].content.includes('看领口'),
  })
  return Response.json({
    choices: [
      {
        message: {
          content: JSON.stringify({
            kind: '单品照',
            items: [{ category: '上装', name: '衬衫', color: '白色' }],
          }),
        },
      },
    ],
  })
}
const server = createSite()
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const root = `http://127.0.0.1:${server.address().port}`
const browser = await chromium.launch({ headless: true, channel: process.env.YIXU_BROWSER ?? 'msedge' })
const folder = `.local/ai-${Date.now()}`
await mkdir(folder, { recursive: true })
console.log(folder)
const btn = (scope, name) => scope.getByRole('button', { name, exact: true })
async function check(width) {
  const context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width, height: width < 400 ? 812 : 930 },
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  const errors = []
  const hasCredential = []
  page.setDefaultTimeout(7500)
  page.on('pageerror', (e) => errors.push(e.name))
  page.on('request', (req) => {
    if (req.postData()?.includes(secret)) hasCredential.push(new URL(req.url()).pathname)
  })
  const shot = async (name) => {
    assert.equal(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth > innerWidth + 1 ||
          Array.from(document.querySelectorAll('dialog[open] .sheet-body')).some(
            (n) => n.scrollWidth > n.clientWidth + 1,
          ),
      ),
      false,
    )
    await page.screenshot({ path: `${folder}/${width}-${name}.png`, animations: 'disabled' })
  }
  try {
    await page.goto(root)
    await btn(page.getByRole('navigation'), '我的').click()
    const config = page.getByRole('dialog', { name: 'AI 设置' })
    await shot('profile')
    await btn(page, 'AI 设置').click()
    await config.getByText('仅用本机识别', { exact: true }).waitFor()
    await shot('settings')
    await config.getByLabel('图片精细度').selectOption('auto')
    await config.getByText('自定义提示词').click()
    await config.getByLabel('衣物识别提示词').fill('看领口')
    await config.getByLabel('衣物识别提示词').scrollIntoViewIfNeeded()
    await shot('prompts')
    await config.getByLabel('个人 OpenAI 密钥').fill(secret)
    await btn(config, '验证并连接').click()
    await config.getByRole('status').waitFor()
    assert.ok(!(await config.getByLabel('个人 OpenAI 密钥').inputValue()))
    assert.equal((await page.evaluate(() => document.cookie)).length, 0)
    const cookie = (await context.cookies())[0]
    assert.ok(cookie?.httpOnly && cookie.sameSite === 'Strict' && !cookie.value.includes(secret))
    await shot('connected')
    await btn(config, '完成').click()
    await btn(page.getByRole('navigation'), '衣橱').click()
    await btn(page, '添加单品').click()
    const editor = page.getByRole('dialog', { name: '添加单品' })
    await btn(editor, '照片或截图').click()
    await editor.getByLabel('选择相册图片').setInputFiles('public/looks/core.webp')
    await btn(editor, '同意并在线识别').waitFor()
    await btn(editor, 'AI 设置').click()
    await btn(config, '关闭').click()
    await btn(editor, '同意并在线识别').click()
    await editor.locator('.draft-summary').waitFor()
    assert.deepEqual(requests.at(-1), { detail: 'auto', prompt: true })
    assert.deepEqual(hasCredential, ['/api/ai-session'])
    assert.ok(!(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).includes(secret))
    const other = await context.newPage()
    await other.goto(root)
    await btn(other.getByRole('navigation'), '我的').click()
    await btn(other, 'AI 设置').click()
    await other.getByText('仅用本机识别', { exact: true }).waitFor()
    await other.close()
    await btn(editor, '关闭').click()
    await btn(page.getByRole('navigation'), '我的').click()
    await btn(page, 'AI 设置').click()
    await btn(config, '断开个人 AI').click()
    await config.getByRole('status').waitFor()
    assert.equal((await context.cookies()).length, 0)
    assert.deepEqual(errors, [])
    console.log('AI browser passed', width)
  } finally {
    await context.close()
  }
}
try {
  for (const width of [390, 1366, 320]) await check(width)
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
  globalThis.fetch = native
}
