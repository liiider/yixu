import { available, change, choose, rank, reconcile, signature, toggleLock } from './outfit'
import { lastingRequest, revisePreferences, temporaryWish } from './personalization'
import { colorMatch } from './styling'
import { analyze, gap } from './shopping'
import { shoppingConditions } from './purchase-intent'
import { plan } from './travel'
import type { Category, Context, Data, Look, Page, Purchase, Scene, Trip } from './schema'

export function intentCategory(text: string): Category | undefined {
  if (/连衣|连体/.test(text)) return '连体装'
  if (/裤|半裙|下装/.test(text)) return '下装'
  if (/外套|大衣|风衣|夹克|西装外|羽绒/.test(text)) return '外套'
  if (/鞋|靴/.test(text)) return '鞋履'
  if (/上衣|上装|针织|毛衣|衬衫|衬衣|T恤|卫衣/i.test(text)) return '上装'
}
function sceneFor(text: string): Scene | undefined {
  if (/客户|见客|开会|正式|商务/.test(text)) return '见客'
  if (/约会/.test(text)) return '约会'
  if (/休闲|轻松|松弛|随意|日常/.test(text)) return '休闲'
  if (/上班|通勤/.test(text)) return '通勤'
  if (/聚餐|晚宴/.test(text)) return '聚餐'
  if (/徒步|步行/.test(text)) return '步行'
}
export const blocked = (text: string) =>
  /收藏|打卡|存起来|存为|保存这|穿衣记录|穿过几次|待考虑|月报|就穿这套|穿后反馈/.test(text)
export const fitQuestion = (text: string) =>
  /合身|试穿|松紧|紧不紧|会不会紧|会勒|会不会勒|袖口|偏大|偏小|尺码|合适吗|穿上/.test(text)
export interface AssistantContext {
  data: Data
  ctx: Context
  look: Look
  page?: Page
  purchase?: Purchase
  trip?: Trip
}
export interface ChangeSet {
  message: string
  data?: Data
  ctx?: Context
  look?: Look
  purchase?: Purchase
  trip?: Trip
  undo?: boolean
}
export function command(input: string, state: AssistantContext): ChangeSet {
  const { data, ctx, look, page, purchase, trip } = state
  const text = input.replace(/\s/g, '')
  if (blocked(text)) return { message: '我可以帮你调整这一次的搭配、判断商品或安排行李。' }
  if (/撤销|撤回|上一步/.test(text)) return { message: '撤销上一步', undo: true }
  const scene = sceneFor(text)
  const walk = /走路|步行|耐走|久走|走一|舒服的鞋/.test(text)
  const rain = /下雨|雨天|防雨|有雨/.test(text)
  const kind = intentCategory(text)
  if (lastingRequest(text)) return revisePreferences(text, data, ctx, walk)
  if (page === '旅行' && trip) {
    if (/一双鞋|两双鞋|多带|放宽/.test(text)) {
      const next = { ...trip, oneShoe: !/两双|多带|放宽/.test(text) }
      const issues = plan(data, next).days.filter((d) => d.issues.some((s) => s.includes('一双鞋')))
      return {
        trip: next,
        message: issues.length
          ? `${issues.map((d) => d.ctx.date).join('、')} 的鞋履要求有冲突。可以放宽双数限制。`
          : next.oneShoe
            ? '已按一双鞋重排，缺少的单品会列在对应日期。'
            : '已放宽鞋履限制。',
      }
    }
    if (rain || scene || walk) {
      const match = text.match(/第([一二三123])天/)
      const day = match
        ? '一二三'.includes(match[1])
          ? '一二三'.indexOf(match[1])
          : Number(match[1]) - 1
        : /明天/.test(text)
          ? 1
          : Math.max(
              0,
              plan(data, trip).days.findIndex((d) => d.ctx.date === ctx.date),
            )
      if (!trip.days[day]) return { message: '这一天不在当前行程里。' }
      const days = trip.days.map((d, i) =>
        day === i
          ? {
              ...d,
              rain: rain || d.rain,
              walk: d.walk || walk,
              scene: scene ?? d.scene,
              source: rain ? ('手动' as const) : d.source,
            }
          : d,
      )
      return { message: `已调整第 ${day + 1} 天，行李清单同步更新。`, trip: { ...trip, days } }
    }
  }
  if (/缺什么|缺口|补什么/.test(text)) {
    return {
      message: kind
        ? gap(data, kind, { ...ctx, scene: scene ?? ctx.scene, rain, walk }, false, purchase?.budget)
        : '你想检查哪类衣物？例如出差时还缺什么鞋。',
    }
  }
  if (page === '买不买' && purchase) {
    const conditions = shoppingConditions(text)
    const use = conditions.use ?? scene ?? (purchase.use || ctx.scene)
    const next = {
      ...purchase,
      ...conditions,
      use,
      acceptedPrice:
        conditions.budget !== undefined || use !== purchase.use ? undefined : purchase.acceptedPrice,
      walk: /不(?:需要|用|必).*?(?:久走|步行)/.test(text)
        ? false
        : walk || conditions.walk || purchase.walk,
      rain: /不(?:需要|用|必).*?防雨/.test(text) ? false : rain || conditions.rain || purchase.rain,
    }
    const result = analyze(data, next)
    if (next.item.name && fitQuestion(text)) {
      return {
        message: result.feeling,
        ...(scene || walk || rain || Object.keys(conditions).length ? { purchase: next } : {}),
      }
    }
    return {
      message: `${result.verdict}。${result.notes[0] ?? ''}${result.verdict === '建议先试' && !next.tested ? result.feeling : ''}`,
      purchase: next,
    }
  }
  const replace = text.match(/(?:换|替换)(?!一套)([^，。]+)/)
  const swap = replace && intentCategory(replace[1])
  const wish = temporaryWish(text, swap || kind)
  const nextCtx = {
    ...ctx,
    wish: wish ?? (scene && scene !== ctx.scene ? undefined : ctx.wish),
    scene: scene ?? ctx.scene,
    walk: ctx.walk || walk,
    rain: ctx.rain || rain,
    cold: ctx.cold || /室内冷|保暖|空调/.test(text),
  }
  if (/在洗|待洗|洗了/.test(text)) {
    const item = look.pieces.find((i) => i.category === kind)
    if (!item || !data.items.some((i) => i.id === item.id))
      return { message: '请说出已入橱的单品类别，例如「这条裤子在洗」。' }
    const nextData = {
      ...data,
      items: data.items.map((i) => (i.id === item.id ? { ...i, status: '待洗' as const } : i)),
    }
    return {
      data: nextData,
      look: reconcile(nextData, ctx, look),
      message: `${item.name}已标为待洗，搭配已更新。`,
    }
  }
  const hold = text.match(/(保留|锁住|锁定|解锁|不换)([^，。换]+?)(?:，|。|换|$)/)
  let active = look
  if (hold) {
    const target = look.pieces.find((i) => i.category === intentCategory(hold[2]))
    if (!target) return { message: '请说明要锁定或解锁的是哪件单品。' }
    if (look.locks.includes(target.id) !== (hold[1] !== '解锁')) active = toggleLock(look, target.id)
  }
  if (wish?.colors || wish?.cut) {
    const locked = active.pieces.filter((i) => active.locks.includes(i.id))
    const candidates = available(data, nextCtx).filter(
      (i) =>
        (!wish.category || i.category === wish.category) &&
        (!wish.colors || colorMatch(i, wish.colors)) &&
        (!wish.cut || i.cut === wish.cut),
    )
    if (!candidates.length)
      return { message: '这次能穿的衣物里没找到这样的单品。换个颜色，或给我看一张照片吧。' }
    const wanted = candidates
      .filter(
        (i) =>
          !locked.some(
            (p) =>
              p.id !== i.id &&
              (p.category === i.category ||
                (p.category === '连体装' && ['上装', '下装'].includes(i.category)) ||
                (i.category === '连体装' && ['上装', '下装'].includes(p.category))),
          ),
      )
      .sort((a, b) => rank(b, data, nextCtx) - rank(a, data, nextCtx))[0]
    if (!wanted) return { message: '想穿的这一件和已锁定的单品冲突，先解锁再试吧。' }
    const next =
      swap && active.pieces.some((i) => i.category === swap)
        ? { ...active, pieces: active.pieces.map((i) => (i.category === swap ? wanted : i)) }
        : choose(data, nextCtx, {
            keep: [wanted, ...locked.filter((p) => p.id !== wanted.id)],
            locks: active.locks,
          })
    return { ctx: nextCtx, look: next, message: `这次用「${wanted.name}」来搭，长期偏好不变。` }
  }
  if (swap) {
    const target = active.pieces.find((i) => i.category === swap)
    if (target && active.locks.includes(target.id))
      return { message: `${target.name}已锁定，请先解锁。`, look: active }
    const next = change(
      data,
      nextCtx,
      active,
      swap,
      Boolean(scene) && !(scene === '步行' && swap === '鞋履'),
    )
    const item = next.pieces.find((i) => i.category === swap)
    return {
      message:
        signature(next) === signature(look)
          ? `没有可替换的${swap}，已保留当前组合。`
          : `已将${swap}换成${item?.name}，其他单品保持不变。`,
      ctx: nextCtx,
      look: next,
    }
  }
  if (/换一套|重新搭|换套|还能怎么穿/.test(text)) {
    const next = change(data, nextCtx, active)
    return {
      look: next,
      ctx: nextCtx,
      message:
        signature(next) === signature(look) ? '没有合适的替代，已保留当前组合。' : '已更新未锁定的单品。',
    }
  }
  if (wish || scene || walk || rain || nextCtx.cold !== ctx.cold) {
    return {
      look: choose(data, nextCtx, {
        keep: active.pieces.filter((i) => active.locks.includes(i.id)),
        locks: active.locks,
      }),
      ctx: nextCtx,
      message: '已按本次要求调整，长期偏好不变。',
    }
  }
  if (hold) return { look: active, message: hold[1] === '解锁' ? '已解锁。' : '本轮会保留这件单品。' }
  return { message: '请再告诉我想调整哪件或哪个场景，例如「锁住裤子，换上衣」。' }
}
