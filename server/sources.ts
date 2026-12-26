import { Parser } from 'htmlparser2'
import { z } from 'zod'
import {
  articleSchema,
  brandLookSchema,
  librarySchema,
  openLookSchema,
  productSchema,
  cleanProductUrl,
  type Library,
  type Product,
} from '../src/services/contracts.ts'
import { download, ServiceError, validateUrl } from './remote.ts'

const stores = [
  'www.asket.com',
  'www.uniqlo.com',
  'www.cos.com',
  'www.muji.com',
  'www.zara.com',
  'www.arket.com',
  'www.everlane.com',
  'www.levi.com',
  'www.nike.com',
  'www.adidas.com',
  'www.uniqlo.cn',
]
const media = [
  'images.asket.com',
  'image.uniqlo.com',
  'image.uniqlo.cn',
  'media.uniqlo.com',
  'media.cos.com',
  'static.zara.net',
  'cdn.shopify.com',
  'static.nike.com',
  'assets.adidas.com',
  'img.muji.net',
]
const configured = (key: string) =>
  (process.env[key] ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
export function trustedProduct(input: string) {
  const url = validateUrl(input)
  if (![...stores, ...configured('YIXU_PRODUCT_HOSTS')].includes(url.hostname) || url.pathname === '/') {
    throw new ServiceError(422, '此官网暂未接入。可保留链接，上传截图或手动补充。')
  }
  return new URL(cleanProductUrl(url.href))
}
function allowedImage(input: unknown, base: string) {
  try {
    if (typeof input !== 'string' || !input.trim()) return
    const url = validateUrl(new URL(input, base).href)
    if (
      [
        ...stores,
        ...media,
        ...configured('YIXU_MEDIA_HOSTS'),
        ...configured('YIXU_PRODUCT_HOSTS'),
      ].includes(url.hostname)
    )
      return url.href
  } catch {
    return undefined
  }
}
const dict = z.record(z.string(), z.unknown())
function record(value: unknown) {
  return dict.safeParse(value).data ?? {}
}
function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value != null ? [value] : []
}
function plain(value: unknown): string | undefined {
  if (typeof value === 'string' || typeof value === 'number')
    return String(value).replace(/\s+/g, ' ').trim().slice(0, 100) || undefined
  return undefined
}
function label(value: unknown) {
  return plain(value) ?? plain(record(value).name)
}
function jsonld(text: string): unknown[] {
  try {
    return list(JSON.parse(text)).flatMap((value) => [value, ...list(record(value)['@graph'])])
  } catch {
    return []
  }
}

export function extractProduct(input: string, html: string): Product {
  const url = trustedProduct(input).href
  const meta = new Map<string, string>()
  const products: Record<string, unknown>[] = []
  let block: string | undefined
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === 'meta' && attrs.content)
        meta.set((attrs.property || attrs.name || '').toLowerCase(), attrs.content)
      if (name === 'script' && attrs.type?.toLowerCase() === 'application/ld+json') block = ''
    },
    ontext(chunk) {
      if (block !== undefined) block += chunk
    },
    onclosetag(name) {
      if (name !== 'script' || block === undefined) return
      for (const value of jsonld(block)) {
        const p = record(value)
        if (list(p['@type']).some((t) => t === 'ProductGroup' || t === 'Product')) products.push(p)
      }
      block = undefined
    },
  })
  parser.end(html)
  const root = products.find((p) => p.hasVariant) ?? products[0] ?? {}
  const name = plain(root.name) ?? plain(meta.get('og:title'))
  if (!name) throw new ServiceError(422, '官网未提供可读取的商品信息，可保留链接并上传截图。')
  const image = (value: unknown) => allowedImage(typeof value === 'string' ? value : record(value).url, url)
  const images = new Set<string>()
  for (const value of [...list(root.image), meta.get('og:image')]) {
    const src = image(value)
    if (src) images.add(src)
  }
  const options = root.hasVariant
    ? [...(root.sku ? [root] : []), ...list(root.hasVariant)]
    : products.length
      ? products
      : [root]
  const variants = options.slice(0, 100).map((value) => {
    const p = record(value)
    const offer = record(list(p.offers ?? root.offers)[0])
    const price = plain(offer.price ?? meta.get('product:price:amount'))
    const code = plain(offer.priceCurrency ?? meta.get('product:price:currency'))?.toUpperCase()
    const gallery = [
      ...new Set(
        list(p.image)
          .map(image)
          .filter((src): src is string => Boolean(src)),
      ),
    ].slice(0, 15)
    const source = gallery[0]
    if (source) images.add(source)
    return {
      sku: plain(p.sku ?? p.productID ?? root.productGroupID),
      color: label(p.color ?? root.color),
      size: label(p.size ?? root.size),
      image: source,
      gallery,
      price: price && /^\d+(\.\d+)?$/.test(price) && Number(price) <= 10000000 ? Number(price) : undefined,
      currency: code && /^[A-Z]{3}$/.test(code) ? code : undefined,
    }
  })
  return productSchema.parse({
    name,
    url,
    brand: label(root.brand),
    material: label(root.material),
    images: [...images].slice(0, 15),
    variants,
    checked: new Date().toISOString(),
  })
}

export async function getProduct(input: string) {
  const url = trustedProduct(input)
  try {
    return extractProduct(url.href, await download(url, 4_000_000, 15000))
  } catch (e) {
    if (e instanceof ServiceError && e.status === 422) throw e
    throw new ServiceError(502, '官网暂时无法读取。请保留链接，改用商品截图或手动录入。')
  }
}

export function parseEditorial(xml: string): Library['articles'] {
  const articles: Library['articles'] = []
  let item: Map<string, string> | undefined,
    field = ''
  const parser = new Parser(
    {
      onopentag(name) {
        if (name === 'item') item = new Map()
        field = name
      },
      ontext(value) {
        if (item && field) item.set(field, (item.get(field) ?? '') + value)
      },
      onclosetag(name) {
        field = ''
        if (name !== 'item' || !item) return
        const date = new Date(item.get('pubDate') ?? '')
        const result = articleSchema.safeParse({
          title: item.get('title')?.trim(),
          url: item.get('link')?.trim(),
          date: Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : '',
        })
        if (
          result.success &&
          new URL(result.data.url).hostname === 'www.vogue.com' &&
          /fashion|style|runway|outfits?|street wear|dressing/i.test(
            `${item.get('category') ?? ''} ${result.data.title}`,
          )
        ) {
          articles.push(result.data)
        }
        item = undefined
      },
    },
    { xmlMode: true, decodeEntities: true },
  )
  parser.end(xml)
  return articles.slice(0, 12)
}
export function parseOpen(payload: unknown) {
  return list(record(payload).results)
    .slice(0, 24)
    .flatMap((value) => {
      const p = record(value)
      if (p.mature || !['by', 'cc0', 'pdm'].includes(String(p.license))) return []
      const result = openLookSchema.safeParse({
        title: p.title,
        author: p.creator,
        image: p.thumbnail,
        url: p.foreign_landing_url,
        license: p.license === 'by' ? `CC BY ${p.license_version}` : String(p.license).toUpperCase(),
        licenseUrl: p.license_url,
        date: plain(p.indexed_on)?.slice(0, 10),
      })
      return result.success &&
        new URL(result.data.image).hostname === 'api.openverse.org' &&
        new URL(result.data.licenseUrl).hostname === 'creativecommons.org'
        ? [result.data]
        : []
    })
}
export function freshCache<T>(fetcher: () => Promise<T>, ttl: number, maxAge: number) {
  type Value = { data: T; at: number; stale: boolean }
  let previous: Value | undefined
  let pending: Promise<Value> | undefined
  return async (now = Date.now(), force = false): Promise<Value> => {
    if (previous && now - previous.at < ttl && (!force || now - previous.at < 60_000)) return previous
    if (!pending)
      pending = fetcher()
        .then((data) => {
          previous = { data, at: now, stale: false }
          return previous
        })
        .catch((error) => {
          if (previous && now - previous.at < maxAge) return { ...previous, stale: true }
          throw error
        })
        .finally(() => {
          pending = undefined
        })
    return pending
  }
}

const hour = 3600000
const editorial = freshCache(
  async () => parseEditorial(await download(new URL('https://www.vogue.com/feed/rss'), 750000)),
  6 * hour,
  48 * hour,
)
const street = freshCache(
  async () => {
    const url = new URL('https://api.openverse.org/v1/images/')
    url.search = new URLSearchParams({
      q: 'street style fashion week',
      license: 'by,cc0,pdm',
      aspect_ratio: 'tall',
      page_size: '12',
      mature: 'false',
    }).toString()
    return parseOpen(JSON.parse(await download(url, 700000)))
  },
  6 * hour,
  48 * hour,
)
const collection = freshCache(
  async () => {
    if (!process.env.YIXU_LOOKBOOK_URL) return []
    const feed = validateUrl(process.env.YIXU_LOOKBOOK_URL)
    const payload: unknown = JSON.parse(await download(feed, 2_000_000))
    return z
      .array(brandLookSchema)
      .max(100)
      .parse(payload)
      .filter((m) =>
        [m.image, ...m.pieces.map((p) => p.image)].every((u) => Boolean(allowedImage(u, feed.href))),
      )
  },
  6 * hour,
  48 * hour,
)

export async function getLibrary(force = false): Promise<Library> {
  const now = Date.now()
  const [a, b, c] = await Promise.allSettled([
    editorial(now, force),
    street(now, force),
    collection(now, force),
  ])
  const notices: string[] = []
  const times: number[] = []
  let stale = false
  function value<T>(name: string, result: PromiseSettledResult<{ data: T[]; at: number; stale: boolean }>) {
    if (result.status === 'rejected') {
      notices.push(`${name} 暂不可用`)
      return []
    }
    if (result.value.stale) {
      notices.push(`${name} 显示上次成功更新`)
      stale = true
    }
    times.push(result.value.at)
    return result.value.data
  }
  const articles = value('Vogue', a),
    open = value('Openverse', b),
    brand = value('品牌图册', c)
  const today = new Date(now).toISOString().slice(0, 10)
  return librarySchema.parse({
    checked: new Date(Math.min(now, ...times)).toISOString(),
    articles,
    open,
    brand: brand.filter((m) => m.updated <= today && m.expires >= today),
    stale,
    notices,
  })
}
