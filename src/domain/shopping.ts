import { initialContext, preferences } from './defaults'
import { checkLook, choose, inScene, rank } from './outfit'
import { duplicates } from './wardrobe'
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
  外套: '套在你常穿的那件内搭外面，扣好再抱抱自己。肩背还能舒展开，冷天才会想常穿。',
  上装: '试着伸手去够高处的杯子。放下手，下摆能自己落回喜欢的位置，就很省心。',
  下装: '像平时吃饭那样坐一会儿。腰头不顶、起身也不用一直整理，才穿得自在。',
  连体装: '迈个大步，再坐下来系鞋带。看看腰间能不能跟着你动，下摆还在不在喜欢的位置。',
  鞋履: '穿上平时的袜子，多走几步再转个弯。脚趾有地方动，后跟也跟脚，才适合陪你走远。',
}
export const concerns: Record<Category, readonly string[]> = {
  上装: ['肩背有点紧', '抬手下摆往上跑', '贴身有点扎'],
  外套: ['肩背有点紧', '扣好会勒', '袖口碍事'],
  下装: ['坐下腰头勒', '迈步不自在', '裤脚拖地'],
  连体装: ['坐下腰头勒', '迈步不自在', '抬手会牵扯'],
  鞋履: ['脚趾发挤', '后跟磨脚', '走路不跟脚'],
}
// These margins decide what is worth mentioning, never whether a size fits.
const noticeAt: Record<Measure, number> = {
  shoulder: 1.5,
  chest: 3,
  waist: 2,
  hip: 3,
  length: 2,
  sleeve: 1.5,
  pants: 2,
  foot: 0.8,
}
const moments: Record<Measure, [string, string]> = {
  shoulder: [
    '肩线收进来一些。双手向前伸，留意肩背会不会被牵住。',
    '肩线会往外走一些。背上常用的包，看看肩头的垂感是不是你喜欢的样子。',
  ],
  chest: [
    '胸前留的空间少些。试着往前伸手抱抱自己，感受一下有没有牵扯。',
    '胸前多了些余地。试着把手抬高，再放松，看衣料落下来时是不是你喜欢的感觉。',
  ],
  waist: [
    '腰头收得更紧一些。坐下来吃顿饭的姿势最能试出来，别让它顶着肚子。',
    '腰间多了点余地。走几步再坐下，看看需不需要一直提腰。',
  ],
  hip: [
    '臀部留的空间少些。试着跨上台阶，看看能不能迈开腿。',
    '臀部的余量多些。坐下再起身，看看衣料能不能自然垂下来。',
  ],
  length: [
    '下摆短些。抬手拿东西时，看看还盖不盖得住你想遮的位置。',
    '下摆会长些。配你常穿的下装，对着镜子试试放下来和掖进去，喜欢哪一种。',
  ],
  sleeve: [
    '袖子短些。伸手扶车把时，看看袖口会不会缩得太高。',
    '袖子长些。像平时打字那样把手搭在桌上，看看袖口会不会碍事。',
  ],
  pants: [
    '裤脚短些。坐下来翘一翘脚，看看露出的那截袜子是不是你喜欢的样子。',
    '裤脚长些。穿上最常搭的鞋，走几步看看裤脚会不会扫地。',
  ],
  foot: [
    '鞋里前后空间少些。走下坡时留意脚趾会不会顶到鞋头。',
    '鞋里前后空间多些。快走几步，看看脚跟能不能稳稳跟上。',
  ],
}
export function fittingRoom(item: Item, ref?: Item) {
  const { diff } = compareFit(item, ref)
  const keys = measures[item.category].filter((key) => diff[key] !== undefined)
  if (!ref || !keys.length) return checks[item.category]
  const delta = (key: Measure) =>
    (diff[key] ?? 0) * (item.fit.method === '平铺宽度' && ['waist', 'hip', 'chest'].includes(key) ? 2 : 1)
  const relevant = keys.filter((k) => Math.abs(delta(k)) >= noticeAt[k])
  const key =
    relevant.find((k) => ['chest', 'waist', 'hip', 'shoulder', 'foot'].includes(k) && delta(k) < 0) ??
    relevant[0]
  const name = ref.name
  if (!key) {
    const part = keys.length === 1 ? measureLabels[keys[0]] : '能对上的几处尺寸'
    return `和你的「${name}」比，${part}很接近。${checks[item.category]}`
  }
  return `比起你的「${name}」，${moments[key][delta(key) > 0 ? 1 : 0]}`
}
const enough = (item: Item, ctx: Context) =>
  inScene(item, ctx.scene) &&
  (!ctx.walk || item.category !== '鞋履' || item.walk) &&
  (!ctx.rain || item.category !== '外套' || item.rain)

const garmentFamilies = [
  /短裤|shorts/i,
  /牛仔裤|jeans/i,
  /西裤|西装裤|西服裤|dress pants/i,
  /半身裙|半裙|skirt/i,
  /长裤|休闲裤|直筒裤|chinos?/i,
  /T\s*恤|t[- ]?shirt/i,
  /衬衫|衬衣|shirt/i,
  /针织|毛衣|sweater|knit/i,
  /卫衣|hoodie/i,
  /羽绒|棉服|puffer/i,
  /风衣|trench/i,
  /西装|西服|blazer/i,
  /大衣|overcoat/i,
  /夹克|jacket/i,
  /高跟|heels/i,
  /跑鞋|运动鞋|球鞋|sneaker/i,
  /靴|boot/i,
  /皮鞋|乐福鞋|loafer/i,
  /连衣裙|dress/i,
  /连体裤|jumpsuit/i,
]
function similarRole(a: Item, b: Item) {
  if (a.name.trim() === b.name.trim()) return true
  const family = garmentFamilies.findIndex((re) => re.test(a.name))
  return family >= 0 && family === garmentFamilies.findIndex((re) => re.test(b.name))
}
export function gap(data: Data, category: Category, ctx: Context, complete: boolean, budget?: number) {
  const ofKind = data.items.filter((i) => i.category === category && i.status !== '已退货')
  const viable = ofKind.filter((i) => enough(i, ctx))
  const existing = viable.find((i) => i.status === '可穿')
  if (existing) {
    const combo = choose(data, ctx, { keep: [existing], realOnly: true })
    const others = combo.pieces.filter((i) => i.id !== existing.id).map((i) => i.name)
    return `下次${ctx.scene}，先试试你的「${existing.name}」。${others.length ? `配上${others.join('、')}，看看还有哪里不够自在。` : '穿着顺手的话，就不用着急添新的。'}`
  }
  if (viable.length) return `「${viable[0].name}」正在${viable[0].status}。要是这次不赶时间，可以等等它。`
  if (!complete || !ofKind.length)
    return `家里还有适合${ctx.scene}的${category}吗？先看看那件熟悉的，穿着顺心就不急着买。`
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
  const ctx = {
    ...initialContext(data),
    scene: use || ('通勤' as const),
    walk: walk || pref.walk || use === '步行',
    rain,
  }
  const budget = request.budget ?? pref.budget
  const ref = data.items.find(
    (i) =>
      i.category === item.category &&
      i.status !== '待收货' &&
      i.status !== '已退货' &&
      (request.referenceId ? i.id === request.referenceId : i.reference),
  )
  const fit = compareFit(item, ref)
  const repeated = duplicates(data, item)
    .filter((i) => i.status !== '已退货')
    .sort((a, b) => Number(b.status === '待收货') - Number(a.status === '待收货'))[0]
  const suggestion = !ref
    ? data.items
        .filter(
          (i) =>
            i.id !== item.id && i.category === item.category && i.status === '可穿' && similarRole(item, i),
        )
        .map((i) => ({ item: i, count: Object.keys(compareFit(item, i).diff).length }))
        .filter((v) => v.count > 0)
        .sort((a, b) => b.count - a.count)[0]?.item
    : undefined
  const substitutes = data.items
    .filter(
      (i) =>
        i.status === '可穿' &&
        i.category === item.category &&
        i.id !== item.id &&
        inScene(i, ctx.scene) &&
        similarRole(item, i),
    )
    .sort((a, b) => rank(b, data, ctx) - rank(a, data, ctx))
  const alternative = substitutes.find((i) => enough(i, ctx))
  const existing = alternative ? choose(data, ctx, { keep: [alternative], realOnly: true }) : undefined
  const alternativeLook =
    existing?.pieces.some((i) => i.id === alternative?.id) && checkLook(data, ctx, existing).ready
      ? existing
      : undefined
  const proposed = { ...data, items: [...data.items.filter((i) => i.id !== item.id), item] }
  const look = choose(proposed, ctx, { keep: [item], realOnly: true })
  const possible = look.pieces.some((i) => i.id === item.id) && checkLook(proposed, ctx, look).ready
  const paired = look.pieces.filter((p) => p.id !== item.id && enough(p, ctx))
  const notes: string[] = []
  let verdict = '建议先试'
  const conflict = Boolean(
    pref.easyCare &&
      /(?:不可|不宜|禁止|不能|不得|请勿)机洗|(?:仅|只|须|需|必须)(?:能|可|限)?(?:干洗|手洗)|^(?:干洗|手洗)$/.test(
        item.care,
      ),
  )
  const over = item.price !== undefined && budget !== undefined && item.price > budget
  const unverifiedRain = rain && item.category === '外套' && !item.rain
  const unverifiedWalk = ctx.walk && item.category === '鞋履' && !item.walk
  const unknownCare = pref.easyCare && !conflict && !/机洗/.test(item.care)
  const priceOk =
    item.price !== undefined && (budget !== undefined ? !over : request.acceptedPrice === item.price)
  const repeatWarning = !!repeated && (repeated.status === '待收货' || motive === '新增用途')
  if (request.concern)
    notes.push(`「${request.concern}」就先放一放吧。换个版型再试，不用勉强自己去适应它。`)
  if (over) notes.push('它超出了你想花的钱。等价格也让你觉得轻松的时候，再决定要不要带它回家。')
  if (repeatWarning)
    notes.push(
      repeated.status === '可穿'
        ? `衣橱里有一件很像的「${repeated.name}」，可以先穿它出门试试。`
        : `「${repeated.name}」还在${repeated.status}。看着像这件，先核对一下，别买重了。`,
    )
  if (conflict) notes.push('你喜欢穿完就能丢进洗衣机的衣服。这件要多花心思打理，想想忙起来还愿不愿意穿它。')
  if (unverifiedRain) notes.push('想穿它在雨里走一段，先看看标签有没有写明防雨。')
  if (unverifiedWalk) notes.push('要走一整天，先穿它在店里多绕一圈，脚跟磨不磨比站着看更要紧。')
  if (unknownCare) notes.push('你平时更喜欢机洗。看看水洗标，忙完一天也能轻松打理才好。')
  if (alternative && !repeatWarning)
    notes.push(
      motive === '新增用途'
        ? `${ctx.scene}时，衣橱里的「${alternative.name}」也能穿。先用它搭一次，看看这件新衣还让不让你心动。`
        : `把它和「${alternative.name}」放在一起想一想。${motive === '更新旧衣' ? '旧衣让你不满意的地方，这件穿着好些吗？' : '明天出门，你更想穿哪件？'}`,
    )
  else if (substitutes.length && !repeatWarning)
    notes.push(`先试试你已有的「${substitutes[0].name}」，看看这次出门还缺什么。`)
  if (!use || !item.name.trim()) {
    verdict = '信息不足'
    notes.splice(0, notes.length, !item.name.trim() ? '给我看看让你心动的那件。' : '最想在哪个场合穿这件？')
  } else if (request.concern || repeatWarning || over || conflict || (alternative && motive === '新增用途'))
    verdict = '建议暂缓'
  else if (unknownCare || unverifiedRain) verdict = '信息不足'
  else if (
    tested &&
    priceOk &&
    possible &&
    paired.length &&
    !unverifiedRain &&
    !unverifiedWalk &&
    inScene(item, ctx.scene)
  ) {
    verdict = '值得考虑'
    notes.unshift(
      `你试过觉得舒服，${budget !== undefined ? '价格也在预算内' : '这个价格你也能接受'}。下次${ctx.scene}，就能和「${paired[0].name}」一起穿。`,
    )
  } else if (!notes.length) {
    if (possible && paired.length)
      notes.push(`想象一下，下次${ctx.scene}穿它配「${paired[0].name}」。这套今天就能试一试。`)
    else if (!paired.length) notes.push('想想家里有没有一件，明天就愿意拿出来和它一起穿。')
    else notes.push(`可以先配「${paired[0].name}」试试。要穿去${ctx.scene}，再看看手边能不能凑成一身。`)
  }
  const next =
    verdict === '值得考虑' || verdict === '建议暂缓' || !item.name.trim()
      ? undefined
      : !use
        ? '场合'
        : unverifiedRain
          ? '防雨'
          : unverifiedWalk
            ? '久走'
            : unknownCare
              ? '护理'
              : !tested
                ? '试穿'
                : item.price === undefined
                  ? '价格'
                  : !priceOk
                    ? '预算'
                    : !possible
                      ? '搭配'
                      : undefined
  if (tested && (next === '价格' || next === '预算')) verdict = '信息不足'
  return {
    verdict,
    next,
    repeated,
    suggestion,
    alternativeLook,
    notes: notes.slice(0, 2),
    fit,
    ref,
    alternative,
    paired,
    allowance: ease(data, item),
    feeling: fittingRoom(item, ref),
  }
}
