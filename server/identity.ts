import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { loginDetails, ownerSchema } from '../src/domain/cloud.ts'
import type { PrivateStore } from './cloud-store.ts'
import { decrypt, encrypt, getKey } from './sealed.ts'
import { ServiceError } from './remote.ts'

const sessionDays = 30
const lifetime = sessionDays * 86400
const invalid = () => new ServiceError(401, '账号或密码不匹配。')
const expired = () => new ServiceError(401, '请重新登录，本机的衣橱还在。')
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex')
function cookieName(origin: string) {
  return origin.startsWith('https:') ? '__Host-yixu-closet' : 'yixu-closet'
}
function cookie(res: ServerResponse, origin: string, value: string) {
  const secure = origin.startsWith('https:')
  res.setHeader(
    'Set-Cookie',
    `${cookieName(origin)}=${value}; Path=/; Max-Age=${value ? lifetime : 0}; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`,
  )
}
function decode(bytes: Buffer) {
  if (bytes.length !== 68) throw invalid()
  return { id: ownerSchema.shape.id.parse(bytes.subarray(0, 36).toString()), key: bytes.subarray(36) }
}
let deriving = 0
export async function authenticate(
  store: PrivateStore,
  origin: string,
  res: ServerResponse,
  input: unknown,
) {
  const { action, user, password } = loginDetails.parse(input)
  if (deriving >= 2) throw new ServiceError(429, '请稍后再登录。')
  deriving++
  try {
    const path = `v1/users/${hash(user)}`
    const existing = await store.read(path)
    const salt = existing?.bytes.subarray(0, 16) ?? randomBytes(16)
    const wrapper = await getKey(password, salt)
    const token = randomBytes(32)
    let secret: Buffer | undefined
    try {
      if (action === 'register') {
        if (existing) throw new ServiceError(409, '这个账号已被使用，请直接登录或换一个。')
        secret = Buffer.concat([Buffer.from(randomUUID()), randomBytes(32)])
        await store.write(path, Buffer.concat([salt, encrypt(secret, path, wrapper)]))
      } else {
        if (!existing) throw invalid()
        try {
          secret = decrypt(existing.bytes.subarray(16), path, wrapper)
        } catch {
          throw invalid()
        }
      }
      const { id } = decode(secret)
      // Neither the raw token nor a plaintext wardrobe key is stored on the server.
      const session = `v1/sessions/${hash(token)}`
      const expires = Buffer.alloc(8)
      expires.writeDoubleBE(Date.now() + lifetime * 1000)
      await store.write(
        session,
        encrypt(Buffer.concat([expires, secret]), origin + session, token),
        undefined,
        sessionDays,
      )
      cookie(res, origin, token.toString('base64url'))
      return { id, user }
    } finally {
      secret?.fill(0)
      wrapper.fill(0)
      token.fill(0)
    }
  } finally {
    deriving--
  }
}

export async function authorize(
  store: PrivateStore,
  origin: string,
  req: IncomingMessage,
  account: string,
) {
  const name = `${cookieName(origin)}=`
  const value = req.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(name))
    ?.slice(name.length)
  if (!value || !/^[A-Za-z0-9_-]{43}$/.test(value)) throw expired()
  const token = Buffer.from(value, 'base64url')
  const path = `v1/sessions/${hash(token)}`
  const session = await store.read(path)
  if (!session) throw expired()
  try {
    const bytes = decrypt(session.bytes, origin + path, token)
    const { id, key } = decode(bytes.subarray(8))
    if (bytes.readDoubleBE() <= Date.now() || id !== account) throw expired()
    return { id, key, path }
  } catch {
    throw expired()
  } finally {
    token.fill(0)
  }
}
export async function logout(store: PrivateStore, path: string, origin: string, res: ServerResponse) {
  await store.remove([path])
  cookie(res, origin, '')
  return { ok: true }
}
