import { isSample, newItem } from '../domain/defaults'
import { kindOf, describeItem, sameColor } from '../domain/garment-features'
import { productShare } from '../domain/listing'
import {
  appearance,
  batchSchema,
  batchSize,
  categoryFor,
  pieceLabel,
  onlineCatalogSchema,
  readingSchema,
  reviewSchema,
  searchSchema,
  type Features,
  type LookQuery,
  type LookPhoto,
  type Reading,
} from '../domain/looks'
import { usefulPhoto, type Anchor } from '../domain/recreate'
import { photoSchema, type Data, type Item } from '../domain/schema'
import { readProduct, request } from './api'
import { findMatch, productSchema, safeProductLink, toProduct, type Product } from './contracts'
import type { Photo } from './photo'
import { attachPhoto } from './photo-reading'

export type InputPiece = (
  | { item: Item }
  | { photo: Photo; screenshot?: boolean }
  | { link: string }
  | { product: Product; index: number }
) & { reference?: string }
export type MainPiece = Anchor & {
  product?: LookQuery['product']
  preview?: string
  reading?: Reading
  checkKind?: boolean
}
export type LookMode = 'local' | 'site' | 'personal'
export const providerName = (mode: LookMode) => (mode === 'personal' ? '个人 OpenAI' : 'OpenAI')
const brandProduct = productSchema.extend({ preview: photoSchema.optional() })
const withTimeout = (signal: AbortSignal, seconds: number) =>
  typeof AbortSignal.any === 'function' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.any([signal, AbortSignal.timeout(seconds * 1000)])
    : signal

// A local photo comparison may point back to the same image. Never fetch a
// reference from the fragment. It can only narrow independently verified hits.
export function referenceInput(): InputPiece | undefined {
  if (!new URLSearchParams(location.search).has('looks')) return
  const args = new URLSearchParams(location.hash.slice(1))
  const link = safeProductLink(args.get('product') ?? '')
  const reference = args.get('reference')
  if (!link || !/^https:\/\/www\.(?:weekday|cos)\.com\/en-ww\/[a-z0-9/-]+$/.test(link)) return
  // Sharing a product only pre-fills its public URL. Loading it still requires a tap.
  if (reference === null && /\/(?:p|product)\/[a-z0-9/-]+-\d{10}\/?$/.test(link)) return { link }
  if (
    !reference ||
    !/^https:\/\/media\.(?:weekday|cos)\.com\/assets\/[a-z0-9/_-]{1,180}\.jpg(?:\?imwidth=768)?$/i.test(
      reference,
    )
  )
    return
  return { link, reference }
}

export function screenshotFirst(raw: string) {
  const match = raw.match(/https?:\/\/([^\s/?!#]+)/i)
  return (
    /(?:^|\.)(?:taobao\.com|tmall\.com|tb\.cn|jd\.com|3\.cn|pinduoduo\.com|yangkeduo\.com|douyin\.com|1688\.com|vip\.com)$/i.test(
      match?.[1] ?? '',
    ) ||
    (!match && /淘宝|天猫|拼多多|京东|淘口令/.test(raw))
  )
}

export async function recognizePiece(image: string, signal: AbortSignal, mode: LookMode = 'local') {
  if (mode !== 'local')
    return request(
      'look-online',
      readingSchema,
      { action: 'piece', mode, photo: image, consent: true },
      withTimeout(signal, 80),
    )
  return request('look-piece', readingSchema, { photo: image, consent: true }, withTimeout(signal, 110))
}

function describedItem(reading: Features): Item {
  const category = categoryFor[reading.kind]
  const cut =
    reading.shape === '常规'
      ? '合体'
      : reading.shape === '修身' || reading.shape === '宽松'
        ? reading.shape
        : '未指定'
  const regular = category === '外套' && reading.length === '常规'
  return {
    ...newItem(category),
    name: regular ? pieceLabel(reading).replace(reading.kind, `常规款${reading.kind}`) : pieceLabel(reading),
    color: reading.color || '颜色待确认',
    cut,
  }
}

export function manualPiece(features: Features, photo?: Photo, screenshot = false): MainPiece {
  const item = describedItem(features)
  return {
    item: photo ? attachPhoto(item, photo.cutout ?? photo.image, screenshot ? '商品截图' : '单品照') : item,
    features,
    owned: false,
  }
}

export function pieceFromPhoto(photo: Photo, reading: Features, screenshot = false) {
  return attachPhoto(
    { ...describedItem(reading), evidence: '图像推测' },
    photo.cutout ?? photo.image,
    screenshot ? '商品截图' : '单品照',
  )
}

export function fromWardrobe(item: Item): MainPiece {
  const features = describeItem(item)
  return { item, features, owned: true, checkKind: !kindOf(item.name, item.category) }
}

async function fromProduct(
  p: Product & { preview?: string },
  index: number,
  data: Data,
  signal: AbortSignal,
  mode: LookMode,
): Promise<MainPiece> {
  const variant = p.variants[index]
  const item = toProduct(p, index, 0)
  const meta = describeItem(item)
  const reading = p.preview ? await recognizePiece(p.preview, signal, mode) : undefined
  if (meta.color && reading?.color && !sameColor(meta.color, reading.color))
    throw new Error('图片与所选款色不一致，请改用这件衣服的截图。')
  const features = reading ? { ...appearance(reading), color: meta.color || reading.color } : meta
  const category = categoryFor[features.kind]
  const product =
    p.basis === 'structured' && variant?.sku && variant.color
      ? { url: p.url, sku: variant.sku, color: variant.color }
      : undefined
  const known =
    product &&
    data.items.find(
      (i) => !isSample(i) && i.category === category && i.source.verified && findMatch(p, i) === index,
    )
  const value: Item = {
    ...item,
    category,
    name: pieceLabel(features),
    color: item.color || features.color || '颜色待确认',
    cut:
      features.shape === '宽松' || features.shape === '修身'
        ? features.shape
        : features.shape === '常规'
          ? '合体'
          : '未指定',
    source: { ...item.source, productCategory: category, imageUrl: undefined },
  }
  return {
    item: known ?? value,
    features,
    owned: !!known,
    preview: p.preview,
    reading,
    product,
    checkKind: reading ? reading.uncertain : !kindOf(p.name),
  }
}

export async function resolveInput(
  input: InputPiece,
  data: Data,
  signal: AbortSignal,
  mode: LookMode = 'local',
): Promise<MainPiece | { variants: Product }> {
  if ('item' in input) return fromWardrobe(input.item)
  if ('photo' in input) {
    const { photo } = input
    const reading = await recognizePiece(photo.image, signal, mode)
    const features = appearance(reading)
    const known = data.items.find(
      (i) =>
        !isSample(i) &&
        i.photo &&
        (i.photo === photo.image || i.photo === photo.cutout) &&
        i.category === categoryFor[features.kind] &&
        sameColor(describeItem(i).color, features.color),
    )
    return {
      item: known ?? pieceFromPhoto(photo, features, input.screenshot),
      features,
      owned: !!known,
      reading,
      checkKind: reading.uncertain,
    }
  }
  if ('product' in input) return fromProduct(input.product, input.index, data, signal, mode)
  if (screenshotFirst(input.link)) throw new Error('这类链接请直接使用商品截图。')
  const url = safeProductLink(input.link) ?? productShare(input.link)?.address
  if (!url) throw new Error('请粘贴公开商品页的 HTTPS 链接，或改用单品截图。')
  const special = /^https:\/\/www\.(?:weekday|cos)\.com\/en-ww\//.test(url)
  const p = special
    ? await request(
        mode === 'local' ? 'look-product' : 'look-catalog',
        brandProduct,
        { url },
        withTimeout(signal, 75),
      )
    : await readProduct(url)
  signal.throwIfAborted()
  if (p.selected === undefined && new Set(p.variants.map((v) => v.color)).size > 1) return { variants: p }
  return fromProduct(p, p.selected ?? 0, data, signal, mode)
}

export type Progress = {
  photos: LookPhoto[]
  done: number
  total: number
  failed: boolean
  notice?: string
}
export async function searchLooks(
  piece: MainPiece,
  signal: AbortSignal,
  report: (progress: Progress) => void,
  reference?: string,
  mode: LookMode = 'local',
) {
  const query: LookQuery = { features: appearance(piece.features), product: piece.product }
  const {
    ids: all,
    views,
    notice,
  } = mode === 'local'
    ? await request('look-search', searchSchema, query, withTimeout(signal, 65))
    : await request('look-catalog', onlineCatalogSchema, query, withTimeout(signal, 75))
  const ids = reference && views ? all.filter((_, i) => views[i]?.includes(reference)) : all
  let run: Progress = { photos: [], done: 0, total: ids.length, failed: false, notice }
  report(run)
  const size = mode === 'local' ? 1 : batchSize
  for (let index = 0; index < ids.length; index += size) {
    signal.throwIfAborted()
    const batch = ids.slice(index, index + size)
    const result =
      mode === 'local'
        ? await request('look-review', reviewSchema, { id: batch[0] }, withTimeout(signal, 240))
        : await request(
            'look-online',
            batchSchema,
            { action: 'review', query, ids: batch, consent: true, mode },
            withTimeout(signal, 125),
          )
    signal.throwIfAborted()
    const rows = 'photos' in result ? result.photos : result.photo ? [result.photo] : []
    const hits = rows.filter(
      (photo) => (!reference || photo.image === reference) && usefulPhoto(photo, piece.features),
    )
    const photos = [...run.photos, ...hits]
    run = { ...run, photos, done: run.done + batch.length, failed: run.failed || !!result.failed }
    report(run)
    if (reference && photos.length) break
  }
  return run
}
