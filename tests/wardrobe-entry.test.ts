import { expect, test } from 'vitest'
import { verifiedVision } from '../server/extraction'
import { extractProduct } from '../server/sources'
import { initialData, newItem } from '../src/domain/defaults'
import { itemFromReading, matchVariant, readDescription } from '../src/domain/intake'
import { parseListing, splitGarments, productShare, safeProductLink } from '../src/domain/listing'
import { duplicates, mergeItems } from '../src/domain/wardrobe'
import { extractForeground } from '../src/services/foreground'
import { toProduct, verifiedModel, findMatch } from '../src/services/contracts'
import { variantConflict } from '../src/domain/identity'
import { closestColor } from '../src/services/colors'

test('改掉已核对的款色和尺码时停用原商品图片，白色与 White 等价', () => {
  const url = 'https://www.asket.com/test'
  const image = 'https://images.asket.com/mock.jpg'
  const product = {
    url,
    name: 'T-shirt',
    brand: 'ASKET',
    checked: new Date().toISOString(),
    images: [image],
    variants: [{ sku: 'WHI-M', color: 'White', size: 'M', gallery: [image] }],
  }
  const first = toProduct(product, 0, 0)
  const saved = {
    ...first,
    color: '白色',
    size: 'm',
    source: {
      ...first.source,
      verified: true,
      modelColor: 'White',
      modelSku: 'WHI-M',
      modelCategory: first.category,
      modelUrl: image,
    },
  }
  expect(verifiedModel(saved)).toBe(image)
  expect(findMatch(product, saved)).toBe(0)
  for (const changed of [
    { ...saved, color: '蓝色' },
    { ...saved, size: 'L' },
    { ...saved, brand: '别家' },
  ]) {
    expect(variantConflict(changed)).toBe(true)
    expect(verifiedModel(changed)).toBeUndefined()
    expect(findMatch(product, changed)).toBe(-1)
  }
})

test('仅靠点选大类与估算颜色不判成同一件，确有款号时仍提醒', () => {
  const a = { ...newItem('外套'), name: '外套', color: '黑色', brand: '衣序' }
  const b = { ...a, id: 'coat-two' }
  expect(duplicates({ ...initialData(), items: [a] }, b)).toHaveLength(0)
  const source = { ...a.source, sku: 'SC-D22' }
  expect(duplicates({ ...initialData(), items: [{ ...a, source }] }, { ...b, source })).toHaveLength(1)
})

test('低亮度下区分靛蓝牛仔、深咖面料与中性色', () => {
  expect(closestColor(27, 36, 56)).toBe('靛蓝')
  expect(closestColor(65, 47, 38)).toBe('深咖')
  expect(closestColor(58, 61, 66)).toBe('炭灰')
  expect(closestColor(19, 20, 21)).toBe('黑色')
})

test('购物分享的标题和链接在本机分开，去掉跟踪字段、短口令和订单资料', () => {
  const share = productShare(
    '【淘宝】「优衣库 深蓝色直筒牛仔裤 M码」 https://item.taobao.com/item.htm?id=123&utm_source=test&token=private#x 点击链接打开',
  )
  expect(share).toMatchObject({
    address: 'https://item.taobao.com/item.htm?id=123',
    reading: { name: '直筒牛仔裤', category: '下装', color: '深蓝色', size: 'M', brand: '优衣库' },
  })
  expect(JSON.stringify(share)).not.toMatch(/private|utm|点击/)
  expect(productShare('浅灰毛衣')).toBeUndefined()
  expect(productShare('https://www.asket.com/product?variant=1')).toMatchObject({
    address: 'https://www.asket.com/product?variant=1',
  })
  for (const url of [
    'https://example.com/orders/1234',
    'https://a:b@www.asket.com/product',
    'https://localhost/path',
    'https://127.0.0.1/path',
    'https://example.com/login?t=1',
    'http://www.asket.com/a',
    'https://example.com/my/account',
    'https://example.com/%6frder/123',
  ]) {
    expect(safeProductLink(url)).toBeUndefined()
  }
})
test('提取截图可见的商品行，不收集订单、地址和折扣广告', () => {
  const result = parseListing(
    '品牌：衣序\n轻薄 蓝色 牛 津 纺 衬 衫\n货号：XY-2048\n颜色：浅 蓝 色    尺码：M\n到手价 ￥299.00\n原价 399元\n满100元减10元\n收件人 王女士\n电话 13800000000\n订单编号 24455',
  )
  expect(result).toMatchObject({
    category: '上装',
    name: '牛津纺衬衫',
    sku: 'XY-2048',
    brand: '衣序',
    size: 'M',
    color: '浅蓝色',
    price: 299,
  })
  expect(JSON.stringify(result)).not.toMatch(/王女士|13800000000|24455|399/)
  expect(parseListing('商品详情\n请先登录\n订单号 12345\n¥88')).toBeUndefined()
  expect(parseListing('黑色外套\n原价 499元\n运费 ¥12')?.price).toBeUndefined()
  expect(parseListing('高腰阔腿裤\n¥199 ¥129')?.price).toBeUndefined()
  expect(parseListing('浅灰西装外套\n售价 ¥1,299.00')?.price).toBe(1299)
  expect(parseListing('ASKET White T-Shirt\nSKU: TEE-MA-WHI')?.sku).toBe('TEE-MA-WHI')
  expect(parseListing('灰色针织衫\nM L XL\nS M L')?.size).toBeUndefined()
  expect(parseListing('UNIQLO\nWhite Oxford Shirt\nSize: XL\nSKU: UQ-111\n$49.90')).toMatchObject({
    category: '上装',
    name: '牛津纺衬衫',
    brand: 'UNIQLO',
    size: 'XL',
    sku: 'UQ-111',
    color: '白色',
  })
  expect(parseListing('UNIQLO\nWhite Oxford Shirt\nSize: XL\nSKU: UQ-111\n$49.90')?.price).toBeUndefined()
})
test('截图列出多种款色时只读选中项，不把颜色列表第一项当已选', () => {
  expect(parseListing('经典衬衫\n颜色分类：黑色 / 白色 / 米白\n尺码：S M L')?.color).toBeUndefined()
  expect(parseListing('基础衬衫 白色 黑色\n已选：黑色，M码\n售价 ¥199')).toMatchObject({
    color: '黑色',
    size: 'M',
    price: 199,
  })
  expect(parseListing('White / Grey T-Shirt\nColors: White / Grey')?.color).toBeUndefined()
  expect(parseListing('基础针织衫\n颜色：黑色、白色\n已选：白色 L\n尺码：S M L')).toMatchObject({
    color: '白色',
    size: 'L',
  })
  expect(parseListing('已选：浅蓝色\n到手价 ¥299', true)).toMatchObject({ color: '浅蓝色', price: 299 })
  expect(parseListing('已选：浅蓝色\n到手价 ¥299')).toBeUndefined()
  expect(parseListing('已选：蓝色\n尺码 42\n价格 ¥400', true)).toMatchObject({
    color: '蓝色',
    size: '42',
    price: 400,
  })
})
test('官网商品组的主款元数据不会复制到不同变体，能辨别明确的相对链接', () => {
  const product = extractProduct(
    'https://www.asket.com/b?variant=2',
    `
  <meta property="product:price:amount" content="200">
  <meta property="product:price:currency" content="CNY">
  <script type="application/ld+json">{"@type":"ProductGroup","name":"T-shirt","hasVariant":[
   {"sku":"A","color":"White","url":"/a","offers":{"priceCurrency":"CNY","price":199}},
   {"sku":"B","color":"Black","url":"/b?variant=2"}
  ]}</script>`,
  )
  expect(product.variants[0].price).toBe(199)
  expect(product.variants[1].price).toBeUndefined()
  expect(product.selected).toBe(1)
})
test('分散的多件中文买家描述和英文分享标题都按单件拆开', () => {
  expect(splitGarments('White T-Shirt, Black jeans, Navy sneakers').map((i) => i.category)).toEqual([
    '上装',
    '下装',
    '鞋履',
  ])
  expect(splitGarments('蓝色衬衣和黑色牛仔裤、白球鞋').map((i) => i.category)).toEqual([
    '上装',
    '下装',
    '鞋履',
  ])
})
test('同一次点选整理多件衣物，价格和标码紧跟各自的款式，保留成衣读数', () => {
  expect(splitGarments('米白衬衫，M码，299元，靛蓝牛仔裤和一双黑色德训鞋')).toMatchObject([
    { name: '衬衫', price: 299, size: 'M', color: '米白' },
    { name: '牛仔裤', category: '下装', color: '靛蓝' },
    { name: '德训鞋', category: '鞋履', color: '黑色' },
  ])
  expect(splitGarments('浅蓝衬衣，成衣胸围112cm，衣长73cm，价格 399元，预算700元')).toMatchObject([
    { name: '衬衣', fit: { chest: 112, length: 73 }, price: 399 },
  ])
  expect(readDescription('深灰色短款羽绒服')?.category).toBe('外套')
  expect(readDescription('米色针织连衣裙')?.category).toBe('连体装')
  expect(readDescription('深蓝色棒球服')?.category).toBe('外套')
  expect(readDescription('纯白帆布鞋 38码')?.category).toBe('鞋履')
})
test('同款同色才建议合并，保留本人数据和在用的图片，补齐空白信息和来源', () => {
  const now = new Date().toISOString()
  const old = {
    ...newItem('上装'),
    name: '白色衬衫',
    brand: 'ABC',
    color: '白色',
    size: 'M',
    price: 230,
    photo: 'data:image/png;base64,YWJj',
    status: '待洗' as const,
    reference: true,
    rain: true,
    warmth: '保暖' as const,
    fit: { method: '成衣围度' as const, shoulderType: '正肩' as const, chest: 111 },
    evidence: '本人实测' as const,
    source: {
      kind: '官网' as const,
      sku: 'A01',
      provider: 'abc.com',
      url: 'https://abc.com/shirt',
      at: now,
      verified: true,
      photoKind: '单品照' as const,
    },
  }
  const extra = itemFromReading(
    newItem(),
    {
      name: '衬衫',
      category: '上装',
      color: '白',
      size: 'M',
      sku: 'A01',
      brand: 'abc',
      price: 499,
      material: '100%棉',
      fit: { chest: 113, method: '成衣围度' },
    },
    '商品截图',
  )
  const data = { ...initialData(), items: [old] }
  expect(duplicates(data, extra)).toHaveLength(1)
  expect(duplicates(data, { ...extra, brand: 'Other' })).toHaveLength(0)
  expect(duplicates(data, { ...extra, size: 'L' })).toHaveLength(0)
  expect(duplicates(data, { ...extra, color: '蓝色' })).toHaveLength(0)
  expect(duplicates(data, { ...extra, source: { ...extra.source, sku: 'B02' } })).toHaveLength(0)
  expect(duplicates(data, { ...extra, source: { ...extra.source, sku: undefined } })).toHaveLength(1)
  const merged = mergeItems(data, extra, old).items[0]
  expect(merged).toMatchObject({
    ...old,
    material: '100%棉',
    source: { ...old.source, proofs: ['商品截图'] },
  })
  expect(data.items[0].material).toBe('')
})
test('未通过自动抓取的链接可与截图相互补充，但不能冒充官网标注', () => {
  const item = newItem()
  const source = { ...item.source, kind: '商品链接' as const, url: 'https://example.com/goods/111' }
  const next = itemFromReading(
    { ...item, source },
    { name: '衬衣', category: '上装', brand: '衣序', sku: 'S-1', size: 'M', color: '蓝色' },
    '商品截图',
  )
  expect(next.source).toMatchObject({ kind: '商品截图', sku: 'S-1', url: source.url, proofs: ['商品链接'] })
  expect(next.evidence).toBe('图像推测')
  expect(next.source.imported).toBeUndefined()
  const saved = { ...next, source: { ...next.source, verified: true } }
  expect(itemFromReading(saved, { category: '鞋履', price: 900, care: '干洗', size: 'L' }, '吊牌')).toEqual(
    saved,
  )
  expect(itemFromReading(saved, { sku: 'S-2', material: '100%棉' }, '水洗标')).toEqual(saved)
})
test('优先匹配唯一的中英文同色同码，不能跨变体套用图或重复价', () => {
  const url = 'https://www.asket.com/test'
  const model = 'https://images.asket.com/model.jpg'
  const product = extractProduct(
    url,
    `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Product',
      name: 'Oxford Shirt',
      sku: 'S1',
      color: 'White',
      image: model,
      offers: [
        { sku: 'S-M', size: 'M', price: 299, priceCurrency: 'CNY' },
        { sku: 'S-L', size: 'L', price: 399, priceCurrency: 'CNY' },
      ],
    })}</script>`,
  )
  expect(product.variants).toHaveLength(2)
  const next = { ...newItem(), size: 'l', color: '白色' }
  expect(matchVariant(product.variants, next)).toBe(1)
  expect(toProduct(product, 1, -1)).toMatchObject({
    price: 399,
    size: 'L',
    source: { imageUrl: model, sku: 'S-L' },
  })
  expect(matchVariant(product.variants, { ...next, size: '' })).toBe(-1)
})
test('拒绝把登录页、地区跳转、平台首页标题当成上衣', () => {
  for (const title of [
    'Access Denied',
    '登录 - 购物',
    'UNIQLO',
    'Just a moment...',
    'Page Not Found',
    '请选择地区',
  ]) {
    expect(() =>
      extractProduct('https://www.uniqlo.com/t', `<meta property="og:title" content="${title}">`),
    ).toThrow()
  }
})
test('模型不能把裸图猜测当成印刷信息，也不能保存不受支持的备注、姓名和订单', () => {
  const guess = verifiedVision({
    kind: '穿搭照',
    items: [
      {
        name: '外套',
        category: '外套',
        brand: '猜的',
        sku: '12345678901',
        size: 'M',
        color: '浅灰',
        material: '羊绒',
        care: '干洗',
        cut: '修身',
        scenes: ['聚餐'],
        crop: { x: 0, y: 0, w: 1, h: 1 },
      },
    ],
    note: '电话 13800000000',
  })
  expect(guess).toEqual({ kind: '穿搭照', items: [{ name: '外套', category: '外套', color: '浅灰' }] })
  const read = verifiedVision({
    kind: '商品截图',
    items: [
      {
        name: '衬衫',
        brand: 'ABC',
        sku: 'AB123',
        material: '亚麻',
        size: 'L',
        labelQuote: 'ABC 衬衫 货号AB123 尺码 L',
      },
    ],
  })
  expect(read.items[0]).toEqual({ name: '衬衫', brand: 'ABC', sku: 'AB123', size: 'L' })
  const list = verifiedVision(
    { items: [{ name: '衬衣', price: 599, priceQuote: '599元' }] },
    '衬衣，原价599元，折后299元',
  )
  expect(list.items[0].price).toBeUndefined()
})

function flat(width: number, height: number, box: [number, number, number, number], noise = false) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const filled = x >= box[0] && x < box[2] && y >= box[1] && y < box[3]
      data.set(
        filled ? [28, 44, 90, 255] : noise && x % 2 ? [55, 50, 33, 255] : [248, 248, 248, 255],
        (y * width + x) * 4,
      )
    }
  return data
}
test('浅底藏青单品只去除与边缘连通的背景，复杂背景和整幅同色保留原图', () => {
  const data = flat(120, 140, [20, 32, 91, 111])
  data.set([248, 248, 248, 255], (60 * 120 + 50) * 4)
  const result = extractForeground(data, 120, 140)
  expect(result?.color).toBe('藏青')
  expect(result?.pixels[3]).toBe(0)
  expect(result?.pixels[(60 * 120 + 50) * 4 + 3]).toBe(255)
  expect(data[3]).toBe(255)
  expect(result?.bounds).toEqual({ x: 20, y: 32, w: 71, h: 79 })
  expect(extractForeground(flat(120, 140, [0, 0, 120, 140]), 120, 140)).toBeUndefined()
  expect(extractForeground(flat(120, 140, [20, 32, 91, 111], true), 120, 140)).toBeUndefined()
})
test('贴近一侧的针织衫和分开的两只鞋也能去白底，裁掉邻图边角', () => {
  const knit = flat(120, 140, [24, 10, 112, 140])
  expect(extractForeground(knit, 120, 140)?.bounds).toEqual({ x: 24, y: 10, w: 88, h: 130 })
  const pair = flat(160, 160, [21, 24, 140, 71])
  for (let x = 21; x < 140; x++) {
    pair.set([40, 43, 44, 255], 4 * x)
    for (let y = 89; y < 136; y++) pair.set([28, 44, 90, 255], (y * 160 + x) * 4)
  }
  expect(extractForeground(pair, 160, 160)?.bounds).toEqual({ x: 21, y: 24, w: 119, h: 112 })
})
