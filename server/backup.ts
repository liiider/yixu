import { randomBytes } from 'node:crypto'
import { decrypt, encrypt, getKey } from './sealed.ts'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { dataSchema, withoutSignals, type Data } from '../src/domain/schema.ts'
import { ServiceError } from './remote.ts'

const payload = z
  .object({
    action: z.enum(['create', 'save', 'load', 'delete']),
    user: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{3,40}$/)
      .toLowerCase(),
    password: z.string().min(12).max(128),
    data: dataSchema.transform(withoutSignals).optional(),
  })
  .strict()
const invalid = () => new ServiceError(401, '账号或口令无法验证。')
function seal(data: Data, user: string, key: Buffer) {
  return encrypt(Buffer.from(JSON.stringify(data)), user, key)
}
function unseal(data: Uint8Array, user: string, key: Buffer) {
  try {
    return decrypt(data, user, key)
  } catch {
    throw invalid()
  }
}
export function vault(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(
    'CREATE TABLE IF NOT EXISTS accounts (user TEXT PRIMARY KEY, salt BLOB NOT NULL, sealed BLOB NOT NULL, updated TEXT NOT NULL)',
  )
  let active = 0
  async function perform(input: unknown) {
    const { action, user, password, data } = payload.parse(input)
    if ((action === 'save' || action === 'create') && !data) throw new ServiceError(400, '请提交完整资料。')
    if (active >= 2) throw new ServiceError(429, '当前操作较多，请稍后重试。')
    active++
    try {
      const existing = db.prepare('SELECT salt, sealed, updated FROM accounts WHERE user=?').get(user)
      const salt = existing?.salt instanceof Uint8Array ? existing.salt : randomBytes(16)
      const key = await getKey(password, salt)
      const updated = new Date().toISOString()
      try {
        if (action === 'create' && data) {
          const change = db
            .prepare('INSERT OR IGNORE INTO accounts VALUES(?,?,?,?)')
            .run(user, salt, seal(data, user, key), updated)
          if (!change.changes) throw new ServiceError(409, '无法创建这个账号，请更换名称或登录更新。')
          return { updated }
        }
        if (!existing || !(existing.sealed instanceof Uint8Array)) throw invalid()
        const clear = unseal(existing.sealed, user, key)
        if (action === 'load')
          return {
            updated: existing.updated,
            data: withoutSignals(dataSchema.parse(JSON.parse(clear.toString('utf8')))),
          }
        const change =
          action === 'save' && data
            ? db
                .prepare('UPDATE accounts SET sealed=?, updated=? WHERE user=? AND salt=? AND updated=?')
                .run(seal(data, user, key), updated, user, salt, existing.updated)
            : db
                .prepare('DELETE FROM accounts WHERE user=? AND salt=? AND updated=?')
                .run(user, salt, existing.updated)
        if (!change.changes) throw new ServiceError(409, '远端资料已变化，请重新核对。')
        return { updated }
      } finally {
        key.fill(0)
      }
    } finally {
      active--
    }
  }
  return { perform, close: () => db.close() }
}
