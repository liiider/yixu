import { createServer, request } from 'node:http'
import jpeg from 'jpeg-js'
import { afterEach, expect, it, vi } from 'vitest'
import { createApi, settings } from '../server/api'

const query = { features: { kind: '夹克', length: '短', shape: '宽松', color: '灰' } }
const reading = { ...query.features, collar: '翻领', detail: '收口下摆', uncertain: false }
const scene = {
  frame: '全身',
  quality: '出色',
  wear: '合上',
  tip: '合上夹克，九分裤和平底鞋之间露出脚踝。',
  pieces: [
    query.features,
    { kind: '长裤', color: '黑', length: '九分', shape: '直筒' },
    { kind: '平底鞋', color: '黑', length: '', shape: '' },
  ],
}
const raw = jpeg.encode({ width: 300, height: 424, data: Buffer.alloc(300 * 424 * 4, 187) }, 82).data
const photo = `data:image/jpeg;base64,${raw.toString('base64')}`
const poster = (n: number) => `https://media.weekday.com/assets/003/show-${n}.jpg`
const products = [1, 2].map((n) => ({
  sku: `123456789${n}`,
  name: 'Cropped bomber jacket',
  brandName: 'Weekday',
  variantName: 'Grey',
  url: `/en-ww/p/women/jackets-and-coats/jackets/cropped-bomber-jacket-123456789${n}/`,
  media: {
    images: [
      { url: poster(n), assetType: 'StillMedia/Lookbook', angleFacing: '1' },
      { url: poster(n + 2), assetType: 'StillMedia/DescriptiveStillLife' },
    ],
  },
}))
const url = `https://www.weekday.com${products[0].url}`
const pages = { props: { pageProps: { blocks: [{ listingPageData: { products } }] } } }
const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(pages)}</script>`
const agreement = { consent: true, mode: 'site' }
const stop: (() => Promise<void>)[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  await Promise.all(stop.splice(0).map((close) => close()))
})
function simulate() {
  const model = vi.fn(async (_body: string) =>
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify(
              _body.includes('yixu_piece') ? reading : { A: scene, B: { ...scene, frame: '局部' } },
            ),
          },
        },
      ],
    }),
  )
  const io = vi.fn(async (input: URL | string, options?: RequestInit) => {
    const target = new URL(input)
    if (target.href === 'https://api.openai.com/v1/chat/completions') return model(String(options?.body))
    if (target.hostname === 'www.weekday.com') return new Response(html)
    if (target.hostname === 'www.cos.com') return new Response('', { status: 403 })
    if (target.hostname === 'media.weekday.com')
      return new Response(new Uint8Array(raw), { headers: { 'Content-Type': 'image/jpeg' } })
    throw new Error('Unexpected URL')
  })
  vi.stubGlobal('fetch', io)
  return { model, io }
}
async function boot(
  env: NodeJS.ProcessEnv = { VERCEL_ENV: 'production', OPENAI_API_KEY: 'unit-test-only' },
) {
  const api = createApi({ ...settings(env), vercel: true })
  const server = createServer((req, res) => {
    req.headers.host = 'closet.example'
    return api.handle(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No test port')
  stop.push(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await api.close()
  })
  // Use HTTP directly for the ephemeral loopback port. The mocked fetch is
  // reserved for outbound services, and some Windows test ports are Fetch-restricted.
  return (action: string, input?: unknown, headers: Record<string, string> = {}) =>
    new Promise<Response>((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: address.port,
          path: `/api/${action}`,
          method: input ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json', origin: 'https://closet.example', ...headers },
        },
        (res) => {
          let body = ''
          res.setEncoding('utf8')
          res.on('data', (part) => {
            body += part
          })
          res.on('error', reject)
          res.on('end', () => resolve(new Response(body, { status: res.statusCode })))
        },
      )
      req.on('error', reject)
      req.end(input ? JSON.stringify(input) : undefined)
    })
}

it('穿搭截图仅经明确同意后拆解，无商品检索，不接受附加衣橱数据', async () => {
  const { model } = simulate()
  const call = await boot()
  const input = { action: 'outfit', photo, ...agreement }
  expect((await call('look-online', { ...input, consent: false })).status).toBe(400)
  expect((await call('look-online', { ...input, items: [] })).status).toBe(400)
  expect(model).not.toHaveBeenCalled()
  const draft = { ...scene, scenes: ['通勤'], scope: '整套' }
  model.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify(draft) } }] }))
  expect(await (await call('look-online', input)).json()).toEqual(draft)
  expect(model).toHaveBeenCalledTimes(1)
  expect((await call('look-online', input)).status).toBe(422)
})

it('正式站接入本站视觉。单品和造型分开发送，跨实例只按重新查到的货号看图', async () => {
  const { model, io } = simulate()
  const a = await boot(),
    b = await boot()
  expect(await (await a('capabilities')).json()).toMatchObject({ localLooks: false, onlineLooks: true })
  expect(await (await a('look-online', { ...agreement, action: 'piece', photo })).json()).toEqual(reading)
  const product = await (await a('look-catalog', { url })).json()
  expect(product.preview).toBe(photo)
  const request = { ...query, product: { url, sku: products[0].sku, color: 'Grey' } }
  const { ids, views } = await (await a('look-catalog', request)).json()
  expect(ids).toHaveLength(2)
  expect(views[0][0]).toBe(`${poster(1)}?imwidth=768`)
  expect(model).toHaveBeenCalledTimes(1)
  const result = await (
    await b('look-online', { ...agreement, action: 'review', query: request, ids })
  ).json()
  expect(result.examined).toBe(2)
  expect(result.photos).toHaveLength(1)
  expect(result.photos[0]).toMatchObject({
    ...scene,
    official: true,
    author: 'Weekday',
    image: views[0][0],
  })
  expect(model).toHaveBeenCalledTimes(2)
  const call = JSON.parse(model.mock.calls[1][0])
  expect(call).toMatchObject({
    store: false,
    response_format: { type: 'json_schema', json_schema: { strict: true } },
  })
  expect(call.messages[1].content.filter((v: { type: string }) => v.type === 'image_url')).toHaveLength(2)
  expect(model.mock.calls[1][0]).not.toContain('weekday.com')
  expect(io.mock.calls.every(([, opts]) => opts?.redirect === 'error')).toBe(true)
})

it('拒绝未确认传图、越权、跨域、过期个人连接和伪装图片，不消费站点额度', async () => {
  const { model, io } = simulate()
  const api = await boot()
  const payload = { ...agreement, action: 'piece', photo }
  for (const invalid of [
    { ...payload, consent: false },
    { ...payload, wardrobe: [] },
    { ...payload, mode: 'personal' },
    { ...agreement, action: 'review', query, ids: ['https://other.example/p.jpg'] },
  ]) {
    expect((await api('look-online', invalid)).status).toBe(400)
  }
  expect((await api('look-online', { ...payload, photo: 'data:image/jpeg;base64,/9j/2Q==' })).status).toBe(
    422,
  )
  expect((await api('look-online', payload, { origin: 'https://other.example' })).status).toBe(403)
  expect((await api('look-online', payload, { 'X-Yixu-Session': 'expired' })).status).toBe(401)
  expect((await api('look-catalog', { url: 'https://other.example/file' })).status).toBe(422)
  expect(io).not.toHaveBeenCalled()
  const { ids } = await (await api('look-catalog', query)).json()
  expect(
    (await api('look-online', { ...agreement, action: 'review', query, ids: [ids[0], ids[0]] })).status,
  ).toBe(400)
  expect(
    (await api('look-online', { ...agreement, action: 'review', query, ids: ['0'.repeat(24)] })).status,
  ).toBe(410)
  expect(model).not.toHaveBeenCalled()
})

it('只在启用的正式环境开放本站通道。未配置、显式关闭或非官方服务不会收到图片', async () => {
  const { io } = simulate()
  for (const env of [
    { VERCEL_ENV: 'preview', OPENAI_API_KEY: 'test' },
    { VERCEL_ENV: 'production' },
    { VERCEL_ENV: 'production', YIXU_ONLINE_LOOKS: '0', OPENAI_API_KEY: 'test' },
    {
      VERCEL_ENV: 'production',
      YIXU_AI_BASE_URL: 'https://other.example',
      YIXU_AI_CHAT_MODEL: 'other',
      YIXU_AI_KEY: 'test',
    },
  ]) {
    const api = await boot(env)
    expect((await (await api('capabilities')).json()).onlineLooks).toBeFalsy()
    expect((await api('look-online', { ...agreement, action: 'piece', photo })).status).toBe(503)
  }
  expect(io).not.toHaveBeenCalled()
})

it('分类页临时不可读时，按特征检索最近的公开来源，取回原图才送审，不伪称实时同款', async () => {
  const source =
    'https://www.weekday.com/en-ww/p/women/jackets-and-coats/jackets/cropped-wool-blend-bomber-jacket-grey-melange-herringbone-1359862001/'
  const counts = { images: 0, model: 0 }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: URL | string) => {
      const target = new URL(input)
      if (target.hostname === 'api.openai.com') {
        counts.model++
        return Response.json({ choices: [{ message: { content: JSON.stringify({ A: scene }) } }] })
      }
      if (target.hostname === 'media.weekday.com') {
        counts.images++
        return new Response(new Uint8Array(raw), { headers: { 'content-type': 'image/jpeg' } })
      }
      return new Response('', { status: 502 })
    }),
  )
  const api = await boot()
  const p = await (await api('look-catalog', { url: source })).json()
  expect(p.preview).toBe(photo)
  expect(p.variants[0].sku).toBe('1359862001')
  const linked = { ...query, product: { url: source, sku: p.variants[0].sku, color: p.variants[0].color } }
  const { ids, views, notice } = await (await api('look-catalog', linked)).json()
  expect(ids.length).toBeGreaterThan(2)
  expect(views[0][0]).toContain('media.weekday.com')
  expect(notice).toMatch(/索引/)
  const other = await (
    await api('look-catalog', {
      features: { ...query.features, kind: '牛仔裤', color: '蓝', length: '长' },
    })
  ).json()
  expect(other.ids.length).toBeGreaterThan(0)
  expect(other.ids.some((key: string) => ids.includes(key))).toBe(false)
  expect(counts.model).toBe(0)
  const checked = await (
    await api('look-online', { ...agreement, action: 'review', query: linked, ids: ids.slice(0, 1) })
  ).json()
  expect(checked.photos[0]).toMatchObject({ official: false, sku: '1359862001', image: views[0][0] })
  expect(counts.model).toBe(1)
  expect(counts.images).toBeGreaterThanOrEqual(2)
})
