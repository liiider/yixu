import { measureLabels, type Fit, type Measure } from './schema.ts'

// Read only explicitly labelled values. A size label, recommended body range or model's
// measurements cannot establish garment dimensions.
const regions: Record<Measure, string> = {
  shoulder: '肩宽',
  chest: '胸围|胸宽',
  waist: '腰围|腰宽',
  hip: '臀围|臀宽',
  length: '衣长|裙长',
  sleeve: '袖长',
  pants: '裤长',
  foot: '鞋内长|内长',
}
export function garmentReadings(raw: string): Partial<Fit> | undefined {
  const text = raw.normalize('NFKC')
  if (
    !/厘米|cm/i.test(text) ||
    /净体|身体|人体|身高|体重|建议|推荐|适穿|适合|模特|身材|净尺寸|净[胸腰臀]围|(?:我|本人|自身)的?\s*(?:[胸腰臀]围|肩宽|脚长)|英寸|毫米|\d\s*mm\b|inch/i.test(
      text,
    )
  )
    return
  const flat = /平铺|单面|半[腰胸臀]围|[胸腰臀]宽/.test(text)
  const around = /周长|一圈|成衣围度|[胸腰臀]围/.test(text)
  const fit: Partial<Fit> = {}
  for (const k of Object.keys(measureLabels) as Measure[]) {
    const pattern = new RegExp(
      `(?:${regions[k]})\\s*(?:[(:]?\\s*(?:厘米|cm)\\s*\\)?)?\\s*[:=]?\\s*(\\d{1,3}(?:\\.\\d+)?)`,
      'ig',
    )
    const found = [...text.matchAll(pattern)]
    if (found.length !== 1) continue
    const value = Number(found[0][1])
    const rest = text.slice((found[0].index ?? 0) + found[0][0].length)
    if (!value || value > 400 || /^(?:[.\d]|\s*(?:cm|厘米)?\s*[-~～至到/×*–—])/i.test(rest)) continue
    fit[k] = value
  }
  if (!Object.keys(fit).length) return
  fit.method =
    flat && around ? '未知' : flat ? '平铺宽度' : around || /成衣/.test(text) ? '成衣围度' : '未知'
  const shoulder = text.match(/正肩|落肩|插肩/g)
  if (shoulder?.length === 1) fit.shoulderType = shoulder[0] as Fit['shoulderType']
  return fit
}

export function withoutBudget(raw: string) {
  return raw
    .normalize('NFKC')
    .replace(/预算(?:是|为|在|不超过|上限)?\s*(?:¥|人民币|CNY|RMB)?\s*[\d,.]+\s*元?/gi, '')
}

export function yuanPrice(raw: string) {
  const text = raw.normalize('NFKC').replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1')
  if (/美元|美金|日元|港元|港币|台币|欧元|韩元|JPY|USD|HKD|EUR|\$|€/i.test(text)) return
  const found = [
    ...text.matchAll(
      /(?:¥|人民币|CNY|RMB)\s*(\d{1,8}(?:\.\d{1,2})?)(?![\d.])|(?<![\d.])(\d{1,8}(?:\.\d{1,2})?)\s*元/gi,
    ),
  ]
  if (found.length !== 1 || /\d\s*[-~至到]\s*\d|起售|元起/.test(text)) return
  const amount = Number(found[0][1] ?? found[0][2])
  return amount <= 10_000_000 ? amount : undefined
}
