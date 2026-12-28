import { z } from 'zod'
import { categories, scenes, secureUrl, type Item } from '../domain/schema.ts'
import { newItem } from '../domain/defaults.ts'
import { brandKey, colorKey, variantConflict } from '../domain/identity.ts'

const line = z.string().trim().min(1).max(100)
const variant = z.object({
  sku: line.optional(),
  material: line.optional(),
  size: line.optional(),
  color: line.optional(),
  price: z.number().nonnegative().max(10000000).optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  image: secureUrl.optional(),
  gallery: z.array(secureUrl).max(15).optional(),
})
export const productSchema = z.object({
  name: line,
  basis: z.enum(['structured', 'preview']).optional(),
  selected: z.number().int().nonnegative().max(99).optional(),
  brand: line.optional(),
  url: secureUrl,
  images: z.array(secureUrl).max(15),
  variants: z.array(variant).max(100),
  checked: z.iso.datetime(),
  material: line.optional(),
})
export type Product = z.infer<typeof productSchema>
export function cleanProductUrl(input: string) {
  const url = new URL(secureUrl.parse(input))
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (!/^(variant|color|size|sku|id|pid|colorCode|colorDisplayCode|sizeDisplayCode)$/i.test(key))
      url.searchParams.delete(key)
  }
  url.searchParams.sort()
  return url.href
}
// Keep original, public product identifiers only. Never persist a raw share message.
export function safeProductLink(raw: string) {
  const valid = secureUrl.safeParse(raw.trim())
  if (!valid.success) return
  const url = new URL(valid.data)
  if (
    !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]+$/i.test(url.hostname) ||
    /\.(?:local|internal|localhost)$/i.test(url.hostname)
  )
    return
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return
  }
  if (
    /(?:^|[/.=_-])(?:orders?|orderdetail|checkout|account|passport|login|loginpage|logout|oauth|auth|payment|cart|address|signin|profile|member|session|token|password|confirmorder|private|trade)(?:$|[/.=_-])/i.test(
      path,
    ) ||
    /(?:^|\.)(?:login|account|order|pay|passport|trade)\./i.test(url.hostname) ||
    /%[a-f0-9]{2}|@|\?/.test(path)
  )
    return
  const clean = new URL(cleanProductUrl(valid.data))
  for (const [key, value] of clean.searchParams) {
    if (!/^[\p{L}\d_. -]{1,80}$/u.test(value)) clean.searchParams.delete(key)
  }
  return clean.href
}
export function photosFor(product: Product, variantIndex: number) {
  const v = product.variants[variantIndex]
  if (!v) return []
  if (v.gallery?.length) return v.gallery
  if (product.variants.length === 1) return product.images
  return v.image ? [v.image] : []
}
export function findMatch(product: Product, item: Item) {
  if (
    item.source.kind !== '官网' ||
    item.source.url !== product.url ||
    product.basis === 'preview' ||
    variantConflict(item)
  )
    return -1
  const { sku, productColor, productSize } = item.source
  if (!sku && product.variants.length !== 1) return -1
  const indices = product.variants.flatMap((v, i) =>
    v.sku === sku && (!productColor || productColor === v.color) && (!productSize || productSize === v.size)
      ? [i]
      : [],
  )
  return indices.length === 1 ? indices[0] : -1
}
export function renewProduct(item: Item, product: Product): Item | undefined {
  const index = findMatch(product, item)
  if (index < 0) return
  const photos = photosFor(product, index)
  const { source } = item
  const modelUrl = source.modelUrl && photos.includes(source.modelUrl) ? source.modelUrl : undefined
  const imageUrl = source.imageUrl && photos.includes(source.imageUrl) ? source.imageUrl : photos[0]
  const fresh = toProduct(product, index, 0).source
  return {
    ...item,
    source: {
      ...source,
      ...fresh,
      imageUrl,
      modelUrl,
      modelChecked: modelUrl ? product.checked : undefined,
    },
  }
}
export function verifiedModel(item: Item) {
  const { source: s } = item
  if (
    !s.verified ||
    s.kind !== '官网' ||
    variantConflict(item) ||
    !s.modelColor ||
    !colorKey(item.color) ||
    colorKey(s.modelColor) !== colorKey(item.color) ||
    s.modelCategory !== item.category ||
    s.modelSku !== s.sku
  )
    return
  return s.modelUrl
}
export const brandLookSchema = z
  .object({
    id: line,
    title: line,
    author: line,
    url: secureUrl,
    image: secureUrl,
    license: line,
    updated: z.iso.date(),
    expires: z.iso.date(),
    scene: z.enum(scenes),
    pieces: z
      .array(
        z.object({
          name: line,
          url: secureUrl,
          image: secureUrl,
          sku: line,
          color: line,
          category: z.enum(categories),
        }),
      )
      .min(2)
      .max(5),
  })
  .refine((m) => new Set(m.pieces.map((i) => i.category)).size === m.pieces.length)
export type BrandLook = z.infer<typeof brandLookSchema>
export const openLookSchema = z.object({
  image: secureUrl,
  title: z.string().min(1).max(200),
  author: line,
  url: secureUrl,
  license: line,
  licenseUrl: secureUrl,
  date: z.iso.date(),
})
export type OpenLook = z.infer<typeof openLookSchema>
export const articleSchema = z.object({
  title: z.string().min(1).max(240),
  url: secureUrl,
  date: z.iso.date(),
})
export const librarySchema = z.object({
  checked: z.iso.datetime(),
  stale: z.boolean(),
  brandStale: z.boolean().optional(),
  notices: z.array(z.string().max(160)),
  articles: z.array(articleSchema).max(12),
  open: z.array(openLookSchema).max(24),
  brand: z.array(brandLookSchema).max(100),
})
export type Library = z.infer<typeof librarySchema>

export function currentCatalog(library: Library | undefined, date: string) {
  if (!library || (library.brandStale ?? library.stale)) return []
  return library.brand.filter((entry) => entry.updated <= date && entry.expires >= date)
}
export function samePiece(item: Item, piece: BrandLook['pieces'][number], date: string) {
  const source = item.source
  return (
    item.status === '可穿' &&
    source.verified &&
    !variantConflict(item) &&
    (source.kind === '官网' ||
      (source.kind === '品牌图册' && !!source.expires && source.expires >= date)) &&
    source.url === piece.url &&
    source.sku === piece.sku &&
    !!colorKey(piece.color) &&
    colorKey(item.color) === colorKey(piece.color) &&
    item.category === piece.category
  )
}

// The feed comes to the device. Neither the user's photo nor their SKU is sent to the catalog.
export function matchCatalogPiece(looks: BrandLook[], item: Item, date: string) {
  if (
    item.source.imported ||
    item.source.kind === '品牌图册' ||
    !item.source.sku ||
    !colorKey(item.color) ||
    !item.brand.trim()
  )
    return
  const candidates = looks.flatMap((look) => {
    if (look.expires < date || look.updated > date || brandKey(look.author) !== brandKey(item.brand))
      return []
    return look.pieces.flatMap((piece, index) =>
      piece.sku === item.source.sku &&
      colorKey(piece.color) === colorKey(item.color) &&
      piece.category === item.category
        ? [fromBrand(look, index).source]
        : [],
    )
  })
  const [first] = candidates
  if (!first || candidates.some((source) => source.url !== first.url || source.imageUrl !== first.imageUrl))
    return
  return first
}

export function exactLook(looks: BrandLook[], items: Item[], date: string) {
  return looks.find(
    (model) =>
      model.expires >= date &&
      model.updated <= date &&
      model.pieces.length === items.length &&
      model.pieces.every((p) => items.some((i) => samePiece(i, p, date))),
  )
}
export function guessCategory(name: string) {
  if (/(?:西装|西服)(?:短|长)?裤|西装裙|牛仔裤/.test(name)) return '下装'
  if (/连衣裙|连体裤/.test(name)) return '连体装'
  if (/dress\s+shirt|t[ -]?shirt/i.test(name)) return '上装'
  if (
    /外套|夹克|风衣|大衣|羽绒|西装|冲锋衣|棉服|棒球服|皮衣|防晒衣|马甲|coats?|jacket|blazer|parka/i.test(
      name,
    )
  )
    return '外套'
  if (/连衣|连体|\bdress(?:es)?\b|jumpsuit/i.test(name)) return '连体装'
  if (/裤|裙|jeans|skirt|trouser|chino|pants|shorts/i.test(name)) return '下装'
  if (/靴|鞋|运动鞋|shoe|boot|sneaker|loafer|trainer/i.test(name)) return '鞋履'
  return '上装'
}
export function toProduct(p: Product, index: number, picture: number): Item {
  const v = p.variants[index]
  return {
    ...newItem(guessCategory(p.name)),
    name: p.name,
    color: v?.color ?? '',
    brand: p.brand ?? '',
    size: v?.size ?? '',
    material: v?.material ?? p.material ?? '',
    price: v?.currency === 'CNY' ? v.price : undefined,
    evidence: p.basis === 'preview' ? '未填写' : '商家标注',
    source: {
      kind: p.basis === 'preview' ? '商品链接' : '官网',
      at: p.checked,
      imported: p.basis !== 'preview',
      provider: new URL(p.url).hostname,
      url: p.url,
      sku: v?.sku,
      productColor: v?.color,
      productSize: v?.size,
      productBrand: p.brand,
      imageUrl:
        p.basis === 'preview' && picture < 0 ? undefined : photosFor(p, index)[Math.max(0, picture)],
      priceLabel: v?.price !== undefined ? `${String(v.price)} ${v.currency ?? '币种待核对'}` : undefined,
    },
  }
}
export function fromBrand(look: BrandLook, index: number): Item {
  const p = look.pieces[index]
  return {
    ...newItem(p.category),
    name: p.name,
    color: p.color,
    brand: look.author,
    scenes: [look.scene],
    evidence: '商家标注',
    source: {
      kind: '品牌图册',
      provider: look.author,
      productBrand: look.author,
      productCategory: p.category,
      productColor: p.color,
      at: new Date().toISOString(),
      sku: p.sku,
      url: p.url,
      imageUrl: p.image,
      license: look.license,
      expires: look.expires,
    },
  }
}
