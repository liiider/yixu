import { type IDBPDatabase, openDB } from 'idb'
import { z } from 'zod'
import { dataSchema, type Data } from '../domain/schema'
import { ownerSchema, snapshotSchema } from '../domain/cloud'
import { personalSchema, type SavedLook } from '../domain/lookbook'

let stored: { factory: IDBFactory; connection: Promise<IDBPDatabase> } | undefined

function db() {
  if (stored && stored.factory === indexedDB) return stored.connection
  const factory = indexedDB
  function invalidate() {
    if (stored?.connection === connection) stored = undefined
  }
  const connection = openDB('yixu-local-v1', 1, {
    upgrade(store) {
      store.createObjectStore('user')
    },
    blocking(_previous, _next, event) {
      invalidate()
      const previous = event.target as IDBDatabase
      previous.close()
    },
    terminated: invalidate,
  }).catch((error) => {
    invalidate()
    throw error
  })
  stored = { factory, connection }
  return connection
}

const linkSchema = z.strictObject({
  owner: ownerSchema,
  guest: dataSchema.refine((data) => data.items.length === 0).optional(),
  base: snapshotSchema.optional(),
  synced: z.number().optional(),
  dirty: z.boolean().optional(),
})
export type Link = z.infer<typeof linkSchema>
export interface LocalState {
  stamp?: string
  link?: Link
}
const archiveSchema = z.strictObject({ data: dataSchema, link: linkSchema })
export type Archive = z.infer<typeof archiveSchema>
export async function archived(id: string): Promise<Archive | undefined> {
  const result = await (await db()).get('user', `away/${id}`)
  if (result === undefined) return
  const entry = archiveSchema.parse(result)
  if (entry.link.owner.id !== id) throw new Error('本机账号记录不匹配。')
  return entry
}

export async function readLocal(observe?: (state: LocalState) => void): Promise<Data | undefined> {
  const connection = await db()
  const tx = connection.transaction('user', 'readonly')
  const [saved, link, stamp] = await Promise.all([
    tx.store.get('data'),
    tx.store.get('sync'),
    tx.store.get('stamp'),
    tx.done,
  ])
  const state = { link: linkSchema.optional().parse(link), stamp: z.uuid().optional().parse(stamp) }
  if (state.link && saved === undefined) throw new Error('本机衣橱暂时无法读取。')
  observe?.(state)
  if (saved === undefined) return undefined
  return dataSchema.parse(saved)
}

export class StaleDevice extends Error {}

// Keep screenshots separate from the wardrobe snapshot and cloud/backup payloads.
// Check the owner in the same transaction that reads or writes the collection.
function savedPrefix(sync: unknown, owner?: string) {
  if (linkSchema.optional().parse(sync)?.owner.id !== owner)
    throw new StaleDevice('账号已变化，请刷新后再操作。')
  return `looks/${owner ?? 'guest'}/`
}

export async function readSavedLooks(owner?: string) {
  const tx = (await db()).transaction('user', 'readonly')
  const prefix = savedPrefix(await tx.store.get('sync'), owner)
  const rows = await tx.store.getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`))
  await tx.done
  return rows.map((row) => personalSchema.parse(row)).sort((a, b) => b.checked.localeCompare(a.checked))
}

export async function saveLook(owner: string | undefined, input: SavedLook) {
  const row = personalSchema.parse(input)
  const tx = (await db()).transaction('user', 'readwrite', { durability: 'strict' })
  const prefix = savedPrefix(await tx.store.get('sync'), owner)
  const key = prefix + row.sha256
  if (await tx.store.getKey(key)) throw new Error('已收藏过这张图。')
  await Promise.all([tx.store.add(row, key), tx.done])
  return row
}
export interface Change extends LocalState {
  next: string
  archive?: Archive
  resume?: string
  clear?: boolean
  metadataOnly?: boolean
}
export async function writeLocal(data: Data, change?: Change) {
  const checked = change?.metadataOnly ? undefined : dataSchema.parse(data)
  const connection = await db()
  // The old data key stays readable. Data, owner, and the last acknowledged
  // snapshot move together. A stale tab cannot save into another account.
  const tx = connection.transaction('user', 'readwrite', { durability: 'strict' })
  if (change && (await tx.store.get('stamp')) !== change.stamp) {
    await tx.done
    throw new StaleDevice('其他标签页刚更新了资料，请重新载入后再操作。')
  }
  const writes: Promise<unknown>[] = []
  if (change?.clear) writes.push(tx.store.clear())
  if (change?.archive) writes.push(tx.store.put(change.archive, `away/${change.archive.link.owner.id}`))
  if (change?.resume) writes.push(tx.store.delete(`away/${change.resume}`))
  if (change) {
    writes.push(change.link ? tx.store.put(change.link, 'sync') : tx.store.delete('sync'))
    writes.push(tx.store.put(change.next, 'stamp'))
  }
  if (checked) writes.push(tx.store.put(checked, 'data'))
  tx.commit?.()
  await Promise.all([...writes, tx.done])
}
