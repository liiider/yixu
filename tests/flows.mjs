import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const channel = process.env.YIXU_BROWSER ?? 'msedge'
const dir = `.local/flows-${Date.now()}`
await mkdir(dir, { recursive: true })
const library = {
  checked: new Date().toISOString(),
  notices: [],
  articles: [],
  open: [],
  brand: [],
  stale: false,
}
const button = (parent, name) => parent.getByRole('button', { name, exact: typeof name === 'string' })
const field = (parent, label) => parent.getByLabel(label, { exact: true })
const click = async (parent, name) => button(parent, name).click()

async function flows(browser, width, height) {
  const context = await browser.newContext({
    viewport: { width, height },
    locale: 'zh-CN',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/api/library*', (r) => r.fulfill({ json: library }))
  await page.route('**/api/capabilities', (r) =>
    r.fulfill({
      json: { assistant: false, render: true, provider: 'mock.example', sync: false, brand: false },
    }),
  )
  const dialog = page.getByRole('dialog')
  const stage = page.getByRole('region', { name: '单品组合' })
  const nav = page.getByRole('navigation')
  const goto = async (name) => click(nav, name)
  const input = async (label, value) => field(dialog, label).fill(value)
  const shut = async () => click(dialog, '关闭')
  try {
    await page.goto(server.resolvedUrls.local[0])
    await page.locator('[aria-busy=false]').waitFor()
    await click(stage, /牛仔裤/)
    await click(dialog, '锁定')
    await click(page, '换一套')
    await button(stage, /牛仔裤，已锁定/).waitFor()
    await click(page, '撤销')
    await button(stage, /灰针织/).waitFor()
    await click(page, '询问衣序 AI')
    await input('告诉衣序', '保留裤子，换件上衣')
    await click(dialog, '发送')
    await dialog.getByText(/已将上装换成/).waitFor()
    await shut()
    assert.equal(await button(stage, /灰针织/).count(), 0)
    await button(stage, /牛仔裤，已锁定/).waitFor()
    await click(page, '询问衣序 AI')
    await click(dialog, '撤销')
    await shut()
    await button(stage, /灰针织/).waitFor()
    await click(page, '查看模特示意')
    await page.getByRole('img', { name: '冷调简约模特' }).waitFor()
    await page.screenshot({ path: `${dir}/${width}-model.png` })
    await click(page, '查看单品组合')
    await click(page, /天气与场合/)
    await input('城市', '杭州')
    await input('温度 °C', '13')
    await click(dialog, '开始新搭配')
    assert.equal(await button(stage, /已锁定/).count(), 0)
    await goto('衣橱')
    await click(page, '挑选基础款')
    for (const name of [
      '短外套',
      '灰针织',
      '牛仔裤',
      '德训鞋',
      '白衬衫',
      '西装裤',
      '乐福鞋',
      '防雨夹克',
      '跑鞋',
    ])
      await click(dialog, name)
    await click(dialog, /确认拥有并入橱/)
    await page.getByText('9 件单品', { exact: true }).waitFor()
    await click(page, '添加单品')
    await click(dialog, '照片或截图')
    await field(dialog, '图片用途').selectOption({ label: '单品照' })
    await field(dialog, '选择相册图片').setInputFiles('public/icon-192.png')
    await dialog.getByAltText('本次上传预览').waitFor()
    await button(dialog, '移除本机照片').waitFor()
    await dialog.getByText('手动填写单品资料').click()
    await input('单品名称', '米色衬衫')
    await input('颜色', '米色')
    await click(dialog, '我有这件，确认入橱')
    await page.getByText('10 件单品', { exact: true }).waitFor()
    await page.reload()
    await page.locator('[aria-busy=false]').waitFor()
    await button(page, /天气与场合，杭州/).waitFor()
    await goto('衣橱')
    await page.getByRole('searchbox').fill('米色')
    await click(page, /^米色衬衫/)
    await click(dialog, '设为合身参照')
    await field(dialog, '成衣量法').selectOption({ label: '成衣围度' })
    await field(dialog, '肩型').selectOption({ label: '正肩' })
    await input('肩宽 cm', '46')
    await input('胸围 cm', '112')
    await input('衣长 cm', '73')
    await click(dialog, '保存修改')
    await goto('买不买')
    await page.getByText('手动填写商品资料').click()
    await field(page, '商品名称').fill('蓝色正肩衬衫')
    await field(page, '颜色').fill('蓝色')
    await field(page, '价格 ¥').fill('699')
    await page.getByText(/调整场合和预算/).click()
    await field(page, '预期用途').selectOption({ label: '通勤' })
    await field(page, '本次预算 ¥').fill('800')
    await page.getByText('成衣实测与尺码表', { exact: true }).click()
    await field(page, '成衣量法').selectOption({ label: '成衣围度' })
    await field(page, '肩型').selectOption({ label: '正肩' })
    await field(page, '肩宽 cm').fill('47')
    await field(page, '胸围 cm').fill('116')
    await field(page, '衣长 cm').fill('76')
    await click(page, '对比这件商品')
    assert.equal(await page.getByText('多 1 cm', { exact: true }).isVisible(), false)
    await page.getByText('查看尺寸依据').click()
    for (const label of ['多 1 cm', '多 4 cm', '多 3 cm', '建议暂缓'])
      await page.getByText(label, { exact: true }).waitFor()
    await page.getByText('购前每次成本估算', { exact: true }).click()
    await page.getByText('¥69.90 / 次', { exact: true }).waitFor()
    await click(page, '已下单，加入待收货')
    await click(page, /蓝色正肩衬衫/)
    await click(dialog, '已退货')
    await goto('旅行')
    await page.getByText('调整目的地、日期和天数').click()
    await field(page, '目的地').fill('杭州')
    await page.getByLabel('只带一双鞋', { exact: true }).check()
    const packing = page.getByRole('complementary')
    const packed = await packing.locator('.pack-row input').all()
    assert.ok(packed.length >= 4)
    for (const check of packed) await check.check()
    await click(page, '已出发，只用已带衣物')
    await page.getByText('旅途中', { exact: true }).waitFor()
    await goto('旅行')
    await click(page, '结束行程')
    await goto('我的')
    await field(page, '称呼').fill('小禾')
    await goto('今日')
    await button(stage, /牛仔裤/).waitFor()
    await click(stage, /牛仔裤/)
    await page.screenshot({ path: `${dir}/${width}-action.png` })
    await click(dialog, '这件在洗')
    await goto('衣橱')
    await field(page, '可穿状态').selectOption({ label: '待洗' })
    await page.getByText('1 件单品', { exact: true }).waitFor()
    await goto('今日')
    await click(page, '查看模特示意')
    await page.getByText(/配色线稿/).waitFor()
    const request = page.waitForRequest('**/api/render')
    let release
    const suspended = new Promise((resolve) => {
      release = resolve
    })
    await page.route('**/api/render', async (r) => {
      await suspended
      await r.fulfill({ json: { image: 'data:image/png;base64,ZmFrZQ==' } })
    })
    await click(page, '生成示意')
    await click(dialog, '同意并生成')
    await request
    await click(page, '换一套')
    release()
    await stage.waitFor()
    assert.equal(await page.getByRole('img', { name: '本套搭配的 AI 模特示意' }).count(), 0)
    await goto('我的')
    await page.getByText('隐私与数据', { exact: true }).click()
    await click(page, '清除本机全部资料')
    await click(dialog, '清除本机资料')
    await goto('衣橱')
    await page.getByText('0 件单品', { exact: true }).waitFor()
    assert.deepEqual(errors, [])
    console.log(
      channel,
      width,
      'passed: lock, chat, undo, capture, persistence, fit, cost, return, travel, stale generation, erase',
    )
  } catch (e) {
    console.error('Failure artifact:', dir, 'errors:', errors)
    await page.screenshot({ path: `${dir}/${width}-failure.png` })
    throw e
  } finally {
    await context.close()
  }
}
try {
  const browser = await chromium.launch({ channel, headless: true })
  try {
    await flows(browser, 1440, 900)
    await flows(browser, 390, 884)
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
