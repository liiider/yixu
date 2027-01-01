import type { IncomingMessage, ServerResponse } from 'node:http'
import { existsSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { createProvider, type ProviderSettings } from './ai.ts'
import type { vault } from './backup.ts'
import { ServiceError } from './remote.ts'
import { getLibrary, getProduct } from './sources.ts'
import { isAIAction, defaultAI } from '../src/services/ai-options.ts'
import { changeSession, officialBase, personalRequest } from './personal-ai.ts'
import { openStore, type StorageConfig } from './cloud-store.ts'
import { authenticate } from './identity.ts'
import { cloud } from './cloud.ts'
import { createVision } from './look-vision.ts'
import { createLookService, validatePiecePhoto } from './look-service.ts'
import { createOnlineLooks } from './online-looks.ts'
import { querySchema } from '../src/domain/looks.ts'
import { photoSchema, secureUrl } from '../src/domain/schema.ts'

export interface Settings {
  cloud?: StorageConfig
  sync?: boolean
  database?: string
  origin?: string
  vercel?: boolean
  ai?: ProviderSettings
  visionPort?: number
  lookbook?: string | DatabaseSync
  onlineLooks?: boolean
}
export function settings(env: NodeJS.ProcessEnv): Settings {
  const custom = env.YIXU_AI_BASE_URL?.trim()
  const openAI = !custom && env.OPENAI_API_KEY?.trim()
  const port = Number(env.YIXU_VISION_PORT)
  const file = '.local/lookbook.sqlite'
  return {
    lookbook: !env.VERCEL_ENV && !env.YIXU_PUBLIC_ORIGIN && existsSync(file) ? file : undefined,
    onlineLooks:
      env.YIXU_ONLINE_LOOKS === '1' ||
      (env.VERCEL_ENV === 'production' && env.YIXU_ONLINE_LOOKS === undefined),
    visionPort:
      env.YIXU_PERSONAL_LOOKS === '1' &&
      !env.VERCEL_ENV &&
      !env.YIXU_PUBLIC_ORIGIN &&
      Number.isInteger(port) &&
      port >= 1024 &&
      port <= 65535
        ? port
        : undefined,
    cloud:
      env.VERCEL_ENV === 'production' && env.BLOB_STORE_ID?.trim()
        ? { blob: true }
        : !env.VERCEL_ENV && env.YIXU_CLOUD === '1'
          ? { database: '.local/closets.sqlite' }
          : undefined,
    sync: env.YIXU_SYNC === '1',
    database: '.local/yixu.sqlite',
    origin: env.YIXU_PUBLIC_ORIGIN,
    ai: {
      base: custom || (openAI ? officialBase : undefined),
      key: custom ? env.YIXU_AI_KEY?.trim() : openAI || undefined,
      chatModel: env.YIXU_AI_CHAT_MODEL?.trim() || (openAI ? defaultAI.model : undefined),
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
  const vision =
    config.visionPort && !config.vercel && !config.origin
      ? createVision(config.visionPort)
      : undefined
  const looks = vision && createLookService(vision)
  const online = config.onlineLooks && !looks ? createOnlineLooks() : undefined
  const siteLooks =
    !!online && provider.capabilities.assistant && provider.capabilities.provider === 'api.openai.com'
  let database: Promise<ReturnType<typeof vault>> | undefined
  let storage: ReturnType<typeof openStore> | undefined
  const traffic = new Map<string, { count: number; until: number }>()
  const canonical = config.origin ? new URL(config.origin) : null
  if (canonical && canonical.protocol !== 'https:') throw new Error('公开访问请配置 HTTPS 站点来源。')
  function guard(req: IncomingMessage, path: string) {
    const host = req.headers.host ?? ''
    const loopback = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/.test(host)
    const hosted = config.vercel && /^[a-z\d][a-z\d.-]{0,251}[a-z\d]$/i.test(host) && !loopback
    const valid = hosted
      ? `https://${host}`
      : loopback && !config.vercel
        ? `http://${host}`
        : canonical?.host === host
          ? canonical.origin
          : undefined
    if (
      !valid ||
      (req.headers.origin && req.headers.origin !== valid) ||
      (req.method === 'POST' && !req.headers.origin) ||
      (req.headers['sec-fetch-site'] &&
        !['same-origin', 'none'].includes(String(req.headers['sec-fetch-site'])))
    ) {
      throw new ServiceError(403, '只允许本站请求。')
    }
    const now = Date.now()
    if (traffic.size > 2048) for (const [key, value] of traffic) if (value.until <= now) traffic.delete(key)
    const group =
      isAIAction(path) || ['look-piece', 'look-outfit', 'look-search', 'look-online'].includes(path)
        ? 'model'
        : path === 'look-review' || path === 'look-product' || path === 'look-catalog'
          ? 'looks'
          : path === 'cloud'
            ? 'cloud'
            : path === 'identity' || path === 'backup' || path === 'ai-session'
              ? 'account'
              : 'catalog'
    const forwarded = config.vercel
      ? String(req.headers['x-vercel-forwarded-for'] ?? req.headers['x-forwarded-for'] ?? '')
          .split(',')[0]
          .trim()
      : ''
    const identifier = `${forwarded || req.socket.remoteAddress || 'local'}-${group}`
    const entry = traffic.get(identifier)
    const rate = entry && entry.until > now ? entry : { count: 0, until: now + 60000 }
    rate.count++
    const limits = { catalog: 90, account: 12, model: 10, cloud: 240, looks: 36 }
    if (traffic.size > 4096 || rate.count > limits[group])
      throw new ServiceError(429, '访问频繁，请稍后再试。')
    traffic.set(identifier, rate)
    return valid
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const path = url.pathname.replace(/^\/api\//, '')
      const origin = guard(req, path)
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')
      const localLooks = local ? looks : undefined
      const book = local && !config.origin && !config.vercel && config.lookbook
      if (path === 'lookbook') {
        if (!book) throw new ServiceError(404, '未启用本机样板。')
        if (req.method !== 'GET') throw new ServiceError(405, '请求方式不支持。')
        const { readBook } = await import('./lookbook.ts')
        const result = readBook(book, url.searchParams.get('image'))
        if (Array.isArray(result)) send(res, 200, result)
        else {
          res.writeHead(200, {
            'Content-Type': 'image/jpeg',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Cross-Origin-Resource-Policy': 'same-origin',
          })
          res.end(result)
        }
        return
      }
      if (path === 'capabilities' || path === 'library') {
        if (req.method !== 'GET') throw new ServiceError(405, '请求方式不支持。')
        if (path === 'capabilities')
          send(res, 200, {
            ...provider.capabilities,
            sync: !!config.sync,
            cloud: !!config.cloud,
            brand: !!process.env.YIXU_LOOKBOOK_URL,
            localLooks: !!localLooks,
            ...(book && { lookbook: true }),
            onlineLooks: siteLooks,
            personalLooks: !!online,
          })
        else send(res, 200, await getLibrary(url.searchParams.get('refresh') === '1'))
        return
      }
      if (req.method !== 'POST') throw new ServiceError(405, '请求方式不支持。')
      if (path === 'look-catalog' || path === 'look-online') {
        if (!online) throw new ServiceError(503, '此站点未开启在线找穿搭。')
        if (path === 'look-catalog') {
          send(res, 200, await online.catalog(await body(req, 4096)))
          return
        }
        const personal = req.headers['x-yixu-session'] !== undefined
        if (!personal && !siteLooks) throw new ServiceError(503, '请先在「我的」连接个人 OpenAI。')
        const data = await body(req, 2_622_000)
        const call = personal ? personalRequest(req, origin, data) : { provider, input: data }
        send(res, 200, await online.run(call.input, personal, call.provider.inspectLooks))
      } else if (['look-piece', 'look-outfit', 'look-review', 'look-search', 'look-product'].includes(path)) {
        if (!localLooks || !vision) throw new ServiceError(503, '这里未启用本机视觉找图，仍可使用本机搭配。')
        const upload = path === 'look-piece' || path === 'look-outfit'
        const input = await body(req, upload ? 2_600_000 : 4096)
        if (upload) {
          const { photo } = z
            .strictObject({
              photo: photoSchema.regex(/^data:image\/jpeg;base64,\/9j/),
              consent: z.literal(true),
            })
            .parse(input)
          if (path === 'look-outfit') {
            validatePiecePhoto(photo)
            send(res, 200, await vision.outfit(photo))
          } else send(res, 200, await localLooks.recognize(photo))
        } else if (path === 'look-review') {
          const { id } = z.strictObject({ id: z.uuid() }).parse(input)
          send(res, 200, await localLooks.review(id))
        } else if (path === 'look-product') {
          const { url } = z.strictObject({ url: secureUrl }).parse(input)
          send(res, 200, await localLooks.product(url))
        } else send(res, 200, await localLooks.search(querySchema.parse(input)))
      } else if (path === 'identity' || path === 'cloud') {
        if (!config.cloud) throw new ServiceError(503, '当前站点未开启衣橱同步。')
        const input = await body(req, path === 'identity' ? 2048 : 4000000)
        storage ??= openStore(config.cloud)
        const store = await storage
        const result =
          path === 'identity'
            ? await authenticate(store, origin, res, input)
            : await cloud(store, origin, req, res, input)
        send(res, 200, result)
      } else if (path === 'ai-session') {
        send(res, 200, await changeSession(req, res, origin, await body(req, 22000)))
      } else if (path === 'product') {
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
      } else if (isAIAction(path)) {
        const max = path === 'recognize' || path === 'itinerary' ? 2600000 : 18000
        const personal = req.headers['x-yixu-session'] !== undefined
        const data = await body(req, personal ? max + 22000 : max)
        const call = personal ? personalRequest(req, origin, data) : { provider, input: data }
        const result = await call.provider.run(path, call.input)
        if (config.vercel && path === 'render' && JSON.stringify(result).length > 4400000)
          throw new ServiceError(413, '这次生成的图太大，暂时无法展示。')
        send(res, 200, result)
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
      if (storage) (await storage).close()
    },
  }
}
