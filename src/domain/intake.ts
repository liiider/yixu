import { guessCategory, type Product } from '../services/contracts'
import type { VisionItem } from '../services/vision'
import { garmentReadings, yuanPrice, withoutBudget } from './readings'
import { scenes, type Item, type SourceKind } from './schema'
import { brandKey, colorKey, different, normalized as norm } from './identity'

const garment =
  /(?:短款|长款|圆领|高领|翻领|立领|直筒|阔腿|牛仔|工装|运动|休闲|短袖|长袖|无袖|针织|修身|宽松|条纹|格纹|连帽|高腰|低腰|百褶|羊毛|亚麻|纯棉|薄款|防雨|束脚|锥形|微喇|九分|七分|长|短){0,6}(?:短外套|长外套|西装裤|西装裙|西装外套|衬衣|衬衫|针织衫|针织|毛衣|开衫|卫衣|背心|吊带|打底衫|上衣|T\s*恤衫?|POLO衫|短袖|长袖|羽绒服|羽绒衣|棉服|大衣|西装|夹克|风衣|外套|冲锋衣|棒球服|皮衣|防晒衣|马甲|连衣裙|连体裤|半身裙|半裙|短裙|长裙|裙子|短裤|长裤|西裤|牛仔裤|裤子|裤|乐福鞋|德训鞋|跑鞋|板鞋|帆布鞋|皮鞋|球鞋|凉鞋|小白鞋|高跟鞋|短靴|长靴|靴子|靴|鞋子|鞋)/i
export const colorWord =
  /(?:象牙白|奶油白|燕麦色|酒红|靛蓝|天蓝|雾蓝|橄榄绿|卡其|藏青|藏蓝|宝蓝|墨绿|炭灰|米白|米黄|米色|咖啡|深咖|灰白|黑白|[浅深暖冷烟雾亮淡纯炭]?[黑白灰蓝红黄绿紫橙粉棕褐驼咖])色?/

export function readDescription(input: string): VisionItem | undefined {
  const text = input.trim().normalize('NFKC')
  const raw = text.match(garment)?.[0]
  if (!raw) return
  const prefix =
    text.slice(0, text.indexOf(raw)).match(/(牛津纺?|法兰绒|灯芯绒|泡泡袖|立领|落肩)$/)?.[0] ?? ''
  const name = prefix + (raw.replace(/^(?:宽松|修身|羊毛|亚麻|纯棉)+/, '') || raw)
  const color = text.match(colorWord)?.[0]
  const sizes = new Set(
    [
      ...text.matchAll(
        /(?:^|[^a-z0-9_-])((?:[2-5]X|X{0,3})[SL]|M)(?=$|[^a-z0-9_-])|(?:^|[^\d])(\d{2}(?:\.5)?)\s*码/gi,
      ),
    ].map((m) => (m[1] ?? m[2]).toUpperCase()),
  )
  const size = sizes.size === 1 ? [...sizes][0] : undefined
  const priced = withoutBudget(text)
  const material = text.match(/\d{1,3}%\s*(?:棉|羊毛|羊绒|聚酯纤维|涤纶|亚麻|桑蚕丝|真丝|氨纶|锦纶)/g)
  const care = text.match(/(?:只可|仅可|仅限|可以|可|不可|不能|禁止|仅|需)(?:手洗|机洗|干洗)/)?.[0]
  const fit = garmentReadings(text)
  const used = scenes.filter(
    (s) =>
      text.includes(s) || (s === '通勤' && /上班/.test(text)) || (s === '见客' && /会议|见客户/.test(text)),
  )
  const cut = text.match(/合体|修身|宽松/)?.[0] as Item['cut'] | undefined
  return {
    name,
    category: guessCategory(name),
    color: color?.length === 1 ? `${color}色` : color,
    size,
    material: material?.join('、'),
    care,
    fit,
    price: yuanPrice(priced),
    cut,
    scenes: used,
  }
}

export function matchVariant(variants: Product['variants'], item: Item) {
  const sku = item.source.sku
  const matches = variants.flatMap((v, i) => {
    if (sku && v.sku !== sku) return []
    if (colorKey(item.color) && (!v.color || colorKey(item.color) !== colorKey(v.color))) return []
    if (item.size && (!v.size || norm(item.size) !== norm(v.size))) return []
    return sku || colorKey(item.color) || item.size ? [i] : []
  })
  return matches.length === 1 ? matches[0] : -1
}

export function itemFromReading(item: Item, reading: VisionItem, kind: SourceKind, replace = false): Item {
  const now = new Date().toISOString()
  const proof = ['尺码表', '水洗标', '吊牌'].includes(kind)
  const useFields = replace && !proof
  const onlyLink = item.source.kind === '商品链接'
  const keepSource = !onlyLink && (item.source.url || item.source.verified || (proof && !!item.name))
  const fit = reading.fit
  const hasSizeConflict = !!item.size && !!reading.size && norm(item.size) !== norm(reading.size)
  const hasCategoryConflict = !!item.name && !!reading.category && item.category !== reading.category
  if (
    !useFields &&
    (hasCategoryConflict ||
      different(item.source.sku, reading.sku) ||
      different(item.brand, reading.brand, brandKey) ||
      (!proof && different(item.color, reading.color, colorKey)))
  )
    return item
  const hasFit = Object.keys(item.fit).some((k) => !['method', 'shoulderType'].includes(k))
  const canMeasure =
    fit && !hasSizeConflict && !hasCategoryConflict && (!hasFit || item.evidence === '图像推测')
  const measurement = canMeasure
    ? { method: '未知' as const, shoulderType: '未知' as const, ...fit }
    : item.fit
  const fill = (saved: string, read?: string) =>
    (useFields ? read?.trim() : '') || saved || read?.trim() || ''
  const category = (!item.name || useFields) && reading.category ? reading.category : item.category
  const otherKind = keepSource ? kind : item.source.kind
  const source = {
    ...item.source,
    ...(!keepSource && !(onlyLink && kind === '手动') ? { kind, at: now } : {}),
    ...(reading.sku && !item.source.sku && !item.source.imported ? { sku: reading.sku } : {}),
    ...(canMeasure ? { fitQuote: reading.fitQuote, fitAt: now, fitKind: kind } : {}),
    ...((onlyLink || keepSource) && otherKind !== '手动' && kind !== '手动' && kind !== item.source.kind
      ? { proofs: [...new Set([...(item.source.proofs ?? []), otherKind])] }
      : {}),
  }
  return {
    ...item,
    category,
    source,
    name: fill(item.name, reading.name || reading.category),
    color: fill(colorKey(item.color) ? item.color : '', reading.color),
    size: fill(item.size, reading.size),
    brand: fill(item.brand, reading.brand),
    material: fill(item.material, reading.material),
    care: fill(item.care, reading.care),
    price: item.price ?? reading.price,
    cut: item.cut === '未指定' ? (reading.cut ?? item.cut) : item.cut,
    scenes: item.scenes.length ? item.scenes : [...new Set(reading.scenes ?? [])],
    fit: measurement,
    evidence:
      canMeasure || item.evidence === '未填写' ? (kind === '手动' ? '未填写' : '图像推测') : item.evidence,
  }
}
