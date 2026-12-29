import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { expect, beforeEach, afterEach, test, vi } from 'vitest'
import { initialData, newItem } from '../src/domain/defaults'
import type { Entry } from '../src/domain/cloud'
import { readLocal, writeLocal } from '../src/services/persistence'
import { ClosetDevice } from '../src/services/device'

const shirt = { ...newItem(), name: '羊毛开衫', color: '棕色' }
const coat = { ...newItem('外套'), name: '冲锋衣', color: '橙色' }
const guest = { ...initialData(), items: [shirt] }
guest.profile.name = '只在本机'
const winter = { id: crypto.randomUUID(), user: 'winter' }
const summer = { id: crypto.randomUUID(), user: 'summer' }
const server = new Map<string, { revision: string; items: Entry[] }>()
let online = true
let signed: string = winter.id
const requests: string[] = []
beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('navigator', {
    get onLine() {
      return online
    },
  })
  requests.length = 0
  server.clear()
  online = true
  for (const owner of [winter, summer]) server.set(owner.id, { revision: owner.id, items: [] })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, options: RequestInit) => {
      const payload = JSON.parse(String(options.body))
      requests.push(payload.action)
      if (!online) throw new Error('offline')
      if (payload.action === 'login') {
        const owner = payload.user === winter.user ? winter : summer
        signed = owner.id
        return Response.json(owner)
      }
      if (payload.account !== signed) return Response.json({ error: '请重新登录' }, { status: 401 })
      const remote = server.get(signed)
      if (payload.action === 'logout') {
        signed = ''
        return Response.json({ ok: true })
      }
      if (!remote) throw new Error('Unknown owner')
      if (payload.action === 'pull') return Response.json(remote)
      if (payload.action === 'push') {
        if (JSON.stringify(payload).includes('只在本机')) throw new Error('Private profile leaked')
        remote.items = payload.items
        remote.revision = crypto.randomUUID()
        return Response.json({ revision: remote.revision })
      }
      throw new Error('Unexpected action')
    }),
  )
})
const devices: ClosetDevice[] = []
afterEach(() => {
  for (const device of devices) device.stop()
  devices.length = 0
  vi.unstubAllGlobals()
})
async function boot() {
  const device = new ClosetDevice(() => {})
  devices.push(device)
  await device.load()
  return device
}
const login = (d: ClosetDevice, user = winter.user) => d.login('login', user, crypto.randomUUID())
test('旧版访客资料原位升级，断网重启后未同步修改可以接着上传', async () => {
  await writeLocal(guest)
  const first = await boot()
  await first.save({ ...guest, items: [shirt, coat] })
  await first.sync()
  expect(requests).toEqual([])
  await login(first)
  await first.sync()
  expect(first.status.phase).toBe('saved')
  expect(server.get(winter.id)?.items).toHaveLength(2)
  online = false
  await first.save({ ...guest, items: [{ ...shirt, size: 'M' }] })
  await first.sync()
  expect(first.status.phase).toBe('offline')
  first.stop()
  const next = await boot()
  expect(next.status.owner).toEqual(winter)
  expect((await readLocal())?.items[0].size).toBe('M')
  online = true
  await next.sync()
  expect(server.get(winter.id)?.items).toEqual([{ ...shirt, size: 'M' }])
  expect((await readLocal())?.profile.name).toBe(guest.profile.name)
})
test('退出后不串号，失效会话的修改仅供原账号重新登录后补传，清本机不会删云端', async () => {
  await writeLocal(guest)
  const d = await boot()
  await login(d)
  await d.sync()
  signed = summer.id
  await d.save({ ...guest, items: [{ ...shirt, size: 'L' }] })
  await d.sync()
  expect(d.status.phase).toBe('expired')
  await d.logout()
  expect((await readLocal())?.items).toEqual([])
  expect((await readLocal())?.profile.name).toBe('')
  await login(d, summer.user)
  await d.sync()
  expect(server.get(summer.id)?.items).toEqual([])
  await d.logout()
  await d.save({ ...initialData(), items: [coat] })
  await login(d)
  await d.sync()
  expect((await readLocal())?.profile.name).toBe(guest.profile.name)
  expect(server.get(winter.id)?.items).toEqual([coat, { ...shirt, size: 'L' }])
  await d.clear()
  expect((await readLocal())?.items).toEqual([])
  await d.sync()
  expect(server.get(winter.id)?.items).toHaveLength(2)
})
test('同步请求在途时新增、删除不会被稍后返回的旧结果覆盖', async () => {
  await writeLocal(guest)
  const d = await boot()
  await login(d)
  await d.sync()
  const original = fetch
  const pause = Promise.withResolvers<void>()
  const called = Promise.withResolvers<void>()
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    const response = await original(url, options)
    if (JSON.parse(String(options.body)).action === 'push') {
      called.resolve()
      await pause.promise
    }
    return response
  })
  await d.save({ ...guest, items: [{ ...shirt, size: 'XL' }] })
  const sync = d.sync()
  await called.promise
  await d.save({ ...guest, items: [coat] })
  pause.resolve()
  await sync
  await d.sync()
  expect((await readLocal())?.items).toEqual([coat])
  expect(server.get(winter.id)?.items).toEqual([coat])
})
test('另一个标签页切换账号后，旧标签不能写入其衣橱', async () => {
  await writeLocal(guest)
  const a = await boot(),
    b = await boot()
  await login(a)
  await a.sync()
  await expect(b.save({ ...guest, items: [coat] })).rejects.toThrow()
  expect((await readLocal())?.items).toEqual([shirt])
})
test('再次登录时，访客新建的个人档案不会覆盖原账号，也不会悄悄丢失', async () => {
  await writeLocal(guest)
  const d = await boot()
  await login(d)
  await d.sync()
  await d.logout()
  const visitor = initialData()
  visitor.profile.name = '临时访客'
  await d.save({ ...visitor, items: [coat] })
  await login(d)
  await d.sync()
  expect((await readLocal())?.profile.name).toBe('只在本机')
  expect((await readLocal())?.items).toHaveLength(2)
  await d.logout()
  expect((await readLocal())?.profile.name).toBe('临时访客')
  expect((await readLocal())?.items).toEqual([])
})
test('云端衣橱无变化时不重写本机图片，远端移除同步清理本地打包记录', async () => {
  const trip = {
    city: '杭州',
    start: '2026-12-29',
    days: [{ scene: '通勤' as const, walk: false, rain: false, source: '手动' as const }],
    oneShoe: false,
    packed: [shirt.id],
    omitted: [],
    departed: false,
    changes: 0,
    extraPacked: false,
  }
  await writeLocal({ ...guest, trip })
  const d = await boot()
  await login(d)
  await d.sync()
  let stamp: string | undefined
  await readLocal((state) => {
    stamp = state.stamp
  })
  await d.sync()
  await readLocal((state) => expect(state.stamp).toBe(stamp))
  server.set(winter.id, { revision: crypto.randomUUID(), items: [] })
  await d.sync()
  expect((await readLocal())?.items).toEqual([])
  expect((await readLocal())?.trip?.packed).toEqual([])
})
