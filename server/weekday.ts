import { Parser } from 'htmlparser2'
import { z } from 'zod'
import { kindOf, sameColor, shadeOf } from '../src/domain/garment-features.ts'
import { categoryFor, type Features, type Kind } from '../src/domain/looks.ts'
import { freshCache } from './sources.ts'
import { boundedText, ServiceError } from './remote.ts'

// Only public, personal-use collection pages. No search endpoints, redirects, or private APIs.
const base = 'https://www.weekday.com/en-ww/'
const paths: Partial<Record<Kind, string>> = {
  夹克: 'jackets-and-coats/jackets',
  外套: 'jackets-and-coats',
  西装: 'jackets-and-coats/blazers',
  风衣: 'jackets-and-coats',
  大衣: 'jackets-and-coats/coats',
  羽绒服: 'jackets-and-coats',
  棉服: 'jackets-and-coats',
  牛仔裤: 'jeans',
  长裤: 'trousers',
  西裤: 'trousers',
  短裤: 'shorts',
  半身裙: 'skirts',
  T恤: 't-shirts-and-tops',
  上衣: 't-shirts-and-tops',
  背心: 't-shirts-and-tops',
  针织衫: 'knitwear',
  高领衫: 'knitwear',
  卫衣: 'hoodies',
  衬衫: 'shirts',
  连衣裙: 'dresses',
}
export function sourcePages(features: Features) {
  const path = paths[features.kind]
  if (!path) return []
  const first = `${base}women/${path === 'shirts' ? 'shirts-and-blouses' : path}/`
  return path === 'skirts' || path === 'dresses' ? [first] : [first, `${base}men/${path}/`]
}
export const weekdayImage = (url: string) =>
  /^https:\/\/media\.weekday\.com\/assets\/[a-z0-9/_-]{1,180}\.jpg(?:\?imwidth=768)?$/i.test(url)

const listingFailure = () => new ServiceError(502, '品牌图册暂时无法读取，请稍后再试。')
const unavailable = () => new ServiceError(422, '公开图册没有可核对的这款颜色，可以换商品截图。')
const skuPath = /^\/en-ww\/p\/(women|men)\/(?:[a-z0-9-]+\/){1,4}[a-z0-9-]+-(\d{10})\/?$/
const record = z.object({
  sku: z.string().regex(/^\d{10}$/),
  name: z.string().trim().min(1).max(100),
  brandName: z.string().trim().min(1).max(60),
  variantName: z.string().trim().min(1).max(70),
  url: z.string().max(350),
  media: z.object({
    images: z
      .array(
        z.object({
          url: z.string().max(500),
          assetType: z.string(),
          angleFacing: z.string().optional(),
          isHero: z.boolean().optional(),
        }),
      )
      .max(40),
  }),
})
const block = z.object({
  props: z.object({
    pageProps: z.object({
      blocks: z
        .array(
          z.object({
            listingPageData: z
              .object({
                products: z.array(z.unknown()).max(120),
                pagination: z
                  .object({
                    limit: z.number().positive(),
                    offset: z.number().nonnegative(),
                    totalProducts: z.number().nonnegative(),
                  })
                  .optional(),
              })
              .nullish(),
          }),
        )
        .max(100),
    }),
  }),
})

export function listingData(html: string) {
  let text = '',
    reading = false
  new Parser({
    onopentag(name, attrs) {
      reading = name === 'script' && attrs.id === '__NEXT_DATA__' && attrs.type === 'application/json'
    },
    ontext(value) {
      if (reading) text += value
    },
    onclosetag(name) {
      if (name === 'script') reading = false
    },
  }).end(html)
  try {
    return JSON.parse(text) as unknown
  } catch {
    throw listingFailure()
  }
}
export function parseWeekday(html: string, source: string) {
  const rows = block
    .safeParse(listingData(html))
    .data?.props.pageProps.blocks.find((row) => row.listingPageData)?.listingPageData
  if (!rows) throw listingFailure()
  const products = rows.products.flatMap((input) => {
    const item = record.safeParse(input).data
    if (!item || item.url.match(skuPath)?.[2] !== item.sku) return []
    const photos = item.media.images.filter((i) => weekdayImage(i.url))
    const image = (url: string) => `${url.split('?')[0]}?imwidth=768`
    const still = photos.find((i) => i.assetType === 'StillMedia/DescriptiveStillLife')
    const views = photos
      .filter((i) => i.assetType === 'StillMedia/Lookbook' && i.angleFacing === '1')
      .sort((a, b) => Number(!!a.isHero) - Number(!!b.isHero))
      .map((i) => image(i.url))
    if (!views.length && !still) return []
    return [
      {
        sku: item.sku,
        name: item.name,
        brand: item.brandName,
        color: item.variantName,
        url: new URL(item.url.replace(/\/?$/, '/'), base).href,
        source,
        flat: still ? image(still.url) : undefined,
        views: [...new Set(views)].slice(0, 5),
      },
    ]
  })
  const p = rows.pagination
  return { products, more: !!p && p.offset + p.limit < p.totalProducts }
}
export type CatalogPiece = ReturnType<typeof parseWeekday>['products'][number] & { indexedAt?: string }

export function relevance(item: CatalogPiece, target: Features) {
  const kind = kindOf(item.name)
  if (!kind || !item.views.length) return -1
  const generic = target.kind === '外套' || target.kind === '上衣'
  if (kind !== target.kind && !(generic && categoryFor[kind] === categoryFor[target.kind])) return -1
  const shade = shadeOf(item.color)
  if (target.color && !sameColor(target.color, shade)) return -1
  const short = /短款|cropped|boxy|bomber|short jacket/i.test(item.name)
  const long = /长款|longline|long jacket/i.test(item.name)
  if ((target.length === '短' && long) || (target.length === '长' && short)) return -1
  const loose = /宽松|loose|relaxed|oversized|wide|boxy/i.test(item.name)
  const slim = /修身|slim|skinny|fitted/i.test(item.name)
  if ((target.shape === '宽松' && slim) || (target.shape === '修身' && loose)) return -1
  return (
    Number(shade === target.color) * 2 +
    Number(short && target.length === '短') * 4 +
    Number((loose && target.shape === '宽松') || (slim && target.shape === '修身'))
  )
}

export function createWeekday() {
  type Page = ReturnType<typeof parseWeekday>
  const cache = new Map<string, ReturnType<typeof freshCache<Page>>>()
  async function listing(url: string) {
    let load = cache.get(url)
    if (!load) {
      load = freshCache(
        async () => {
          const page = await fetch(new URL(url), {
            headers: { 'User-Agent': 'YixuLocal/0.1 (personal wardrobe, noncommercial)' },
            redirect: 'error',
            signal: AbortSignal.timeout(16000),
          })
          return parseWeekday(await boundedText(page, 3_000_000), url)
        },
        30 * 60_000,
        0,
      )
      cache.set(url, load)
    }
    return (await load()).data
  }
  async function section(url: string) {
    const first = await listing(url)
    if (!first.more) return first.products
    try {
      const second = await listing(`${url}?page=2`)
      return [...first.products, ...second.products]
    } catch {
      if (!first.products.length) throw listingFailure()
      console.warn('Weekday 第二页暂时无法读取，仅核对本次请求已取得的第一页。')
      return first.products
    }
  }
  async function find(target: Features) {
    const result = await Promise.allSettled(sourcePages(target).map(section))
    if (result.length && result.every((x) => x.status === 'rejected')) throw listingFailure()
    const rows = result.flatMap((x) => (x.status === 'fulfilled' ? x.value : []))
    return [...new Map(rows.map((p) => [p.sku, p])).values()]
      .map((item) => ({ item, score: relevance(item, target) }))
      .filter((x) => x.score >= 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map((x) => x.item)
  }
  async function product(input: string) {
    const url = new URL(input)
    const match = url.pathname.match(skuPath)
    if (!input.startsWith(base) || url.search || url.hash || !match) throw unavailable()
    const path = url.pathname.slice('/en-ww/p/'.length).split('/')
    const category = path[1] === 'jackets-and-coats' ? 'jackets-and-coats/jackets' : path[1]
    if (![...Object.values(paths), 'shirts-and-blouses'].includes(category)) throw unavailable()
    const pages = [category, ...(category === 'jackets-and-coats/jackets' ? ['jackets-and-coats'] : [])]
    for (const page of pages) {
      const list = await section(`${base + match[1]}/${page}/`).catch(() => {
        throw listingFailure()
      })
      const item = list.find((p) => p.sku === match[2] && p.url === input.replace(/\/?$/, '/'))
      if (item) return item
    }
    throw unavailable()
  }
  return { find, product }
}
