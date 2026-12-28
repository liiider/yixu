import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { createProvider, type ProviderSettings } from './ai.ts'
import type { vault } from './backup.ts'
import { ServiceError } from './remote.ts'
import { getLibrary, getProduct } from './sources.ts'

export interface Settings {
  sync?: boolean
  database?: string
  origin?: string
  ai?: ProviderSettings
}
export function settings(env: NodeJS.ProcessEnv): Settings {
  const custom = env.YIXU_AI_BASE_URL?.trim()
  const openAI = !custom && env.OPENAI_API_KEY?.trim()
  return {
    sync: env.YIXU_SYNC === '1',
    database: '.local/yixu.sqlite',
    origin: env.YIXU_PUBLIC_ORIGIN,
    ai: {
      base: custom || (openAI ? 'https://api.openai.com/v1' : undefined),
      key: custom ? env.YIXU_AI_KEY?.trim() : openAI || undefined,
      chatModel: env.YIXU_AI_CHAT_MODEL?.trim() || (openAI ? 'gpt-5.4-mini' : undefined),
      imageModel: env.YIXU_AI_IMAGE_MODEL?.trim() || undefined,
    },
  }
}
function send(res: ServerResponse, code: number, content: unknown) {
  if (!res.writableEnded) {
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    })
    res.end(JSON.stringify(content))
  }
}
async function body(req: IncomingMessage, limit: number) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
    throw new ServiceError(415, '仅接受 JSON。')
  const large = () => new ServiceError(413, '提交的内容过大，请减少照片或缩小图片。')
  if (Number(req.headers['content-length']) > limit) throw large()
  const chunks: Buffer[] = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > limit) throw large()
    chunks.push(part)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown
  } catch {
    throw new ServiceError(400, '提交的内容不是有效数据。')
  }
}

export function createApi(config: Settings) {
  const provider = createProvider(config.ai ?? {})
  let database: Promise<ReturnType<typeof vault>> | undefined
  const traffic = new Map<string, { count: number; until: number }>()
  const canonical = config.origin ? new URL(config.origin) : null
  if (canonical && canonical.protocol !== 'https:') throw new Error('公开访问请配置 HTTPS 站点来源。')
  function guard(req: IncomingMessage, path: string) {
    const host = req.headers.host ?? ''
    const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)
    const valid = loopback ? `http://${host}` : canonical?.host === host ? canonical.origin : undefined
    if (
      !valid ||
      (req.headers.origin && req.headers.origin !== valid) ||
      (req.method === 'POST' && !req.headers.origin)
    ) {
      throw new ServiceError(403, '只允许本站请求。')
    }
    const now = Date.now()
    if (traffic.size > 2048) for (const [key, value] of traffic) if (value.until <= now) traffic.delete(key)
    const group = ['assistant', 'recognize', 'itinerary', 'render'].includes(path)
      ? 'model'
      : path === 'backup'
        ? 'account'
        : 'catalog'
    const identifier = `${req.socket.remoteAddress ?? 'local'}-${group}`
    const entry = traffic.get(identifier)
    const rate = entry && entry.until > now ? entry : { count: 0, until: now + 60000 }
    rate.count++
    if (traffic.size > 4096 || rate.count > (group === 'catalog' ? 90 : group === 'account' ? 12 : 10))
      throw new ServiceError(429, '访问频繁，请稍后再试。')
    traffic.set(identifier, rate)
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const path = url.pathname.replace(/^\/api\//, '')
      guard(req, path)
      if (path === 'capabilities' || path === 'library') {
        if (req.method !== 'GET') throw new ServiceError(405, '请求方式不支持。')
        if (path === 'capabilities')
          send(res, 200, {
            ...provider.capabilities,
            sync: !!config.sync,
            brand: !!process.env.YIXU_LOOKBOOK_URL,
          })
        else send(res, 200, await getLibrary(url.searchParams.get('refresh') === '1'))
        return
      }
      if (req.method !== 'POST') throw new ServiceError(405, '请求方式不支持。')
      if (path === 'product') {
        const payload = z
          .object({ url: z.string().min(1).max(2048) })
          .strict()
          .parse(await body(req, 4096))
        send(res, 200, await getProduct(payload.url))
      } else if (path === 'backup') {
        if (!config.sync || !config.database) throw new ServiceError(503, '未启用跨设备备份。')
        const data = await body(req, 24 * 1024 * 1024)
        const file = config.database
        database ??= import('./backup.ts').then((m) => m.vault(file))
        send(res, 200, await (await database).perform(data))
      } else if (
        path === 'assistant' ||
        path === 'recognize' ||
        path === 'itinerary' ||
        path === 'render'
      ) {
        const max = path === 'recognize' || path === 'itinerary' ? 2600000 : 18000
        send(res, 200, await provider.run(path, await body(req, max)))
      } else send(res, 404, { error: '找不到此服务。' })
    } catch (e) {
      if (e instanceof ServiceError) send(res, e.status, { error: e.message })
      else if (e instanceof z.ZodError) send(res, 400, { error: '资料格式不符合要求，请核对后重试。' })
      else send(res, 500, { error: '暂时无法处理，请稍后重试。' })
    }
  }
  return {
    handle,
    close: async () => {
      if (database) (await database).close()
    },
  }
}
