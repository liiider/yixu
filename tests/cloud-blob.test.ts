import { afterEach, expect, test, vi } from 'vitest'
import { get, head, put, setTtl, del, BlobPreconditionFailedError } from '@vercel/blob'
import { blobStore } from '../server/cloud-blob'

vi.mock('@vercel/blob', async (original) => {
  const library = await original<typeof import('@vercel/blob')>()
  return { ...library, get: vi.fn(), head: vi.fn(), put: vi.fn(), setTtl: vi.fn(), del: vi.fn() }
})
afterEach(() => vi.resetAllMocks())
test('写入前取存储元数据的版本，避免把下载响应的缓存标识当作写入条件', async () => {
  const path = 'v1/closets/test/index'
  const blob = {
    url: 'https://example.invalid',
    downloadUrl: 'https://example.invalid',
    pathname: path,
    cacheControl: '',
    contentDisposition: '',
    contentType: 'application/octet-stream',
    size: 7,
    uploadedAt: new Date(),
    etag: '"storage-version"',
  }
  vi.mocked(head).mockResolvedValueOnce(blob)
  const stream = new Response('content').body
  if (!stream) throw new Error('Missing test stream')
  vi.mocked(get).mockResolvedValueOnce({
    blob: { ...blob, etag: 'W/"download-version"' },
    stream,
    statusCode: 200,
    headers: new Headers(),
  })
  const read = await blobStore.read(path, 'update')
  expect(read?.bytes.toString()).toBe('content')
  expect(read?.tag).toBe(blob.etag)
  expect(head).toHaveBeenCalledBefore(vi.mocked(get))
  await blobStore.write(path, Buffer.from('next'), read?.tag)
  expect(put).toHaveBeenCalledWith(path, expect.anything(), expect.objectContaining({ ifMatch: blob.etag }))
})
test('私有 Blob 强一致读取、创建不覆盖，覆盖必须有 ETag 条件', async () => {
  vi.mocked(get).mockResolvedValueOnce(null)
  expect(await blobStore.read('v1/index')).toBeUndefined()
  expect(get).toHaveBeenCalledWith('v1/index', { access: 'private', useCache: false })
  const content = Buffer.from('wardrobe')
  await blobStore.write('v1/index', content)
  expect(put).toHaveBeenCalledWith(
    'v1/index',
    content,
    expect.objectContaining({ access: 'private', addRandomSuffix: false, allowOverwrite: false }),
  )
  vi.mocked(put).mockRejectedValueOnce(new BlobPreconditionFailedError())
  await expect(blobStore.write('v1/index', content, 'etag')).rejects.toMatchObject({ status: 409 })
  expect(put).toHaveBeenLastCalledWith(
    'v1/index',
    content,
    expect.objectContaining({ ifMatch: 'etag', access: 'private' }),
  )
})
test('新图提交前解除临时保存期限，缺图阻止发布，删除只传指定的引用', async () => {
  const path = 'v1/photo'
  const result = { pathname: path, url: 'https://example.invalid' }
  vi.mocked(setTtl).mockResolvedValueOnce([{ ...result, ttlDays: null }])
  await blobStore.keep([path])
  expect(setTtl).toHaveBeenCalledWith([path], { ttlDays: null })
  vi.mocked(setTtl).mockResolvedValueOnce([{ ...result, error: { code: 'not_found', message: 'missing' } }])
  await expect(blobStore.keep([path])).rejects.toMatchObject({ status: 400 })
  await blobStore.remove([])
  expect(del).not.toHaveBeenCalled()
  await blobStore.remove([path])
  expect(del).toHaveBeenCalledWith([path])
})
