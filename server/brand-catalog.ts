import { z } from 'zod'
import { categoryFor, type Features } from '../src/domain/looks.ts'
import { colorFamily, shadeOf } from '../src/domain/garment-features.ts'
import { boundedText, ServiceError } from './remote.ts'
import { freshCache } from './sources.ts'
import { createWeekday, listingData, relevance, type CatalogPiece } from './weekday.ts'

const base = 'https://www.cos.com/en-ww/'
const tones: Partial<Record<Features['color'], string>> = {
  灰: 'grey',
  黑: 'black',
  蓝: 'blue',
  白: 'white',
  米: 'beige',
  绿: 'green',
  棕: 'brown',
  红: 'red',
}
const cannotRead = () => new ServiceError(502, '品牌图册暂不可用，请稍后重试。')
const noVariant = () => new ServiceError(422, '没有在公开图册中核对到这款颜色，请换商品截图。')
const data = z.object({
  props: z.object({
    pageProps: z.object({
      blocks: z
        .array(
          z.object({
            initialResult: z.object({ items: z.array(z.unknown()).max(150) }).nullish(),
          }),
        )
        .max(100),
    }),
  }),
})
const cosItem = z.object({
  categoryUri: z.string().regex(/^(men\/menswear|women\/womenswear)\/coatsjackets(?:\/[a-z0-9-]+){0,3}$/),
  uri: z.string().regex(/^[a-z0-9-]+-\d{10}$/),
  sku: z.string().regex(/^\d{10}$/),
  name: z.string().min(1).max(96),
  variantName: z.string().min(1).max(60),
  images: z
    .array(
      z.object({
        src: z.string().max(500),
        angleFacing: z.string(),
        imageType: z.string(),
        mediaIsHeroText: z.string().optional(),
      }),
    )
    .max(40),
})
export const cosImage = (url: string) =>
  /^https:\/\/media\.cos\.com\/assets\/[a-z0-9/_-]{1,180}\.jpg(?:\?imwidth=768)?$/i.test(url)
export function parseCos(html: string, source: string): CatalogPiece[] {
  const rows = data
    .safeParse(listingData(html))
    .data?.props.pageProps.blocks.find((row) => row.initialResult)?.initialResult
  if (!rows) throw cannotRead()
  return rows.items.flatMap((input) => {
    const p = cosItem.safeParse(input).data
    if (!p?.uri.endsWith(`-${p.sku}`)) return []
    const images = p.images.filter((i) => cosImage(i.src))
    const url = (src: string) => `${src.split('?')[0]}?imwidth=768`
    const flat = images.find((i) => i.imageType === 'StillMedia/DescriptiveStillLife')
    const views = images
      .filter(
        (i) =>
          i.angleFacing === '1' &&
          ['StillMedia/Lookbook', 'StillMedia/Environmental'].includes(i.imageType),
      )
      .sort((a, b) => Number(a.mediaIsHeroText === 'True') - Number(b.mediaIsHeroText === 'True'))
      .map((i) => url(i.src))
    if (!views.length && !flat) return []
    return [
      {
        url: `${base + p.categoryUri}/product/${p.uri}`,
        source,
        brand: 'COS',
        name: p.name,
        color: p.variantName,
        sku: p.sku,
        views: [...new Set(views)].slice(0, 4),
        flat: flat ? url(flat.src) : undefined,
      },
    ]
  })
}

export function createCatalog() {
  const weekday = createWeekday()
  const cache = new Map<string, ReturnType<typeof freshCache<CatalogPiece[]>>>()
  async function cos(section: string, tone: string) {
    const url = `${base + section}/coats-and-jackets/${tone}`
    let load = cache.get(url)
    if (!load) {
      load = freshCache(
        async () => {
          const response = await fetch(new URL(url), {
            redirect: 'error',
            headers: { 'User-Agent': 'YixuLocal/0.1 (personal wardrobe, noncommercial)' },
            signal: AbortSignal.timeout(16000),
          })
          return parseCos(await boundedText(response, 3_000_000), url)
        },
        30 * 60_000,
        0,
      )
      cache.set(url, load)
    }
    return (await load()).data
  }
  async function product(input: string): Promise<CatalogPiece> {
    if (!input.startsWith(base)) return weekday.product(input)
    const match = input
      .slice(base.length)
      .match(/^(men|women)\/(?:men|women)swear\/coatsjackets\/[a-z0-9/-]+\/product\/([a-z0-9-]+-\d{10})$/)
    const tone = match && tones[colorFamily(shadeOf(match[2]))]
    if (!tone) throw noVariant()
    const rows = await cos(match[1], tone).catch(() => {
      throw cannotRead()
    })
    const selected = rows.find((row) => row.url === input)
    if (!selected || tones[colorFamily(shadeOf(selected.color))] !== tone) throw noVariant()
    return selected
  }
  async function find(target: Features): Promise<CatalogPiece[]> {
    const tone = tones[colorFamily(target.color)]
    if (categoryFor[target.kind] !== '外套' || !tone) return weekday.find(target)
    const pages = await Promise.allSettled([weekday.find(target), cos('men', tone), cos('women', tone)])
    if (pages.every((p) => p.status === 'rejected')) throw cannotRead()
    const candidates = pages.flatMap((p) => (p.status === 'fulfilled' ? p.value : []))
    const ranked = [...new Map(candidates.map((p) => [p.url, p])).values()]
      .map((item) => ({ item, score: relevance(item, target) }))
      .filter((r) => r.score >= 0)
      .sort((a, b) => b.score - a.score)
    // Round-robin across catalogues, preserving relevance within each round.
    const next = new Map<string, number>()
    return ranked
      .map(({ item }) => {
        const source = new URL(item.source).hostname
        const round = next.get(source) ?? 0
        next.set(source, round + 1)
        return { item, round }
      })
      .sort((a, b) => a.round - b.round)
      .slice(0, 10)
      .map((r) => r.item)
  }
  return { product, find }
}
