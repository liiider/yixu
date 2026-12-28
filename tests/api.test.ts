import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { createApi } from '../server/api'
import { createSite } from '../server/start'
import { initialData } from '../src/domain/defaults'

const api = createApi({ sync: true, database: ':memory:' })
const server = createServer(api.handle)
let base = ''
beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('server unavailable')
  base = `http://127.0.0.1:${address.port}`
})
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await api.close()
})
function post(path: string, data: unknown, origin = base) {
  return fetch(`${base}/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(data),
  })
}
test('隔离站点、限制输入和密钥缺失时的降级', async () => {
  const caps = await fetch(`${base}/api/capabilities`)
  expect(caps.headers.get('cache-control')).toBe('no-store')
  expect(await caps.json()).toMatchObject({ assistant: false, sync: true })
  expect(
    (await post('product', { url: 'https://www.asket.com/test' }, 'https://other.example')).status,
  ).toBe(403)
  expect((await post('product', { url: 'http://localhost' })).status).toBe(400)
  expect((await post('assistant', {})).status).toBe(503)
  expect((await post('render', {})).status).toBe(503)
  expect((await post('recognize', {})).status).toBe(503)
  expect((await post('itinerary', {})).status).toBe(503)
  expect((await post('backup', { user: 'bad' })).status).toBe(400)
  expect((await post('unknown', {})).status).toBe(404)
  expect((await post('product', { url: 'x'.repeat(6000) })).status).toBe(413)
  expect((await fetch(`${base}/api/backup`)).status).toBe(405)
})
test('生产服务限定资源范围、请求类型和频率', async () => {
  expect(() => createSite({ origin: 'http://wardrobe.example' })).toThrow(/HTTPS/)
  const site = createSite()
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  try {
    const address = site.address()
    if (!address || typeof address === 'string') throw new Error('server unavailable')
    const root = `http://127.0.0.1:${address.port}`
    expect((await fetch(`${root}/.env`)).status).toBe(404)
    expect((await fetch(`${root}/unlisted-example-file.css`)).status).toBe(404)
    const unsupported = await fetch(root, { method: 'POST' })
    expect(unsupported.status).toBe(405)
    expect(unsupported.headers.get('referrer-policy')).toBe('no-referrer')
    const submit = (path: string, body: string, type = 'application/json') =>
      fetch(`${root}/api/${path}`, {
        method: 'POST',
        headers: { Origin: root, 'Content-Type': type },
        body,
      })
    expect((await submit('product', '{}', 'text/plain')).status).toBe(415)
    expect((await submit('product', '{')).status).toBe(400)
    expect((await submit('backup', '{}')).status).toBe(503)
    expect((await submit('library', '{}')).status).toBe(405)
    for (let i = 0; i < 10; i++) expect((await submit('assistant', '{}')).status).toBe(503)
    expect((await submit('assistant', '{}')).status).toBe(429)
    expect((await fetch(`${root}/api/capabilities`)).status).toBe(200)
  } finally {
    await new Promise<void>((resolve) => site.close(() => resolve()))
  }
})
test('手动备份创建、验证、覆盖、跨设备读取和删除', async () => {
  const id = { user: `testcase_${randomUUID().slice(0, 8)}`, password: randomUUID() }
  const data = initialData()
  const save = (params: object) => post('backup', { ...id, ...params })
  expect((await save({ action: 'create', data })).status).toBe(200)
  expect((await save({ action: 'create', data })).status).toBe(409)
  expect((await save({ action: 'load', password: randomUUID() })).status).toBe(401)
  const next = {
    ...data,
    profile: {
      ...data.profile,
      name: '小禾',
      learnColors: true,
      colorHints: { 通勤: [{ tone: '藏青', count: 2 }] },
    },
  }
  expect((await save({ action: 'save', data: next })).status).toBe(200)
  const profile = (await (await save({ action: 'load' })).json()).data.profile
  expect(profile.name).toBe('小禾')
  expect(profile).not.toHaveProperty('learnColors')
  expect(profile).not.toHaveProperty('colorHints')
  expect((await save({ action: 'delete' })).status).toBe(200)
  expect((await save({ action: 'load' })).status).toBe(401)
}, 20000)
