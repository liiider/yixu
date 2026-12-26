import type { Data, Item } from './schema'
import { itemSchema } from './schema'
import { isSample } from './defaults'

export function saveItem(data: Data, entry: Item) {
  const { source } = entry
  const confirmed =
    source.kind === '官网' && source.modelUrl && source.modelColor === undefined && source.verified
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
  return data.items.filter(
    (old) =>
      old.id !== item.id &&
      old.category === item.category &&
      ((old.color.trim() === item.color.trim() && old.name.trim() === item.name.trim()) ||
        (item.source.sku &&
          old.source.sku === item.source.sku &&
          old.source.provider === item.source.provider)),
  )
}
export function mergeItems(data: Data, entry: Item, old: Item) {
  const merged: Item = {
    ...old,
    ...entry,
    id: old.id,
    brand: entry.brand || old.brand,
    size: entry.size || old.size,
    care: entry.care || old.care,
    price: entry.price ?? old.price,
    material: entry.material || old.material,
    photo: entry.photo ?? old.photo,
    source: entry.source.kind === '手动' ? old.source : entry.source,
    fit: entry.fit.method === '未知' ? old.fit : entry.fit,
    reference: entry.reference || old.reference,
    scenes: [...new Set([...entry.scenes, ...old.scenes])],
  }
  return saveItem(removeItem(data, entry.id, old.id), merged)
}
