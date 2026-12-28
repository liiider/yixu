import { z } from 'zod'
import { categories, scenes, secureUrl, type Item } from '../domain/schema.ts'
import { newItem } from '../domain/defaults.ts'

const line = z.string().trim().min(1).max(100)
const variant = z.object({
  sku: line.optional(),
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
    if (!/^(variant|color|size|sku|id|pid|colorCode)$/i.test(key)) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  return url.href
}
export function photosFor(product: Product, variantIndex: number) {
  const v = product.variants[variantIndex]
  if (!v) return []
  if (v.gallery?.length) return v.gallery
  if (product.variants.length === 1) return product.images
  return v.image ? [v.image] : []
}
export function findMatch(product: Product, item: Item) {
  if (item.source.kind !== '官网' || item.source.url !== product.url) return -1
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
    s.modelColor !== item.color ||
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
  notices: z.array(z.string().max(160)),
  articles: z.array(articleSchema).max(12),
  open: z.array(openLookSchema).max(24),
  brand: z.array(brandLookSchema).max(100),
})
export type Library = z.infer<typeof librarySchema>

// The feed comes to the device. Neither the user's photo nor their SKU is sent to the catalog.
export function matchCatalogPiece(looks: BrandLook[], item: Item, date: string) {
  if (item.source.url || !item.source.sku || !item.color.trim() || !item.brand.trim()) return
  const candidates = looks.flatMap((look) => {
    if (
      look.expires < date ||
      look.updated > date ||
      look.author.trim().toLowerCase() !== item.brand.trim().toLowerCase()
    )
      return []
    return look.pieces.flatMap((piece, index) =>
      piece.sku === item.source.sku && piece.color === item.color && piece.category === item.category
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
      model.pieces.every((p) =>
        items.some(
          (i) =>
            i.source.verified &&
            ['官网', '品牌图册'].includes(i.source.kind) &&
            i.source.url === p.url &&
            i.source.sku === p.sku &&
            i.color === p.color &&
            i.category === p.category,
        ),
      ),
  )
}
export function guessCategory(name: string) {
  if (/(?:西装|西服)(?:短|长)?裤|西装裙|牛仔裤/.test(name)) return '下装'
  if (/连衣裙|连体裤/.test(name)) return '连体装'
  if (/dress\s+shirt|t[ -]?shirt/i.test(name)) return '上装'
  if (/外套|夹克|风衣|大衣|羽绒|西装|冲锋衣|coats?|jacket|blazer|parka/i.test(name)) return '外套'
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
    material: p.material ?? '',
    price: v?.currency === 'CNY' ? v.price : undefined,
    evidence: '商家标注',
    source: {
      kind: '官网',
      at: p.checked,
      imported: true,
      provider: new URL(p.url).hostname,
      url: p.url,
      sku: v?.sku,
      productColor: v?.color,
      productSize: v?.size,
      imageUrl: photosFor(p, index)[Math.max(0, picture)],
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
      at: new Date().toISOString(),
      sku: p.sku,
      url: p.url,
      imageUrl: p.image,
      license: look.license,
      expires: look.expires,
    },
  }
}
