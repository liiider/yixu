import { initialContext, preferences } from './defaults'
import { checkLook, choose, inScene, rank } from './outfit'
import {
  measures,
  measureLabels,
  type Category,
  type Context,
  type Data,
  type Item,
  type Measure,
  type Purchase,
} from './schema'

export function cost(price: number | undefined, times: number) {
  return price !== undefined && Number.isFinite(price) && price >= 0 && Number.isInteger(times) && times > 0
    ? (price / times).toFixed(2)
    : undefined
}
export function compareFit(target: Item, ref?: Item) {
  const diff: Partial<Record<Measure, number>> = {}
  const missing: string[] = []
  const keys = measures[target.category]
  if (!ref || target.category !== ref.category) return { diff, missing: ['请先选择同品类的合身参照'] }
  if (target.fit.method === '未知' || ref.fit.method === '未知' || target.fit.method !== ref.fit.method) {
    return { diff, missing: ['请先确认两件成衣使用相同量法'] }
  }
  for (const key of keys) {
    const a = target.fit[key],
      b = ref.fit[key]
    if (
      key === 'shoulder' &&
      (target.fit.shoulderType === '未知' || target.fit.shoulderType !== ref.fit.shoulderType)
    ) {
      missing.push('肩型是否一致')
    } else if (a === undefined || b === undefined) {
      missing.push(measureLabels[key])
    } else diff[key] = Number((a - b).toFixed(2))
  }
  return { diff, missing }
}
export function ease(data: Data, item: Item) {
  const body = data.profile.body
  if (!data.profile.consent || item.fit.method === '未知') return []
  return (['chest', 'waist', 'hip'] as const).flatMap((key) => {
    const net = body[key],
      garment = item.fit[key]
    if (!measures[item.category].includes(key) || net === undefined || garment === undefined) return []
    const delta = garment * (item.fit.method === '平铺宽度' ? 2 : 1) - net
    return [`${measureLabels[key]}松量 ${delta > 0 ? '+' : ''}${Number(delta.toFixed(2))} cm`]
  })
}
export const checks: Record<Category, string> = {
  外套: '穿上常用内搭，扣好外套后抬手，检查肩线、胸前活动空间和袖口。',
  上装: '抬手再放下，检查肩线与下摆位置，确认胸前没有拉扯。',
  下装: '坐下再蹲起，留意腰臀余量，配常穿的鞋核对裤长。',
  连体装: '坐下、迈步、抬臂，检查腰线位置和下摆活动范围。',
  鞋履: '穿常用厚度的袜子走几分钟，检查前掌、脚趾与后跟。',
}
const enough = (item: Item, ctx: Context) =>
  inScene(item, ctx.scene) &&
  (!ctx.walk || item.category !== '鞋履' || item.walk) &&
  (!ctx.rain || item.category !== '外套' || item.rain)
export function gap(data: Data, category: Category, ctx: Context, complete: boolean, budget?: number) {
  const ofKind = data.items.filter((i) => i.category === category && i.status !== '已退货')
  const viable = ofKind.filter((i) => enough(i, ctx))
  const existing = viable.find((i) => i.status === '可穿')
  if (existing) {
    const combo = choose(data, ctx, { keep: [existing], realOnly: true })
    return `先用已有的${existing.name}。可搭配单品有${combo.pieces.map((i) => i.name).join('、')}。`
  }
  if (viable.length) return `${viable[0].name}目前${viable[0].status}，暂时不可穿还不能说明需要添置。`
  if (!complete || !ofKind.length)
    return `还不能确定有缺口。请先确认是否漏录了适合${ctx.scene}的${category}。`
  return (
    '已录入的' +
    category +
    '还不能满足这次需求。优先核对' +
    [
      `${ctx.scene}适用`,
      ctx.walk && category === '鞋履' ? '能长时间步行' : '',
      ctx.rain && category === '外套' ? '有明确防雨标注' : '',
      budget !== undefined ? `预算 ¥${budget} 以内` : '',
    ]
      .filter(Boolean)
      .join('、') +
    '。'
  )
}

export function analyze(data: Data, request: Purchase) {
  const { item, use, walk, rain, motive, tested } = request
  const pref = preferences(data, use || '通勤')
  const ctx = { ...initialContext(data), scene: use || ('通勤' as const), walk: walk || pref.walk, rain }
  const budget = request.budget ?? pref.budget
  const ref = data.items.find(
    (i) =>
      i.category === item.category &&
      i.status !== '待收货' &&
      i.status !== '已退货' &&
      (request.referenceId ? i.id === request.referenceId : i.reference),
  )
  const fit = compareFit(item, ref)
  const substitutes = data.items
    .filter(
      (i) =>
        i.status === '可穿' && i.category === item.category && i.id !== item.id && inScene(i, ctx.scene),
    )
    .sort((a, b) => rank(b, data, ctx) - rank(a, data, ctx))
  const alternative = substitutes.find((i) => enough(i, ctx))
  const proposed = { ...data, items: [...data.items.filter((i) => i.id !== item.id), item] }
  const look = choose(proposed, ctx, { keep: [item], realOnly: true })
  const possible = look.pieces.some((i) => i.id === item.id) && checkLook(proposed, ctx, look).ready
  const paired = look.pieces.filter((p) => p.id !== item.id && enough(p, ctx))
  const notes: string[] = []
  let verdict = '建议先试'
  const conflict = Boolean(pref.easyCare && /干洗|手洗/.test(item.care))
  const over = item.price !== undefined && budget !== undefined && item.price > budget
  const unverifiedRain = rain && item.category === '外套' && !item.rain
  const unverifiedWalk = ctx.walk && item.category === '鞋履' && !item.walk
  if (over) notes.push(`价格高于预算 ¥${budget}。`)
  if (conflict) notes.push('洗护要求与偏好机洗冲突。')
  if (unverifiedRain) notes.push('请核对防雨标注，外观无法证明防雨性能。')
  if (unverifiedWalk) notes.push('请确认是否适合长时间步行。')
  if (alternative)
    notes.push(
      '现有的' +
        alternative.name +
        '也可用于' +
        ctx.scene +
        '。' +
        (motive === '新增用途' ? '用途重合。' : `按「${motive}」比较，不计入功能缺口。`),
    )
  else if (substitutes.length) notes.push(`可先核对${substitutes[0].name}是否也能满足这次要求。`)
  else notes.push('已录入的衣橱中还没有确认可替代的同类单品。')
  if (!use || !item.name.trim()) {
    verdict = '信息不足'
    notes.splice(0, notes.length, !item.name.trim() ? '请先确认目标商品的款式。' : '最想在哪个场合穿这件？')
  } else if (over || conflict || (alternative && motive === '新增用途')) verdict = '建议暂缓'
  else if (
    tested &&
    item.price !== undefined &&
    budget !== undefined &&
    possible &&
    paired.length &&
    !unverifiedRain &&
    !unverifiedWalk &&
    inScene(item, ctx.scene)
  ) {
    verdict = '值得考虑'
    notes.push('已确认试穿合适、用途和预算，可以与已有单品搭配。')
  } else {
    if (!tested) notes.push(checks[item.category])
    if (item.price === undefined || budget === undefined) notes.push('还需要确认价格和预算。')
    if (!paired.length) notes.push('尚无可组合的旧衣，先补充手边的单品。')
    else if (!possible) notes.push('还不能确认一整套适合该场景的衣物，请先核对已有单品。')
  }
  return { verdict, notes, fit, ref, alternative, paired, allowance: ease(data, item) }
}
