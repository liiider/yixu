import { z } from 'zod'
import { itemSchema, photoSchema } from './schema.ts'

export const loginDetails = z.strictObject({
  action: z.enum(['register', 'login']),
  user: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,40}$/)
    .toLowerCase(),
  password: z
    .string()
    .min(12)
    .max(128)
    .refine((value) => value.trim().length >= 12),
})
export const ownerSchema = z.strictObject({ id: z.uuid(), user: loginDetails.shape.user })
export type Owner = z.infer<typeof ownerSchema>
export const digestSchema = z.string().regex(/^[a-f0-9]{64}$/)
const entrySchema = itemSchema.omit({ photo: true }).extend({ photoId: digestSchema.optional() }).strict()
export type Entry = z.infer<typeof entrySchema>
export const closetSchema = z
  .array(entrySchema)
  .max(1000)
  .refine((items) => new Set(items.map((row) => row.id)).size === items.length)
export const snapshotSchema = z.strictObject({ revision: z.uuid(), items: closetSchema })
export const pullSchema = snapshotSchema.partial({ items: true })
export type Snapshot = z.infer<typeof snapshotSchema>
export const commitSchema = snapshotSchema.pick({ revision: true })
export const uploadSchema = z.strictObject({ photoId: digestSchema })
export const downloadSchema = z.strictObject({ photo: photoSchema })
const session = z.strictObject({ account: z.uuid() })
const photo = session.extend({ ...commitSchema.shape, ...uploadSchema.shape })
export const cloudRequest = z.discriminatedUnion('action', [
  session.extend({ action: z.literal('pull'), known: z.uuid().optional() }),
  session.extend({ action: z.literal('logout') }),
  session.extend({ action: z.literal('push'), ...snapshotSchema.shape }),
  photo.extend({ action: z.literal('photo') }),
  photo.extend({ action: z.literal('upload'), ...downloadSchema.shape }),
])
export type CloudRequest = z.infer<typeof cloudRequest>
