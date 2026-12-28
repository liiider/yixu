// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { initialData } from '../src/domain/defaults'
import { fromBrand } from '../src/services/contracts'
import { readLocal } from '../src/services/persistence'
import { preparePhoto, cropGarment } from '../src/services/photo'
import { exampleLook } from './fixtures'
import { click, defaultRequest, go, input, modal, mount } from './render'

const photo = 'data:image/jpeg;base64,YWJj'
const file = new File(['sample'], 'jacket.jpg', { type: 'image/jpeg' })
test('裁剪只在本机生成预览，无效、过小、整图和解码失败都不留图', async () => {
  camera()
  const decode = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 500
      naturalHeight = 900
      decode = decode
    },
  )
  const rect = { x: 0.1, y: 0.25, w: 0.48, h: 0.45 }
  expect(await cropGarment(photo, rect)).toBe(photo)
  expect(await cropGarment(photo, { ...rect, x: 0.8 })).toBeUndefined()
  expect(await cropGarment(photo, { ...rect, w: 0.08 })).toBeUndefined()
  expect(await cropGarment(photo, { x: 0, y: 0, w: 1, h: 1 })).toBeUndefined()
  expect(await cropGarment('https://example.org/image.webp', rect)).toBeUndefined()
  decode.mockRejectedValueOnce(new Error('invalid image'))
  expect(await cropGarment(photo, rect)).toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()
})
test('行程截图可以取消、失败后重试，确认前不发目的地且不写入行程', async () => {
  camera()
  let calls = 0
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (!String(url).includes('itinerary')) return defaultRequest(url)
    calls++
    if (calls === 1) return new Response(null, { status: 503 })
    return Response.json({
      city: '杭州',
      start: '2027-01-01',
      days: [{ scene: '约会' }, { scene: '休闲' }],
    })
  })
  await mount()
  go('旅行')
  const select = await screen.findByLabelText('选择行程截图')
  fireEvent.change(select, { target: { files: [file] } })
  fireEvent.click(await screen.findByText('移除截图'))
  expect(calls).toBe(0)
  fireEvent.change(select, { target: { files: [file] } })
  fireEvent.click(await screen.findByText('同意并识别截图'))
  expect(await screen.findByText(/行程暂时没读出来/)).toBeTruthy()
  click('同意并识别截图')
  fireEvent.click(await screen.findByText('重新整理'))
  expect((await readLocal())?.trip).toBeUndefined()
  expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('meteo'))).toBe(false)
  click('移除截图')
  fireEvent.change(screen.getByLabelText('选择行程截图'), {
    target: { files: [new File(['bad'], 'bad.pdf', { type: 'application/pdf' })] },
  })
  expect(await screen.findByText(/图片没读清/)).toBeTruthy()
})
function camera(width = 32, height = 32) {
  const bitmap = { width, height, close: vi.fn() }
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(bitmap))
  const pixels = new Uint8ClampedArray(32 * 32 * 4).fill(25)
  const canvas = { fillRect: vi.fn(), drawImage: vi.fn(), getImageData: () => ({ data: pixels }) }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    canvas as unknown as CanvasRenderingContext2D,
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(photo)
  return bitmap
}
test('图片在内存处理，限制类型、像素和压缩后的体积，结束释放位图', async () => {
  const bitmap = camera(8000, 7000)
  await expect(preparePhoto(new File(['a'], 'a.svg', { type: 'image/svg+xml' }))).rejects.toThrow(/12 MB/)
  await expect(preparePhoto(file)).rejects.toThrow(/过大/)
  expect(bitmap.close).toHaveBeenCalledTimes(1)
  bitmap.width = bitmap.height = 32
  vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValueOnce('a'.repeat(2500001))
  await expect(preparePhoto(file)).resolves.toEqual({ image: photo, color: '黑色' })
  expect(HTMLCanvasElement.prototype.toDataURL).toHaveBeenCalledTimes(2)
  expect(bitmap.close).toHaveBeenCalledTimes(2)
})
test('单品照只在本机处理，保留颜色与来源，更换为穿搭照须单独同意', async () => {
  camera()
  await mount()
  go('衣橱')
  click('添加单品')
  click('照片或截图', modal())
  input('图片用途', '单品照', modal())
  fireEvent.change(modal().getByLabelText('选择相册图片'), { target: { files: [file] } })
  await modal().findByText(/已按画面中央/)
  expect(modal().getByDisplayValue('外套')).toBeTruthy()
  expect(modal().getByDisplayValue('黑色')).toBeTruthy()
  click('移除本机照片', modal())
  input('图片用途', '穿搭照', modal())
  fireEvent.change(modal().getByLabelText('拍摄图片'), { target: { files: [file] } })
  await modal().findByAltText('本次上传预览')
  expect((modal().getByLabelText(/同意将这张图片/) as HTMLInputElement).checked).toBe(false)
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('recognize'))).toBe(false)
  fireEvent.click(modal().getByText(/同意将这张图片/))
  input('单品名称', '出差外套', modal())
  click('我有这件，确认入橱', modal())
  await waitFor(async () =>
    expect((await readLocal())?.items[0]).toMatchObject({
      photo,
      source: { kind: '穿搭照', photoKind: '穿搭照' },
    }),
  )
})
test('买前尺码表识别有明确同意，可编辑和选择候选，未同意保存时不存原图', async () => {
  camera()
  await mount()
  go('买不买')
  input('商品名称', '牛津衬衫')
  input('标码', 'L')
  click('照片或截图')
  input('图片用途', '尺码表')
  fireEvent.change(screen.getByLabelText('选择相册图片'), { target: { files: [file] } })
  fireEvent.click(await screen.findByText('同意并在线识别'))
  await screen.findByDisplayValue('116')
  expect(screen.getByDisplayValue('牛津衬衫')).toBeTruthy()
  expect(screen.getByDisplayValue('图像推测')).toBeTruthy()
  expect(screen.getByText(/尺码表 · 核对目标尺码/)).toBeTruthy()
  const sent = vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes('recognize'))
  expect(JSON.parse(String(sent?.[1]?.body))).toEqual({ photo, size: 'L', kind: '尺码表' })
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('recognize')
      ? Response.json({
          items: [
            { size: 'M', fit: { chest: 110 } },
            { size: 'L', fit: { chest: 118 } },
          ],
        })
      : defaultRequest(url),
  )
  click('同意并在线识别')
  fireEvent.click(await screen.findByRole('button', { name: /款式 1 M/ }))
  expect(screen.getByDisplayValue('110')).toBeTruthy()
  expect((screen.getByLabelText('标码') as HTMLInputElement).value).toBe('M')
  fireEvent.click(await screen.findByRole('button', { name: /款式 2 L/ }))
  expect(screen.getByDisplayValue('118')).toBeTruthy()
  expect((screen.getByLabelText('标码') as HTMLInputElement).value).toBe('L')
  input('预期用途', '通勤')
  click('对比这件商品')
  click('已下单，加入待收货')
  await waitFor(async () => {
    const item = (await readLocal())?.items[0]
    expect(item?.fit.chest).toBe(118)
    expect(item?.photo).toBeUndefined()
    expect(item?.source.proofs).toEqual(['尺码表'])
  })
})
test('多件穿搭照逐件核对，关掉后续候选不会入橱，也不保留人像', async () => {
  camera()
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('recognize')
      ? Response.json({
          items: [
            { name: '立领衬衫', color: '白', category: '上装' },
            { name: '高腰裤', category: '下装', color: '灰' },
          ],
        })
      : defaultRequest(url),
  )
  await mount()
  go('衣橱')
  click('添加单品')
  click('照片或截图', modal())
  input('图片用途', '穿搭照', modal())
  fireEvent.change(modal().getByLabelText('选择相册图片'), { target: { files: [file] } })
  fireEvent.click(await modal().findByText('同意并在线识别'))
  fireEvent.click(await modal().findByRole('button', { name: '逐件核对 2 件衣物' }))
  expect(modal().getByDisplayValue('立领衬衫')).toBeTruthy()
  input('颜色', '米白', modal())
  click('我有这件，确认入橱', modal())
  expect(modal().getByDisplayValue('高腰裤')).toBeTruthy()
  click('关闭', modal())
  await waitFor(async () => {
    const items = (await readLocal())?.items
    expect(items).toMatchObject([{ name: '立领衬衫', color: '米白', source: { kind: '穿搭照' } }])
    expect(items?.[0].photo).toBeUndefined()
  })
})
test('未拥有的图册单品可带着来源进入买前比较，不加入衣橱', async () => {
  await mount()
  const library = {
    checked: new Date().toISOString(),
    notices: [],
    open: [],
    brand: [exampleLook],
    articles: [],
    stale: false,
  }
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('library') ? Response.json(library) : defaultRequest(url),
  )
  go('我的')
  click('时尚图册与素材来源')
  click('品牌', modal())
  fireEvent.click(await modal().findByRole('button', { name: '比较 短外套' }))
  expect(screen.getByDisplayValue('短外套')).toBeTruthy()
  expect(screen.getByText(/sku-0/)).toBeTruthy()
  expect((await readLocal())?.items).toHaveLength(0)
})
test('品牌图册同款逐件确认，只有整套在衣橱且同色同款时才显示品牌模特图', async () => {
  const items = exampleLook.pieces.slice(0, 3).map((_, i) => {
    const entry = fromBrand(exampleLook, i)
    return { ...entry, source: { ...entry.source, verified: true } }
  })
  const library = {
    checked: new Date().toISOString(),
    notices: [],
    open: [],
    brand: [exampleLook],
    articles: [],
    stale: false,
  }
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('library') ? Response.json(library) : defaultRequest(url),
  )
  await mount({ ...initialData(), items })
  click('查看模特示意')
  await screen.findByText('生成示意')
  expect(screen.queryByRole('img', { name: exampleLook.title })).toBeNull()
  click('时尚图册')
  click('品牌', modal())
  fireEvent.click(await modal().findByRole('button', { name: /核对款号 sku-3/ }))
  click('我有这件，确认入橱', modal())
  expect(modal().getAllByText('同款已入橱')).toHaveLength(4)
  click('用已有同款搭配', modal())
  click('查看模特示意')
  const image = await screen.findByRole('img', { name: exampleLook.title })
  expect(image.getAttribute('src')).toBe(exampleLook.image)
  fireEvent.error(image)
  expect(screen.getByText(/暂无整套同款图/)).toBeTruthy()
})
