import { createServer } from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import { afterAll, expect, test } from 'vitest'
import { createApi, settings } from '../server/api'
import { newItem } from '../src/domain/defaults'
import { DatabaseSync } from 'node:sqlite'

const database = new DatabaseSync(':memory:')
const api = createApi({ cloud: { database } })
const server = createServer(api.handle)
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
const address = server.address()
if (!address || typeof address === 'string') throw new Error()
const base = `http://127.0.0.1:${address.port}`
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await api.close()
})
const call = (path: string, payload: unknown, cookie = '', origin = base) =>
  fetch(`${base}/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, Cookie: cookie },
    body: JSON.stringify(payload),
  })
const account = { user: 'closet_Winter', password: randomUUID() }
const photo = `data:image/webp;base64,${Buffer.from('local wardrobe photo').toString('base64')}`
const photoId = createHash('sha256').update(photo).digest('hex')
const item = { ...newItem(), name: '独有的白色高领衫', color: '白色', photoId }
async function auth(action = 'login', input = account) {
  const result = await call('identity', { action, ...input })
  expect(result.status).toBe(200)
  expect(result.headers.get('cache-control')).toBe('no-store')
  const cookie = result.headers.get('set-cookie') ?? ''
  expect(cookie).toMatch(/HttpOnly/i)
  expect(cookie).toMatch(/SameSite=Strict/i)
  const { id, user } = await result.json()
  expect(user).toBe(input.user.toLowerCase())
  const token = cookie.split(';')[0]
  return {
    id,
    token,
    send: (action: string, body: object = {}) => call('cloud', { action, account: id, ...body }, token),
  }
}
test('只有专门启用的环境会连接衣橱存储，本地旧备份开关独立', async () => {
  expect(settings({ YIXU_SYNC: '1' }).cloud).toBeUndefined()
  expect(settings({ BLOB_STORE_ID: 'project', VERCEL_ENV: 'preview' }).cloud).toBeUndefined()
  expect(settings({ BLOB_STORE_ID: 'project', VERCEL_ENV: 'production' }).cloud).toEqual({ blob: true })
  expect((await fetch(`${base}/api/capabilities`).then((r) => r.json())).cloud).toBe(true)
  expect((await call('identity', { action: 'register', user: '!bad', password: 'short' })).status).toBe(400)
  expect(
    (await call('identity', { action: 'register', ...account }, '', 'https://other.invalid')).status,
  ).toBe(403)
})
test('账号隔离、口令校验、版本原子更新、照片分离与退出撤销', async () => {
  const a = await auth('register')
  expect((await call('identity', { action: 'register', ...account })).status).toBe(409)
  expect((await call('identity', { action: 'login', ...account, password: randomUUID() })).status).toBe(401)
  const second = await auth('login', { ...account, user: account.user.toLowerCase() })
  const other = await auth('register', { ...account, user: 'different' })
  expect(second.id).toBe(a.id)
  expect(other.id).not.toBe(a.id)
  expect((await call('cloud', { action: 'pull', account: a.id })).status).toBe(401)
  expect((await other.send('pull', { account: a.id })).status).toBe(401)
  const { items, revision } = await (await a.send('pull')).json()
  expect(items).toEqual([])
  const commit = { revision, items: [item] }
  expect((await a.send('push', { ...commit, profile: {} })).status).toBe(400)
  expect((await a.send('push', { ...commit, items: [{ ...item, photo }] })).status).toBe(400)
  expect((await a.send('push', commit)).status).toBe(400)
  expect((await a.send('upload', { revision, photoId, photo: `${photo}AAAA` })).status).toBe(400)
  const upload = await a.send('upload', { revision, photoId, photo })
  expect(upload.status).toBe(200)
  expect(await upload.json()).toEqual({ photoId })
  const result = await a.send('push', commit)
  expect(result.status).toBe(200)
  const next = await result.json()
  expect(next.revision).not.toBe(revision)
  const restored = await (await second.send('pull')).json()
  expect(restored).toEqual({ ...next, items: [item] })
  expect(await (await second.send('pull', { known: next.revision })).json()).toEqual(next)
  expect((await second.send('push', { ...commit, items: [] })).status).toBe(409)
  expect(await (await second.send('photo', { photoId, revision: next.revision })).json()).toEqual({ photo })
  const elsewhere = await (await other.send('pull')).json()
  expect(elsewhere.items).toEqual([])
  expect((await other.send('photo', { photoId, revision: elsewhere.revision })).status).toBe(404)
  expect((await other.send('push', { ...commit, revision: elsewhere.revision })).status).toBe(400)
  const raw = database
    .prepare('SELECT * FROM cloud_objects')
    .all()
    .map((row) =>
      Object.values(row)
        .map((value) => (value instanceof Uint8Array ? Buffer.from(value).toString() : String(value)))
        .join(),
    )
    .join()
  for (const secret of [
    account.password,
    account.user.toLowerCase(),
    a.token.split('=')[1],
    item.name,
    'local wardrobe photo',
    photo,
  ])
    expect(raw.includes(secret)).toBe(false)
  expect((await a.send('logout')).status).toBe(200)
  expect((await a.send('pull')).status).toBe(401)
  expect((await second.send('pull')).status).toBe(200)
  const gone = await second.send('push', { ...commit, revision: next.revision, items: [] })
  expect(gone.status).toBe(200)
  expect((await second.send('photo', { photoId, revision: (await gone.json()).revision })).status).toBe(404)
})
test('并发添加使用条件写入，不会互相覆盖', async () => {
  const a = await auth('register', { ...account, user: 'winter2' })
  const { revision } = await (await a.send('pull')).json()
  const send = (name: string) =>
    a.send('push', { items: [{ ...item, photoId: undefined, name }], revision })
  const results = await Promise.all([send('A'), send('B')])
  expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  const items = (await (await a.send('pull')).json()).items
  expect(items).toHaveLength(1)
  expect(items[0].name).toBe(results[0].ok ? 'A' : 'B')
})
