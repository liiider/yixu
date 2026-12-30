import links from './look-links.json' with { type: 'json' }
import { createCatalog } from './brand-catalog.ts'
import { relevance, type CatalogPiece } from './weekday.ts'
import type { Features } from '../src/domain/looks.ts'
import { ServiceError } from './remote.ts'

// Public citations only: attribution, category, shade, listing, product URL path,
// then the flat and front view asset IDs. No copied photographs or model answers.
function fromLinks([brand, kind, color, listing, path, flat, ...views]: string[]): CatalogPiece {
  const domain = brand === 'COS' ? 'cos.com' : 'weekday.com'
  const root = `https://www.${domain}/en-ww/`
  const sku = path.match(/-(\d{10})\/?$/)?.[1]
  if (!sku) throw new Error('无效的款号来源')
  function image(id: string) {
    if (!/^[13][a-f0-9]{40}$/.test(id)) throw new Error('无效的原图来源')
    const hash = id.slice(1)
    return `https://media.${domain}/assets/00${id[0]}/${hash.slice(0, 2)}/${hash.slice(2, 4)}/${hash}_xxl-1.jpg?imwidth=768`
  }
  const slug =
    path
      .split('/')
      .find((s) => s.endsWith(sku))
      ?.slice(0, -11)
      .replaceAll('-', ' ') ?? ''
  return {
    sku,
    brand,
    color,
    name: `${kind} · ${slug}`,
    url: root + path,
    source: root + listing,
    flat: flat ? image(flat) : undefined,
    views: views.map(image),
    indexedAt: links.checked,
  }
}

export function hostedCatalog(live = createCatalog()) {
  const entries = links.links.map(fromLinks)
  async function product(input: string) {
    try {
      return await live.product(input)
    } catch (error) {
      if (!(error instanceof ServiceError) || error.status !== 502) throw error
      const record = entries.find((p) => p.url === input)
      if (!record) throw error
      return record
    }
  }
  async function find(target: Features) {
    try {
      return await live.find(target)
    } catch (error) {
      if (!(error instanceof ServiceError) || error.status !== 502) throw error
      const order = new Map<string, number>()
      const rows = entries
        .map((item) => ({ item, score: relevance(item, target) }))
        .filter((r) => r.score >= 0)
        .sort((a, b) => b.score - a.score)
        .map(({ item }) => {
          const round = order.get(item.source) ?? 0
          order.set(item.source, round + 1)
          return { item, round }
        })
        .sort((a, b) => a.round - b.round)
        .slice(0, 10)
      if (!rows.length) throw error
      return rows.map((r) => r.item)
    }
  }
  return { product, find }
}
