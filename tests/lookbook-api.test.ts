import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import jpeg from 'jpeg-js'
import { expect, it } from 'vitest'
import { createApi } from '../server/api'
import { importBook } from '../server/lookbook'
import entries from '../docs/five-looks.json'

const bytes = jpeg.encode({ data: Buffer.alloc(320 * 400 * 4), width: 320, height: 400 }).data
const entry = { ...entries[0], sha256: createHash('sha256').update(bytes).digest('hex') }

it('校验图片和标签，重复导入不增量，失败时整批回滚', () => {
  const db = new DatabaseSync(':memory:')
  try {
    importBook(db, [entry], () => bytes)
    importBook(db, [entry], () => bytes)
    expect(() => importBook(db, [{ ...entry, title: '不应更新' }, entries[1]], () => bytes)).toThrow()
    const rows = db.prepare('SELECT metadata FROM lookbook').all()
    expect(rows).toHaveLength(1)
    expect(JSON.parse(String(rows[0].metadata))).toEqual(entry)
  } finally {
    db.close()
  }
})

it('通过本机 API 读回标签及 JPEG，拒绝跨站、非法编号和公开站点', async () => {
  const db = new DatabaseSync(':memory:')
  importBook(db, [entry], () => bytes)
  try {
    for (const origin of [undefined, 'https://site.example']) {
      const api = createApi({ lookbook: db, origin })
      const server = createServer(api.handle)
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
      const address = server.address()
      if (!address || typeof address === 'string') throw new Error()
      const root = `http://127.0.0.1:${address.port}/api/`
      try {
        const caps = await (await fetch(`${root}capabilities`)).json()
        const url = `${root}lookbook`
        if (origin) {
          expect(caps.lookbook).toBeUndefined()
          expect((await fetch(url)).status).toBe(404)
          expect((await fetch(`${url}?image=oggi-01`)).status).toBe(404)
          continue
        }
        expect(caps.lookbook).toBe(true)
        expect(await (await fetch(url)).json()).toEqual([entry])
        const image = await fetch(`${url}?image=oggi-01`)
        expect(image.headers.get('content-type')).toBe('image/jpeg')
        expect(Buffer.from(await image.arrayBuffer()).equals(bytes)).toBe(true)
        expect((await fetch(`${url}?image=missing`)).status).toBe(404)
        expect((await fetch(`${url}?image=../outside`)).status).toBe(400)
        expect((await fetch(url, { headers: { Origin: 'https://other.example' } })).status).toBe(403)
      } finally {
        await new Promise<void>((done) => server.close(() => done()))
        await api.close()
      }
    }
  } finally {
    db.close()
  }
})
