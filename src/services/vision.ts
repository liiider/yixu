import { z } from 'zod'
import { categories, cuts, fitSchema, scenes, sourceKinds } from '../domain/schema.ts'

export const photoKinds = ['单品照', '穿搭照', '商品截图', '吊牌', '水洗标', '尺码表'] as const
export type PhotoKind = (typeof photoKinds)[number]
export const photoInputs = ['自动判断', ...photoKinds] as const
export const itinerarySchema = z.object({
  city: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .regex(/^[\p{L} .·'-]+$/u)
    .optional(),
  start: z.iso.date().optional(),
  days: z
    .array(
      z.object({
        scene: z.enum(scenes).optional(),
        walk: z.boolean().optional(),
        rain: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(3)
    .optional(),
  oneShoe: z.boolean().optional(),
})
export type Itinerary = z.infer<typeof itinerarySchema>
export const visionSchema = z.object({
  kind: z.enum(photoKinds).optional(),
  items: z
    .array(
      z.object({
        name: z.string().max(100).optional(),
        color: z.string().max(100).optional(),
        category: z.enum(categories).optional(),
        brand: z.string().max(100).optional(),
        size: z.string().max(100).optional(),
        material: z.string().max(100).optional(),
        care: z.string().max(100).optional(),
        cut: z.enum(cuts).optional(),
        scenes: z.array(z.enum(scenes)).max(scenes.length).optional(),
        sku: z.string().trim().min(1).max(100).optional(),
        price: z.number().min(0).max(10000000).optional(),
        fit: fitSchema.partial().optional(),
        fitQuote: z.string().max(320).optional(),
        crop: z
          .object({
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1),
            w: z.number().positive().max(1),
            h: z.number().positive().max(1),
          })
          .optional(),
        source: z.enum(sourceKinds).optional(),
      }),
    )
    .min(1)
    .max(12),
  note: z.string().max(220).optional(),
})
export type VisionItem = z.infer<typeof visionSchema>['items'][number]
export const instructionSchema = z.object({
  instruction: z.string().trim().max(120),
  answer: z.string().trim().max(360),
})
export const renderedSchema = z.object({
  image: z
    .string()
    .max(14_000_000)
    .regex(/^data:image\/(?:png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/),
})
