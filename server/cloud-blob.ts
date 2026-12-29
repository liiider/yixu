import { BlobPreconditionFailedError, del, get, head, put, setTtl } from '@vercel/blob'
import { conflict, missingPhoto, type PrivateStore } from './cloud-store.ts'

async function read(path: string, mode?: 'update') {
  // Conditional PUT needs the storage API's ETag, which can differ from an
  // HTTP download validator. Read it BEFORE fetching the uncached bytes. A
  // concurrent writer can then only cause a safe conflict, never a stale PUT.
  const metadata = mode === 'update' ? await head(path) : undefined
  const result = await get(path, { access: 'private', useCache: false })
  if (!result) {
    if (metadata) throw conflict()
    return
  }
  const tag = metadata ? metadata.etag : result.blob.etag
  if (result.statusCode !== 200 || !tag) throw new Error('Storage read incomplete')
  return { tag, bytes: Buffer.from(await new Response(result.stream).arrayBuffer()) }
}

export const blobStore: PrivateStore = {
  read,
  async write(path, bytes, tag, ttlDays) {
    try {
      await put(path, bytes, {
        access: 'private',
        contentType: 'application/octet-stream',
        addRandomSuffix: false,
        allowOverwrite: tag !== undefined,
        ifMatch: tag,
        ttlDays,
      })
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) throw conflict()
      // Create-only collisions are returned as a general BlobError by some deployments.
      if (tag === undefined && (await read(path))) throw conflict()
      throw error
    }
  },
  async keep(paths) {
    if (!paths.length) return
    const results = await setTtl(paths, { ttlDays: null })
    if (results.some((row) => 'error' in row && row.error.code === 'not_found')) throw missingPhoto()
    if (results.length !== paths.length || results.some((row) => 'error' in row || row.ttlDays !== null))
      throw new Error('Incomplete photo commit')
  },
  async remove(paths) {
    if (paths.length) await del(paths)
  },
  close() {},
}
