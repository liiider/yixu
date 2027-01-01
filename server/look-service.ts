import { createHash, randomUUID } from 'node:crypto'
import jpeg from 'jpeg-js'
import { productSchema, photosFor } from '../src/services/contracts.ts'
import {
  type LookQuery,
  type Observation,
  type Reading,
  type Review,
  categoryFor,
} from '../src/domain/looks.ts'
import { kindOf, shadeOf, sameColor } from '../src/domain/garment-features.ts'
import { colorKey } from '../src/domain/identity.ts'
import { boundedBytes, ServiceError } from './remote.ts'
import { getProduct } from './sources.ts'
import { weekdayImage, type CatalogPiece } from './weekday.ts'
import { createCatalog, cosImage } from './brand-catalog.ts'
import type { createVision } from './look-vision.ts'
import { resolveCharcoal } from './outfit-reading.ts'

// Only a coarse framing check. A cut-off edge can disqualify a studio shot,
// but clear margins never qualify it without a separate visual reading.
export function inspectPhoto(bytes: Buffer) {
  const {
    width: w,
    height: h,
    data,
  } = jpeg.decode(bytes, {
    useTArray: true,
    maxResolutionInMP: 4,
    maxMemoryUsageInMB: 64,
    tolerantDecoding: false,
  })
  if (w < 260 || h < 350) throw new ServiceError(422, '原图过小，无法核对穿法。')
  const pixel = (x: number, y: number) => 4 * (Math.floor(y * h) * w + Math.floor(x * w))
  const edge = pixel(0.04, 0.995)
  let floor = 0,
    gray = 0,
    count = 0
  for (let i = 0; i < 100; i++) {
    const x = 0.1 + 0.008 * i
    const p = pixel(x, 0.995)
    // Soft floor shadows often reach the bottom of a full-length photo.
    if (
      Math.abs(data[p] - data[edge]) +
        Math.abs(data[p + 1] - data[edge + 1]) +
        Math.abs(data[p + 2] - data[edge + 2]) >
      310
    )
      floor++
  }
  // Sample both sides of the torso, away from the shirt visible in an open jacket.
  for (const center of [0.39, 0.61]) {
    for (let row = 20; row <= 37; row++)
      for (let dx = -4; dx <= 4; dx++) {
        const p = pixel(center + dx / 100, row / 100)
        const rgb = [data[p], data[p + 1], data[p + 2]]
        const value = (rgb[0] + rgb[1] * 2 + rgb[2]) / 4
        if (value > 48 && value < 154 && Math.max(...rgb) - Math.min(...rgb) < 19) gray++
        count++
      }
  }
  // A gap between dark trouser hems and dark shoes warrants a second look.
  // This is only a cue to ask the model, never sufficient to shorten a leg.
  const legBands = Array.from({ length: 23 }, (_, i) => {
    let dark = 0
    for (let x = 20; x < 80; x++) {
      const p = pixel(x / 100, (76 + i) / 100)
      if (data[p] + 2 * data[p + 1] + data[p + 2] < 320) dark++
    }
    return dark
  })
  const ankleSpace = legBands.some(
    (_, i) =>
      i > 2 &&
      i < legBands.length - 4 &&
      legBands[i - 3] >= 10 &&
      legBands.slice(i, i + 3).every((n) => n <= 3) &&
      legBands.slice(i + 3).some((n) => n >= 8),
  )
  return { cropped: floor > 8 && data[edge] > 185, grayMidtones: gray / count > 0.36, ankleSpace }
}

function allowedAsset(input: string) {
  const url = new URL(input)
  return (
    weekdayImage(input) ||
    cosImage(input) ||
    (url.origin === 'https://images.asket.com' && !url.username && !url.password)
  )
}
export async function picture(input: string, timeout = 15000) {
  if (!allowedAsset(input)) throw new ServiceError(422, '此来源没有可供分析的图片。')
  const response = await fetch(new URL(input), {
    redirect: 'error',
    signal: AbortSignal.timeout(timeout),
    headers: { Accept: 'image/jpeg', 'User-Agent': 'YixuLocal/0.1 (personal wardrobe, noncommercial)' },
  })
  if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'image/jpeg') {
    await response.body?.cancel()
    throw new ServiceError(502, '原图无法打开。')
  }
  const bytes = await boundedBytes(response, 1_840_000)
  return { ...inspectPhoto(bytes), preview: `data:image/jpeg;base64,${bytes.toString('base64')}` }
}
type Ticket = { candidate: CatalogPiece; official: boolean; until: number }
type Scanned = { preview: string; grayMidtones: boolean; observation?: Observation; checked: string }
const ttl = 30 * 60_000
const digest = (image: string) => createHash('sha256').update(image).digest('hex')
type PublicReading = {
  until: number
  observation?: Observation
  flat?: boolean
  piece?: Reading
}
const collectionUrl = (input: string) =>
  input.startsWith('https://www.weekday.com/en-ww/') || input.startsWith('https://www.cos.com/en-ww/')
export function createLookService(
  vision: Pick<ReturnType<typeof createVision>, 'observe' | 'recognize'>,
  catalog = createCatalog(),
) {
  const discovery = createLookDiscovery(catalog)
  const tickets = new Map<string, Ticket>()
  const scans = new Map<string, { until: number; promise: Promise<Scanned> }>()
  // Only images fetched by picture() may create a record. Re-check the public
  // image after 30 minutes, and reuse its visual attributes only for identical bytes.
  const readings = new Map<string, PublicReading>()
  function publicReading(preview: string) {
    const key = digest(preview)
    const previous = readings.get(key)
    if (previous && previous.until > Date.now()) return previous
    if (readings.size >= 128) readings.delete(readings.keys().next().value as string)
    const record: PublicReading = { until: Date.now() + 8 * 3600_000 }
    readings.set(key, record)
    return record
  }
  async function observation(frame: Awaited<ReturnType<typeof picture>>) {
    if (frame.cropped) return
    const record = publicReading(frame.preview)
    record.observation ??= await vision.observe(frame.preview, frame.ankleSpace)
    return record.observation
  }
  function scan(image: string) {
    const previous = scans.get(image)
    if (previous && Date.now() < previous.until) return previous.promise
    if (scans.size >= 36) scans.delete(scans.keys().next().value as string)
    const promise = picture(image)
      .then(async (frame) => ({
        preview: frame.preview,
        grayMidtones: frame.grayMidtones,
        checked: new Date().toISOString(),
        observation: await observation(frame),
      }))
      .catch((error) => {
        if (scans.get(image)?.promise === promise) scans.delete(image)
        throw error
      })
    scans.set(image, { until: Date.now() + ttl, promise })
    return promise
  }
  async function product(input: string) {
    const result = await discovery.product(input)
    if (result.preview) publicReading(result.preview).flat = true
    return result
  }
  async function search(query: LookQuery) {
    const { choices, notice } = await discovery.candidates(query)
    const ids = choices.map(({ candidate, official }) => {
      if (tickets.size >= 240) tickets.delete(tickets.keys().next().value as string)
      const id = randomUUID()
      tickets.set(id, { candidate, official, until: Date.now() + ttl })
      return id
    })
    return { ids, views: choices.map(({ candidate }) => candidate.views), notice }
  }
  async function review(id: string): Promise<Review> {
    const ticket = tickets.get(id)
    if (!ticket || ticket.until <= Date.now()) throw new ServiceError(410, '这批照片已过期，请重新查找。')
    let examined = 0,
      failed = false
    for (const image of ticket.candidate.views) {
      let frame: Scanned
      try {
        frame = await scan(image)
      } catch (error) {
        if (error instanceof ServiceError && error.status === 503) throw error
        failed = true
        continue
      }
      if (!frame.observation) continue
      examined++
      const photo = reviewedPhoto(ticket, image, frame)
      if (photo) return { examined, photo }
    }
    return { examined, failed }
  }
  async function recognize(photo: string) {
    const known = readings.get(digest(photo))
    if (known?.flat && known.until > Date.now()) {
      known.piece ??= await vision.recognize(photo)
      return known.piece
    }
    validatePiecePhoto(photo)
    return vision.recognize(photo)
  }
  return { product, search, review, recognize }
}

export function createLookDiscovery(catalog = createCatalog()) {
  async function product(input: string) {
    if (!collectionUrl(input)) throw new ServiceError(422, '请使用受支持的公开商品链接。')
    const p = await catalog.product(input)
    const gallery = [...(p.flat ? [p.flat] : []), ...p.views]
    const result = productSchema.parse({
      url: p.url,
      name: p.name,
      brand: p.brand,
      basis: 'structured',
      checked: p.indexedAt ?? new Date().toISOString(),
      selected: 0,
      images: gallery,
      variants: [{ sku: p.sku, color: p.color, image: gallery[0], gallery }],
    })
    // The selected colour's flat shot is only an input, never a styling hit.
    const flat = p.flat
      ? await picture(p.flat).catch(() => {
          if (!p.views.length) throw new ServiceError(422, '单品图无法读取，请用所选颜色的商品截图。')
          return undefined
        })
      : undefined
    return { ...result, preview: flat?.preview }
  }
  async function official(query: LookQuery): Promise<CatalogPiece | undefined> {
    const supplied = query.product
    if (!supplied) return
    if (collectionUrl(supplied.url)) return catalog.product(supplied.url)
    if (!supplied.url.startsWith('https://www.asket.com/')) return
    const page = await getProduct(supplied.url)
    if (page.basis !== 'structured' || page.url !== supplied.url) return
    const index = page.variants.findIndex((v) => v.sku === supplied.sku && v.color === supplied.color)
    const v = page.variants[index]
    if (!v?.color || !v.sku) return
    return {
      sku: v.sku,
      color: v.color,
      url: page.url,
      source: page.url,
      name: page.name,
      brand: 'ASKET',
      flat: undefined,
      views: photosFor(page, index).filter(allowedAsset).slice(0, 6),
    }
  }
  async function candidates(query: LookQuery) {
    const [regular, linked] = await Promise.allSettled([catalog.find(query.features), official(query)])
    const rows = regular.status === 'fulfilled' ? regular.value : []
    const entry = linked.status === 'fulfilled' ? linked.value : undefined
    const match =
      entry?.views.length &&
      query.product &&
      entry.url === query.product.url &&
      entry.sku === query.product.sku &&
      colorKey(entry.color) === colorKey(query.product.color) &&
      kindOf(entry.name) === query.features.kind &&
      sameColor(shadeOf(entry.color), query.features.color)
    if (regular.status === 'rejected' && !match) throw regular.reason
    const choices = match ? [entry, ...rows.filter((row) => row.url !== entry.url)] : rows
    const indexed = choices.find((row) => row.indexedAt)?.indexedAt
    return {
      choices: choices.map((candidate) => ({
        candidate,
        official: !candidate.indexedAt && candidate === entry && !!match,
      })),
      notice: indexed
        ? `品牌索引 · ${indexed.slice(0, 10)}`
        : linked.status === 'rejected'
          ? '没能重新核对该款官网图，以下仅作相似参考。'
          : undefined,
    }
  }
  return { product, candidates }
}

export function reviewedPhoto(
  ticket: Pick<Ticket, 'candidate' | 'official'>,
  image: string,
  frame: Scanned,
) {
  if (!frame.observation) return
  const { candidate: p, official } = ticket
  const vendor = kindOf(p.name)
  const observation =
    vendor && categoryFor[vendor] === '外套'
      ? resolveCharcoal(frame.observation, p.color, frame.grayMidtones)
      : frame.observation
  if (
    observation.frame !== '全身' ||
    observation.quality === '不清楚' ||
    !observation.pieces.some((c) => categoryFor[c.kind] === '鞋履')
  )
    return
  const verified =
    official && observation.pieces.some((c) => c.kind === vendor && sameColor(c.color, shadeOf(p.color)))
  return {
    ...observation,
    preview: frame.preview,
    image,
    url: p.source,
    author: p.brand,
    sku: p.sku,
    official: verified,
    productUrl: p.url,
    title: `${p.name} · ${p.color}`,
    checked: frame.checked,
  }
}

export function validatePiecePhoto(photo: string) {
  try {
    const bytes = Buffer.from(photo.slice(photo.indexOf(',') + 1), 'base64')
    const image = jpeg.decode(bytes, {
      useTArray: true,
      maxResolutionInMP: 3,
      maxMemoryUsageInMB: 64,
      tolerantDecoding: false,
    })
    if (Math.min(image.width, image.height) < 60) throw new Error('small image')
  } catch {
    throw new ServiceError(422, '照片无法读取或尺寸太小，请换一张清楚的单品照。')
  }
}
