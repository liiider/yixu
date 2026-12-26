// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { saveItem } from '../src/domain/wardrobe'
import { initialData } from '../src/domain/defaults'
import { readProduct, useLibrary } from '../src/services/api'
import { toProduct } from '../src/services/contracts'
import { useOfficial } from '../src/services/useOfficial'
import { defaultRequest, exampleProduct } from './render'

const hour = 3600000
afterEach(() => {
  vi.useRealTimers()
})

test('同一公开款的并发请求合并，完成后再次读取使用新的响应', async () => {
  const url = exampleProduct.url
  const pair = await Promise.all([readProduct(url), readProduct(`${url}?utm_campaign=x`)])
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(pair[0]).toEqual(pair[1])
  await readProduct(url)
  expect(fetch).toHaveBeenCalledTimes(2)
})

test('网页常开满六小时复查原图，网络恢复时重新读取，卸载后不轮询', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  const item = toProduct(exampleProduct, 0, 0)
  const owned = saveItem(initialData(), {
    ...item,
    source: { ...item.source, verified: true, modelUrl: exampleProduct.images[1] },
  })
  const look = { pieces: owned.items, locks: [] }
  vi.mocked(fetch).mockImplementation(async (url) => {
    vi.setSystemTime(Date.now() + 1200)
    return defaultRequest(url)
  })
  const view = renderHook(() => useOfficial(look))
  await act(async () => {
    await Promise.resolve()
  })
  expect(view.result.current.refs).toHaveLength(1)
  expect(fetch).toHaveBeenCalledTimes(1)
  await act(async () => vi.advanceTimersByTimeAsync(6 * hour - 10).then(() => undefined))
  expect(fetch).toHaveBeenCalledTimes(1)
  await act(async () => vi.advanceTimersByTimeAsync(10).then(() => undefined))
  expect(fetch).toHaveBeenCalledTimes(2)
  await act(async () => {
    window.dispatchEvent(new Event('offline'))
  })
  expect(view.result.current.refs).toHaveLength(0)
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  expect(view.result.current.refs).toHaveLength(1)
  expect(fetch).toHaveBeenCalledTimes(3)
  view.unmount()
  await vi.advanceTimersByTimeAsync(6 * hour)
  expect(fetch).toHaveBeenCalledTimes(3)
})

test('图册断网明确标出旧数据，48 小时后不再继续展示', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  const view = renderHook(() => useLibrary())
  await act(async () => {
    await Promise.resolve()
  })
  expect(view.result.current.library?.articles).toHaveLength(1)
  vi.mocked(fetch).mockRejectedValue(new Error('offline'))
  await act(async () => {
    view.result.current.refresh()
  })
  expect(view.result.current.library?.stale).toBe(true)
  expect(view.result.current.error).toContain('暂不可用')
  await act(async () => vi.advanceTimersByTimeAsync(49 * hour).then(() => undefined))
  expect(view.result.current.library).toBeUndefined()
  view.unmount()
})
