// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { click, defaultRequest, entries, exampleProduct, go, input, modal, mount } from './render'
import { readLocal } from '../src/services/persistence'
import { readScreenshot } from '../src/services/ocr'
import { initialData } from '../src/domain/defaults'
import { exampleLook } from './fixtures'

vi.mock('../src/services/ocr', () => ({ readScreenshot: vi.fn() }))
const image = 'data:image/jpeg;base64,YWJj'
const screenshot = new File(['example'], 'screenshot.jpg', { type: 'image/jpeg' })
function preview() {
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 32, height: 32, close: vi.fn() }))
  const data = new Uint8ClampedArray(32 * 32 * 4).fill(50)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
    fillRect: vi.fn(),
    getImageData: () => ({ data }),
  } as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(image)
}
async function start() {
  await mount()
  go('衣橱')
  click('添加单品')
}
test('退出系统选图器后保留抽屉和当前草稿', async () => {
  await start()
  input('描述这件衣服', '白色衬衫', modal())
  click('本机整理', modal())
  click('照片或截图', modal())
  fireEvent(modal().getByLabelText('选择相册图片'), new Event('cancel', { bubbles: true }))
  expect(modal().getByDisplayValue('衬衫')).toBeTruthy()
})

test('同一张已选图片可以改用途，识别前裁剪和更换不会自动发送，取消保存后原图不留存', async () => {
  preview()
  await start()
  click('照片或截图', modal())
  fireEvent.change(modal().getByLabelText('选择相册图片'), { target: { files: [screenshot] } })
  await modal().findByAltText('本次上传预览')
  input('图片用途', '单品照', modal())
  expect(modal().getByText('移除本机照片')).toBeTruthy()
  input('图片用途', '商品截图', modal())
  expect(modal().queryByText('移除本机照片')).toBeNull()
  expect(modal().getByAltText('本次上传预览')).toBeTruthy()
  click('裁剪图片', modal())
  fireEvent.click(await modal().findByText('取消裁剪'))
  click('上装', modal())
  click('我有这件，确认入橱', modal())
  await waitFor(async () => expect((await readLocal())?.items[0]?.name).toBe('上装'))
  expect((await readLocal())?.items[0].photo).toBeUndefined()
  expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('recognize'))).toBe(false)
})
test('相册多选逐张发送，部分失败可就地补品类，未同意绝不保留图片', async () => {
  preview()
  let count = 0
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (!String(url).includes('recognize')) return defaultRequest(url)
    count++
    if (count === 1)
      return Response.json({ kind: '单品照', items: [{ name: '风衣', category: '外套', color: '米白' }] })
    return Response.json({ error: '超时' }, { status: 502 })
  })
  await start()
  click('照片或截图', modal())
  fireEvent.change(modal().getByLabelText('选择相册图片'), { target: { files: [screenshot, screenshot] } })
  const send = await modal().findByRole('button', { name: '同意并在线识别' })
  expect(count).toBe(0)
  fireEvent.click(send)
  await screen.findByRole('heading', { name: '确认衣物' })
  expect(count).toBe(2)
  expect(modal().getByRole('button', { name: '确认拥有并加入 1 件' })).toBeTruthy()
  click('鞋履', modal())
  click('确认拥有并加入 2 件', modal())
  await waitFor(async () => expect((await readLocal())?.items).toHaveLength(2))
  expect(JSON.stringify(await readLocal())).not.toMatch(/base64|超时/)
})
test('购物链接不阻断品牌图核对，关联后保留原商品链接和识别依据', async () => {
  const p = exampleLook.pieces[0]
  const item = {
    ...entries[0],
    brand: exampleLook.author,
    source: {
      kind: '商品截图' as const,
      sku: p.sku,
      url: 'https://item.taobao.com/item.htm?id=166',
      at: new Date().toISOString(),
      proofs: ['商品链接' as const],
    },
  }
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (String(url).includes('capabilities'))
      return Response.json({ assistant: false, render: false, sync: false, provider: '', brand: true })
    if (String(url).includes('library'))
      return Response.json({
        checked: new Date().toISOString(),
        stale: false,
        notices: [],
        articles: [],
        open: [],
        brand: [exampleLook],
      })
    return defaultRequest(url)
  })
  await mount({ ...initialData(), items: [item] })
  go('衣橱')
  click(/短外套/)
  click('编辑单品', modal())
  fireEvent.click(await modal().findByText('关联同款来源'))
  click('保存修改', modal())
  await waitFor(async () =>
    expect((await readLocal())?.items[0].source).toMatchObject({
      kind: '品牌图册',
      url: p.url,
      sharedUrl: item.source.url,
      proofs: ['商品链接', '商品截图'],
    }),
  )
})

test('分享口令只用干净商品网址读取，网站拒绝时就地接上截图，存一件且不保存原图', async () => {
  preview()
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).endsWith('/product')
      ? Response.json({ error: '网站无法直接读取。' }, { status: 422 })
      : defaultRequest(url),
  )
  vi.mocked(readScreenshot).mockResolvedValueOnce({
    name: '牛仔裤',
    category: '下装',
    color: '深蓝色',
    size: 'M',
    price: 399,
    sku: 'AB-108',
  })
  await start()
  input(
    '描述这件衣服',
    '【淘宝】深蓝色牛仔裤 https://item.taobao.com/item.htm?id=166&token=private 点击链接打开',
    modal(),
  )
  click('读取商品链接', modal())
  fireEvent.click(await modal().findByRole('button', { name: '改用商品截图' }))
  expect(modal().getByDisplayValue('牛仔裤')).toBeTruthy()
  expect(modal().getByDisplayValue('商品截图')).toBeTruthy()
  fireEvent.change(modal().getByLabelText('选择相册图片'), { target: { files: [screenshot] } })
  fireEvent.click(await modal().findByRole('button', { name: '在本机读截图' }))
  await modal().findByDisplayValue('399')
  const calls = vi.mocked(fetch).mock.calls
  expect(calls.some(([url]) => String(url).includes('recognize'))).toBe(false)
  expect(JSON.stringify(calls)).not.toMatch(/private|base64|淘宝/)
  expect((await readLocal())?.items ?? []).toHaveLength(0)
  click('我有这件，确认入橱', modal())
  await waitFor(async () => {
    const data = await readLocal()
    expect(data?.items).toMatchObject([
      {
        name: '牛仔裤',
        color: '深蓝色',
        size: 'M',
        price: 399,
        source: { kind: '商品截图', url: 'https://item.taobao.com/item.htm?id=166', sku: 'AB-108' },
      },
    ])
    expect(JSON.stringify(data)).not.toMatch(/base64|private/)
  })
})
test('商品页面只有预览时可贴标题补全，不擅自采用网页图和价格', async () => {
  const p = { ...exampleProduct, basis: 'preview', variants: [{}] }
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).endsWith('/product') ? Response.json(p) : defaultRequest(url),
  )
  await start()
  input('描述这件衣服', p.url, modal())
  click('读取商品链接', modal())
  fireEvent.click(await modal().findByRole('button', { name: '粘贴商品标题' }))
  input('描述这件衣服', '白色衬衫 L码 售价299元', modal())
  click('本机整理', modal())
  click('我有这件，确认入橱', modal())
  await waitFor(async () => {
    const [item] = (await readLocal())?.items ?? []
    expect(item).toMatchObject({ color: '白色', size: 'L', price: 299, source: { url: p.url } })
    expect(item.source.imageUrl).toBeUndefined()
    expect(item.source.imported).not.toBe(true)
  })
})
test('在线失败后保持照片，离线挑品类只保存资料，颜色用点选修正', async () => {
  preview()
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('recognize')
      ? Response.json({ error: '服务正忙' }, { status: 503 })
      : defaultRequest(url),
  )
  await start()
  fireEvent.paste(modal().getByLabelText('描述这件衣服'), { clipboardData: { files: [screenshot] } })
  fireEvent.click(await modal().findByRole('button', { name: '同意并在线识别' }))
  await modal().findByText(/服务正忙/)
  click('下装', modal())
  click('调整颜色', modal())
  click('藏青', modal())
  click('我有这件，确认入橱', modal())
  await waitFor(async () => {
    const result = (await readLocal())?.items[0]
    expect(result).toMatchObject({ category: '下装', color: '藏青' })
    expect(result?.photo).toBeUndefined()
  })
})
test('同款中英文对齐自动带回高清图，已填的资料不丢', async () => {
  await start()
  input('描述这件衣服', '白色衬衫，L码，200元', modal())
  click('本机整理', modal())
  click('官网链接', modal())
  input('品牌官网商品页', exampleProduct.url, modal())
  click('读取商品', modal())
  await modal().findByDisplayValue('WH · 白色 · L')
  click('我有这件，确认入橱', modal())
  await waitFor(async () => {
    const item = (await readLocal())?.items[0]
    expect(item).toMatchObject({
      color: '白色',
      size: 'L',
      price: 200,
      source: { imageUrl: exampleProduct.images[0], sku: 'WH' },
    })
  })
})
test('批量加入不要求填写颜色，单独纠正一件后仍能撤销整批', async () => {
  await start()
  input('描述这件衣服', '米白衬衫、牛仔裤、深灰毛衣', modal())
  click('本机整理', modal())
  click('调整第 2 件', modal())
  click('靛蓝', modal())
  click('确认拥有并加入 3 件', modal())
  await waitFor(async () => {
    const items = (await readLocal())?.items
    expect(items).toHaveLength(3)
    expect(items?.find((p) => p.category === '下装')?.color).toBe('靛蓝')
  })
  click('撤销')
  await waitFor(async () => expect((await readLocal())?.items).toHaveLength(0))
})
