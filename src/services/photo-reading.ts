import type { Item, SourceKind } from '../domain/schema'
import { readDescription } from '../domain/intake'
import { request } from './api'
import { cropGarment, listingImage, type Photo } from './photo'
import { type photoInputs, visionSchema, type VisionItem } from './vision'

export type Purpose = (typeof photoInputs)[number]
export type Candidate = { reading: VisionItem; origin: SourceKind; preview?: string; hintImage?: string }
export type BatchPiece = { item: Item; preview?: string; uncertain?: boolean; hintImage?: string }

export function attachPhoto(item: Item, image: string, origin: SourceKind): Item {
  const now = new Date().toISOString()
  return {
    ...item,
    photo: image,
    art: undefined,
    source: {
      ...item.source,
      ...(!item.source.url && item.source.kind === '手动' ? { kind: origin, at: now } : {}),
      photoAt: now,
      photoKind: origin,
    },
  }
}
export function withoutPhoto(item: Item): Item {
  return { ...item, photo: undefined, source: { ...item.source, photoAt: undefined, photoKind: undefined } }
}
export function candidateCategory(row: VisionItem) {
  return row.category || readDescription(row.name ?? '')?.category
}

function checkGarmentColor(row: VisionItem, photo: Photo): VisionItem {
  if (!photo.dominant || !photo.color) return row
  if (!row.color?.trim()) return { ...row, color: photo.color }
  // Very dark blues often look black at model input size. Only resolve this
  // ambiguity on a single isolated garment with consistent colour evidence.
  if (photo.color !== '深藏青' || !/^(?:纯?黑色?|black)$/i.test(row.color.trim())) return row
  return { ...row, color: photo.color, name: row.name?.replace(/^纯?黑色(?=.)/, '') }
}

export async function scanPhoto(
  photo: Photo,
  kind: Purpose,
  size: string,
  shopping: boolean,
  signal: AbortSignal,
) {
  const result = await request(
    'recognize',
    visionSchema,
    { photo: photo.image, kind, size },
    AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  )
  const origin = kind === '自动判断' ? (result.kind ?? (shopping ? '商品截图' : '穿搭照')) : kind
  const candidates: Candidate[] = []
  for (const row of result.items) {
    signal.throwIfAborted()
    if (
      !(
        row.name?.trim() ||
        row.category ||
        row.fit ||
        row.size ||
        row.brand ||
        row.material ||
        row.care ||
        row.sku ||
        row.price !== undefined
      )
    )
      continue
    const picture =
      row.crop && (origin === '穿搭照' || origin === '单品照' || origin === '商品截图')
        ? await cropGarment(photo.image, row.crop)
        : undefined
    const suggested =
      !picture && result.items.length === 1 && origin === '商品截图'
        ? await listingImage(photo.image)
        : undefined
    candidates.push({
      reading: origin === '单品照' && result.items.length === 1 ? checkGarmentColor(row, photo) : row,
      origin,
      preview:
        picture ??
        suggested ??
        (origin === '单品照' && result.items.length === 1 ? photo.cutout : undefined),
    })
  }
  return { candidates, origin, note: result.note }
}
