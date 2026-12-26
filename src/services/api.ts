import { z } from 'zod'
import { useEffect, useState } from 'react'
import { cleanProductUrl, librarySchema, productSchema, type Product, type Library } from './contracts'

export async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  payload?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(`/api/${path}`, {
    method: payload === undefined ? 'GET' : 'POST',
    headers: {
      Accept: 'application/json',
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    credentials: 'same-origin',
    cache: 'no-store',
    body: payload === undefined ? undefined : JSON.stringify(payload),
    signal: signal ?? AbortSignal.timeout(18000),
  }).catch(() => {
    throw new Error('网络暂不可用，请检查连接或使用本机功能。')
  })
  if (!res.headers.get('Content-Type')?.includes('application/json'))
    throw new Error('当前站点未启用衣序在线服务。')
  const json: unknown = await res.json().catch(() => {
    throw new Error('服务响应不完整，请稍后重试。')
  })
  if (!res.ok)
    throw new Error(
      z.object({ error: z.string().max(200) }).safeParse(json).data?.error ?? '服务暂不可用。',
    )
  const result = schema.safeParse(json)
  if (!result.success) throw new Error('收到的资料不完整，请重新核对。')
  return result.data
}
// Share only overlapping requests. Completed product data is never cached between checks.
const productRequests = new Map<string, Promise<Product>>()
export function readProduct(input: string) {
  const url = cleanProductUrl(input)
  const current = productRequests.get(url)
  if (current) return current
  const loading = request('product', productSchema, { url }).finally(() => productRequests.delete(url))
  productRequests.set(url, loading)
  return loading
}
export const capabilities = z.object({
  assistant: z.boolean(),
  render: z.boolean(),
  sync: z.boolean(),
  brand: z.boolean(),
  provider: z.string(),
})
export function useCapabilities() {
  const [caps, set] = useState<z.infer<typeof capabilities>>()
  useEffect(() => {
    let active = true
    request('capabilities', capabilities)
      .then((value) => {
        if (active) set(value)
      })
      .catch(() => {
        if (active) set({ assistant: false, render: false, sync: false, brand: false, provider: '' })
      })
    return () => {
      active = false
    }
  }, [])
  return caps
}

let cached: Library | undefined
let pending: Promise<Library> | undefined
const ttl = 6 * 3600 * 1000
function recentLibrary() {
  if (!cached || Date.now() - Date.parse(cached.checked) >= 48 * 3600000) return undefined
  return cached
}
function readLibrary(force = false) {
  if (
    !force &&
    cached &&
    !cached.stale &&
    !cached.notices.length &&
    Date.now() - Date.parse(cached.checked) < ttl
  )
    return Promise.resolve(cached)
  if (!pending)
    pending = request(`library${force ? '?refresh=1' : ''}`, librarySchema)
      .then((value) => {
        cached = value
        return value
      })
      .finally(() => {
        pending = undefined
      })
  return pending
}
export function useLibrary(active = true) {
  const [library, set] = useState(recentLibrary)
  const [error, setError] = useState('')
  const [loading, busy] = useState(false)
  const [version, reload] = useState(0)
  useEffect(() => {
    if (!active) return
    let alive = true
    function refresh(force = false) {
      busy(true)
      setError('')
      readLibrary(force)
        .then((value) => {
          if (alive) set(value)
        })
        .catch(() => {
          if (!alive) return
          setError('在线图册暂不可用，仍可使用本机搭配。')
          const recent = recentLibrary()
          cached = recent ? { ...recent, stale: true } : undefined
          set(cached)
        })
        .finally(() => {
          if (alive) busy(false)
        })
    }
    function visibility() {
      if (!document.hidden) refresh()
    }
    refresh(version > 0)
    window.addEventListener('online', visibility)
    document.addEventListener('visibilitychange', visibility)
    const timer = setInterval(visibility, ttl)
    return () => {
      alive = false
      clearInterval(timer)
      window.removeEventListener('online', visibility)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active, version])
  return { library, error, loading, refresh: () => reload((n) => n + 1) }
}
