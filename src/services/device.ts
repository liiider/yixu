import { z } from 'zod'
import { loginDetails, ownerSchema, type Owner } from '../domain/cloud'
import { initialData } from '../domain/defaults'
import { mergeClosets, sameItems } from '../domain/merge'
import type { Data } from '../domain/schema'
import { request, ResponseError } from './api'
import {
  archived,
  readLocal,
  writeLocal,
  StaleDevice,
  type Change,
  type LocalState,
  type Link,
} from './persistence'
import { syncItems, Transfer } from './sync'

export type Phase = 'guest' | 'pending' | 'working' | 'saved' | 'offline' | 'expired' | 'error'
export interface Status {
  phase: Phase
  owner?: Owner
  synced?: number
  message?: string
  progress?: string
  conflicts?: number
}
type Apply = (data: Data, reason: 'login' | 'switch' | 'merge') => void
const delay = 1100
const online = () => navigator.onLine !== false
const pending = (): Phase => (online() ? 'pending' : 'offline')

export class ClosetDevice {
  status: Status = { phase: 'guest' }
  private data = initialData()
  private local: LocalState = {}
  private apply: Apply
  private notify: () => void = () => {}
  private timer?: ReturnType<typeof setTimeout>
  private writes = Promise.resolve()
  private running?: Promise<void>
  private controller?: AbortController
  private channel?: BroadcastChannel
  private active = false
  private blocked = false
  private failures = 0
  private generation = 0
  private transfer = new Transfer()

  constructor(apply: Apply) {
    this.apply = apply
  }

  private report(phase: Phase, extra: Partial<Status> = {}) {
    this.status = { phase, owner: this.local.link?.owner, synced: this.local.link?.synced, ...extra }
    this.notify()
  }
  private serialize(task: () => Promise<void>, editing = false) {
    const next = this.writes.then(task)
    this.writes = next.catch(() => {
      // A failed local edit must never be overwritten by an incoming pull.
      // Background sync errors keep the previous local snapshot retryable.
      if (editing) this.blocked = true
    })
    return next
  }
  async load(fallback = initialData()) {
    let local: LocalState = {}
    const saved = await readLocal((value) => {
      local = value
    })
    this.local = local
    this.data = saved ?? fallback
    this.blocked = false
    this.report(local.link ? pending() : 'guest')
    return saved
  }
  private async commit(
    data: Data,
    link?: Link,
    options: Pick<Change, 'archive' | 'resume' | 'clear'> = {},
  ) {
    const next = crypto.randomUUID()
    await writeLocal(data, {
      stamp: this.local.stamp,
      link,
      next,
      metadataOnly: data === this.data && this.local.stamp !== undefined && !options.clear,
      ...options,
    })
    this.local = { link, stamp: next }
    this.data = data
    this.blocked = false
    this.channel?.postMessage(next)
  }
  private show(reason: Parameters<Apply>[1]) {
    this.generation++
    this.apply(this.data, reason)
  }
  save(data: Data) {
    const owner = this.local.link?.owner.id
    const generation = this.generation
    const prior = this.data
    return this.serialize(async () => {
      if (owner !== this.local.link?.owner.id) throw new StaleDevice('账号已切换，请重新载入。')
      // A background merge may finish between editing and this queued local write.
      const changed = generation !== this.generation
      const next = changed
        ? { ...data, items: mergeClosets(prior.items, data.items, this.data.items).items }
        : data
      const dirty = !sameItems(this.data.items, next.items)
      const link = this.local.link
      await this.commit(next, link && dirty ? { ...link, dirty: true } : link)
      if (changed) this.show('merge')
      if (!owner || !dirty || this.status.phase === 'expired') return
      this.report(pending())
      this.schedule(delay)
    }, true)
  }

  async login(action: 'login' | 'register', user: string, password: string) {
    const details = loginDetails.safeParse({ action, user, password })
    if (!details.success) throw new Error('账号用 3–40 位字母、数字、短横线或下划线，密码至少 12 位。')
    const current = this.local.link
    if (current && current.owner.user !== details.data.user) throw new Error('请先退出当前账号。')
    await this.writes
    if (!online() || this.blocked) throw new Error('请确认本机保存成功并联网后再登录。')
    const owner = await request('identity', ownerSchema, details.data, AbortSignal.timeout(30000))
    if (current && current.owner.id !== owner.id) throw new Error('请使用原账号登录。')
    this.cancel()
    await this.serialize(async () => {
      if (current?.owner.id !== this.local.link?.owner.id) throw new StaleDevice('登录状态已变化，请重试。')
      if (this.blocked) throw new Error('请先完成本机保存。')
      const away = current ? undefined : await archived(owner.id)
      // An existing private profile is resumed after authentication. Keep the
      // newly entered guest fields separate until this account signs out.
      const guest = away ? reconcileData(this.data, []) : current?.guest
      let data = this.data
      if (away) {
        const items = mergeClosets([], data.items, away.data.items).items
        data = { ...away.data, items }
      }
      await this.commit(
        data,
        { ...(current ?? away?.link ?? { owner }), guest, dirty: true },
        { resume: owner.id },
      )
      if (away) this.show('login')
      this.report(pending())
    })
    this.schedule(0)
  }

  private async revoke(owner: Owner) {
    try {
      await request(
        'cloud',
        z.object({ ok: z.literal(true) }),
        { account: owner.id, action: 'logout' },
        AbortSignal.timeout(10000),
      )
    } catch (error) {
      if (!(error instanceof ResponseError && error.status === 401)) throw error
    }
  }
  async logout() {
    const link = this.local.link
    if (!link) return
    if (!online()) throw new Error('请联网后退出，才能安全结束这台设备的登录。')
    this.cancel()
    await this.revoke(link.owner)
    await this.serialize(async () => {
      if (this.local.link?.owner.id !== link.owner.id) throw new StaleDevice('登录状态已变化，请重试。')
      // Only a verified login to the same account may resume pending edits.
      const { guest, ...personal } = this.local.link
      const archive =
        personal.base && !personal.dirty
          ? { data: { ...this.data, items: [] }, link: { owner: link.owner } }
          : { data: this.data, link: personal }
      await this.commit(guest ?? initialData(), undefined, { archive })
      this.transfer.reset()
      this.report('guest')
      this.show('switch')
    })
  }
  async clear() {
    this.cancel()
    const owner = this.local.link?.owner
    if (owner && online()) await this.revoke(owner)
    await this.serialize(async () => {
      if (this.local.link?.owner.id !== owner?.id) throw new StaleDevice('登录状态已变化，请重试。')
      await this.commit(initialData(), undefined, { clear: true })
      this.transfer.reset()
      this.report('guest')
      this.show('switch')
    })
  }

  private cancel() {
    clearTimeout(this.timer)
    this.controller?.abort()
    this.controller = undefined
    this.running = undefined
  }
  private schedule(ms: number) {
    clearTimeout(this.timer)
    if (this.active && online() && this.local.link && !this.blocked && this.status.phase !== 'expired')
      this.timer = setTimeout(() => void this.sync(), ms)
  }
  async sync() {
    clearTimeout(this.timer)
    await this.writes
    const link = this.local.link
    if (!link || this.blocked) return
    if (!online()) {
      this.report('offline')
      return
    }
    if (this.running) return this.running
    const control = new AbortController()
    this.controller = control
    this.running = this.exchange(link, control.signal).finally(() => {
      if (this.controller === control) {
        this.controller = undefined
        this.running = undefined
        if (this.status.phase === 'pending') this.schedule(delay)
      }
    })
    return this.running
  }
  private async exchange(link: Link, signal: AbortSignal) {
    const sent = this.data.items
    this.report('working')
    try {
      const result = await syncItems(link.owner, link.base, sent, {
        signal,
        transfer: this.transfer,
        progress: (done, total) => {
          if (!signal.aborted) this.report('working', { progress: `${done} / ${total}` })
        },
      })
      await this.serialize(async () => {
        if (signal.aborted || this.local.link?.owner.id !== link.owner.id || this.blocked) return
        const rebased =
          sent === this.data.items ? result : mergeClosets(sent, this.data.items, result.items)
        const changed = !sameItems(this.data.items, rebased.items)
        const next = changed ? reconcileData(this.data, rebased.items) : this.data
        const dirty = !sameItems(rebased.items, result.items)
        const confirmed = {
          owner: link.owner,
          guest: link.guest,
          base: result.base,
          synced: Date.now(),
          dirty,
        }
        if (changed || this.local.link.dirty || this.local.link.base?.revision !== result.base.revision)
          await this.commit(next, confirmed)
        else this.local.link = confirmed
        if (changed) this.show('merge')
        this.report(dirty ? pending() : 'saved', {
          conflicts: Math.max(result.conflicts, rebased.conflicts),
        })
      })
      this.failures = 0
    } catch (error) {
      if (signal.aborted) return
      if (!online()) {
        this.report('offline')
        return
      }
      if (error instanceof ResponseError && error.status === 401) {
        this.report('expired')
        return
      }
      this.report('error', {
        message:
          error instanceof Error && error.name === 'Error'
            ? error.message
            : '暂时无法完成同步。本机资料还在，请检查可用空间和网络，然后重试。',
      })
      if (error instanceof ResponseError && error.status === 429) this.schedule(61000)
      else if (!(error instanceof ResponseError && [400, 413].includes(error.status)))
        this.schedule(Math.min(600000, 15000 * 2 ** Math.min(6, this.failures++)))
    }
  }

  start(notify: () => void) {
    this.active = true
    this.notify = notify
    notify()
    this.schedule(0)
    const offline = () => {
      if (!this.local.link || this.status.phase === 'expired') return
      this.cancel()
      this.report('offline')
    }
    const resume = () => {
      if (
        !document.hidden &&
        online() &&
        this.local.link &&
        !this.running &&
        this.status.phase !== 'expired'
      )
        this.schedule(200)
    }
    if (typeof window.BroadcastChannel === 'function') {
      this.channel = new BroadcastChannel('yixu-device')
      this.channel.onmessage = () => {
        void this.serialize(async () => {
          const previous = this.local.link?.owner.id
          const stamp = this.local.stamp
          let local: LocalState = {}
          const saved = await readLocal((state) => {
            local = state
          })
          if (!saved || stamp === local.stamp) return
          this.cancel()
          this.local = local
          this.data = saved
          this.blocked = false
          const switched = previous !== local.link?.owner.id
          if (switched) this.transfer.reset()
          this.show(switched ? 'switch' : 'merge')
          this.report(local.link ? (local.link.dirty ? pending() : 'saved') : 'guest')
          if (local.link?.dirty) this.schedule(5000)
        }).catch(() => this.report('error', { message: '其他标签页的修改暂时读不到，请刷新。' }))
      }
    }
    window.addEventListener('online', resume)
    window.addEventListener('offline', offline)
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', resume)
    return () => {
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', offline)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', resume)
      this.stop()
    }
  }
  stop() {
    this.active = false
    this.notify = () => {}
    this.cancel()
    this.transfer.reset()
    this.channel?.close()
    this.channel = undefined
  }
}

function reconcileData(data: Data, items: Data['items']): Data {
  const trip = data.trip
  if (!trip) return { ...data, items }
  const present = new Set(items.map((item) => item.id))
  const keep = (id: string) => present.has(id)
  return {
    ...data,
    items,
    trip: { ...trip, packed: trip.packed.filter(keep), omitted: trip.omitted.filter(keep) },
  }
}
