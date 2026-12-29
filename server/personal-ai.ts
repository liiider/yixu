import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { aiOptions, type AIOptions } from '../src/services/ai-options.ts'
import { boundedText, ServiceError } from './remote.ts'
import { createProvider } from './ai.ts'

export const officialBase = 'https://api.openai.com/v1'
const lifetime = 3600
const keySchema = z
  .string()
  .trim()
  .min(20)
  .max(512)
  .regex(/^[A-Za-z0-9_.-]+$/)
const access = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('connect'),
      key: keySchema.optional(),
      options: aiOptions,
      verify: z.boolean(),
    })
    .strict(),
  z.object({ action: z.literal('disconnect') }).strict(),
])
const envelope = z.object({ key: keySchema, expires: z.number().int().positive() }).strict()
const expired = () => new ServiceError(401, '个人 AI 连接已结束，请重新连接。')
function cookieName(proof: string, secure: boolean) {
  const id = createHash('sha256').update(proof).digest('hex').slice(0, 24)
  return `${secure ? '__Secure-' : ''}yixu-ai-${id}`
}
function setCookie(res: ServerResponse, origin: string, proof: string, value: string) {
  const secure = origin.startsWith('https:')
  res.setHeader(
    'Set-Cookie',
    `${cookieName(proof, secure)}=${value}; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=${value ? lifetime : 0}${secure ? '; Secure' : ''}`,
  )
}
function sessionOf(req: IncomingMessage) {
  const value = req.headers['x-yixu-session']
  if (typeof value !== 'string' || !/^[-_a-zA-Z0-9]{43}$/.test(value)) throw expired()
  return value
}
// A stateless per-tab credential. The encrypted cookie and the tab's in-memory
// proof are both required. Neither the API key nor a session table is persisted.
function issue(res: ServerResponse, origin: string, key: string, verified: boolean) {
  const secret = randomBytes(32)
  const session = secret.toString('base64url')
  const iv = randomBytes(12)
  const expires = Date.now() + lifetime * 1000
  const cipher = createCipheriv('aes-256-gcm', secret, iv)
  cipher.setAAD(Buffer.from(origin))
  const data = cipher.update(JSON.stringify({ key, expires }), 'utf8')
  const sealed = Buffer.concat([iv, data, cipher.final(), cipher.getAuthTag()])
  setCookie(res, origin, session, sealed.toString('base64url'))
  return { session, expires, verified }
}
function read(req: IncomingMessage, origin: string) {
  const proof = sessionOf(req)
  const prefix = `${cookieName(proof, origin.startsWith('https:'))}=`
  const value = req.headers.cookie
    ?.split(/;\s*/)
    .find((p) => p.startsWith(prefix))
    ?.slice(prefix.length)
  if (!value || value.length > 1024) throw expired()
  try {
    const data = Buffer.from(value, 'base64url')
    if (data.toString('base64url') !== value) throw expired()
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(proof, 'base64url'), data.subarray(0, 12))
    decipher.setAAD(Buffer.from(origin))
    decipher.setAuthTag(data.subarray(-16))
    const plain = Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()])
    const payload = envelope.parse(JSON.parse(plain.toString('utf8')))
    if (payload.expires <= Date.now()) throw expired()
    return payload
  } catch {
    throw expired()
  }
}
async function verifyAccess(key: string, options: AIOptions) {
  const ids = options.render ? [options.model, options.imageModel] : [options.model]
  for (const id of ids) {
    try {
      const res = await fetch(`${officialBase}/models/${encodeURIComponent(id)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${key}` },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      if (res.status === 401)
        throw new ServiceError(401, 'OpenAI 没有接受这把密钥，请检查是否完整或已失效。')
      if (res.status === 403 || res.status === 404)
        throw new ServiceError(403, '无法读取这个模型，请检查模型名称和访问权限。')
      if (res.status === 429) throw new ServiceError(429, 'OpenAI 暂时限制了请求，请稍后再试。')
      const meta = z.object({ id: z.string() }).parse(JSON.parse(await boundedText(res, 48000)))
      if (meta.id !== id) throw new Error()
    } catch (e) {
      if (e instanceof ServiceError && [401, 403, 429].includes(e.status)) throw e
      throw new ServiceError(502, '暂时无法核对模型，请稍后重试。')
    }
  }
}
export async function changeSession(
  req: IncomingMessage,
  res: ServerResponse,
  origin: string,
  body: unknown,
) {
  const action = access.parse(body)
  if (action.action === 'disconnect') {
    setCookie(res, origin, sessionOf(req), '')
    return { ok: true }
  }
  const current = action.key ? undefined : read(req, origin)
  const key = action.key ?? current?.key
  if (!key) throw expired()
  if (action.verify) await verifyAccess(key, action.options)
  if (current) return { session: sessionOf(req), verified: action.verify, expires: current.expires }
  return issue(res, origin, key, action.verify)
}
const personalInput = z.object({ input: z.unknown(), options: aiOptions }).strict()
export function personalRequest(req: IncomingMessage, origin: string, body: unknown) {
  const { key } = read(req, origin)
  const { options, input } = personalInput.parse(body)
  const provider = createProvider({
    base: officialBase,
    key,
    chatModel: options.model,
    imageModel: options.render ? options.imageModel : undefined,
    preferences: options,
  })
  return { provider, input }
}
