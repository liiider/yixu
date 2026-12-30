import { z } from 'zod'
import { categories, cuts, methods, scenes, shoulders, measureLabels } from '../src/domain/schema.ts'
import { photoKinds } from '../src/services/vision.ts'

const nullable = z.string().nullable()
const optionalNumber = z.number().nullable()
const fields = Object.fromEntries(Object.keys(measureLabels).map((k) => [k, optionalNumber]))
const day = z.object({
  scene: z.enum(scenes).nullable(),
  walk: z.boolean().nullable(),
  rain: z.boolean().nullable(),
})
// Structured Outputs requires every key. Null explicitly represents absent evidence.
const outputs = {
  assistant: z.object({ instruction: z.string(), answer: z.string() }),
  itinerary: z.object({
    city: nullable,
    start: nullable,
    days: z.array(day).nullable(),
    oneShoe: z.boolean().nullable(),
  }),
  recognize: z.object({
    kind: z.enum(photoKinds).nullable(),
    items: z.array(
      z.object({
        name: nullable,
        category: z.enum(categories).nullable(),
        color: nullable,
        labelQuote: z
          .string()
          .nullable()
          .describe(
            '先逐字摘录可见品牌文字和已选尺码、货号或成分的原文，多处用空格分开。若要填 brand、size、sku、material 则此项必填。不能包含个人信息。',
          ),
        brand: z.string().nullable().describe('只填 labelQuote 内原文可见的品牌，含官网页眉品牌文字。'),
        size: z
          .string()
          .nullable()
          .describe('只填 labelQuote 已选或单一明示的标码，不含“码”，不取候选尺码和模特尺码。'),
        sku: nullable,
        material: nullable,
        care: nullable,
        price: optionalNumber,
        priceQuote: nullable,
        fit: z.object({ method: z.enum(methods), shoulderType: z.enum(shoulders), ...fields }).nullable(),
        fitQuote: nullable,
        cut: z.enum(cuts).nullable(),
        scenes: z.array(z.enum(scenes)).nullable(),
        crop: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).nullable(),
      }),
    ),
    note: nullable,
  }),
}
export function responseFormat(kind: keyof typeof outputs) {
  return strictFormat(kind, outputs[kind])
}

export function strictFormat(kind: string, output: z.ZodType) {
  const schema = z.toJSONSchema(output, { target: 'draft-7' })
  delete schema.$schema
  return { type: 'json_schema', json_schema: { name: `yixu_${kind}`, strict: true, schema } }
}
