import { z } from 'zod'
import { photoSchema, scenes } from './schema.ts'
import { categoryFor, featuresSchema, observationSchema, sourceSchema, type LookPhoto } from './looks.ts'

export const sampleId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,59}$/)
const piece = featuresSchema.extend({
  color: featuresSchema.shape.color.exclude(['']),
  ref: z.string().regex(/^[a-zA-Z0-9-]{1,60}$/).optional(),
})

export const seasons = ['春', '夏', '秋', '冬'] as const
export const lookStyles = ['简约', '商务', '休闲', '运动', '日系', '复古', '军旅'] as const
const outfit = z.strictObject({
  scenes: z.array(z.enum(scenes)).min(1).max(scenes.length),
  seasons: z.array(z.enum(seasons)).max(seasons.length).optional(),
  styles: z.array(z.enum(lookStyles)).max(lookStyles.length).optional(),
  scope: z.enum(['整套', '外层']),
  frame: z.literal('全身'),
  quality: z.enum(['出色', '清楚']),
  wear: observationSchema.shape.wear,
  pieces: z.array(piece).min(2).max(5),
  tip: observationSchema.shape.tip.trim().min(6),
})
function validDraft(row: z.infer<typeof outfit>) {
  return validOutfit({ ...row, local: { scope: row.scope } })
}
export const draftSchema = outfit.refine(validDraft, '穿搭缺件、分层或穿法不符')
export type OutfitDraft = z.infer<typeof draftSchema>

const entry = outfit.extend({
  id: sampleId,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  title: sourceSchema.shape.title.trim().min(1),
  checked: sourceSchema.shape.checked,
})

const checked = entry.extend({
  origin: z.literal('official').default('official'),
  url: sourceSchema.shape.url,
  author: sourceSchema.shape.author,
}).refine(validDraft)

export const personalSchema = entry.extend({
  origin: z.literal('personal'),
  photo: photoSchema.regex(/^data:image\/jpeg;base64,\/9j/),
}).refine(validDraft)
export type SavedLook = z.infer<typeof personalSchema>
export type OfficialLook = z.infer<typeof checked>
export type BookEntry = OfficialLook | SavedLook

export const bookSchema = z.array(checked).min(1).max(200).refine((rows) =>
  new Set(rows.map((r) => r.id)).size === rows.length &&
  new Set(rows.map((r) => r.sha256)).size === rows.length,
  '样板编号或图片重复',
)

export function asPhoto(row: BookEntry): LookPhoto {
  const { id, title, checked, scenes, scope, frame, quality, wear, pieces, tip, origin } = row
  const official = row.origin === 'official' ? row : undefined
  return {
    image: row.origin === 'official' ? `/api/lookbook?image=${id}` : `personal:${id}`,
    preview: row.origin === 'personal' ? row.photo : undefined,
    url: official?.url,
    author: official?.author ?? '个人收藏',
    title, checked, frame, quality, wear, pieces, tip,
    local: { scenes, scope, origin, seasons: row.seasons, styles: row.styles },
  }
}

export function combineBooks(official: OfficialLook[], saved: SavedLook[]) {
  const sources = new Map(official.map((row) => [row.sha256, row]))
  const photos = saved.map((row) => {
    const source = sources.get(row.sha256)
    sources.delete(row.sha256)
    const photo = asPhoto(row)
    return source ? { ...photo, author: source.author, url: source.url } : photo
  })
  return [...photos, ...Array.from(sources.values(), (row) => asPhoto(row))]
}

// Extra layers and incomplete views are only accepted for manually checked local entries.
export function validOutfit({ pieces, tip, wear, local }: Pick<LookPhoto, 'pieces' | 'tip' | 'wear'> & {
  local?: Pick<z.infer<typeof outfit>, 'scope'>
}) {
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
