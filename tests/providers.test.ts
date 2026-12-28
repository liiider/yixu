import { afterEach, expect, test, vi } from 'vitest'
import { createProvider } from '../server/ai'
import { settings } from '../server/api'
import { boundedText } from '../server/remote'
import { getLibrary, getProduct } from '../server/sources'
import { localDate } from '../src/domain/defaults'
import { capabilities, request, readProduct } from '../src/services/api'
import { findCity, getWeather } from '../src/services/weather'
import { exampleLook } from './fixtures'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})
const productUrl = 'https://www.asket.com/test'
const provider = createProvider({
  base: 'http://127.0.0.1:9100/v1/',
  chatModel: 'test-model',
  imageModel: 'test-pictures',
})
const garment = { name: '上衣', category: '上装', color: '黑色', material: '棉', cut: '合体' }
const input = { input: '换一件外套', scene: '通勤', page: '今日', pieces: [{ ...garment, locked: false }] }
const reply = (content: object) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(content) } }] })
test('服务使用经过校验的参数。缺少 HTTPS 或授权时关闭在线能力', async () => {
  expect(() => createProvider({ base: 'http://example.com/v1' })).toThrow(/HTTPS/)
  expect(createProvider({ base: 'https://example.com/v1', chatModel: 'a' }).capabilities.assistant).toBe(
    false,
  )
  const config = settings({
    YIXU_SYNC: '1',
    YIXU_AI_BASE_URL: 'https://models.example/v1',
    YIXU_AI_KEY: crypto.randomUUID(),
    YIXU_AI_CHAT_MODEL: 'chat',
  })
  expect(config.sync).toBe(true)
  const service = createProvider(config.ai ?? {})
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(reply({ instruction: '换外套', answer: '收到' }))
  vi.stubGlobal('fetch', fetcher)
  expect(await service.run('assistant', { ...input, body: { height: 180 } })).toMatchObject({
    instruction: '换外套',
  })
  const [endpoint, options] = fetcher.mock.calls[0]
  expect(String(endpoint)).toBe('https://models.example/v1/chat/completions')
  expect(options?.body).not.toContain('height')
  expect(options?.body).not.toContain('material')
  expect(options?.redirect).toBe('error')
  await expect(service.run('assistant', { ...input, input: ' ' })).rejects.toThrow()
  expect(fetcher).toHaveBeenCalledTimes(1)
})
test('视觉识别与模特接口分别只传允许字段，失败时不泄露服务商返回内容', async () => {
  const image = 'data:image/png;base64,YWJj'
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      reply({
        items: [
          {
            ...garment,
            labelQuote: '棉 合体',
            fit: { chest: 80, method: '成衣围度' },
            fitQuote: '成衣胸围80cm',
            body: 88,
          },
        ],
      }),
    )
    .mockResolvedValueOnce(Response.json({ data: [{ b64_json: 'YWJj' }] }))
    .mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(reply({ items: [{ name: 'a', price: -1 }] }))
    .mockRejectedValueOnce(new Error('internal text'))
  vi.stubGlobal('fetch', fetcher)
  const vision = { photo: image, kind: '尺码表', size: 'M' }
  expect(await provider.run('recognize', vision)).toEqual({
    items: [{ ...garment, fit: { chest: 80, method: '成衣围度' }, fitQuote: '成衣胸围80cm' }],
  })
  expect(fetcher.mock.calls[0][1]?.body).toContain(image)
  const dress = { scene: '通勤', pieces: [{ ...garment, photo: image, source: productUrl, body: 88 }] }
  expect(await provider.run('render', dress)).toEqual({ image })
  expect(String(fetcher.mock.calls[1][0])).toBe('http://127.0.0.1:9100/v1/images/generations')
  expect(fetcher.mock.calls[1][1]?.body).not.toContain(image)
  expect(fetcher.mock.calls[1][1]?.body).not.toContain('asket')
  await expect(provider.run('render', dress)).rejects.toThrow(/未能生成/)
  await expect(provider.run('recognize', vision)).rejects.toThrow(/无法确认/)
  await expect(provider.run('assistant', input)).rejects.toThrow(/服务暂不可用/)
})
test('限制响应的实际字节数，官网失联和不支持时给出手填路径', async () => {
  expect(await boundedText(new Response('衣序'), 6)).toBe('衣序')
  await expect(boundedText(new Response('衣序'), 5)).rejects.toMatchObject({ status: 413 })
  await expect(boundedText(new Response(null, { status: 403 }), 100)).rejects.toMatchObject({ status: 502 })
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('<meta property="og:title" content="Linen Shirt">'))
    .mockResolvedValueOnce(new Response('empty'))
    .mockRejectedValueOnce(new Error('no connection'))
  vi.stubGlobal('fetch', fetcher)
  const product = await getProduct(`${productUrl}?size=M&utm_campaign=a#notes`)
  expect(product.name).toBe('Linen Shirt')
  expect(product.url).toBe(`${productUrl}?size=M`)
  expect(fetcher.mock.calls[0][1]?.redirect).toBe('error')
  await expect(getProduct(productUrl)).rejects.toMatchObject({ status: 422 })
  await expect(getProduct(productUrl)).rejects.toThrow(/截图/)
})
test('并行来源部分失败仍可展示有授权、在有效期内的品牌款和街拍', async () => {
  vi.stubEnv('YIXU_LOOKBOOK_URL', 'https://feed.example/catalog')
  const open = {
    title: 'Test',
    license: 'by',
    license_version: '4.0',
    license_url: 'https://creativecommons.org/licenses/by/4.0/',
    foreign_landing_url: 'https://www.example.com/view',
    creator: 'Studio',
    thumbnail: 'https://api.openverse.org/thumb',
    indexed_on: '2025-10-01T12:12:12Z',
    mature: false,
  }
  const fetcher = vi.fn(async (url: URL) => {
    if (url.hostname === 'feed.example')
      return Response.json([
        exampleLook,
        { ...exampleLook, id: 'old', expires: '2020-01-01' },
        { ...exampleLook, id: 'bad', image: 'https://unknown.example/i' },
      ])
    if (url.hostname === 'api.openverse.org')
      return Response.json({ results: [open, { ...open, mature: true }, { ...open, license: 'by-nc' }] })
    throw new Error('offline')
  })
  vi.stubGlobal('fetch', fetcher)
  const library = await getLibrary()
  expect(library.brand).toEqual([exampleLook])
  expect(library.open).toHaveLength(1)
  expect(library.notices).toContain('Vogue 暂不可用')
})
test('请求错误、缺少后端、来源异常和数据校验错误可恢复', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(new Response('html'))
    .mockResolvedValueOnce(Response.json({ error: '请稍后再试' }, { status: 429 }))
    .mockResolvedValueOnce(Response.json({}))
  vi.stubGlobal('fetch', fetcher)
  await expect(request('capabilities', capabilities)).rejects.toThrow(/网络暂不可用/)
  await expect(request('capabilities', capabilities)).rejects.toThrow(/未启用/)
  await expect(readProduct(productUrl)).rejects.toThrow(/请稍后/)
  await expect(readProduct(productUrl)).rejects.toThrow(/不完整/)
})
test('城市搜索优先同名地点，超出预报范围不会编造温度', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ results: [] }))
    .mockResolvedValueOnce(
      Response.json({
        results: [
          { name: '上海县', latitude: 10, longitude: 20 },
          { name: '上海市', latitude: 31, longitude: 121 },
        ],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        daily: {
          time: [localDate(), '2040-10-05'],
          temperature_2m_max: [15, null],
          weather_code: [0, null],
        },
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
  vi.stubGlobal('fetch', fetcher)
  await expect(findCity('A')).rejects.toThrow(/完整城市名/)
  await expect(findCity('杭州')).rejects.toThrow(/未找到城市/)
  const forecast = await getWeather('上海市')
  expect(forecast).toMatchObject([{ date: localDate(), city: '上海市', temp: 15, rain: false }])
  expect(String(fetcher.mock.calls[2][0])).toContain('latitude=31')
  await expect(findCity('杭州')).rejects.toThrow(/暂时无法/)
})
