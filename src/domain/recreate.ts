import { isSample } from './defaults'
import { validOutfit } from './lookbook'
import { available, apparent, inScene } from './outfit'
import { tooHeavy } from './styling'
import { categoryFor, pieceLabel, type Features, type LookPhoto, type Kind } from './looks'
import { describeItem, sameColor, colorFamily } from './garment-features'
import type { Data, Context, Item } from './schema'

export { describeItem }
export type Anchor = { item: Item; features: Features; owned: boolean }
export type Selections = Record<number, string>
export type Position = {
  target: Features
  item?: Item
  locked: boolean
  match: '直接' | '替代' | '缺件'
  note: string
  rollHem?: boolean
  checkFit?: boolean
}

export function corresponds(target: Features, anchor: Features) {
  if (target.kind !== anchor.kind || !sameColor(target.color, anchor.color)) return false
  if (anchor.length && target.length !== anchor.length) return false
  if (anchor.shape && target.shape !== anchor.shape) {
    if (
      !target.shape ||
      anchor.shape === '修身' ||
      target.shape === '修身' ||
      anchor.shape === '喇叭' ||
      target.shape === '喇叭'
    )
      return false
    if (categoryFor[target.kind] === '下装') return false
  }
  return true
}

export function usefulPhoto(photo: LookPhoto, anchor: Features) {
  return (
    photo.frame === '全身' &&
    photo.quality !== '不清楚' &&
    photo.pieces.some((p) => corresponds(p, anchor)) &&
    validOutfit(photo)
  )
}
function fitForToday(item: Item, data: Data, ctx: Context) {
  if (isSample(item) || !inScene(item, ctx.scene)) return false
  if (item.category === '鞋履' && (ctx.walk || ctx.scene === '步行') && !item.walk) return false
  if (ctx.source !== '手动' && ctx.source !== '预报') return true
  const temp = apparent(data, ctx)
  if (tooHeavy(item, temp)) return false
  if (item.category !== '外套') return true
  if (ctx.rain && !item.rain) return false
  return temp >= 6 || item.warmth === '保暖' || item.warmth === '很厚'
}
const comparableKinds: Kind[][] = [
  ['德训鞋', '帆布鞋', '运动鞋'],
  ['乐福鞋', '皮鞋', '平底鞋'],
  ['西裤', '牛仔裤', '长裤'],
  ['T恤', '针织衫', '上衣'],
  ['高领衫', '针织衫'],
]
function valueBand(color: Features['color']) {
  if (['黑', '深灰', '深咖', '深蓝'].includes(color)) return '深'
  if (['米', '白', '米白', '浅灰', '银'].includes(color)) return '浅'
  return ''
}
function unconfirmedFit(target: Features, p: Features) {
  return (
    target.kind === 'T恤' &&
    p.kind === target.kind &&
    target.shape === '常规' &&
    !p.shape &&
    p.length === target.length &&
    sameColor(target.color, p.color)
  )
}
function similarity(target: Features, p: Features) {
  if (!target.color || !p.color) return
  const sameKind = target.kind === p.kind
  if (!sameKind && !comparableKinds.some((group) => group.includes(target.kind) && group.includes(p.kind)))
    return
  const color = sameColor(target.color, p.color)
  if (!color && (!valueBand(p.color) || valueBand(p.color) !== valueBand(target.color))) return
  const shoe = categoryFor[target.kind] === '鞋履'
  if (target.kind === '靴子' && target.length && target.length !== p.length) return
  if (!shoe) {
    const roll =
      target.length === '九分' && p.length === '长' && target.shape === '直筒' && p.shape === '直筒'
    if (target.length && target.length !== p.length && !roll) return
    if (target.shape && p.shape !== target.shape && !unconfirmedFit(target, p)) {
      if (!p.shape || [target.shape, p.shape].some((s) => s === '修身' || s === '喇叭')) return
      if ([target.shape, p.shape].includes('宽松') && categoryFor[target.kind] === '下装') return
    }
  }
  return (
    (sameKind ? 8 : 0) +
    (color ? 4 : 0) +
    (target.shape === p.shape && (shoe || target.shape) ? 2 : 0) +
    (target.length === p.length && (shoe || target.length) ? 1 : 0)
  )
}

function options(target: Features, pool: Item[], used: Set<string>) {
  return pool
    .flatMap((item) => {
      if (used.has(item.id) || categoryFor[target.kind] !== item.category) return []
      const features = describeItem(item)
      const value = similarity(target, features)
      if (value === undefined) return []
      const exact = value === 15
      const checkFit = unconfirmedFit(target, features)
      const roll = target.length === '九分' && features.length === '长'
      const slot: Position = {
        target,
        item,
        locked: false,
        match: exact ? '直接' : '替代',
        rollHem: roll,
        checkFit,
        note: exact
          ? ''
          : checkFit
            ? '版型待核对，图中为常规版'
            : `用${item.name}替代${pieceLabel(target)}${roll ? '，卷起裤脚露出脚踝。' : '。'}`,
      }
      return [{ slot, value }]
    })
    .sort((a, b) => b.value - a.value)
    .map((row) => row.slot)
}
function closet(data: Data, ctx: Context) {
  return available(data, ctx).filter((item) => fitForToday(item, data, ctx))
}
export function wearableChoices(photo: LookPhoto, index: number, anchor: Anchor, data: Data, ctx: Context) {
  const target = photo.pieces[index]
  if (!target || corresponds(target, anchor.features)) return []
  return options(target, closet(data, ctx), new Set([anchor.item.id]))
}

export function matchPhoto(
  photo: LookPhoto,
  anchor: Anchor,
  data: Data,
  ctx: Context,
  selected: Selections = {},
) {
  const pool = closet(data, ctx)
  const used = new Set([anchor.item.id])
  const slots = photo.pieces.map((target, index): Position => {
    if (corresponds(target, anchor.features)) {
      const live = data.items.find((i) => i.id === anchor.item.id)
      const usable = anchor.owned && !!live && pool.includes(live)
      const checkFit = unconfirmedFit(target, anchor.features)
      const changed = anchor.features.shape && target.shape && target.shape !== anchor.features.shape
      if (usable && (changed || checkFit))
        return {
          target,
          locked: true,
          item: live,
          match: '替代',
          checkFit,
          note: checkFit ? '版型待核对，图中为常规版' : `${anchor.features.shape}版，图中为${target.shape}版`,
        }
      return {
        target,
        locked: true,
        item: live ?? anchor.item,
        match: usable ? '直接' : '缺件',
        note: usable
          ? ''
          : !anchor.owned
            ? '如果有这件'
            : live?.status !== '可穿'
              ? '暂不可穿'
              : '不适合今天',
      }
    }
    const choices = options(target, pool, used)
    const pick = choices.find((x) => x.item?.id === selected[index]) ?? choices[0]
    if (!pick?.item) return { target, locked: false, match: '缺件', note: `还差${pieceLabel(target)}` }
    used.add(pick.item.id)
    return pick
  })
  const missing = slots.filter((slot) => slot.match === '缺件').length
  const swaps = slots.filter((slot) => slot.match === '替代').length
  const status = photo.local?.scope === '外层' ? '仅作外层参考' : missing ? '缺件' : swaps ? '替代复现' : '直接复现'
  return { slots, status, missing, swaps }
}

function combination(photo: LookPhoto) {
  const parts = photo.pieces.map((p) => {
    const category = categoryFor[p.kind]
    const style =
      category === '鞋履'
        ? (comparableKinds.find((group) => group.includes(p.kind))?.[0] ?? p.kind)
        : p.kind
    return [category, style, colorFamily(p.color), p.shape, p.length].join('/')
  })
  return [photo.wear, ...parts.sort()].join('|')
}
function sameLook(a: LookPhoto, b: LookPhoto) {
  return a.image === b.image || combination(a) === combination(b)
}

// While later photos are being checked, keep the visible one and any edits in place.
export function mergePhotos(previous: LookPhoto[], ranked: LookPhoto[], held: ReadonlySet<string>) {
  if (!held.size) return ranked
  const reserved = previous.filter((p) => held.has(p.image))
  const available = ranked.filter((p) => !reserved.some((row) => sameLook(row, p)))
  const ordered = previous.map((p) => (held.has(p.image) ? p : available.shift()))
  return [...ordered, ...available].filter((p): p is LookPhoto => !!p).slice(0, 3)
}

export function selectPhotos(photos: LookPhoto[], anchor: Anchor, data: Data, ctx: Context) {
  const ranked = photos
    .filter((p) => usefulPhoto(p, anchor.features))
    .map((photo) => {
      const { missing, swaps } = matchPhoto(photo, anchor, data, ctx)
      const main = photo.pieces.find((p) => corresponds(p, anchor.features))
      const resemblance =
        Number(main?.shape === anchor.features.shape) * 12 +
        Number(main?.color === anchor.features.color) * 6
      return {
        photo,
        score:
          (photo.local?.scope === '外层' ? -100 : missing ? 0 : 100) +
          (photo.local?.scenes.includes(ctx.scene) ? 6 : 0) -
          missing * 9 -
          swaps * 3 +
          (photo.quality === '出色' ? 5 : 0) +
          (photo.official ? 35 : 0) +
          resemblance,
      }
    })
    .sort((a, b) => b.score - a.score)
  const result: LookPhoto[] = []
  for (const { photo } of ranked) {
    if (result.some((p) => sameLook(p, photo))) continue
    result.push(photo)
    if (result.length === 3) break
  }
  return result
}
