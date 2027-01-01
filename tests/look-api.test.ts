import { createServer } from 'node:http'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import jpeg from 'jpeg-js'
import { createApi, settings } from '../server/api'

const optIn = { YIXU_PERSONAL_LOOKS: '1', YIXU_VISION_PORT: '18463' }
const local = createApi(settings(optIn))
const outfits = createApi(settings(optIn))
const normal = createApi({})
const server = createServer((req, res) => {
  if (req.headers['x-test-mode'] === 'off') return normal.handle(req, res)
  if (req.headers['x-test-mode'] === 'outfit') return outfits.handle(req, res)
  return local.handle(req, res)
})
let base = ''
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('test server unavailable')
  base = `http://127.0.0.1:${address.port}`
})
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await local.close()
  await outfits.close()
  await normal.close()
})
function submit(path: string, body: unknown, origin = base, mode = 'on') {
  return fetch(`${base}/api/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-test-mode': mode },
    body: JSON.stringify(body),
  })
}
it('个人本机检索必须显式开启，不能回退到托管或付费配置', async () => {
  expect(settings({}).visionPort).toBeUndefined()
  expect(settings({ YIXU_PERSONAL_LOOKS: '1' }).visionPort).toBeUndefined()
  expect(settings({ ...optIn, VERCEL_ENV: 'production' }).visionPort).toBeUndefined()
  expect(settings({ ...optIn, YIXU_PUBLIC_ORIGIN: 'https://www.example.com' }).visionPort).toBeUndefined()
  expect(settings({ ...optIn, YIXU_VISION_PORT: '99999' }).visionPort).toBeUndefined()
  expect(settings(optIn).visionPort).toBe(18463)
  const caps = await (await fetch(`${base}/api/capabilities`)).json()
  expect(caps.localLooks).toBe(true)
  expect(caps.assistant).toBe(false)
  expect((await submit('look-search', {}, base, 'off')).status).toBe(503)
})
it('拒绝未同意的传图、额外衣橱资料、非 JPEG、跨站和任意地址读图', async () => {
  const photo = 'data:image/jpeg;base64,/9j/2Q=='
  expect((await submit('look-piece', { photo })).status).toBe(400)
  expect((await submit('look-outfit', { photo })).status).toBe(400)
  expect((await submit('look-outfit', { photo, consent: true })).status).toBe(422)
  expect((await submit('look-outfit', { photo, consent: true, owner: 'x' })).status).toBe(400)
  expect((await submit('look-piece', { photo, consent: true })).status).toBe(422)
  expect((await submit('look-piece', { photo: 'data:image/png;base64,QQ==', consent: true })).status).toBe(
    400,
  )
  expect((await submit('look-piece', { photo, consent: true, owner: 'private' })).status).toBe(400)
  expect((await submit('look-search', { photo })).status).toBe(400)
  expect((await submit('look-search', {}, 'https://foreign.example')).status).toBe(403)
  expect((await submit('look-review', { id: 'https://somewhere.example/coat.jpg' })).status).toBe(400)
  expect((await submit('look-review', { id: crypto.randomUUID() })).status).toBe(410)
  expect((await submit('look-product', { url: 'https://foo.example/product' })).status).toBe(422)
  expect((await submit('look-search', { message: 'x'.repeat(9000) })).status).toBe(413)
  expect((await fetch(`${base}/api/look-review`)).status).toBe(405)
})

it('本机整套识别仅接收单张图，校验模拟视觉草稿，不读写样板或衣橱', async () => {
  const draft = {
    frame: '全身', quality: '清楚', scenes: ['通勤'], scope: '外层', wear: '敞开',
    tip: '敞开大衣，露出浅蓝色裤子。',
    pieces: [
      { kind: '大衣', color: '米', length: '长', shape: '宽松' },
      { kind: '长裤', color: '浅蓝', length: '长', shape: '宽松' },
      { kind: '高跟鞋', color: '米白', length: '', shape: '' },
    ],
  }
  const raw = jpeg.encode({ data: Buffer.alloc(300 * 400 * 4), width: 300, height: 400 }).data
  const photo = `data:image/jpeg;base64,${raw.toString('base64')}`
  const http = globalThis.fetch
  const mock = vi.fn(async () => Response.json({
    choices: [{ message: { content: JSON.stringify(draft) } }],
  }))
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    url === `${base}/api/look-outfit` ? http(url, init) : mock())
  try {
    expect((await submit('look-outfit', { photo, consent: true }, base, 'off')).status).toBe(503)
    expect(mock).not.toHaveBeenCalled()
    expect(await (await submit('look-outfit', { photo, consent: true }, base, 'outfit')).json()).toEqual(draft)
    expect(mock).toHaveBeenCalledTimes(1)
    draft.scope = '整套'
    expect((await submit('look-outfit', { photo, consent: true }, base, 'outfit')).status).toBe(422)
  } finally {
    vi.unstubAllGlobals()
  }
})
