import { colorKey, nameKey } from './identity'
import type { Category, Context, Item, Preferences } from './schema'

// These hints affect ordering only. They never certify a garment's function or fit.
const print = /条纹|印花|碎花|拼色|格纹|格子|豹纹|波点|stripe|plaid|floral|graphic/i
const formal = /西装|西裤|衬衫|衬衣|乐福鞋|皮鞋|风衣|大衣|直筒裤|西服|blazer|trouser|oxford|loafer/i
const active = /运动|球衣|跑鞋|冲锋衣|登山|户外|工装|防雨|徒步|冲浪|hiking|jogger|running|shell/i
const casual = /短裤|背心|拖鞋|卫衣|凉鞋|牛仔裤|短袖|T\s*恤|hoodie|tee|t-shirt|shorts/i
const insulated = /羽绒|羊羔绒|厚毛衣|加绒|厚棉服|puffer|fleece/i
const summer = /亚麻|短袖|背心|吊带|T\s*恤|短裤|凉鞋|linen|tee|t-shirt|shorts/i
const accent = /红|橙|黄|粉|紫|翠绿|草绿|宝蓝|玫|荧光|亮蓝|亮绿|橘/

export function colorMatch(item: Item, colors: string) {
  const color = colorKey(item.color)
  return !!color && colors.split(/[、,，\s]+/).some((c) => !!colorKey(c) && color.includes(colorKey(c)))
}

export function stylingScore(item: Item, ctx: Context, pref: Preferences, temp: number) {
  const { name } = item
  const color = colorKey(item.color)
  let score = 0
  if (!item.scenes.length) {
    if (ctx.scene === '见客')
      score += formal.test(name) ? 12 : active.test(name) || casual.test(name) ? -12 : 0
    else if (ctx.scene === '通勤') score += formal.test(name) ? 4 : active.test(name) ? -3 : 0
    else if (ctx.scene === '约会' || ctx.scene === '聚餐')
      score += /裙|针织|衬衫|乐福|风衣|靴|dress/i.test(name) ? 5 : 0
    else if (active.test(name) || casual.test(name)) score += 5
  }
  if (temp > 23) score += insulated.test(name) ? -38 : summer.test(name) ? 8 : 0
  if (temp < 8) score += summer.test(name) ? -12 : insulated.test(name) ? 10 : 0
  if ((ctx.walk || ctx.scene === '步行' || pref.walk) && item.category === '鞋履') {
    if (/高跟|细跟|heel/i.test(name)) score -= 20
    if (/德训|跑鞋|运动鞋|球鞋|徒步鞋|sneaker|trainer/i.test(name)) score += 6
  }
  if (pref.styles.includes('冷调简约') && /灰|蓝|黑|^白$|青/.test(color) && !print.test(name)) score += 13
  if (pref.styles.includes('暖调复古') && /驼|棕|卡其|咖|米|象牙|酒红|燕麦/.test(color)) score += 13
  if (pref.styles.includes('轻户外') && (active.test(name) || /橄榄|沙色|卡其/.test(color))) score += 14
  return score
}
export function tooHeavy(item: Item, temp: number) {
  return temp >= 24 && (item.warmth === '很厚' || item.warmth === '保暖' || insulated.test(item.name))
}

export function visualKey(item: Item) {
  return [item.category, nameKey(item.name, item.color), colorKey(item.color), item.cut].join('|')
}

export interface Option {
  item: Item
  value: number
  shade: string
  vibrant: boolean
  pattern: boolean
}

export function option(item: Item, value: number): Option {
  const shade = colorKey(item.color)
  return { item, value, shade, vibrant: accent.test(shade), pattern: print.test(item.name) }
}

function pair(a: Option, b: Option) {
  let value = 0
  if (a.pattern && b.pattern) value -= 10
  if (a.vibrant && b.vibrant && a.shade !== b.shade) value -= 12
  if (a.shade && a.shade === b.shade && b.item.category === '鞋履') value += 2
  if (a.item.category === '外套' && (b.item.category === '上装' || b.item.category === '连体装')) {
    const thick = b.item.warmth === '保暖' || b.item.warmth === '很厚'
    if (a.item.cut === '修身' && (b.item.cut === '宽松' || thick)) value -= 15
    if (a.item.cut === '宽松' && b.item.cut === '合体') value += 3
    if (a.shade && b.shade && a.shade !== b.shade) value += 1
  }
  if (
    a.item.category === '上装' &&
    b.item.category === '下装' &&
    a.item.cut !== '未指定' &&
    b.item.cut !== '未指定' &&
    a.item.cut !== b.item.cut
  )
    value += 3
  return value
}

// Bound the search even when the wardrobe is full. Include distinct variants
// before near copies, so repeated T-shirts do not crowd out a different cut or color.
export function shortlist(options: Option[]) {
  if (options.length <= 12) return options
  const seen = new Set<string>()
  const varied: Option[] = []
  for (const candidate of options) {
    const key = [candidate.shade, candidate.item.cut, candidate.pattern, candidate.item.warmth].join('|')
    if (seen.has(key)) continue
    seen.add(key)
    varied.push(candidate)
    if (varied.length === 12) break
  }
  return varied
}

interface Combination {
  parts: Option[]
  score: number
}
export function assemble(categories: Category[], pools: Map<Category, Option[]>) {
  let selections: Combination[] = [{ parts: [], score: 0 }]
  for (const category of categories) {
    const pool = pools.get(category)
    if (!pool?.length) continue
    const next: Combination[] = []
    for (const prior of selections) {
      for (const part of pool) {
        const related = prior.parts.reduce((value, other) => value + pair(other, part), 0)
        // A dress fills both the top and bottom slots.
        const score = prior.score + part.value * (category === '连体装' ? 2 : 1) + related
        next.push({ parts: [...prior.parts, part], score })
      }
    }
    selections = next.sort((a, b) => b.score - a.score).slice(0, 32)
  }
  const best = selections[0]
  return { pieces: best.parts.map((p) => p.item), score: best.score }
}
