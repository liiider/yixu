import { expect, test } from 'vitest'
import { newItem } from '../src/domain/defaults'
import { itemFromReading, readDescription, matchVariant } from '../src/domain/intake'
import { garmentReadings, yuanPrice } from '../src/domain/readings'
import { guessCategory, matchCatalogPiece } from '../src/services/contracts'
import { exampleLook } from './fixtures'

test('截图款号在本机核对品牌、颜色和品类，授权到期、有冲突或匹配不唯一时不用图', () => {
  const p = exampleLook.pieces[0]
  const item = itemFromReading(newItem(), { ...p, brand: exampleLook.author }, '商品截图')
  const date = '2026-02-12'
  expect(matchCatalogPiece([exampleLook], item, date)?.url).toBe(p.url)
  expect(matchCatalogPiece([exampleLook], { ...item, color: '柠檬黄' }, date)).toBeUndefined()
  expect(matchCatalogPiece([exampleLook], { ...item, brand: '另一个品牌' }, date)).toBeUndefined()
  expect(matchCatalogPiece([exampleLook], item, '2100-01-01')).toBeUndefined()
  const other = { ...exampleLook, pieces: [{ ...p, url: 'https://www.asket.com/no-match' }] }
  expect(matchCatalogPiece([exampleLook, other], item, date)).toBeUndefined()
})

test('一句话辨认单品、尺寸和现价，不把预算、成分或货号当成价格', () => {
  expect(readDescription('通勤想买深灰色宽松羊毛短外套 M码 699元，预算800元')).toMatchObject({
    name: '短外套',
    color: '深灰色',
    size: 'M',
    category: '外套',
    price: 699,
    cut: '宽松',
    scenes: ['通勤'],
  })
  expect(readDescription('黑色直筒西装裤 预算 300元')).toMatchObject({ category: '下装', color: '黑色' })
  expect(readDescription('白色衬衫，预算 300元')?.price).toBeUndefined()
  expect(readDescription('只有 1 件')).toBeUndefined()
  expect(readDescription('黑色连衣裙 38码')?.size).toBe('38')
  expect(readDescription('藏青色西装外套 100%羊毛')?.material).toBe('100%羊毛')
  expect(readDescription('白T恤')?.color).toBe('白色')
  expect(guessCategory('西装裤')).toBe('下装')
  expect(guessCategory('Sweatshirt')).toBe('上装')
  expect(guessCategory('Dress Shirt')).toBe('上装')
})
test('未指明量法不猜，不混合不同单位、价格或区间', () => {
  expect(garmentReadings('白衬衫，我的胸围96cm')).toBeUndefined()
  expect(garmentReadings('上装，我腰围78cm，平时穿M码')).toBeUndefined()
  expect(garmentReadings('适穿胸围96cm')).toBeUndefined()
  expect(garmentReadings('净尺寸 腰围82cm')).toBeUndefined()
  expect(garmentReadings('平铺胸宽56cm，身高176cm')).toBeUndefined()
  expect(garmentReadings('成衣胸围 112.5cm，正肩，肩宽46cm，衣长73cm')).toEqual({
    method: '成衣围度',
    shoulderType: '正肩',
    chest: 112.5,
    shoulder: 46,
    length: 73,
  })
  expect(garmentReadings('平铺胸宽 56 cm，衣长 72')).toMatchObject({ method: '平铺宽度', chest: 56 })
  for (const input of [
    '胸围112',
    '建议胸围110cm',
    '净体胸围 109 cm',
    '腰围 60~68cm',
    '身高175cm，胸围98cm',
    '胸围 112 cm，胸围 116cm',
  ])
    expect(garmentReadings(input)).toBeUndefined()
  expect(yuanPrice('¥1,299')).toBe(1299)
  for (const value of ['699', '699美元', '30-60元', '¥199 ¥129', 'JPY 300元', '12.345元'])
    expect(yuanPrice(value)).toBeUndefined()
})
test('补充标签时保留手工资料和已核对的实测，不把不同尺码的尺寸拼在一起', () => {
  const item = {
    ...newItem('上装'),
    name: '喜欢的衬衫',
    color: '象牙白',
    size: 'M',
    price: 500,
    evidence: '本人实测' as const,
    fit: { method: '成衣围度' as const, shoulderType: '正肩' as const, chest: 110 },
  }
  const extra = {
    name: '简约衬衫',
    color: '白色',
    price: 399,
    material: '棉',
    fit: { chest: 109, length: 72, method: '成衣围度' as const },
  }
  const result = itemFromReading(item, extra, '尺码表')
  expect(result).toMatchObject({ ...item, material: '棉' })
  expect(result.fit.length).toBeUndefined()
  expect(itemFromReading({ ...item, evidence: '图像推测' }, { ...extra, size: 'L' }, '尺码表').fit).toEqual(
    item.fit,
  )
  expect(
    itemFromReading(newItem(), { name: '皮鞋', category: '鞋履', color: '黑色', sku: 'GH20' }, '商品截图'),
  ).toMatchObject({
    source: { kind: '商品截图', sku: 'GH20' },
    status: '可穿',
    walk: false,
    rain: false,
  })
})
test('只自动匹配唯一且无冲突的官网款号和变体', () => {
  const variants = [
    { sku: 'A', size: 'M', color: '蓝' },
    { sku: 'B', size: 'L', color: '黑' },
  ]
  const item = { ...newItem(), size: 'L', color: '黑' }
  expect(matchVariant(variants, item)).toBe(1)
  expect(matchVariant(variants, { ...item, color: '白' })).toBe(-1)
  expect(matchVariant(variants, { ...item, source: { ...item.source, sku: 'A' } })).toBe(-1)
  expect(matchVariant([variants[1], variants[1]], item)).toBe(-1)
  expect(matchVariant(variants, newItem())).toBe(-1)
})
