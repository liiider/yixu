import { z } from 'zod'
import { categories, fitSchema, sourceKinds } from '../domain/schema.ts'

export const visionSchema = z.object({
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
        price: z.number().min(0).max(10000000).optional(),
        fit: fitSchema.partial().optional(),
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
