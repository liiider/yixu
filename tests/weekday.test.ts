import { afterEach, expect, it, vi } from 'vitest'
import { createWeekday, parseWeekday, relevance, sourcePages, weekdayImage } from '../server/weekday'
import type { Features } from '../src/domain/looks'

const phrase: Features = { kind: '夹克', color: '灰', length: '短', shape: '宽松' }
const listing = 'https://www.weekday.com/en-ww/women/jackets-and-coats/jackets/'
const cdn = 'https://media.weekday.com/assets/003/01/02/'
const jpg = (i: number) => `${cdn}abc123${i}_xxl-1.jpg`
const frame = (n: number, role = 'Lookbook', angle = '1') => ({
  url: jpg(n),
  assetType: `StillMedia/${role}`,
  angleFacing: angle,
  isHero: n === 1,
})
const item = {
  sku: '1234567890',
  name: 'Cropped bomber jacket',
  brandName: 'Weekday',
  variantName: 'Grey Melange',
  url: '/en-ww/p/women/jackets-and-coats/jackets/cropped-jacket-grey-1234567890',
  media: {
    images: [
      frame(1),
      frame(2),
      frame(3, 'DescriptiveDetail'),
      frame(4, 'Lookbook', '7'),
      frame(5, 'DescriptiveStillLife'),
    ],
  },
}
const html = (products: unknown[], more = false) =>
  `<script type="application/json" id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { blocks: [{ listingPageData: { products, pagination: { limit: 40, offset: 0, totalProducts: more ? 52 : 30 } } }] } } })}</script>`
const link = `https://www.weekday.com${item.url}/`
afterEach(() => vi.unstubAllGlobals())
it('索引保留商品页中的长短和版型，省略版型的商品网址不会改变排序', () => {
  const row = parseWeekday(html([item]), listing).products[0]
  const score = (name: string) => relevance({ ...row, name }, phrase)
  expect(score('短款宽松夹克')).toBe(score('Oversized bomber jacket'))
  expect(score('宽松夹克')).toBeGreaterThan(score('夹克'))
  expect(score('修身夹克')).toBe(-1)
  expect(score('长款夹克')).toBe(-1)
})
it('从类别生成检索范围，主路径不预写裤鞋搭配，只读取同一色号的正面造型图', () => {
  expect(sourcePages(phrase)).toContain(listing)
  expect(sourcePages(phrase).join('')).not.toMatch(/jeans|shoe/)
  expect(sourcePages({ ...phrase, kind: '衬衫' }).join('')).toContain('/shirts')
  const parsed = parseWeekday(html([item], true), listing)
  expect(parsed.more).toBe(true)
  expect(parsed.products[0]).toMatchObject({
    url: link,
    sku: item.sku,
    color: item.variantName,
    flat: `${jpg(5)}?imwidth=768`,
    views: [`${jpg(2)}?imwidth=768`, `${jpg(1)}?imwidth=768`],
    source: listing,
  })
  expect(parseWeekday(html([item]), listing).more).toBe(false)
  expect(
    parseWeekday(html([{ ...item, media: { images: [frame(5, 'DescriptiveStillLife')] } }]), listing)
      .products[0].views,
  ).toEqual([])
})
it('不采用错误款号与跨站资源，拒绝畸形输入、登录页和不支持的图片地址', () => {
  const invalid = [
    { ...item, sku: '9876543210' },
    { ...item, url: 'https://somewhere.example/1234567890' },
    { ...item, media: { images: [{ ...frame(1), url: 'https://example.com/secret.jpg' }] } },
  ]
  expect(parseWeekday(html(invalid), listing).products).toHaveLength(0)
  expect(() => parseWeekday('<title>Access denied</title>', listing)).toThrow()
  expect(() => parseWeekday('<script id="__NEXT_DATA__">[]</script>', listing)).toThrow()
  for (const v of [
    'http://media.weekday.com/assets/003/e.jpg',
    `${jpg(1)}?token=b`,
    'https://example.com/asset.jpg',
    'https://user@media.weekday.com/assets/3.jpg',
    'https://media.weekday.com/login/1.jpg',
  ])
    expect(weekdayImage(v)).toBe(false)
})
it('请求按品类合并，先看官方链接的所选款色，不会混入长大衣和白色夹克', async () => {
  const fetcher = vi.fn(
    async (url: URL) =>
      new Response(
        html(
          url.href === listing
            ? [
                item,
                {
                  ...item,
                  name: 'Long Coat',
                  sku: '1111111111',
                  url: item.url.replace(item.sku, '1111111111'),
                },
                {
                  ...item,
                  variantName: 'White',
                  sku: '2222222222',
                  url: item.url.replace(item.sku, '2222222222'),
                },
              ]
            : [],
        ),
      ),
  )
  vi.stubGlobal('fetch', fetcher)
  const catalog = createWeekday()
  const [hits, duplicate] = await Promise.all([catalog.find(phrase), catalog.find(phrase)])
  expect(hits).toHaveLength(1)
  expect(duplicate).toEqual(hits)
  expect(fetcher.mock.calls.length).toBe(sourcePages(phrase).length)
  const product = await catalog.product(link)
  expect(product).toMatchObject({ sku: item.sku, url: link, color: item.variantName })
  for (const url of [
    `https://fake.example${item.url}`,
    `${link}?color=white`,
    link.replace('grey', 'blue'),
    link.replace(item.sku, '3333333333'),
  ]) {
    await expect(catalog.product(url)).rejects.toThrow()
  }
})
it('来源失败不伪造照片，也不记成没有匹配款式', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 403 })),
  )
  await expect(createWeekday().find(phrase)).rejects.toThrow(/图册/)
})
