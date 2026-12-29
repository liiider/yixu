import { addDays, preferences } from './defaults'
import { available, checkLook, choose, inScene, rank } from './outfit'
import type { Context, Data, Item, Look, Trip } from './schema'

export function onTrip(trip: Trip | undefined, date: string): trip is Trip {
  return Boolean(trip?.departed && date >= trip.start && date < addDays(trip.start, trip.days.length))
}
export function tripContext(trip: Trip, index: number): Context {
  const day = trip.days[index]
  return {
    city: trip.city || '目的地',
    date: addDays(trip.start, index),
    rain: day.rain,
    scene: day.scene,
    walk: day.walk || day.scene === '步行',
    temp: day.temp ?? 18,
    source: day.source === '待确认' || day.temp === undefined ? '示例' : day.source,
    updated: day.updated,
    cold: false,
    travel: true,
    restricted: trip.departed,
  }
}
interface PlannedDay {
  ctx: Context
  look: Look
  issues: string[]
}
export interface Plan {
  days: PlannedDay[]
  list: Item[]
  worn: Item[]
  luggage: Item[]
}

export function plan(data: Data, trip: Trip): Plan {
  const wardrobe = { ...data, trip, items: data.items.filter((i) => !trip.omitted.includes(i.id)) }
  const contexts = trip.days.map((_, i) => tripContext(trip, i))
  const order = contexts
    .map((ctx, i) => ({
      i,
      weight: (ctx.scene === '见客' ? 8 : 0) + (ctx.rain ? 4 : 0) + (ctx.walk ? 2 : 0),
    }))
    .sort((a, b) => b.weight - a.weight)
  const days: PlannedDay[] = []
  const reused = new Map<Item['category'], Item>()
  const tops: string[] = []
  const walk = contexts.some((day) => day.walk) || preferences(data, '旅行').walk
  const formal = contexts.some((day) => day.scene === '见客')
  const score = (shoe: Item) =>
    contexts.reduce((sum, c) => sum + rank(shoe, wardrobe, c), 0) +
    (walk && shoe.walk ? 90 : 0) +
    (formal && shoe.scenes.includes('见客') ? 100 : 0)
  const shoes = trip.oneShoe ? available(wardrobe, contexts[0]).filter((i) => i.category === '鞋履') : []
  const covers = (shoe: Item, c: Context) =>
    inScene(shoe, c.scene) && (!c.walk || shoe.walk) && (c.scene !== '见客' || shoe.scenes.includes('见客'))
  const pair = shoes
    .map((item) => ({ item, days: contexts.filter((c) => covers(item, c)).length, value: score(item) }))
    .sort((a, b) => b.days - a.days || b.value - a.value)[0]?.item
  for (const { i } of order) {
    const ctx = contexts[i]
    const prefer = [...reused.values()].filter(
      (item) =>
        inScene(item, ctx.scene) &&
        !(ctx.rain && item.category === '外套' && !item.rain) &&
        !(ctx.walk && item.category === '鞋履' && !item.walk),
    )
    const look = choose(wardrobe, ctx, {
      keep: pair ? [pair] : [],
      prefer: prefer.map((p) => p.id),
      avoid: tops,
      realOnly: true,
    })
    for (const piece of look.pieces) {
      if (piece.category === '上装' || piece.category === '连体装') tops.push(piece.id)
      else reused.set(piece.category, piece)
    }
    const checks = checkLook(wardrobe, ctx, look)
    const issues = [...checks.issues]
    if (checks.missing.length) issues.push(`缺少${checks.missing.join('、')}`)
    if (trip.days[i].source === '待确认' || trip.days[i].temp === undefined) issues.push('天气待临近确认')
    if (pair && !covers(pair, ctx)) {
      issues.push('一双鞋无法兼顾着装和步行，可放宽限制')
    }
    days[i] = { ctx, look, issues }
  }
  const used = new Set<string>()
  for (const day of days) {
    for (const piece of day.look.pieces) {
      if (piece.category !== '上装' && piece.category !== '连体装') continue
      if (used.has(piece.id)) day.issues.push(`「${piece.name}」要再穿一天，记得留出换洗时间`)
      used.add(piece.id)
    }
  }
  const list = [...new Map(days.flatMap((day) => day.look.pieces).map((i) => [i.id, i])).values()]
  const worn = days[0].look.pieces
  return { days, list, worn, luggage: list.filter((p) => !worn.some((w) => w.id === p.id)) }
}
export function removeFromPacking(trip: Trip, result: Plan, id: string) {
  const affected = result.days
    .filter((day) => day.look.pieces.some((i) => i.id === id))
    .map((day) => day.ctx.date)
  const next = {
    ...trip,
    packed: trip.packed.filter((x) => x !== id),
    omitted: [...new Set([...trip.omitted, id])],
  }
  return { next, affected }
}
