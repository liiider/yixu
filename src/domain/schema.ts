import { z } from 'zod'

export const categories = ['外套', '上装', '下装', '鞋履', '连体装'] as const
export const scenes = ['通勤', '约会', '休闲', '见客', '步行', '聚餐', '运动'] as const
export const statuses = ['可穿', '待洗', '收纳', '待收货', '已退货'] as const
export const cuts = ['未指定', '合体', '宽松', '修身'] as const
export const styles = ['冷调简约', '暖调复古', '轻户外'] as const
export const methods = ['未知', '成衣围度', '平铺宽度'] as const
export const shoulders = ['未知', '正肩', '落肩', '插肩'] as const
export const sourceKinds = [
  '手动',
  '基础款',
  '单品照',
  '穿搭照',
  '商品截图',
  '商品链接',
  '吊牌',
  '水洗标',
  '尺码表',
  '官网',
  '品牌图册',
] as const

export type Category = (typeof categories)[number]
export type Scene = (typeof scenes)[number]
export type SourceKind = (typeof sourceKinds)[number]
export const measureLabels = {
  shoulder: '肩宽',
  chest: '胸围',
  waist: '腰围',
  hip: '臀围',
  length: '衣长',
  sleeve: '袖长',
  pants: '裤长',
  foot: '内长',
}
export type Measure = keyof typeof measureLabels
export const measures: Record<Category, Measure[]> = {
  上装: ['shoulder', 'chest', 'length', 'sleeve'],
  外套: ['shoulder', 'chest', 'sleeve', 'length'],
  下装: ['waist', 'hip', 'pants'],
  连体装: ['shoulder', 'chest', 'waist', 'hip', 'length'],
  鞋履: ['foot'],
}

const cm = z.number().positive().max(400).optional()
const money = z.number().nonnegative().max(10000000).optional()
const field = z.string().trim().max(100)
const nonempty = z.string().trim().min(1).max(100)
const key = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
export const secureUrl = z
  .string()
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value)
      return (
        url.protocol === 'https:' && !url.username && !url.password && !url.port && !value.includes('\\')
      )
    } catch {
      return false
    }
  }, '请使用有效的 HTTPS 网页地址')
export const photoSchema = z
  .string()
  .max(2_500_000)
  .regex(/^data:image\/(?:jpeg|webp|png);base64,[a-zA-Z0-9+/]+={0,2}$/)
export const fitSchema = z.object({
  method: z.enum(methods),
  shoulderType: z.enum(shoulders),
  shoulder: cm,
  chest: cm,
  waist: cm,
  hip: cm,
  length: cm,
  sleeve: cm,
  pants: cm,
  foot: cm,
})
const bodySchema = z.object({
  height: cm,
  weight: z.number().positive().max(650).optional(),
  shoulder: cm,
  chest: cm,
  waist: cm,
  hip: cm,
  leg: cm,
  foot: cm,
  measured: z.iso.date().optional(),
})
export const sourceSchema = z.object({
  kind: z.enum(sourceKinds),
  at: z.iso.datetime(),
  url: secureUrl.optional(),
  sharedUrl: secureUrl.optional(),
  imageUrl: secureUrl.optional(),
  provider: field.optional(),
  sku: field.optional(),
  license: field.optional(),
  expires: z.iso.date().optional(),
  productColor: field.optional(),
  productSize: field.optional(),
  productBrand: field.optional(),
  productCategory: z.enum(categories).optional(),
  imported: z.boolean().optional(),
  photoKind: z.enum(sourceKinds).optional(),
  photoAt: z.iso.datetime().optional(),
  proofs: z.array(z.enum(sourceKinds)).max(sourceKinds.length).optional(),
  fitQuote: z.string().trim().max(320).optional(),
  fitKind: z.enum(sourceKinds).optional(),
  fitAt: z.iso.datetime().optional(),
  modelUrl: secureUrl.optional(),
  modelChecked: z.iso.datetime().optional(),
  modelColor: field.optional(),
  modelCategory: z.enum(categories).optional(),
  modelSku: field.optional(),
  priceLabel: field.optional(),
  verified: z.boolean().optional(),
})
export const itemSchema = z.object({
  id: key,
  name: nonempty,
  category: z.enum(categories),
  color: nonempty,
  status: z.enum(statuses),
  source: sourceSchema,
  art: z.number().int().min(0).max(15).optional(),
  photo: photoSchema.optional(),
  brand: field,
  size: field,
  material: field,
  care: field,
  price: money,
  walk: z.boolean(),
  rain: z.boolean(),
  warmth: z.enum(['轻薄', '适中', '保暖', '很厚']),
  scenes: z.array(z.enum(scenes)).max(scenes.length),
  cut: z.enum(cuts),
  fit: fitSchema,
  reference: z.boolean(),
  evidence: z.enum(['本人实测', '商家标注', '图像推测', '未填写']),
})
const prefSchema = z.object({
  styles: z.array(z.enum(styles)).max(3),
  colors: field,
  cut: z.enum(cuts),
  walk: z.boolean(),
  layering: z.boolean(),
  sensitivity: field,
  easyCare: z.boolean(),
  budget: money,
})
const profileSchema = z.object({
  name: z.string().trim().max(24),
  body: bodySchema,
  consent: z.boolean(),
  personalized: z.boolean(),
  learnColors: z.boolean().optional(),
  colorHints: z
    .partialRecord(
      z.enum([...scenes, '旅行']),
      z
        .array(
          z.object({
            tone: z.string().trim().min(1).max(16),
            count: z.number().int().min(1).max(3),
          }),
        )
        .max(8),
    )
    .optional(),
  excluded: z.array(z.enum(categories)).max(4),
  thermal: z.enum(['正常', '怕冷', '怕热']),
  length: field,
  space: field,
  sleeve: field,
  shoulderEase: field,
  waistEase: field,
  preferences: z.partialRecord(z.enum([...scenes, '旅行']), prefSchema),
})
const temp = z.number().min(-75).max(60)
const daySchema = z.object({
  scene: z.enum(scenes),
  walk: z.boolean(),
  rain: z.boolean(),
  temp: temp.optional(),
  source: z.enum(['待确认', '手动', '预报']),
  updated: z.iso.datetime().optional(),
})
const ids = z.array(key).max(1000)
export const tripSchema = z.object({
  city: field,
  start: z.iso.date(),
  days: z.array(daySchema).min(1).max(3),
  oneShoe: z.boolean(),
  packed: ids,
  omitted: ids,
  departed: z.boolean(),
  changes: z.number().int().nonnegative().max(14),
  extraPacked: z.boolean(),
})
export const weatherSchema = z.object({
  city: nonempty,
  date: z.iso.date(),
  temp,
  rain: z.boolean(),
  source: z.enum(['示例', '手动', '预报', '待更新']),
  updated: z.iso.datetime().optional(),
  auto: z.boolean().optional(),
})
export const dataSchema = z
  .object({
    version: z.literal(1),
    items: z.array(itemSchema).max(1000),
    profile: profileSchema,
    weather: weatherSchema,
    trip: tripSchema.optional(),
  })
  .refine((d) => new Set(d.items.map((i) => i.id)).size === d.items.length, '单品编号重复')

export type Fit = z.infer<typeof fitSchema>
export type Item = z.infer<typeof itemSchema>
export type Profile = z.infer<typeof profileSchema>
export type Preferences = z.infer<typeof prefSchema>
export type Trip = z.infer<typeof tripSchema>
export type Weather = z.infer<typeof weatherSchema>
export type Data = z.infer<typeof dataSchema>
export function withoutSignals(data: Data): Data {
  const profile = { ...data.profile }
  delete profile.learnColors
  delete profile.colorHints
  return { ...data, profile }
}
export interface Context extends Weather {
  scene: Scene
  walk: boolean
  cold: boolean
  travel?: boolean
  restricted?: boolean
  wish?: Pick<Partial<Preferences>, 'colors' | 'cut' | 'styles' | 'easyCare' | 'layering'> & {
    category?: Category
  }
}
export interface Look {
  pieces: Item[]
  locks: string[]
}
export interface Purchase {
  item: Item
  use: Scene | ''
  budget?: number
  walk: boolean
  rain: boolean
  motive: '新增用途' | '更新旧衣' | '单纯喜欢'
  tested: boolean
  acceptedPrice?: number
  concern?: string
  compared?: boolean
  referenceId?: string
  proofs: { kind: SourceKind; detail: string }[]
}
export const pages = ['今日', '衣橱', '买不买', '旅行', '我的'] as const
export type Page = (typeof pages)[number]
