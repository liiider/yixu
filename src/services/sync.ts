import type { z } from 'zod'
import {
  pullSchema,
  commitSchema,
  uploadSchema,
  downloadSchema,
  type CloudRequest,
  type Owner,
  type Snapshot,
  type Entry,
} from '../domain/cloud'
import { mergeClosets, sameItems } from '../domain/merge'
import type { Item } from '../domain/schema'
import { request, ResponseError } from './api'

export async function photoDigest(photo: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(photo))
  return Array.from(new Uint8Array(bytes), (value) => value.toString(16).padStart(2, '0')).join('')
}
const fingerprints = new WeakMap<Item, { photo: string; id: string }>()
async function split(items: Item[], signal?: AbortSignal) {
  const photos = new Map<string, string>()
  const rows: Entry[] = []
  for (const item of items) {
    signal?.throwIfAborted()
    const { photo, ...fields } = item
    if (!photo) {
      rows.push(fields)
      continue
    }
    const cached = fingerprints.get(item)
    const photoId = cached?.photo === photo ? cached.id : await photoDigest(photo)
    fingerprints.set(item, { photo, id: photoId })
    photos.set(photoId, photo)
    rows.push({ ...fields, photoId })
  }
  return { photos, rows }
}
function hydrate(entries: Entry[], photos: Map<string, string>): Item[] {
  return entries.map(({ photoId, ...item }) => {
    if (!photoId) return item
    const photo = photos.get(photoId)
    if (!photo) throw new Error('单品照片不完整，请重新同步。')
    const result = { ...item, photo }
    fingerprints.set(result, { photo, id: photoId })
    return result
  })
}
const photoKeys = (rows: Entry[]) => new Set(rows.flatMap((row) => (row.photoId ? [row.photoId] : [])))
// An interrupted transfer can resume in this tab. Never share partial photos
// between accounts or retry an old upload against a different revision.
export class Transfer {
  private scope = ''
  private expires = 0
  private uploads = new Set<string>()
  private downloads = new Map<string, string>()
  forSnapshot(account: string, revision: string) {
    const scope = `${account}/${revision}`
    if (scope !== this.scope || Date.now() >= this.expires) {
      this.reset()
      this.scope = scope
      this.expires = Date.now() + 86400000
    }
    return { uploads: this.uploads, downloads: this.downloads }
  }
  reset() {
    this.scope = ''
    this.uploads = new Set()
    this.downloads = new Map()
  }
}
export interface SyncOptions {
  transfer?: Transfer
  signal?: AbortSignal
  progress?: (completed: number, total: number) => void
}
export async function syncItems(
  owner: Owner,
  base: Snapshot | undefined,
  items: Item[],
  options: SyncOptions = {},
) {
  const { photos, rows } = await split(items, options.signal)
  const transfer = options.transfer ?? new Transfer()
  async function exchange() {
    function call<T>(schema: z.ZodType<T>, payload: CloudRequest) {
      const timeout = AbortSignal.timeout(35000)
      const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout
      return request('cloud', schema, payload, signal)
    }
    const account = owner.id
    const resultOfPull = await call(pullSchema, { account, action: 'pull', known: base?.revision })
    const { revision } = resultOfPull
    const entries = resultOfPull.items ?? (base?.revision === revision ? base.items : undefined)
    if (!entries) throw new Error('云端清单不完整，请重新同步。')
    const remote = { revision, items: entries }
    if (base && base.revision !== owner.id && remote.revision === owner.id)
      throw new Error('云端衣橱暂时读不到，本机的衣服都还在。')
    const { items: merged, conflicts } = mergeClosets(base?.items ?? [], rows, remote.items)
    const present = photoKeys(remote.items)
    const { uploads, downloads } = transfer.forSnapshot(account, revision)
    for (const [hash, image] of downloads) photos.set(hash, image)
    const changes = [...photoKeys(merged)].filter(
      (hash) => !photos.has(hash) || (!present.has(hash) && !uploads.has(hash)),
    )
    const exchangePhoto = async (photoId: string) => {
      const details = { account, revision, photoId }
      const photo = photos.get(photoId)
      if (photo) {
        const ack = await call(uploadSchema, { ...details, action: 'upload', photo })
        if (ack.photoId !== photoId) throw new Error('照片还没传完，请重新同步。')
        uploads.add(photoId)
      } else {
        const image = await call(downloadSchema, { ...details, action: 'photo' })
        if ((await photoDigest(image.photo)) !== photoId) throw new Error('单品照片不完整，请重新同步。')
        photos.set(photoId, image.photo)
        downloads.set(photoId, image.photo)
      }
    }
    // Limit memory and keep individual requests below the hosting body limit.
    if (changes.length) options.progress?.(0, changes.length)
    for (let i = 0; i < changes.length; i += 3) {
      const batch = changes.slice(i, i + 3)
      await Promise.all(batch.map(exchangePhoto))
      options.progress?.(i + batch.length, changes.length)
    }
    const local = sameItems(rows, merged) ? items : hydrate(merged, photos)
    if (sameItems(remote.items, merged)) return { items: local, base: remote, conflicts }
    const result = await call(commitSchema, { account, action: 'push', revision, items: merged })
    return { items: local, base: { revision: result.revision, items: merged }, conflicts }
  }
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await exchange()
      transfer.reset()
      return result
    } catch (error) {
      if (error instanceof ResponseError && [400, 401].includes(error.status)) transfer.reset()
      if (!(error instanceof ResponseError && error.status === 409) || attempt >= 2) throw error
    }
  }
}
