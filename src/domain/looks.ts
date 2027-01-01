import { z } from 'zod'
import { photoSchema, secureUrl, type Category, type Scene } from './schema.ts'

export const kinds = [
  '夹克',
  '大衣',
  '风衣',
  '西装',
  '羽绒服',
  '棉服',
  '外套',
  'T恤',
  '衬衫',
  '高领衫',
  '针织衫',
  '卫衣',
  '背心',
  '上衣',
  '牛仔裤',
  '西裤',
  '运动裤',
  '长裤',
  '短裤',
  '半身裙',
  '连衣裙',
  '连体裤',
  '德训鞋',
  '帆布鞋',
  '运动鞋',
  '乐福鞋',
  '皮鞋',
  '靴子',
  '高跟鞋',
  '凉鞋',
  '平底鞋',
] as const
export const shades = [
  '黑',
  '白',
  '米白',
  '灰',
  '深灰',
  '浅灰',
  '蓝',
  '深蓝',
  '浅蓝',
  '棕',
  '深咖',
  '米',
  '绿',
  '军绿',
  '红',
  '粉',
  '紫',
  '黄',
  '橙',
  '银',
  '深绿',
  '',
] as const
export const featuresSchema = z.strictObject({
  kind: z.enum(kinds),
  color: z.enum(shades),
  length: z.enum(['短', '常规', '九分', '长', '']),
  shape: z.enum(['修身', '常规', '宽松', '直筒', '喇叭', '']),
})
export type Features = z.infer<typeof featuresSchema>
export type Kind = Features['kind']
export const categoryFor: Record<Kind, Category> = {
  夹克: '外套',
  大衣: '外套',
  风衣: '外套',
  西装: '外套',
  羽绒服: '外套',
  棉服: '外套',
  外套: '外套',
  T恤: '上装',
  衬衫: '上装',
  高领衫: '上装',
  针织衫: '上装',
  卫衣: '上装',
  背心: '上装',
  上衣: '上装',
  牛仔裤: '下装',
  西裤: '下装',
  运动裤: '下装',
  长裤: '下装',
  短裤: '下装',
  半身裙: '下装',
  连衣裙: '连体装',
  连体裤: '连体装',
  德训鞋: '鞋履',
  帆布鞋: '鞋履',
  运动鞋: '鞋履',
  乐福鞋: '鞋履',
  皮鞋: '鞋履',
  靴子: '鞋履',
  高跟鞋: '鞋履',
  凉鞋: '鞋履',
  平底鞋: '鞋履',
}
export const readingSchema = featuresSchema.extend({
  collar: z.string().max(14),
  detail: z.string().max(22),
  uncertain: z.boolean(),
})
export type Reading = z.infer<typeof readingSchema>
export const querySchema = z.strictObject({
  features: featuresSchema,
  product: z
    .strictObject({ url: secureUrl, sku: z.string().min(1).max(100), color: z.string().min(1).max(100) })
    .optional(),
})
export type LookQuery = z.infer<typeof querySchema>
export const observationSchema = z.object({
  frame: z.enum(['全身', '局部', '非正面', '非穿搭']),
  quality: z.enum(['出色', '清楚', '不清楚']),
  pieces: z.array(featuresSchema).max(5),
  wear: z.enum(['敞开', '半开', '合上', '无外套']),
  tip: z.string().max(64),
})
export type Observation = z.infer<typeof observationSchema>
export const sourceSchema = z.object({
  image: secureUrl,
  url: secureUrl,
  author: z.string().min(1).max(100),
  title: z.string().min(1).max(140),
  checked: z.iso.datetime(),
  sku: z.string().max(100).optional(),
  productUrl: secureUrl.optional(),
  official: z.boolean().optional(),
  preview: photoSchema.optional(),
})
export type PhotoSource = z.infer<typeof sourceSchema>
export const lookPhotoSchema = sourceSchema.extend(observationSchema.shape)
export type LookPhoto = Omit<z.infer<typeof lookPhotoSchema>, 'url'> & {
  url?: string
  local?: {
    scenes: Scene[]
    scope: '整套' | '外层'
    origin: 'official' | 'personal'
    seasons?: string[]
    styles?: string[]
  }
}
export const searchSchema = z.object({
  ids: z.array(z.uuid()).max(12),
  views: z.array(z.array(secureUrl).max(6)).max(12).optional(),
  notice: z.string().max(160).optional(),
})
export const reviewSchema = z.object({
  photo: lookPhotoSchema.optional(),
  examined: z.number().int().nonnegative(),
  failed: z.boolean().optional(),
})
export type Review = z.infer<typeof reviewSchema>
export const batchSize = 4
export const catalogId = z.string().regex(/^[a-f0-9]{24}$/)
export const onlineCatalogSchema = searchSchema.extend({ ids: z.array(catalogId).max(12) })
export const batchSchema = z.object({
  photos: z.array(lookPhotoSchema).max(batchSize),
  examined: z.number().int().min(0).max(batchSize),
  failed: z.boolean().optional(),
})
export function appearance(input: Features): Features {
  const { kind, color, length, shape } = input
  return { kind, color, length, shape }
}
export function pieceLabel(p: Features) {
  const color = p.color ? `${p.color}色` : ''
  if (p.kind === '靴子' && p.length)
    return color + (p.length === '长' ? '高筒靴' : p.length === '短' ? '短靴' : '靴子')
  if (p.kind === '半身裙' && p.length === '常规') return `${color}中长半身裙`
  if (p.kind === '长裤' && p.shape === '宽松') return `${color + (p.length === '九分' ? '九分' : '')}阔腿裤`
  const category = categoryFor[p.kind]
  const length =
    category === '外套' || category === '连体装' || p.kind === '半身裙' || category === '上装'
      ? p.length === '短'
        ? '短款'
        : p.length === '长'
          ? '长款'
          : ''
      : ''
  const shape = p.shape === '常规' || !p.shape ? '' : p.shape
  const cut = p.length === '九分' ? '九分' : length
  const name = p.length === '九分' && p.kind === '长裤' ? '裤' : p.kind
  return color + cut + shape + name
}
