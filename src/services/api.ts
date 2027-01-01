import { z } from 'zod'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { isAIAction, sessionResult, aiOptions, type AIOptions } from './ai-options'
import { cleanProductUrl, librarySchema, productSchema, type Product, type Library } from './contracts'

type Connection = z.infer<typeof sessionResult> & { options: AIOptions }
type Mode = Connection | 'site' | 'off' | 'expired'
let mode: Mode = 'site'
let expiry: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
function current() {
  return mode
}
function selectMode(next: Mode) {
  clearTimeout(expiry)
  mode = next
  if (typeof next === 'object') {
    expiry = setTimeout(() => selectMode('expired'), Math.max(0, next.expires - Date.now()))
  }
  for (const fn of listeners) fn()
}
export function useAIConnection() {
  return useSyncExternalStore(subscribe, current)
}

export async function connectAI(key: string, options: AIOptions, verify: boolean, signal: AbortSignal) {
  const before = current()
  if (!key.trim() && typeof before !== 'object') throw new Error('请输入自己的 OpenAI 密钥。')
  if (key.trim() && !/^[A-Za-z0-9_.-]{20,512}$/.test(key.trim()))
    throw new Error('密钥不完整，请重新粘贴。')
  const preferences = aiOptions.safeParse(options)
  if (!preferences.success) throw new Error('请检查模型名和提示词，密钥只能填在密钥栏。')
  const result = await request(
    'ai-session',
    sessionResult,
    { action: 'connect', key: key.trim() || undefined, options: preferences.data, verify },
    signal,
  )
  if (signal.aborted || before !== current()) throw new Error('连接已变化，请重试。')
  selectMode({ ...result, options: preferences.data })
}
export async function disconnectAI(next: 'off' | 'site' = 'off') {
  const before = current()
  const pending =
    typeof before === 'object'
      ? request(
          'ai-session',
          z.object({ ok: z.literal(true) }),
          { action: 'disconnect' },
          AbortSignal.timeout(5000),
        )
      : undefined
  selectMode(next)
  if (pending) await pending
}

export class ResponseError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  payload?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const before = current()
  const ai = isAIAction(path) || path === 'look-online'
  if (ai && before !== 'site' && (typeof before !== 'object' || before.expires <= Date.now())) {
    if (typeof before === 'object') selectMode('expired')
    throw new Error('在线 AI 已暂停，请在 AI 设置中重新连接。')
  }
  const personal = typeof before === 'object' && (ai || path === 'ai-session') ? before : undefined
  const body = personal && ai ? { input: payload, options: personal.options } : payload
  const res = await fetch(`/api/${path}`, {
    method: payload === undefined ? 'GET' : 'POST',
    headers: {
      Accept: 'application/json',
      ...(personal ? { 'X-Yixu-Session': personal.session } : {}),
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    credentials: 'same-origin',
    redirect: 'error',
    cache: 'no-store',
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(18000),
  }).catch(() => {
    throw new Error('网络暂不可用，请检查连接或使用本机功能。')
  })
  if (ai && before !== current()) throw new Error('AI 设置已变化，请重新确认后再试。')
  if (ai && personal && res.status === 401) selectMode('expired')
  if (!res.headers.get('Content-Type')?.includes('application/json'))
    throw new Error('当前站点未启用衣序在线服务。')
  const json: unknown = await res.json().catch(() => {
    throw new Error('服务响应不完整，请稍后重试。')
  })
  if (!res.ok)
    throw new ResponseError(
      res.status,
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
  cloud: z.boolean().optional(),
  brand: z.boolean(),
  localLooks: z.boolean().optional(),
  lookbook: z.boolean().optional(),
  onlineLooks: z.boolean().optional(),
  personalLooks: z.boolean().optional(),
  provider: z.string(),
})
export function useSiteCapabilities() {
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

export function useCapabilities() {
  const site = useSiteCapabilities()
  const chosen = useAIConnection()
  if (!site || chosen === 'site') return site
  if (typeof chosen !== 'object') return { ...site, assistant: false, render: false, provider: '' }
  return { ...site, assistant: true, render: chosen.options.render, provider: 'OpenAI（个人密钥）' }
}

let cached: Library | undefined
let pending: Promise<Library> | undefined
const updates = new Set<(value: Library | undefined) => void>()
function publish(value: Library | undefined) {
  cached = value
  for (const fn of updates) fn(value)
}
function disconnected() {
  const recent = recentLibrary()
  pending = undefined
  publish(recent ? { ...recent, stale: true, brandStale: true } : undefined)
}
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
  if (!pending) {
    const flight = request(`library${force ? '?refresh=1' : ''}`, librarySchema)
      .then((value) => {
        if (pending === flight) publish(value)
        return value
      })
      .finally(() => {
        if (pending === flight) pending = undefined
      })
    pending = flight
  }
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
    let sequence = 0
    function refresh(force = false) {
      const current = ++sequence
      busy(true)
      setError('')
      readLibrary(force)
        .then(() => {
          if (alive && current === sequence) set(recentLibrary())
        })
        .catch(() => {
          if (!alive || current !== sequence) return
          setError('在线图册暂不可用，仍可使用本机搭配。')
          disconnected()
        })
        .finally(() => {
          if (alive && current === sequence) busy(false)
        })
    }
    function visibility() {
      if (!document.hidden) refresh()
    }
    function offline() {
      ++sequence
      busy(false)
      setError('网络已断开，仍可使用本机搭配。')
      disconnected()
    }
    updates.add(set)
    if (navigator.onLine === false) offline()
    else refresh(version > 0)
    window.addEventListener('online', visibility)
    window.addEventListener('offline', offline)
    document.addEventListener('visibilitychange', visibility)
    const timer = setInterval(visibility, ttl)
    return () => {
      alive = false
      updates.delete(set)
      clearInterval(timer)
      window.removeEventListener('online', visibility)
      window.removeEventListener('offline', offline)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active, version])
  return { library, error, loading, refresh: () => reload((n) => n + 1) }
}
