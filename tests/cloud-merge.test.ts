import { beforeEach, afterEach, test, expect, vi } from 'vitest'
import { newItem } from '../src/domain/defaults'
import type { Entry } from '../src/domain/cloud'
import { mergeClosets } from '../src/domain/merge'
import { syncItems, photoDigest, Transfer } from '../src/services/sync'

const shirt = { ...newItem(), name: '白衬衫', color: '白色' }
const coat = { ...newItem('外套'), name: '夹克', color: '卡其色' }
const photo = 'data:image/jpeg;base64,YWJj'
const owner = { user: 'winter', id: crypto.randomUUID() }
const revision = crypto.randomUUID()
const calls: Record<string, unknown>[] = []
const remote = { items: [] as Entry[], revision }
const snap = (items: Entry[]) => ({ items, revision })
beforeEach(() => {
  calls.length = 0
  remote.items = []
  remote.revision = revision
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      calls.push(body)
      if (body.action === 'pull') return Response.json(remote)
      if (body.action === 'upload') return Response.json({ photoId: body.photoId })
      if (body.action === 'photo') return Response.json({ photo })
      if (body.action !== 'push') throw new Error('Unknown operation')
      remote.items = body.items
      remote.revision = crypto.randomUUID()
      return Response.json({ revision: remote.revision })
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())
test('本机与云端都有衣服时合并，不把两个相似的单品当成同一件', () => {
  const another = { ...shirt, id: crypto.randomUUID() }
  expect(mergeClosets([], [shirt, another], [shirt, coat]).items).toEqual([another, shirt, coat])
  expect(mergeClosets([shirt, coat], [shirt], [coat]).items).toEqual([])
  expect(mergeClosets([shirt], [], [{ ...shirt, color: '米色' }]).items).toEqual([
    { ...shirt, color: '米色' },
  ])
  expect(mergeClosets([shirt], [{ ...shirt, color: '米色' }], []).items).toEqual([
    { ...shirt, color: '米色' },
  ])
})
test('并发修改不同字段自动合并，同一字段冲突保留两版且重试不复制第三份', () => {
  const a = { ...shirt, brand: 'A' },
    b = { ...shirt, brand: 'B' }
  expect(mergeClosets([shirt], [a], [{ ...shirt, size: 'S' }])).toEqual({
    items: [{ ...a, size: 'S' }],
    conflicts: 0,
  })
  const both = mergeClosets([shirt], [a], [b])
  expect(both.conflicts).toBe(1)
  expect(both.items.map((item) => item.brand).sort()).toEqual(['A', 'B'])
  expect(new Set(both.items.map((i) => i.id)).size).toBe(2)
  expect(mergeClosets([shirt], [a], both.items).items).toEqual(both.items)
})
test('首登双向合并，重复照片只传一次，改文字不再传图，重新打开也不重复写云端', async () => {
  remote.items = [coat]
  const initial = await syncItems(owner, undefined, [
    { ...shirt, photo },
    { ...shirt, id: 'second', photo },
  ])
  expect(initial.items).toHaveLength(3)
  expect(initial.items[0].photo).toEqual(photo)
  expect(calls.map((call) => call.action)).toEqual(['pull', 'upload', 'push'])
  expect(JSON.stringify(initial.base)).not.toContain('base64')
  expect(JSON.stringify(calls.at(-1))).not.toContain('base64')
  expect(calls.every((call) => call.account === owner.id)).toBe(true)
  calls.length = 0
  const result = await syncItems(owner, initial.base, initial.items)
  expect(calls.map((call) => call.action)).toEqual(['pull'])
  calls.length = 0
  const edited = [{ ...result.items[0], brand: 'A' }, ...result.items.slice(1)]
  await syncItems(owner, result.base, edited)
  expect(calls.map((call) => call.action)).toEqual(['pull', 'push'])
})
test('换设备只取一次同一照片，损坏或缺失不进入本机', async () => {
  const photoId = await photoDigest(photo)
  remote.items = [
    { ...shirt, photoId },
    { ...coat, photoId },
  ]
  const restored = await syncItems(owner, undefined, [])
  expect(restored.items).toEqual([
    { ...shirt, photo },
    { ...coat, photo },
  ])
  expect(calls.map((call) => call.action)).toEqual(['pull', 'photo'])
  remote.items = [{ ...shirt, photoId: '0'.repeat(64) }]
  await expect(syncItems(owner, undefined, [])).rejects.toThrow(/照片/)
})
test('写入碰到新版本重新拉取和合并，保留另一台设备新加的衣服', async () => {
  const original = fetch
  let rejected = false
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!rejected && JSON.parse(String(init.body)).action === 'push') {
      rejected = true
      remote.items = [coat]
      remote.revision = crypto.randomUUID()
      return Response.json({ error: '冲突' }, { status: 409 })
    }
    return original(url, init)
  })
  const result = await syncItems(owner, snap([]), [shirt])
  expect(result.items).toEqual([shirt, coat])
  expect(remote.items).toEqual(result.items)
})
test('超过衣橱上限时不截断，不发任何覆盖请求', async () => {
  remote.items = Array.from({ length: 1000 }, (_, i) => ({ ...shirt, id: `t${i}` }))
  await expect(syncItems(owner, undefined, [coat])).rejects.toThrow(/1000/)
  expect(calls.map((c) => c.action)).toEqual(['pull'])
})
test('大衣橱断线重试跳过传完的照片，每次请求只有一张图片', async () => {
  const first = fetch
  let offline = true
  let transfers = 0
  let largest = 0
  const items = Array.from({ length: 5 }, (_, i) => ({
    ...shirt,
    id: `batch-${i}`,
    photo: `data:image/png;base64,${Buffer.alloc(850000, i).toString('base64')}`,
  }))
  const transfer = new Transfer()
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const body = String(init.body)
    largest = Math.max(largest, body.length)
    if (JSON.parse(body).action === 'upload') {
      transfers++
      if (offline && transfers > 3) throw new Error('offline')
    }
    return first(url, init)
  })
  await expect(syncItems(owner, undefined, items, { transfer })).rejects.toThrow()
  expect(remote.items).toHaveLength(0)
  offline = false
  transfers = 0
  const restored = await syncItems(owner, undefined, items, { transfer })
  expect(transfers).toBe(2)
  expect(restored.items).toEqual(items)
  expect(largest).toBeLessThan(1500000)
  expect(calls.filter((c) => c.action === 'upload')).toHaveLength(5)
})
test('同版本复用本机已经确认的清单，避免下载整个衣橱', async () => {
  const original = fetch
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const input = JSON.parse(String(init.body))
    if (input.action === 'pull' && input.known === revision) return Response.json({ revision })
    return original(url, init)
  })
  const next = await syncItems(owner, snap([shirt]), [shirt])
  expect(next.items).toEqual([shirt])
  expect(calls.length).toBe(0)
})
