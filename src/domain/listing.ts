import { safeProductLink, guessCategory } from '../services/contracts'
import type { VisionItem } from '../services/vision'
import { colorKey } from './identity'
import { colorWord, readDescription } from './intake'
import { garmentReadings, withoutBudget, yuanPrice } from './readings'
export { safeProductLink } from '../services/contracts'

const englishStyles: [RegExp, string][] = [
  [/\boxford(?: button.down)? shirt\b/i, '牛津纺衬衫'],
  [/\b(?:t[ -]?shirt|tee)\b/i, 'T恤'],
  [/\b(?:dress |polo )?shirt\b/i, '衬衫'],
  [/\b(?:trench coat|windbreaker)\b/i, '风衣'],
  [/\b(?:hoodie|sweatshirt)\b/i, '卫衣'],
  [/\b(?:jumper|sweater|knitwear)\b/i, '毛衣'],
  [/\b(?:jeans|denim pants)\b/i, '牛仔裤'],
  [/\bshorts\b/i, '短裤'],
  [/\b(?:trousers|pants|chinos)\b/i, '长裤'],
  [/\bskirt\b/i, '半身裙'],
  [/\bdress\b/i, '连衣裙'],
  [/\b(?:jacket|coat|blazer|parka)\b/i, '外套'],
  [/\b(?:shoes?|sneakers?|boots?|loafers?|trainers?)\b/i, '鞋子'],
]
const foreignColor =
  /\b(?:(?:light|dark) (?:blue|gray|grey)|navy blue|dark navy|khaki green|black|white|blue|navy|brown|green|red|pink|yellow|purple|olive|ivory|indigo|khaki|beige|charcoal|grey|gray)\b/i
const brands =
  /优衣库|无印良品|耐克|阿迪达斯|李宁|安踏|迪卡侬|波司登|太平鸟|(?<![a-z])(?:UNIQLO|MUJI|NIKE|ADIDAS|ASKET|COS|ZARA|ARKET|EVERLANE|LEVI'S|NEW BALANCE|THE NORTH FACE|H&M)(?![a-z])/i
const sensitive =
  /收货|收件人|发货地址|配送地址|手机号|电话|订单(?:号|编号|信息)|物流|运单|快递单|联系人|微信号|账号|支付单号|(?:\+86)?1[3-9]\d{9}|[\w.-]+@[\w.-]+/i

function chosenPrice(text: string) {
  const listing = withoutBudget(text).replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1')
  const priceLines = listing
    .split(/[\n;，,。|]/)
    .filter(
      (line) => !/原价|吊牌价|划线价|划价|定金|满\d|满减|减免|优惠券|运费|包邮费|每月|分期/.test(line),
    )
  const active = priceLines.filter((line) => /(?:到手|实付|售价|成交|现价|活动价)/.test(line))
  return yuanPrice((active.length ? active : priceLines).join('\n'))
}

function visibleColor(text: string) {
  const shades = new Map<string, string>()
  for (const [value] of text.matchAll(new RegExp(colorWord, 'g'))) {
    shades.set(colorKey(value), value.length === 1 ? `${value}色` : value)
  }
  for (const [value] of text.matchAll(new RegExp(foreignColor, 'gi'))) {
    const shade = colorKey(value)
    if (!shades.has(shade)) shades.set(shade, shade.length === 1 ? `${shade}色` : shade)
  }
  if (shades.size === 1) return [...shades.values()][0]
}

function detail(text: string) {
  const named = text.match(/(?:品牌|brand)\s*[:=]\s*([\p{L}\d][\p{L}\d&.'-]{0,23})(?=\s|[,，;。]|$)/iu)?.[1]
  const brand = text.match(brands)?.[0] ?? named
  const number = text.match(
    /(?:货号|款号|型号|商品编码|SKU|Style (?:no\.?|code))\s*[:#=]?\s*([a-z\d][a-z\d./_-]{1,39})(?![a-z\d./_-])/i,
  )?.[1]
  const sku =
    number && (/\d/.test(number) || /^[a-z]{2,}[-_][a-z_-]{2,}$/i.test(number)) && !sensitive.test(number)
      ? number
      : undefined
  const selected = text.match(/(?:已选(?:择)?|selected)\s*[:=]?\s*([^\n;]{1,80})/i)?.[1]
  const line = text.match(/(?:颜色(?:分类)?|配色|colou?rs?)\s*[:=]?\s*([^\n;]{1,80})/i)?.[1]
  const color = visibleColor(selected || line || text)
  const pickedSize = selected && readDescription(`${selected} 衬衫`)?.size
  const size = text
    .match(
      /(?:尺码|标码|\bsize)[ \t]*[:=]?[ \t]*(?:(?:wo)?men|unisex|kids)?[ \t]*((?:[2-5]X|X{0,3})[SL]|M|\d{2}(?:\.5)?)(?![\dA-Za-z]|[ \t]*[,/、 \t][ \t]*(?:[SMLX]|\d{2}))/i,
    )?.[1]
    ?.toUpperCase()
  return { brand, sku, color, size: pickedSize || size }
}

export function parseListing(
  raw: string,
  allowEvidence = false,
  screenshot = false,
): VisionItem | undefined {
  const text = raw
    .slice(0, 4000)
    .normalize('NFKC')
    .split(/\r?\n/)
    .filter((line) => !sensitive.test(line.replace(/\s+/g, '')))
    .join('\n')
    .replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
  const base = readDescription(text)
  const english = !base && englishStyles.find(([pattern]) => pattern.test(text))?.[1]
  // A short, isolated 尺码 line is sometimes returned as 矿码 by the Chinese OCR.
  const info = detail(
    screenshot
      ? text.replace(/^矿码(?=\s*[:=]?\s*(?:(?:[2-5]X|X{0,3})[SL]|M|\d{2}(?:\.5)?)\s*$)/gim, '尺码')
      : text,
  )
  const price = chosenPrice(text)
  const fields = base ?? readDescription(`${text} 衬衫`)
  const name = base?.name || english || undefined
  const fit = garmentReadings(text)
  if (
    !name &&
    !(
      allowEvidence &&
      (info.sku ||
        info.brand ||
        info.size ||
        info.color ||
        price !== undefined ||
        fields?.material ||
        fields?.care ||
        fit)
    )
  )
    return
  return {
    name,
    category: name ? guessCategory(name) : undefined,
    brand: info.brand,
    sku: info.sku,
    size:
      info.size ||
      (!screenshot || /(?:^|[^A-Za-z0-9])(?:(?:[2-5]X|X{0,3})[SL]|M|\d{2}(?:\.5)?)\s*码/i.test(text)
        ? fields?.size
        : undefined),
    color: info.color,
    price,
    fit,
    material: fields?.material?.slice(0, 100),
    care: fields?.care,
    ...(base?.cut ? { cut: base.cut } : {}),
    scenes: base?.scenes,
  }
}

const link = /https?:\/\/[^\s<>"'「」【】，。；！、（）]+/i
export function productShare(text: string) {
  const url = text.match(link)?.[0]
  if (!url) return
  const address = safeProductLink(url)
  const title = text.replace(url, ' ').split(/点击链接|复制[此本]|打开淘宝|打开京东/)[0]
  return { address, reading: parseListing(title) }
}

export function splitGarments(raw: string) {
  const groups: string[] = []
  const named = (text: string) =>
    readDescription(text) || englishStyles.some(([pattern]) => pattern.test(text))
  for (const part of raw.split(
    /、|[；;\n，。]|,(?!\d{3})|还有|以及|和(?=[^，。]{1,14}?(?:鞋|裤|裙|外套|衫|毛衣|恤|靴|大衣|卫衣))/,
  )) {
    if (!part.trim()) continue
    if (!groups.length || (named(groups[groups.length - 1]) && named(part))) groups.push(part)
    else groups[groups.length - 1] += `，${part}`
  }
  return groups.map((g) => parseListing(g)).filter((v) => v !== undefined)
}
