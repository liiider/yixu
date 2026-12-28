import type { Data, Item } from './schema'
import { itemSchema } from './schema'
import { isSample } from './defaults'
import { brandKey, colorKey, different, nameKey, normalized, variantConflict } from './identity'

export function saveItem(data: Data, entry: Item) {
  const source =
    entry.source.imported && !entry.source.productCategory
      ? { ...entry.source, productCategory: entry.category }
      : entry.source
  const confirmed =
    source.kind === '官网' &&
    source.modelUrl &&
    source.modelColor === undefined &&
    source.verified &&
    !variantConflict(entry)
      ? { ...source, modelColor: entry.color, modelCategory: entry.category, modelSku: source.sku }
      : source
  const item = itemSchema.parse({ ...entry, source: confirmed })
  if (isSample(item)) throw new Error('请先确认单品')
  const items = data.items
    .filter((p) => p.id !== item.id)
    .map((p) => (item.reference && p.category === item.category ? { ...p, reference: false } : p))
  return { ...data, items: [item, ...items] }
}
export function removeItem(data: Data, id: string, mergedId?: string): Data {
  const relink = (ids: string[]) => [
    ...new Set(ids.flatMap((i) => (i === id ? (mergedId ? [mergedId] : []) : [i]))),
  ]
  return {
    ...data,
    items: data.items.filter((i) => i.id !== id),
    trip: data.trip
      ? { ...data.trip, packed: relink(data.trip.packed), omitted: relink(data.trip.omitted) }
      : undefined,
  }
}
export function duplicates(data: Data, item: Item) {
  return data.items.filter((old) => {
    if (
      old.id === item.id ||
      old.category !== item.category ||
      different(old.brand, item.brand, brandKey) ||
      different(old.size, item.size) ||
      different(old.source.sku, item.source.sku) ||
      different(old.color, item.color, colorKey)
    )
      return false
    const sameSku = !!(
      item.source.sku &&
      old.source.sku &&
      normalized(item.source.sku) === normalized(old.source.sku)
    )
    const sameBrand =
      !!(old.brand && item.brand) ||
      !!(item.source.provider && old.source.provider === item.source.provider)
    if (sameSku && sameBrand && !variantConflict(item) && !variantConflict(old)) return true
    if (old.name === old.category || item.name === item.category) return false
    return (
      !!colorKey(item.color) &&
      colorKey(old.color) === colorKey(item.color) &&
      nameKey(item.name, item.color) === nameKey(old.name, old.color)
    )
  })
}
export function mergeItems(data: Data, entry: Item, old: Item) {
  const preferNewSource =
    !old.source.imported &&
    old.source.kind !== '品牌图册' &&
    (entry.source.imported ||
      entry.source.kind === '品牌图册' ||
      (!old.source.url && !!entry.source.url) ||
      old.source.kind === '手动')
  const primary = preferNewSource ? entry.source : old.source
  const secondary = preferNewSource ? old.source : entry.source
  const proofs = [
    ...new Set([...(primary.proofs ?? []), ...(secondary.proofs ?? []), secondary.kind]),
  ].filter((kind) => kind !== primary.kind && kind !== '手动')
  const hasMeasures = (p: Item) =>
    Object.keys(p.fit).some((key) => !['method', 'shoulderType'].includes(key))
  const measurements =
    hasMeasures(entry) &&
    (!hasMeasures(old) || (entry.evidence === '本人实测' && old.evidence !== '本人实测'))
      ? entry
      : old
  const photo = old.photo ? old : entry
  const merged: Item = {
    ...old,
    color: colorKey(old.color) ? old.color : entry.color,
    brand: old.brand || entry.brand,
    size: old.size || entry.size,
    care: old.care || entry.care,
    price: old.price ?? entry.price,
    material: old.material || entry.material,
    cut: old.cut === '未指定' ? entry.cut : old.cut,
    photo: photo.photo,
    source: {
      ...primary,
      verified: true,
      sku: primary.sku ?? secondary.sku,
      proofs: proofs.length ? proofs : undefined,
      sharedUrl:
        primary.sharedUrl ??
        (secondary.url !== primary.url && !secondary.imported ? secondary.url : undefined),
      photoKind: photo.source.photoKind,
      photoAt: photo.source.photoAt,
      fitQuote: measurements.source.fitQuote,
      fitAt: measurements.source.fitAt,
      fitKind: measurements.source.fitKind,
    },
    fit: measurements.fit,
    evidence:
      measurements.evidence === '未填写' && !hasMeasures(measurements)
        ? entry.evidence
        : measurements.evidence,
    reference: old.status !== '已退货' && (entry.reference || old.reference),
    scenes: [...new Set([...entry.scenes, ...old.scenes])],
  }
  return saveItem(removeItem(data, entry.id, old.id), merged)
}
