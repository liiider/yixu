import { afterEach, expect, it, vi } from 'vitest'
import jpeg from 'jpeg-js'
import { createLookService, inspectPhoto } from '../server/look-service'
import { decodeScene, resolveCharcoal } from '../server/outfit-reading'
import type { Features, Observation } from '../src/domain/looks'

afterEach(() => vi.unstubAllGlobals())
const features: Features = { kind: '夹克', length: '短', color: '灰', shape: '宽松' }
const shot: Observation = {
  frame: '全身',
  wear: '敞开',
  quality: '出色',
  tip: '将白色内搭下摆塞进长裤。',
  pieces: [
    features,
    { kind: 'T恤', color: '白', shape: '常规', length: '常规' },
    { kind: '牛仔裤', color: '深蓝', shape: '直筒', length: '长' },
    { kind: '运动鞋', color: '白', shape: '', length: '' },
  ],
}
const item = {
  sku: '1234567890',
  name: 'Cropped bomber jacket',
  brand: 'Weekday',
  color: 'Grey Melange',
  url: 'https://www.weekday.com/en-ww/p/women/jackets-and-coats/jackets/cropped-jacket-grey-1234567890/',
  source: 'https://www.weekday.com/en-ww/women/jackets-and-coats/jackets/',
  flat: 'https://media.weekday.com/assets/003/flat.jpg?imwidth=768',
  views: ['https://media.weekday.com/assets/003/outfit.jpg?imwidth=768'],
}
function photo(cropped = false, tone = 70) {
  const w = 400,
    h = 600,
    rgba = Buffer.alloc(w * h * 4, 250)
  for (let y = 30; y < (cropped ? h : 570); y++) {
    for (let x = 130; x < 270; x++) rgba.fill(tone, (w * y + x) * 4, (w * y + x) * 4 + 3)
  }
  return jpeg.encode({ data: rgba, width: w, height: h }, 90).data
}
function setup() {
  const vision = {
    observe: vi.fn(async () => shot),
    recognize: vi.fn(async () => ({ ...features, collar: '', detail: '', uncertain: false })),
  }
  const catalog = { find: vi.fn(async () => [item]), product: vi.fn(async () => item) }
  const service = createLookService(vision, catalog)
  const data = photo()
  const network = vi.fn(
    async () => new Response(new Uint8Array(data), { headers: { 'Content-Type': 'image/jpeg' } }),
  )
  vi.stubGlobal('fetch', network)
  return { vision, catalog, service, network }
}
it('图片必须能解码，JPEG 文件头不能冒充全身照', () => {
  expect(inspectPhoto(photo()).cropped).toBe(false)
  expect(inspectPhoto(photo(true)).cropped).toBe(true)
  expect(inspectPhoto(photo(true, 175)).cropped).toBe(false)
  expect(() => inspectPhoto(Buffer.from([255, 216, 255, 217]))).toThrow()
})
it('每张站内图实际看过像素，复用公开观察，不接收任意图片地址', async () => {
  const { vision, service, network } = setup()
  const query = { features }
  const { ids } = await service.search(query)
  expect(ids).toHaveLength(1)
  await expect(service.review('https://others.example/private')).rejects.toThrow()
  expect(network).not.toHaveBeenCalled()
  const [a, b] = await Promise.all([service.review(ids[0]), service.review(ids[0])])
  expect(a.photo).toMatchObject({ ...shot, image: item.views[0], url: item.source })
  expect(a.photo?.official).toBeFalsy()
  expect(a.photo?.preview).toMatch(/^data:image\/jpeg;base64,/)
  expect(a).toEqual(b)
  expect(vision.observe).toHaveBeenCalledTimes(1)
  expect(vision.observe).toHaveBeenCalledWith(expect.stringMatching(/^data:image\/jpeg/), false)
  const product = { url: item.url, sku: item.sku, color: item.color }
  const exact = await service.search({ features, product })
  expect((await service.review(exact.ids[0])).photo?.official).toBe(true)
  const wrong = await service.search({ features, product: { ...product, color: 'White' } })
  expect((await service.review(wrong.ids[0])).photo?.official).toBeFalsy()
  expect(vision.observe).toHaveBeenCalledTimes(1)
})
it('官网单品只有白底图时仍能进入单品识别，没把白底图当真人穿搭', async () => {
  const { catalog, service } = setup()
  catalog.product.mockResolvedValueOnce({ ...item, views: [] })
  const product = await service.product(item.url)
  expect(product.variants[0]).toMatchObject({ color: item.color, sku: item.sku, image: item.flat })
  expect(product.variants[0].gallery).toEqual([item.flat])
  expect(product.preview).toMatch(/^data:image\/jpeg/)
})
it('只对裤脚下方出现明显色带且下方再次出现鞋子的图片复核露踝', () => {
  const test = (foot: boolean) => {
    const decoded = jpeg.decode(photo())
    const { width: w, height: h, data } = decoded
    for (let y = Math.floor(h * 0.84); y < Math.floor(h * (foot ? 0.92 : 0.96)); y++) {
      for (let x = 130; x < 270; x++) data.fill(168, (w * y + x) * 4, (w * y + x) * 4 + 3)
    }
    return inspectPhoto(jpeg.encode(decoded, 90).data)
  }
  expect(test(true).ankleSpace).toBe(true)
  expect(test(false).ankleSpace).toBe(false)
  expect(inspectPhoto(photo()).ankleSpace).toBe(false)
})
it('拒绝原图失效、伪装 HTML 及越权请求，不把失败当作成功缓存', async () => {
  const { service, network, vision } = setup()
  const { ids } = await service.search({ features })
  network.mockResolvedValueOnce(new Response('denied', { status: 403 }))
  network.mockResolvedValueOnce(new Response('<h1>login</h1>'))
  expect((await service.review(ids[0])).photo).toBeUndefined()
  expect((await service.review(ids[0])).photo).toBeUndefined()
  expect(vision.observe).not.toHaveBeenCalled()
  expect((await service.review(ids[0])).photo).toBeTruthy()
  await expect(service.product('https://example.org/one')).rejects.toThrow()
})
it('视觉看不清鞋、内搭不明、暗色误判分别处理，不把黑色大衣改成灰夹克', () => {
  const evidence = {
    构图: '全身',
    鞋: '白运动鞋',
    下装: '蓝色直筒牛仔裤',
    上衣: '无',
    外套: '黑色飞行夹克',
    外套下摆: '到胯',
    轮廓: '宽松',
    开合: '合上',
    画面: '清楚',
    穿法: '合上拉链，衣摆停在裤腰上。',
  }
  const scene = decodeScene(evidence)
  expect(scene.pieces[0]).toEqual({ ...features, color: '黑' })
  expect(scene.pieces).toHaveLength(3)
  expect(decodeScene({ ...evidence, 鞋: '无' }).frame).toBe('局部')
  expect(decodeScene({ ...evidence, 上衣: '模糊' }).quality).toBe('不清楚')
  expect(resolveCharcoal(scene, 'Dark Grey', false)).toEqual(scene)
  expect(resolveCharcoal(scene, 'Blue', true)).toEqual(scene)
  expect(resolveCharcoal(scene, 'Dark Grey', true).pieces[0].color).toBe('深灰')
  expect(decodeScene({ ...evidence, 外套: '灰色大衣', 外套下摆: '过膝' }).pieces[0]).toMatchObject({
    kind: '大衣',
    length: '长',
  })
})
it('检索只返回白名单中的候选图清单，能按同一张图复核，公开单品图复用识别，私照不缓存', async () => {
  const { service, vision } = setup()
  const hits = await service.search({ features })
  expect(hits.views).toEqual([item.views])
  const { preview } = await service.product(item.url)
  if (!preview) throw new Error('missing preview')
  await service.recognize(preview)
  await service.recognize(preview)
  expect(vision.recognize).toHaveBeenCalledTimes(1)
  const other = `data:image/jpeg;base64,${photo(false, 125).toString('base64')}`
  await service.recognize(other)
  await service.recognize(other)
  expect(vision.recognize).toHaveBeenCalledTimes(3)
})
