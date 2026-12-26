import { type IDBPDatabase, openDB } from 'idb'
import { dataSchema, type Data } from '../domain/schema'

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

export async function readLocal(): Promise<Data | undefined> {
  const connection = await db()
  const saved: unknown = await connection.get('user', 'data')
  if (saved === undefined) return undefined
  return dataSchema.parse(saved)
}

export async function writeLocal(data: Data) {
  const checked = dataSchema.parse(data)
  const connection = await db()
  // Read/write transactions on this store already execute in creation order.
  // Start the commit without waiting for another event loop turn before a reload.
  const tx = connection.transaction('user', 'readwrite', { durability: 'strict' })
  const writing = tx.store.put(checked, 'data')
  tx.commit?.()
  await Promise.all([writing, tx.done])
}
