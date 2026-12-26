import { expect, test } from 'vitest'
import { extractProduct, parseEditorial, parseOpen, trustedProduct, freshCache } from '../server/sources'
import {
  exactLook,
  type BrandLook,
  toProduct,
  photosFor,
  findMatch,
  renewProduct,
  cleanProductUrl,
} from '../src/services/contracts'
import { catalog, confirmBasic } from '../src/domain/defaults'

const url = 'https://www.asket.com/en-fr/mens-t-shirt-white'
const image = 'https://images.asket.com/products/t.png'
test('更新官网图集保留用户改动，不跨款复用过期上身图', () => {
  const checked = new Date().toISOString()
  const product = {
    url,
    name: 'Target',
    brand: 'Brand',
    checked,
    variants: [{ sku: 'sku', color: 'Blue', gallery: [image], price: 350, currency: 'CNY' }],
    images: [image],
  }
  const first = toProduct(product, 0, 0)
  const original = {
    ...first,
    name: '自己的上衣',
    price: 290,
    color: '蓝',
    care: '冷水洗',
    photo: 'data:image/png;base64,YWJj',
    fit: { ...first.fit, chest: 100 },
    source: { ...first.source, modelUrl: `${image}?retired` },
  }
  const next = renewProduct(original, product)
  expect(next).toMatchObject({
    id: first.id,
    name: '自己的上衣',
    care: '冷水洗',
    color: '蓝',
    price: 290,
    fit: { chest: 100 },
    photo: original.photo,
  })
  expect(next?.source.modelUrl).toBeUndefined()
  expect(next?.source.priceLabel).toBe('350 CNY')
  expect(renewProduct(original, { ...product, variants: [{ sku: 'sku', color: 'Red' }] })).toBeUndefined()
  expect(renewProduct(original, { ...product, variants: [{ sku: 'changed' }] })).toBeUndefined()
  expect(cleanProductUrl(`${url}?variant=12&token=test&utm_campaign=x#offer`)).toBe(`${url}?variant=12`)
})
test('独立的官网主款不被第一个变体覆盖', () => {
  const product = extractProduct(
    url,
    '<script type="application/ld+json">' +
      JSON.stringify({
        '@type': 'ProductGroup',
        name: 'Tee',
        sku: 'TEE-WHI',
        image: [image],
        offers: { price: 50, priceCurrency: 'EUR' },
        hasVariant: [{ sku: 'TEE-GRY', image: [`${image}?grey`], color: 'Grey' }],
      }) +
      '</script>',
  )
  expect(toProduct(product, 0, -1).source).toMatchObject({ sku: 'TEE-WHI', imageUrl: image })
  expect(toProduct(product, 1, -1).source).toMatchObject({ sku: 'TEE-GRY', imageUrl: `${image}?grey` })
  expect(photosFor(product, 1)).toEqual([`${image}?grey`])
  const owned = toProduct(product, 1, -1)
  expect(findMatch(product, owned)).toBe(1)
  expect(findMatch(product, { ...owned, source: { ...owned.source, sku: 'retired' } })).toBe(-1)
  expect(findMatch({ ...product, url: `${url}-other` }, owned)).toBe(-1)
})
test('官网解析按款号和变体保留图片、颜色、标价和币种', () => {
  const data = extractProduct(
    url,
    '<script type="application/ld+json">' +
      JSON.stringify({
        '@type': 'ProductGroup',
        name: 'The T-Shirt',
        brand: { name: 'ASKET' },
        image: [image],
        hasVariant: [
          {
            '@type': 'Product',
            sku: 'WHITE-M',
            size: 'M',
            color: 'White',
            offers: { price: '50.00', priceCurrency: 'EUR' },
          },
        ],
      }) +
      '</script>',
  )
  expect(data.images).toEqual([image])
  expect(data.variants[0]).toMatchObject({ sku: 'WHITE-M', color: 'White', price: 50, currency: 'EUR' })
  const item = toProduct(data, 0, 0)
  expect(item.price).toBeUndefined()
  expect(item.source.priceLabel).toContain('EUR')
  expect(item.size).toBe('M')
})
test('开放图谱兜底，去除未知来源图片；不执行网页脚本', () => {
  const p = extractProduct(
    'https://www.uniqlo.com/us/en/products/G1',
    '<meta property="og:title" content="Shirt &amp; top"/><meta content="https://untrusted.invalid/i" property="og:image"/><script type="application/ld+json">{</script>',
  )
  expect(p.name).toBe('Shirt & top')
  expect(p.images).toEqual([])
  expect(() => extractProduct(url, '<html>Access denied</html>')).toThrow()
})
test.each([
  'https://127.0.0.1/private',
  'https://www.asket.com.evil.example/a',
  'http://www.asket.com/a',
  'https://user@www.asket.com/test',
  'https://www.asket.com:9000/test',
])('拒绝非公开品牌来源 %s', (u) => expect(() => trustedProduct(u)).toThrow())
test('只使用有出处与许可的展示条目，不把时尚新闻当作模特素材', () => {
  const news = parseEditorial(
    '<rss><channel><item><title>Outerwear &amp; styles</title><category>Fashion</category><link>https://www.vogue.com/article/coats</link><pubDate>Tue, 01 Dec 2026 10:10:00 GMT</pubDate></item><item><title>Unset</title></item></channel></rss>',
  )
  expect(news[0].title).toBe('Outerwear & styles')
  expect(news[0]).not.toHaveProperty('image')
  expect(
    parseOpen({ results: [{ title: 'Test', license: 'by-nc', creator: 'user', thumbnail: image }] }),
  ).toEqual([])
})
test('整套款号、来源、配色都一致且未过期才关联品牌模特图', () => {
  const items = catalog.slice(0, 4).map((i, k) => ({
    ...confirmBasic(i),
    source: {
      kind: '官网' as const,
      at: new Date().toISOString(),
      provider: 'ASKET',
      sku: `a${k}`,
      url,
      verified: true,
    },
  }))
  const model: BrandLook = {
    title: 'Fall',
    author: 'ASKET',
    url,
    image,
    id: 'fall',
    scene: '通勤',
    license: '允许应用内展示',
    expires: '2027-01-01',
    updated: '2026-12-21',
    pieces: items.map((i) => ({
      name: i.name,
      category: i.category,
      sku: i.source.sku,
      url,
      color: i.color,
      image,
    })),
  }
  expect(exactLook([model], items, '2026-12-26')).toEqual(model)
  expect(exactLook([model], items.slice(1), '2026-12-26')).toBeUndefined()
  expect(exactLook([model], items, '2027-01-02')).toBeUndefined()
  expect(
    exactLook(
      [model],
      items.map((i) => ({ ...i, color: '粉色' })),
      '2026-12-26',
    ),
  ).toBeUndefined()
})
test('刷新合并并发，断网返回有时限的上次成功结果，过期不误报最新', async () => {
  let count = 0
  const read = freshCache(
    async () => {
      if (++count > 1) throw new Error('offline')
      return ['ok']
    },
    100,
    300,
  )
  const [a, b] = await Promise.all([read(10), read(11)])
  expect(a).toEqual(b)
  expect(count).toBe(1)
  expect((await read(120)).stale).toBe(true)
  await expect(read(400)).rejects.toThrow()
})
