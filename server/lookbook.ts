import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { bookSchema, sampleId } from '../src/domain/lookbook.ts'
import { inspectPhoto } from './look-service.ts'
import { ServiceError } from './remote.ts'

export function importBook(db: DatabaseSync, data: unknown, load: (id: string) => Buffer) {
  const rows = bookSchema.parse(data)
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`CREATE TABLE IF NOT EXISTS lookbook (
      id TEXT PRIMARY KEY, sha256 TEXT NOT NULL UNIQUE, metadata TEXT NOT NULL, jpeg BLOB NOT NULL
    ) STRICT`)
    const save = db.prepare(`INSERT INTO lookbook (id, sha256, metadata, jpeg) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET metadata = excluded.metadata
      WHERE lookbook.sha256 = excluded.sha256`)
    for (const row of rows) {
      const bytes = load(row.id)
      if (bytes.length > 2_000_000 || createHash('sha256').update(bytes).digest('hex') !== row.sha256)
        throw new Error(`${row.id} 图片过大或与标注不符`)
      inspectPhoto(bytes)
      if (!save.run(row.id, row.sha256, JSON.stringify(row), bytes).changes)
        throw new Error(`${row.id} 已用于其他图片`)
    }
    db.exec('COMMIT')
    return rows.length
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function readBook(source: string | DatabaseSync, image: string | null) {
  const db = typeof source === 'string' ? new DatabaseSync(source, { readOnly: true }) : source
  try {
    if (image === null) {
      const rows = db.prepare('SELECT metadata FROM lookbook ORDER BY rowid').all()
      return bookSchema.parse(rows.map((row) => JSON.parse(String(row.metadata))))
    }
    const row = db.prepare('SELECT jpeg FROM lookbook WHERE id = ?').get(sampleId.parse(image))
    if (!(row?.jpeg instanceof Uint8Array)) throw new ServiceError(404, '未找到这张样板。')
    return row.jpeg
  } finally {
    if (typeof source === 'string') db.close()
  }
}
