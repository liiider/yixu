import { afterEach, expect, test, vi } from 'vitest'
import { createProvider } from '../server/ai'
import { settings } from '../server/api'
import { verifiedVision } from '../server/extraction'
test('单品照误读的标签、价格和品牌不能靠模型自引入柜，局部框有误仍保留款色', () => {
  const row = {
    name: '短袖T恤',
    brand: 'Anchor',
    labelQuote: 'Anchor',
    color: '白色',
    category: '上装',
    price: 399,
    priceQuote: '399元',
    crop: { x: 0.3, y: 0, w: 65, h: 80 },
  }
  expect(verifiedVision({ kind: '单品照', items: [row] }).items[0]).toEqual({
    name: row.name,
    category: row.category,
    color: row.color,
  })
  expect(
    verifiedVision({ kind: '商品截图', items: [{ ...row, labelQuote: 'a'.repeat(361) }] }).items[0],
  ).toEqual({ name: row.name, category: row.category, color: row.color, price: 399 })
})

test('明确标码只收下标码本身，不能把推荐尺码或并列的可选码当成已选', () => {
  expect(
    verifiedVision({ items: [{ name: '短外套', size: 'M码' }] }, '黑色短外套，M码').items[0].size,
  ).toBe('M')
  expect(
    verifiedVision({ items: [{ name: '跑鞋', size: '38.5 码', labelQuote: '尺码 38.5 码' }] }).items[0]
      .size,
  ).toBe('38.5')
  expect(
    verifiedVision({ items: [{ name: 'T恤', size: 'M码', labelQuote: '尺码 XXL' }] }).items[0].size,
  ).toBeUndefined()
  expect(
    verifiedVision({
      kind: '商品截图',
      items: [{ name: 'T恤', size: 'M', labelQuote: 'Size XS S M L XL' }],
    }).items[0].size,
  ).toBeUndefined()
  expect(
    verifiedVision({ kind: '商品截图', items: [{ name: 'T恤', size: 'M', labelQuote: 'Size: MEN M' }] })
      .items[0].size,
  ).toBe('M')
})

const bearer = crypto.randomUUID()
const env = { OPENAI_API_KEY: bearer }
test('行程识别只收行程草稿字段，拒绝超过三天的结果，不允许模型替用户出发或打包', async () => {
  const day = { scene: '约会', rain: false, walk: null, temp: 30 }
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      reply({
        city: '苏州',
        start: '2027-01-02',
        days: [day],
        oneShoe: null,
        packed: ['coat'],
        name: 'example',
        departed: true,
      }),
    )
    .mockResolvedValueOnce(reply({ city: '苏州', days: [day, day, day, day] }))
  vi.stubGlobal('fetch', fetcher)
  const input = { description: '明天去苏州一天，约会', today: '2027-01-01' }
  expect(await provider().run('itinerary', input)).toEqual({
    city: '苏州',
    start: '2027-01-02',
    days: [{ scene: '约会', rain: false }],
  })
  const body = JSON.parse(String(fetcher.mock.calls[0][1]?.body))
  expect(JSON.parse(body.messages[1].content)).toEqual(input)
  expect(body.response_format.json_schema.name).toBe('yixu_itinerary')
  expect(body.store).toBe(false)
  await expect(provider().run('itinerary', input)).rejects.toMatchObject({ status: 502 })
})
test('文字里的预算、身体净尺寸和错行尺码不写成商品信息', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      reply({
        items: [
          {
            name: '衬衫',
            size: 'L',
            price: 800,
            priceQuote: '800元',
            fit: { method: '成衣围度', chest: 96 },
            fitQuote: '胸围96cm',
          },
        ],
      }),
    )
    .mockResolvedValueOnce(
      reply({
        kind: '尺码表',
        items: [
          {
            name: '衬衫',
            size: 'M',
            labelQuote: '尺码 M',
            fit: { method: '成衣围度', chest: 118 },
            fitQuote: 'L 成衣胸围118cm',
          },
        ],
      }),
    )
  vi.stubGlobal('fetch', fetcher)
  expect(await provider().run('recognize', { description: '我的净胸围96cm，想买衬衫，预算800元' })).toEqual(
    { items: [{ name: '衬衫' }] },
  )
  expect(
    await provider().run('recognize', { photo: 'data:image/png;base64,YWJj', kind: '尺码表', size: 'M' }),
  ).toEqual({ kind: '尺码表', items: [{ name: '衬衫', size: 'M' }] })
})
const provider = () => createProvider(settings(env).ai ?? {})
const reply = (payload: object) =>
  Response.json({ choices: [{ message: { content: JSON.stringify(payload) } }] })
afterEach(() => vi.unstubAllGlobals())

test('开发者自己的密钥只会交给 OpenAI 官方主机，不暴露给前端或转给自定义地址', () => {
  expect(provider().capabilities).toEqual({ assistant: true, render: false, provider: 'api.openai.com' })
  expect(createProvider(settings({ OPENAI_API_KEY: '  ' }).ai ?? {}).capabilities.assistant).toBe(false)
  const thirdParty = settings({
    ...env,
    YIXU_AI_BASE_URL: 'https://example.org/v1',
    YIXU_AI_CHAT_MODEL: 'chat',
  }).ai
  expect(thirdParty?.key).toBeUndefined()
  expect(createProvider(thirdParty ?? {}).capabilities.assistant).toBe(false)
})
test('官方接口使用严格结构化输出、关闭存储、去除空字段，忽略身份和用户未提供的尺寸与价格', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
    reply({
      kind: null,
      items: [
        {
          name: '短外套',
          category: '外套',
          color: '炭灰',
          size: 'M',
          brand: null,
          price: 699,
          priceQuote: '699元',
          fit: { chest: 108, method: '成衣围度' },
          fitQuote: '成衣胸围108cm',
          status: '可穿',
          body: 80,
        },
      ],
      note: null,
    }),
  )
  vi.stubGlobal('fetch', fetcher)
  await expect(
    provider().run('recognize', { description: '炭灰短外套 M码 699元', body: 177, ip: 'private' }),
  ).rejects.toThrow()
  expect(fetcher).not.toHaveBeenCalled()
  const result = await provider().run('recognize', { description: '炭灰短外套 M码 699元' })
  expect(result).toEqual({
    items: [{ name: '短外套', category: '外套', color: '炭灰', size: 'M', price: 699 }],
  })
  const [url, init] = fetcher.mock.calls[0]
  expect(String(url)).toBe('https://api.openai.com/v1/chat/completions')
  expect(new Headers(init?.headers).get('authorization') === `Bearer ${bearer}`).toBe(true)
  expect(init?.redirect).toBe('error')
  expect(String(init?.body)).not.toContain(bearer)
  expect(String(init?.body)).not.toContain('private')
  const body = JSON.parse(String(init?.body))
  expect(body.store).toBe(false)
  expect(body.response_format).toMatchObject({
    type: 'json_schema',
    json_schema: { strict: true, schema: { type: 'object', additionalProperties: false } },
  })
  expect(body.response_format.json_schema.schema.required).toContain('items')
})
test('尺码表只保留原文支持的成衣数据，照片不量体，不把外币当成人民币', async () => {
  const image = 'data:image/png;base64,YWJj'
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(
    reply({
      kind: '尺码表',
      items: [
        {
          size: 'M',
          fit: { method: '成衣围度', chest: 112, length: 72, shoulder: 47 },
          fitQuote: 'M 成衣尺寸 cm 胸围112 衣长72',
          price: 199,
          priceQuote: '$199',
        },
        {
          size: 'L',
          labelQuote: '标码 L',
          fit: { method: '成衣围度', chest: 96 },
          fitQuote: '身体净胸围 96cm',
        },
      ],
    }),
  )
  vi.stubGlobal('fetch', fetcher)
  const result = await provider().run('recognize', { photo: image, kind: '自动判断', size: '' })
  expect(result).toEqual({
    kind: '尺码表',
    items: [
      {
        size: 'M',
        fit: { method: '成衣围度', chest: 112, length: 72 },
        fitQuote: 'M 成衣尺寸 cm 胸围112 衣长72',
      },
      { size: 'L' },
    ],
  })
  expect(String(fetcher.mock.calls[0][1]?.body)).toContain('"detail":"high"')
})
test('拒绝混合和空输入，不转发服务商错误或泄露凭证', async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(bearer, { status: 401 }))
  vi.stubGlobal('fetch', fetcher)
  await expect(provider().run('recognize', { description: '  ' })).rejects.toThrow()
  await expect(
    provider().run('recognize', {
      description: '外套',
      photo: 'data:image/png;base64,YWJj',
      kind: '单品照',
      size: '',
    }),
  ).rejects.toThrow()
  expect(fetcher).not.toHaveBeenCalled()
  await expect(provider().run('recognize', { description: '黑色衬衫' })).rejects.toMatchObject({
    status: 502,
  })
})
