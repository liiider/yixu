import { afterEach, expect, it, vi } from 'vitest'
import { parseCos, createCatalog, cosImage } from '../server/brand-catalog'
import type { Features } from '../src/domain/looks'
const page = 'https://www.cos.com/en-ww/men/coats-and-jackets/grey'
const target: Features = { kind: '夹克', color: '灰', length: '短', shape: '宽松' }
const asset = 'https://media.cos.com/assets/001/ad/b1/'
const item = {
  categoryUri: 'men/menswear/coatsjackets/bomberjackets',
  uri: 'boxy-bomber-jacket-grey-1234567890',
  sku: '1234567890',
  name: 'BOXY BOMBER JACKET',
  variantName: 'GREY',
  images: [
    {
      src: `${asset}portrait.jpg`,
      angleFacing: '1',
      imageType: 'StillMedia/Lookbook',
      mediaIsHeroText: 'False',
    },
    { src: `${asset}detail.jpg`, angleFacing: '1', imageType: 'StillMedia/DescriptiveDetail' },
    { src: `${asset}back.jpg`, angleFacing: '7', imageType: 'StillMedia/Lookbook' },
    { src: `${asset}front.jpg`, angleFacing: '1', imageType: 'StillMedia/DescriptiveStillLife' },
  ],
}
const html = (items: unknown[]) =>
  `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { blocks: [{ initialResult: { items } }] } } })}</script>`
const product =
  'https://www.cos.com/en-ww/men/menswear/coatsjackets/bomberjackets/product/boxy-bomber-jacket-grey-1234567890'
afterEach(() => vi.unstubAllGlobals())
it('逐条核对 COS 公开分类页，忽略非造型、跨域、款号不一致和后背图', () => {
  expect(
    parseCos(
      html([
        item,
        { ...item, sku: '9999999999' },
        { ...item, categoryUri: '../account' },
        { ...item, images: [{ ...item.images[0], src: 'https://bad.example/portrait.jpg' }] },
      ]),
      page,
    ),
  ).toEqual([
    {
      url: product,
      source: page,
      sku: item.sku,
      name: item.name,
      color: 'GREY',
      brand: 'COS',
      views: [`${asset}portrait.jpg?imwidth=768`],
      flat: `${asset}front.jpg?imwidth=768`,
    },
  ])
  expect(cosImage(`${asset}front.jpg?imwidth=768`)).toBe(true)
  expect(cosImage(`${asset}front.jpg?redirect=1`)).toBe(false)
})
it('按主色生成目录请求，某个来源不可用时仍能搜索，并能按链接核对所选款色', async () => {
  const network = vi.fn(async (url: URL) =>
    url.href === page
      ? new Response(
          html([
            item,
            { ...item, sku: '2222222222', uri: 'boxy-jacket-grey-2222222222', variantName: 'SAGE GREEN' },
          ]),
        )
      : new Response('', { status: 403 }),
  )
  vi.stubGlobal('fetch', network)
  const catalog = createCatalog()
  const result = await catalog.find(target)
  expect(result.map((p) => p.sku)).toEqual([item.sku])
  expect(await catalog.product(product)).toEqual(result[0])
  await expect(catalog.product(product.replace(item.uri, 'boxy-jacket-grey-2222222222'))).rejects.toThrow(
    /颜色/,
  )
  await expect(catalog.product(`${product}?color=green`)).rejects.toThrow()
  await expect(catalog.product(product.replace('/men/', '/else/'))).rejects.toThrow()
  expect(network.mock.calls.find((x) => x[0].href === page)).toBeTruthy()
  expect(network.mock.calls.every((x) => !x[0].href.includes('/product/'))).toBe(true)
})
it('不同图册各自保留靠前的候选，单个来源不能挤掉其余品牌', async () => {
  const entries = Array.from({ length: 12 }, (_, i) => ({
    ...item,
    uri: `boxy-bomber-jacket-grey-${2234567890 + i}`,
    sku: String(2234567890 + i),
  }))
  const weekday = entries.slice(0, 7).map((p) => ({
    name: 'Grey Jacket',
    brandName: 'Weekday',
    sku: p.sku,
    variantName: 'Dark Grey',
    url: `/en-ww/p/women/jackets-and-coats/jackets/jacket-${p.sku}/`,
    media: {
      images: [
        {
          url: 'https://media.weekday.com/assets/001/photo.jpg',
          assetType: 'StillMedia/Lookbook',
          angleFacing: '1',
        },
      ],
    },
  }))
  const html2 = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { blocks: [{ listingPageData: { products: weekday } }] } } })}</script>`
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL) => new Response(url.hostname === 'www.weekday.com' ? html2 : html(entries))),
  )
  const rows = await createCatalog().find(target)
  expect(rows.filter((p) => p.brand === 'Weekday')).toHaveLength(5)
  expect(rows.filter((p) => p.brand === 'COS')).toHaveLength(5)
  expect(rows[0].brand).toBe('COS')
})
