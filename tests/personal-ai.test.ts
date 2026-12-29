import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { createSite } from '../server/start'
import { defaultAI } from '../src/services/ai-options'

const client = globalThis.fetch
const key = randomUUID()
const server = createSite({
  ai: { base: 'https://compatible.example/v1', key: randomUUID(), chatModel: 'private-model' },
})
let base = ''
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('未绑定地址')
  base = `http://127.0.0.1:${address.port}`
})
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))
afterEach(() => vi.unstubAllGlobals())
function post(path: string, payload: unknown, headers: Record<string, string> = {}) {
  return client(`${base}/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
    body: JSON.stringify(payload),
  })
}
const connect = { action: 'connect', key, options: defaultAI, verify: false }
async function start(token = key) {
  const result = await post('ai-session', { ...connect, key: token })
  expect(result.status).toBe(200)
  const data = await result.json()
  const cookie = result.headers.get('set-cookie') ?? ''
  expect(cookie).toMatch(/HttpOnly/i)
  expect(cookie).toMatch(/SameSite=Strict/i)
  expect(cookie).toMatch(/Max-Age=3600/i)
  expect((JSON.stringify(data) + cookie).includes(token)).toBe(false)
  expect(result.headers.get('cache-control')).toBe('no-store')
  return { Cookie: cookie.split(';')[0], 'X-Yixu-Session': data.session as string }
}
const input = { photo: 'data:image/png;base64,YWJj', size: '', kind: '商品截图' }
const userOptions = {
  ...defaultAI,
  model: 'gpt-4.1-mini',
  detail: 'low',
  prompts: { ...defaultAI.prompts, recognize: '保留衬衣领型' },
}
const request = { input, options: userOptions }
test('个人模型只请求官方接口，不复用站点密钥，保留证据边界', async () => {
  const run = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              kind: '商品截图',
              items: [{ name: '衬衫', category: '上装', color: '白色', brand: '标签不支持', price: 89 }],
            }),
          },
        },
      ],
    }),
  )
  vi.stubGlobal('fetch', run)
  const session = await start()
  const res = await post('recognize', request, session)
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({
    kind: '商品截图',
    items: [{ name: '衬衫', category: '上装', color: '白色' }],
  })
  const [url, init] = run.mock.calls[0]
  expect(String(url)).toBe('https://api.openai.com/v1/chat/completions')
  expect(new Headers(init?.headers).get('authorization') === `Bearer ${key}`).toBe(true)
  expect(init?.redirect).toBe('error')
  const payload = JSON.parse(String(init?.body))
  expect(String(init?.body).includes(key)).toBe(false)
  expect(payload).toMatchObject({
    model: 'gpt-4.1-mini',
    store: false,
    response_format: { type: 'json_schema' },
  })
  expect(payload.messages[0].content).toContain('保留衬衣领型')
  expect(payload.messages[0].content).toContain('labelQuote')
  expect(payload.messages[1].content[1].image_url.detail).toBe('low')
  expect((await post('render', { ...request, input: {} }, session)).status).toBe(503)
  expect(run).toHaveBeenCalledTimes(1)
})
test('不同标签页、缺失凭证、篡改、跨域和失效会话均不可调用模型', async () => {
  const run = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', run)
  const a = await start(),
    b = await start(randomUUID())
  expect(a.Cookie.split('=')[0]).not.toBe(b.Cookie.split('=')[0])
  const wrong = { ...a, Cookie: b.Cookie }
  for (const h of [wrong, { ...a, Cookie: '' }, { ...a, Cookie: `${a.Cookie}Z` }])
    expect((await post('recognize', request, h)).status).toBe(401)
  expect((await post('recognize', request, { ...a, Origin: 'https://other.example' })).status).toBe(403)
  const gone = await post('ai-session', { action: 'disconnect' }, a)
  expect(gone.headers.get('set-cookie')).toMatch(/Max-Age=0/)
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3601000)
  try {
    expect((await post('recognize', request, b)).status).toBe(401)
  } finally {
    now.mockRestore()
  }
  expect(run).not.toHaveBeenCalled()
})
test('检查模型仅请求元数据，拒绝其他地址或凭证回显', async () => {
  const run = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ id: defaultAI.model }))
    .mockResolvedValueOnce(new Response(`invalid ${key}`, { status: 401 }))
  vi.stubGlobal('fetch', run)
  const trial = { ...connect, verify: true }
  const success = await post('ai-session', trial)
  expect(success.status).toBe(200)
  expect(String(run.mock.calls[0][0])).toBe(`https://api.openai.com/v1/models/${defaultAI.model}`)
  expect(run.mock.calls[0][1]?.body).toBeUndefined()
  const bad = await post('ai-session', trial)
  expect(bad.status).toBe(401)
  expect((await bad.text()).includes(key)).toBe(false)
  expect(bad.headers.get('set-cookie')).toBeNull()
  for (const payload of [
    { ...trial, key: 'no' },
    { ...trial, options: { ...defaultAI, model: '../../x' } },
    { ...trial, base: 'https://other.example' },
    { ...trial, options: { ...defaultAI, prompts: { ...defaultAI.prompts, assistant: 'x'.repeat(1201) } } },
  ])
    expect((await post('ai-session', payload)).status).toBe(400)
  expect(run).toHaveBeenCalledTimes(2)
})
