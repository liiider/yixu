import { getProduct } from '../server/sources.ts'
import { photosFor } from '../src/services/contracts.ts'

// Manually checked against the product pages. Only the pixels go into the app.
// Regexes describe ordinary Chinese names and broad colour families, not a SKU.
const asket = [
  ['mens-t-shirt-white', '上装', /T恤|短袖上衣|T-shirt/i, /白/],
  ['mens-regular-jeans-mid-blue-wash', '下装', /牛仔裤/, /蓝/],
  ['womens-wool-skirt-black', '下装', /半身裙|半裙|短裙|西装裙|A字裙|裙子/, /黑/],
  ['mens-field-jacket-khaki-green', '外套', /夹克|外套|茄克|猎装|风衣/, /绿|橄榄/],
  ['womens-mock-neck-sweater-dark-brown-melange', '上装', /毛衣|针织衫|高领衫|羊毛衫/, /棕|褐|咖/],
  ['mens-hoodie-grey-melange', '上装', /卫衣|帽衫/, /灰/],
  ['mens-car-coat-dark-navy', '外套', /大衣|外套|风衣/, /藏青|蓝|海军/],
  ['mens-shorts-beige', '下装', /短裤|五分裤/, /米|卡其|沙色|浅驼/],
]
export const products = [
  ...asket.map(([slug, category, style, color]) => ({
    brand: 'ASKET',
    slug,
    url: `https://www.asket.com/en-fr/${slug}`,
    category,
    style,
    color,
  })),
  {
    brand: 'NIKE',
    slug: 'air-force-1',
    category: '鞋履',
    style: /鞋|Air Force/i,
    color: /白/,
    url: 'https://www.nike.com/t/air-force-1-07-mens-shoes-DZejrQoC/CW2288-111',
  },
  {
    brand: 'UNIQLO',
    slug: 'airism',
    category: '上装',
    style: /T恤|短袖上衣|T-shirt/i,
    color: /白/,
    size: 'M',
    url: 'https://www.uniqlo.com/us/en/products/E465185-000/00?colorDisplayCode=00&sizeDisplayCode=004',
    listingOnly: true,
  },
]

export async function acquire(browser, sample, photo) {
  const page = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 1280, height: 900 },
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(18000)
  try {
    if (photo && sample.brand === 'ASKET') {
      const product = await getProduct(sample.url)
      const image = photosFor(product, product.selected ?? 0).find((src) =>
        new URL(src).pathname.includes('thumbnail'),
      )
      if (!image || new URL(image).hostname !== 'images.asket.com') throw new Error('Flat lay unavailable')
      // Render the official garment photo in isolation, without title, URL or EXIF.
      await page.setContent(
        '<style>body{margin:0}img{display:block;width:auto;height:900px}</style><img alt=""/>',
      )
      const img = page.locator('img')
      await img.evaluate((el, url) => {
        el.src = url
      }, image)
      await page.waitForFunction(() => document.images[0].naturalWidth >= 240)
      // A progressively loaded image can report its dimensions before the hem
      // is visible. Wait for decoding so the test uses the whole garment.
      await img.evaluate((el) => el.decode())
      return await img.screenshot()
    }
    const res = await page.goto(sample.url, { waitUntil: 'domcontentloaded', timeout: 30000 })
    if (!res?.ok()) throw new Error('Listing unavailable')
    const heading = page.locator('h1:visible').first()
    await heading.waitFor()
    await page.waitForFunction(
      () =>
        document.fonts.status === 'loaded' &&
        Array.from(document.images).some(
          (el) =>
            el.complete &&
            el.width > 300 &&
            el.naturalWidth > 200 &&
            el.getBoundingClientRect().top < 800 &&
            el.getBoundingClientRect().bottom > 0,
        ),
    )
    if (sample.brand === 'NIKE') {
      const close = page
        .getByRole('button', { name: /^close( dialog| country selector| location modal)?$/i })
        .first()
      if (await close.isVisible()) await close.click()
      if (photo) {
        const shoe = page.locator('img[alt*="Air Force"]:visible').filter({ visible: true })
        const index = await shoe.evaluateAll((nodes) =>
          nodes.findIndex(
            (img) =>
              img.width >= 340 &&
              img.naturalWidth >= 340 &&
              img.getBoundingClientRect().left >= 0 &&
              img.getBoundingClientRect().left < 800,
          ),
        )
        if (index < 0) throw new Error('Shoe photo unavailable')
        const url = await shoe.nth(index).evaluate((el) => el.currentSrc)
        if (new URL(url).hostname !== 'static.nike.com') throw new Error('Unexpected image host')
        const only = await browser.newPage({
          viewport: { width: 1000, height: 900 },
          serviceWorkers: 'block',
        })
        try {
          await only.setContent(
            '<style>body{margin:0}img{display:block;width:auto;height:900px}</style><img alt=""/>',
          )
          await only.locator('img').evaluate((el, src) => {
            el.src = src
          }, url)
          await only.waitForFunction(() => document.images[0].naturalWidth >= 240, null, { timeout: 15000 })
          await only.locator('img').evaluate((el) => el.decode())
          return await only.locator('img').screenshot()
        } finally {
          await only.close()
        }
      }
    }
    if (sample.size)
      await page
        .getByText(/Size:\s*MEN M/i)
        .first()
        .waitFor({ timeout: 6000 })
    // Full real shop viewport. No titles, colour names or other text are added.
    return await page.screenshot({ animations: 'disabled' })
  } finally {
    await page.close()
  }
}
