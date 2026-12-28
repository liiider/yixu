import { isSample, preferences } from './defaults'
import { colorKey } from './identity'
import { colorWord } from './intake'
import {
  styles,
  type Category,
  type Context,
  type Data,
  type Item,
  type Preferences,
  type Profile,
  type Scene,
} from './schema'

type Scope = Scene | '旅行'
export const lastingRequest = (text: string) =>
  /以后|长期|今后|每次|记住|(?:忘记|取消|重置|清空).*偏好/.test(text.replace(/\s/g, ''))
const noChange = /不要记|不用记|别记|不想|不喜欢|不爱|不穿|不再|不考虑|不要|不需要|讨厌|只限|别再|这次就/
const places: [Scope, RegExp][] = [
  ['旅行', /旅行|出差|出游/],
  ['通勤', /上班|通勤/],
  ['休闲', /休闲|周末/],
  ['约会', /约会/],
  ['见客', /见客|开会|客户/],
  ['聚餐', /聚餐|晚宴/],
  ['步行', /徒步|步行场景|步行的?偏好/],
]
export function preferenceFields(text: string) {
  const patch: Partial<Preferences> = {}
  const colors = [...new Set([...text.matchAll(new RegExp(colorWord, 'g'))].map((m) => m[0]))]
  if (colors.length && colors.join('、').length <= 100) patch.colors = colors.join('、')
  const cut = text.match(/宽松|合体|修身/)?.[0] as Preferences['cut'] | undefined
  if (cut) patch.cut = cut
  if (/叠穿|多一层/.test(text)) patch.layering = true
  if (/机洗|好打理/.test(text)) patch.easyCare = true
  const picked = styles.filter((style) => text.includes(style))
  if (picked.length) patch.styles = picked
  return patch
}
export function temporaryWish(text: string, category?: Category): Context['wish'] {
  if (
    noChange.test(text) ||
    lastingRequest(text) ||
    !/今天|这次|这一套|本次|想穿|换成|想要|来件|偏好|换件|换双/.test(text)
  )
    return
  const fields = preferenceFields(text)
  return Object.keys(fields).length ? { ...fields, category } : undefined
}
export function resetScene(profile: Profile, key: Scope) {
  const saved = { ...profile.preferences }
  const signals = { ...profile.colorHints }
  delete saved[key]
  delete signals[key]
  return { ...profile, preferences: saved, colorHints: Object.keys(signals).length ? signals : undefined }
}

export function revisePreferences(text: string, data: Data, ctx: Context, walk: boolean) {
  const mentioned = places.filter(([, pattern]) => pattern.test(text))
  if (mentioned.length > 1) return { message: '先改哪个场合的偏好？其他场合我会保留。' }
  const key = mentioned[0]?.[0] ?? (ctx.travel ? '旅行' : ctx.scene)
  if (noChange.test(text))
    return { message: '我先不改长期偏好。想撤掉原来的选择，可以在「我的」里点掉它。' }
  if (
    /^(?:忘记|取消|重置|清空)(?:通勤|上班|休闲|周末|约会|聚餐|旅行|出差|见客|步行)?的?(?:长期)?偏好$/.test(
      text,
    )
  ) {
    return {
      message: `已重置「${key}」的长期偏好，其他场合不变。`,
      data: { ...data, profile: resetScene(data.profile, key) },
    }
  }
  if (/取消|忘记|清空|重置|仅今天|只在今天|不|别|[?？]|吗$|能否/.test(text))
    return { message: '先保留原来的偏好，你可以在「我的」里单独调整。' }
  const patch = preferenceFields(text)
  if (walk) patch.walk = true
  if (!Object.keys(patch).length) return { message: '以后更想穿什么颜色或版型？先说你最在意的一点就好。' }
  const next = { ...preferences(data, key, true), ...patch }
  const profile = { ...data.profile, preferences: { ...data.profile.preferences, [key]: next } }
  return {
    message: `已更新「${key}」的长期偏好。${profile.personalized ? '可在「我的」中修改。' : '个性化目前关闭，开启后再用。'}`,
    data: { ...data, profile },
  }
}

// A capped color count is the only signal. No item identifiers, times, outfits or negatives.
export function noteSelection(data: Data, ctx: Context, item: Item): Data {
  const { profile } = data
  if (
    !profile.personalized ||
    !profile.learnColors ||
    isSample(item) ||
    item.status !== '可穿' ||
    !data.items.some((p) => p.id === item.id && p.status === '可穿')
  )
    return data
  const tone = colorKey(item.color)
  if (!tone || tone.length > 16 || !new RegExp(`^(?:${colorWord.source}|燕麦|米)$`).test(tone)) return data
  const scope = ctx.travel ? '旅行' : ctx.scene
  const saved = profile.colorHints?.[scope] ?? []
  const count = saved.find((v) => v.tone === tone)?.count ?? 0
  if (count === 3) return data
  const next = [{ tone, count: count + 1 }, ...saved.filter((v) => v.tone !== tone)].slice(0, 8)
  return { ...data, profile: { ...profile, colorHints: { ...profile.colorHints, [scope]: next } } }
}

export function suggestedColor(item: Item, data: Data, ctx: Context) {
  const { profile } = data
  if (!profile.personalized || !profile.learnColors || ctx.wish?.colors || isSample(item)) return false
  const scope = ctx.travel ? '旅行' : ctx.scene
  return !!profile.colorHints?.[scope]?.some(
    (entry) => entry.count >= 2 && entry.tone === colorKey(item.color),
  )
}
