import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { conflict, missingPhoto, type PrivateStore } from './cloud-store.ts'

// Opt-in single-server backend. Vercel never uses a transient SQLite file.
export function sqliteStore(file: DatabaseSync | string): PrivateStore {
  if (typeof file === 'string' && file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  const db = typeof file === 'string' ? new DatabaseSync(file) : file
  db.exec(
    'CREATE TABLE IF NOT EXISTS cloud_objects (path TEXT PRIMARY KEY, bytes BLOB NOT NULL, tag TEXT NOT NULL, expires INTEGER)',
  )
  const get = db.prepare(
    'SELECT bytes,tag FROM cloud_objects WHERE path=? AND (expires IS NULL OR expires>?)',
  )
  const create = db.prepare('INSERT OR IGNORE INTO cloud_objects(path,bytes,tag,expires) VALUES(?,?,?,?)')
  const update = db.prepare('UPDATE cloud_objects SET bytes=?,tag=?,expires=? WHERE path=? AND tag=?')
  const keep = db.prepare(
    'UPDATE cloud_objects SET expires=NULL WHERE path=? AND (expires IS NULL OR expires>?)',
  )
  const prune = db.prepare('DELETE FROM cloud_objects WHERE expires IS NOT NULL AND expires<=?')
  const remove = db.prepare('DELETE FROM cloud_objects WHERE path=?')
  return {
    async read(path) {
      const row = get.get(path, Date.now())
      if (!row) return
      if (!(row.bytes instanceof Uint8Array) || typeof row.tag !== 'string')
        throw new Error('Invalid stored record')
      return { bytes: Buffer.from(row.bytes), tag: row.tag }
    },
    async write(path, bytes, tag, ttlDays) {
      const expires = ttlDays ? Date.now() + ttlDays * 86400000 : null
      prune.run(Date.now())
      const changed =
        tag === undefined
          ? create.run(path, bytes, randomUUID(), expires)
          : update.run(bytes, randomUUID(), expires, path, tag)
      if (!changed.changes) throw conflict()
    },
    async keep(paths) {
      if (!paths.every((path) => get.get(path, Date.now()))) throw missingPhoto()
      for (const path of paths) if (!keep.run(path, Date.now()).changes) throw missingPhoto()
    },
    async remove(paths) {
      for (const path of paths) remove.run(path)
    },
    close() {
      if (typeof file === 'string') db.close()
    },
  }
}
