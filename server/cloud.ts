import { createHash, randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { z } from 'zod'
import { cloudRequest, digestSchema, snapshotSchema, type CloudRequest } from '../src/domain/cloud.ts'
import { conflict, missingPhoto, type PrivateStore } from './cloud-store.ts'
import { authorize, logout } from './identity.ts'
import { decrypt, encrypt } from './sealed.ts'
import { ServiceError } from './remote.ts'

const manifest = snapshotSchema.extend({ photos: z.record(digestSchema, z.uuid()) })
const digest = (image: string) => createHash('sha256').update(image).digest('hex')
const prefix = (id: string) => `v1/closets/${id}/`
const picture = (id: string, version: string, photoId: string) => `${prefix(id) + version}/${photoId}`

function pack(photo: string, photoId: string) {
  const comma = photo.indexOf(',') + 1
  const data = Buffer.from(photo.slice(comma), 'base64')
  if (!data.length || data.toString('base64') !== photo.slice(comma) || digest(photo) !== photoId)
    throw new ServiceError(400, '照片不完整，请重新选择。')
  return Buffer.concat([Buffer.from(photo.slice(0, comma)), data])
}
function unpack(bytes: Buffer, photoId: string) {
  const end = bytes.indexOf(',') + 1
  const photo = bytes.subarray(0, end).toString() + bytes.subarray(end).toString('base64')
  if (digest(photo) !== photoId) throw missingPhoto()
  return { photo }
}

async function stage(
  store: PrivateStore,
  key: Buffer,
  request: Extract<CloudRequest, { action: 'upload' }>,
) {
  const { account, photoId, revision, photo } = request
  const path = picture(account, revision, photoId)
  const bytes = pack(photo, photoId)
  try {
    // Interrupted uploads expire. A retry of the same snapshot is idempotent.
    await store.write(path, encrypt(bytes, path, key), undefined, 7)
  } catch (error) {
    if (!(error instanceof ServiceError && error.status === 409)) throw error
    const prior = await store.read(path)
    if (!prior || !decrypt(prior.bytes, path, key).equals(bytes)) throw missingPhoto()
  }
  return { photoId }
}
async function sync(
  store: PrivateStore,
  key: Buffer,
  request: Exclude<CloudRequest, { action: 'logout' }>,
) {
  const id = request.account
  // Staging is account- and revision-scoped. Its only publication path is the
  // conditional manifest write below, so uploads need not read the full index.
  if (request.action === 'upload') return stage(store, key, request)
  const path = `${prefix(id)}index`
  const updating = request.action === 'push' && request.revision !== id
  const current = await store.read(path, updating ? 'update' : undefined)
  const prior: z.infer<typeof manifest> = current
    ? manifest.parse(JSON.parse(decrypt(current.bytes, path, key).toString()))
    : { revision: id, items: [], photos: {} }
  if (request.action === 'pull')
    return request.known === prior.revision
      ? { revision: prior.revision }
      : { revision: prior.revision, items: prior.items }
  if (request.revision !== prior.revision) throw conflict()
  if (request.action === 'photo') {
    const version = prior.photos[request.photoId]
    if (!version) throw new ServiceError(404, '找不到这张单品照。')
    const file = picture(id, version, request.photoId)
    const stored = await store.read(file)
    if (!stored) throw conflict()
    return unpack(decrypt(stored.bytes, file, key), request.photoId)
  }
  const photos: Record<string, string> = {}
  const added: string[] = []
  for (const { photoId } of request.items) {
    if (!photoId || photos[photoId]) continue
    photos[photoId] = prior.photos[photoId] ?? prior.revision
    if (!prior.photos[photoId]) added.push(picture(id, prior.revision, photoId))
  }
  const obsolete = Object.entries(prior.photos)
    .filter(([hash]) => !photos[hash])
    .map(([hash, version]) => picture(id, version, hash))
  const revision = randomUUID()
  const items = request.items
  const bytes = Buffer.from(JSON.stringify({ revision, items, photos }))
  if (bytes.length > 3950000) throw new ServiceError(413, '单品资料太多，请精简后再同步。本机仍保留原件。')
  // One conditional write publishes the complete wardrobe. A restored image
  // receives a new generation so a late delete cannot affect the new copy.
  await store.keep(added)
  await store.write(path, encrypt(bytes, path, key), current?.tag)
  await store.remove(obsolete)
  return { revision }
}
export async function cloud(
  store: PrivateStore,
  origin: string,
  req: IncomingMessage,
  res: ServerResponse,
  input: unknown,
) {
  const request = cloudRequest.parse(input)
  const session = await authorize(store, origin, req, request.account)
  try {
    if (request.action === 'logout') return await logout(store, session.path, origin, res)
    return await sync(store, session.key, request)
  } finally {
    session.key.fill(0)
  }
}
