import { catalog, isSample, preferences } from './defaults'
import { type Category, type Context, type Data, type Item, type Look, styles } from './schema'

export function available(data: Data, ctx: Context) {
  return data.items.filter(
    (item) =>
      item.status === '可穿' &&
      !data.profile.excluded.includes(item.category) &&
      (!ctx.restricted || data.trip?.packed.includes(item.id)),
  )
}
export function apparent(data: Data, ctx: Context) {
  const feel = data.profile.personalized ? data.profile.thermal : '正常'
  return ctx.temp - (ctx.cold ? 5 : 0) - (feel === '怕冷' ? 3 : feel === '怕热' ? -3 : 0)
}
function slots(data: Data, ctx: Context, keep: Item[]): Category[] {
  const clothes = available(data, ctx)
  const has = (kind: Category) => clothes.some((i) => i.category === kind)
  const held = (kind: Category) => keep.some((i) => i.category === kind)
  const dress =
    held('连体装') || (!held('上装') && !held('下装') && has('连体装') && (!has('上装') || !has('下装')))
  const result: Category[] = dress ? ['连体装', '鞋履'] : ['上装', '下装', '鞋履']
  if (
    apparent(data, ctx) < 19 ||
    ctx.rain ||
    held('外套') ||
    (preferences(data, ctx.scene).layering && ctx.temp < 24)
  )
    result.unshift('外套')
  return result.filter((kind) => !data.profile.excluded.includes(kind))
}

export const inScene = (item: Item, scene: Context['scene']) =>
  !item.scenes.length || item.scenes.includes(scene)
const sets = { 通勤: 0, 约会: 1, 休闲: 2, 见客: 1, 步行: 2, 聚餐: 1 }
export function rank(item: Item, data: Data, ctx: Context) {
  const pref = preferences(data, ctx.travel ? '旅行' : ctx.scene)
  const temp = apparent(data, ctx)
  const set = item.art === undefined ? -1 : Math.floor(item.art / 4)
  let score = item.scenes.includes(ctx.scene) ? 20 : !item.scenes.length ? 10 : 0
  if (set === sets[ctx.scene]) score += 6
  if (item.category === '外套' || item.category === '上装') {
    if (temp < 6) score += item.warmth === '很厚' ? 40 : item.warmth === '保暖' ? 16 : 0
    if (temp >= 6 && temp < 16 && item.warmth === '保暖') score += 4
    if (temp > 23) score += item.warmth === '轻薄' ? 32 : item.warmth === '适中' ? 6 : -12
    if (temp > 9 && item.warmth === '很厚') score -= 24
  }
  if (ctx.rain && item.category === '外套' && item.rain) score += 90
  if ((ctx.walk || ctx.scene === '步行' || pref.walk) && item.category === '鞋履' && item.walk) score += 60
  if (pref.styles.some((style) => styles.indexOf(style) === set)) score += 25
  if (pref.colors.split(/[、,，\s]+/).some((c) => c && item.color.includes(c))) score += 14
  if (pref.cut !== '未指定' && item.cut === pref.cut) score += 10
  if (pref.easyCare && /干洗|手洗/.test(item.care)) score -= 12
  return score
}
export function alternatives(data: Data, ctx: Context, category: Category) {
  const owned = available(data, ctx).filter((i) => i.category === category)
  const pool =
    owned.length || ctx.restricted
      ? owned
      : catalog.filter((i) => i.category === category && !data.items.some((p) => p.art === i.art))
  return pool.sort((a, b) => rank(b, data, ctx) - rank(a, data, ctx))
}
interface Options {
  keep?: Item[]
  locks?: string[]
  avoid?: string[]
  realOnly?: boolean
  prefer?: string[]
}
function prioritize(matches: Item[], data: Data, ctx: Context, category: Category, options: Options) {
  let usable = matches
  function prefer(predicate: (item: Item) => boolean) {
    const eligible = usable.filter(predicate)
    if (eligible.length) usable = eligible
  }
  if (ctx.rain && category === '外套') prefer((i) => i.rain)
  if (category === '外套' && apparent(data, ctx) < 6)
    prefer((i) => i.warmth === '保暖' || i.warmth === '很厚')
  if (category === '鞋履' && (ctx.walk || ctx.scene === '步行')) prefer((i) => i.walk)
  const strictScene = ctx.scene === '见客' || options.realOnly || options.avoid?.length
  if (strictScene && !matches.every(isSample)) prefer((i) => inScene(i, ctx.scene))
  return usable
}
export function choose(data: Data, ctx: Context, options: Options = {}): Look {
  const pool = available(data, ctx)
  const keep = (options.keep ?? []).filter(
    (i) =>
      pool.some((p) => p.id === i.id) ||
      (isSample(i) &&
        !ctx.restricted &&
        !data.items.some((p) => p.category === i.category && p.status === '可穿')),
  )
  const pieces: Item[] = []
  for (const category of slots(data, ctx, keep)) {
    const fixed = keep.find((i) => i.category === category)
    if (fixed) {
      pieces.push(fixed)
      continue
    }
    const matches = prioritize(
      alternatives(data, ctx, category).filter((i) => !options.realOnly || !isSample(i)),
      data,
      ctx,
      category,
      options,
    )
    const fresh = matches.filter((i) => !options.avoid?.includes(i.id))
    const candidates = fresh.length ? fresh : matches
    const pick = candidates.find((i) => options.prefer?.includes(i.id)) ?? candidates[0]
    if (pick) pieces.push(pick)
  }
  return { pieces, locks: (options.locks ?? []).filter((id) => pieces.some((i) => i.id === id)) }
}
export function checkLook(data: Data, ctx: Context, look: Look) {
  const owned = look.pieces.filter((i) => !isSample(i) && available(data, ctx).some((p) => p.id === i.id))
  const missing = slots(data, ctx, look.pieces).filter((c) => !owned.some((i) => i.category === c))
  const issues: string[] = []
  for (const item of owned) {
    if (ctx.rain && item.category === '外套' && !item.rain) issues.push('外套防雨性待确认')
    if ((ctx.walk || ctx.scene === '步行') && item.category === '鞋履' && !item.walk)
      issues.push('鞋履是否适合久走待确认')
    if (apparent(data, ctx) < 6 && item.category === '外套' && !['很厚', '保暖'].includes(item.warmth))
      issues.push('外套保暖性待确认')
    if (!inScene(item, ctx.scene)) issues.push(`${item.name}是否适合${ctx.scene}待确认`)
  }
  return { missing, issues, ready: missing.length === 0 && issues.length === 0 && owned.length > 0 }
}
export function change(
  data: Data,
  ctx: Context,
  look: Look,
  target?: Category,
  explicitScene = false,
): Look {
  if (target) {
    const current = look.pieces.find((p) => p.category === target)
    if (!current || look.locks.includes(current.id)) return look
    const pool = alternatives(data, ctx, target).filter((item) => {
      if (explicitScene && !item.scenes.includes(ctx.scene)) return false
      if (target === '鞋履' && (ctx.walk || ctx.scene === '步行') && !item.walk) return false
      if (target === '外套' && ctx.rain && !item.rain) return false
      return true
    })
    if (!pool.length) return look
    const i = pool.findIndex((p) => p.id === current.id)
    const next = explicitScene ? pool.find((p) => p.id !== current.id) : pool[(i + 1) % pool.length]
    if (!next) return look
    return { ...look, pieces: look.pieces.map((p) => (p === current ? next : p)) }
  }
  const keep = look.pieces.filter((i) => look.locks.includes(i.id))
  const result = choose(data, ctx, { keep, locks: look.locks, avoid: look.pieces.map((i) => i.id) })
  if (result.pieces.length && result.pieces.every(isSample)) {
    const art = look.pieces.find((i) => i.category === '上装')?.art
    if (art !== undefined && art < 12 && !ctx.rain && !ctx.walk && ctx.temp >= 6 && ctx.temp < 19) {
      const set = (Math.floor(art / 4) + 1) % 3
      return choose(data, ctx, {
        keep,
        locks: look.locks,
        prefer: catalog.slice(set * 4, set * 4 + 4).map((i) => i.id),
      })
    }
  }
  return result
}
export function toggleLock(look: Look, id: string): Look {
  if (!look.pieces.some((i) => i.id === id)) return look
  return {
    ...look,
    locks: look.locks.includes(id) ? look.locks.filter((x) => x !== id) : [...look.locks, id],
  }
}
export function reconcile(data: Data, ctx: Context, look: Look): Look {
  const keep = look.pieces.flatMap((i) => {
    const latest = data.items.find((p) => p.id === i.id && p.category === i.category && p.status === '可穿')
    if (latest) return [latest]
    return isSample(i) && !data.items.some((p) => p.art === i.art) ? [i] : []
  })
  return choose(data, ctx, { keep, locks: look.locks })
}
export function signature(look: Look) {
  return JSON.stringify(
    look.pieces.map((i) => [
      i.id,
      i.category,
      i.name,
      i.color,
      i.art,
      i.source.at,
      i.source.sku,
      i.cut,
      i.material,
      i.size,
      i.source.imageUrl,
      i.source.modelUrl,
      i.source.photoAt,
    ]),
  )
}
export function modelIndex(look: Look) {
  if (look.pieces.length !== 4) return -1
  return [0, 1, 2].findIndex((index) =>
    look.pieces.every(
      (i, k) =>
        i.art === index * 4 + k &&
        !i.photo &&
        i.color === catalog[i.art].color &&
        i.category === catalog[i.art].category &&
        i.name === catalog[i.art].name,
    ),
  )
}
