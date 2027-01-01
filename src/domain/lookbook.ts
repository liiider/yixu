import { z } from 'zod'
import { scenes } from './schema.ts'
import { categoryFor, featuresSchema, observationSchema, sourceSchema, type LookPhoto } from './looks.ts'

export const sampleId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/)
const piece = featuresSchema.extend({
  color: featuresSchema.shape.color.exclude(['']),
  ref: z.string().regex(/^[a-zA-Z0-9-]{1,60}$/).optional(),
})

const sample = sourceSchema
  .pick({ url: true, title: true, author: true, checked: true })
  .extend({
    id: sampleId,
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    scenes: z.array(z.enum(scenes)).min(1).max(scenes.length),
    scope: z.enum(['整套', '外层']),
    frame: z.literal('全身'),
    quality: z.enum(['出色', '清楚']),
    wear: observationSchema.shape.wear,
    pieces: z.array(piece).min(2).max(5),
    tip: observationSchema.shape.tip.trim().min(6),
  })
  .strict()

const checked = sample.refine((row) => validOutfit(asPhoto(row)), '穿搭缺件、分层或穿法不符')
export const bookSchema = z.array(checked).min(1).max(200).refine((rows) =>
  new Set(rows.map((r) => r.id)).size === rows.length &&
  new Set(rows.map((r) => r.sha256)).size === rows.length,
  '样板编号或图片重复',
)

export function asPhoto(row: z.infer<typeof sample>): LookPhoto {
  const { id, url, title, author, checked, scenes, scope, frame, quality, wear, pieces, tip } = row
  return {
    image: `/api/lookbook?image=${id}`,
    url, title, author, checked, frame, quality, wear, pieces, tip,
    local: { scenes, scope },
  }
}

// Extra layers and incomplete views are only accepted for manually checked local entries.
export function validOutfit({ pieces, tip, wear, local }: LookPhoto) {
  if (tip.trim().length < 6 ||
    !/卷|露|扣|夹克|衣|衫|裤|裙|靴|鞋|开襟|收腰|挽|外套|内搭|腰线|层叠|塞|敞开|拉链|叠穿|下摆/.test(tip))
    return false
  const cats = new Set(pieces.map((p) => categoryFor[p.kind]))
  const layered = local && pieces.some((p) => p.kind === '针织衫') && pieces.some((p) => p.kind === 'T恤')
  if (cats.size + Number(!!layered) !== pieces.length || !cats.has('鞋履')) return false
  if (cats.has('外套') === (wear === '无外套')) return false
  if (local?.scope === '外层')
    return cats.has('外套') && cats.has('下装') && !cats.has('上装') && !cats.has('连体装')
  if (cats.has('连体装')) return !cats.has('上装') && !cats.has('下装')
  return cats.has('下装') && (cats.has('上装') || (cats.has('外套') && wear !== '敞开'))
}
