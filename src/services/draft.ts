import { z } from 'zod'
import { localDate, isSample } from '../domain/defaults'
import { itemSchema, type Item } from '../domain/schema'

export const draftKey = 'yixu:entry-v1'
const envelope = z.object({ date: z.iso.date(), item: itemSchema })
function textOnly(item: Item): Item {
  const { kind, at, sku, fitKind, fitAt } = item.source
  const {
    id,
    name,
    category,
    color,
    brand,
    size,
    material,
    care,
    price,
    walk,
    rain,
    scenes,
    cut,
    warmth,
    fit,
    evidence,
  } = item
  return {
    id,
    name,
    category,
    color: color.trim() || '颜色待确认',
    brand,
    size,
    material,
    care,
    price,
    walk,
    rain,
    scenes,
    cut,
    warmth,
    fit,
    evidence,
    status: '可穿',
    reference: false,
    source: { kind, at, sku, fitKind, fitAt },
  }
}
export function clearDraft() {
  try {
    sessionStorage.removeItem(draftKey)
    return true
  } catch {
    return false
  }
}
export function readDraft(today = localDate()): Item | undefined {
  try {
    const raw = sessionStorage.getItem(draftKey)
    if (!raw) return
    const parsed = raw.length < 16000 ? envelope.safeParse(JSON.parse(raw)) : undefined
    if (parsed?.success && parsed.data.date === today && !isSample(parsed.data.item))
      return textOnly(parsed.data.item)
    clearDraft()
  } catch {
    clearDraft()
  }
  return undefined
}
export function startDraft(item: Item): Item | undefined {
  if (isSample(item)) return
  const parsed = itemSchema.safeParse(textOnly(item))
  if (!parsed.success) return
  try {
    sessionStorage.setItem(draftKey, JSON.stringify({ date: localDate(), item: parsed.data }))
    return parsed.data
  } catch {
    return undefined
  }
}
