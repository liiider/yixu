import { lstatSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import entries from '../docs/five-looks.json' with { type: 'json' }
import { importBook } from './lookbook.ts'

const folder = resolve('.local/look-data-pilot/source-check-20/outfit-previews')
const db = new DatabaseSync('.local/lookbook.sqlite')
try {
  const count = importBook(db, entries, (id) => {
    const file = resolve(folder, `${id}.jpg`)
    const info = lstatSync(file)
    if (!info.isFile() || info.size > 2_000_000) throw new Error(`请核对 ${id}.jpg`)
    return readFileSync(file)
  })
  console.log(`已核对并导入 ${count} 套穿搭到 .local/lookbook.sqlite`)
} finally {
  db.close()
}
