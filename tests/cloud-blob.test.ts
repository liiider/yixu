import { afterEach, expect, test, vi } from 'vitest'
import { get, put, setTtl, del, BlobPreconditionFailedError } from '@vercel/blob'
import { blobStore } from '../server/cloud-blob'

vi.mock('@vercel/blob', async (original) => {
  const library = await original<typeof import('@vercel/blob')>()
  return { ...library, get: vi.fn(), put: vi.fn(), setTtl: vi.fn(), del: vi.fn() }
})
afterEach(() => vi.resetAllMocks())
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
