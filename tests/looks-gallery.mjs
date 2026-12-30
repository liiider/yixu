// Serve only a completed, private experiment on loopback. No account, preference or vote storage.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import { lookPhotoSchema, pieceLabel } from '../src/domain/looks.ts'
import { secureUrl } from '../src/domain/schema.ts'

const run = process.argv[2]
if (!/^run-\d{13}$/.test(run)) throw new Error('Pass the completed local run directory name.')
const folder = `.local/mvp-looks/${run}/`
const read = async (name) => JSON.parse(await readFile(`${folder + name}.json`, 'utf8'))
const summary = z
  .object({
    product: secureUrl,
    photos: z
      .array(
        z.object({
          tag: z.enum(['A', 'B', 'C']),
          source: lookPhotoSchema,
          labels: z.array(z.string().max(128)).max(5),
          status: z.string().max(32),
          tip: z.string().max(450),
        }),
      )
      .min(1)
      .max(3),
  })
  .parse(await read('result'))
const verification = await read('verification')
if (verification.issues.length || verification.trial !== summary.photos.length)
  throw new Error('Incomplete run')
const { photos, product } = summary
const main = 'http://127.0.0.1:4826/?looks'
const html = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const outbound = (href, text) =>
  `<a target="_blank" rel="noreferrer" href="${html(href)}">${html(text)} ↗</a>`

const css = await readFile(new URL('./looks-gallery.css', import.meta.url), 'utf8')
function layout(content) {
  return `<!DOCTYPE html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>衣序 · 灰色短夹克</title><style>${css}</style><main>${content}</main></html>`
}
function nav(title, action) {
  return `<header><h1>衣序</h1><span>${title}</span>${action}</header>`
}
function gallery() {
  const items = photos
    .map(({ tag, source }, index) => {
      const next = photos[(index + 1) % photos.length].tag
      return (
        '<article id="photo-' +
        tag +
        '"><a class="portrait" href="/' +
        tag +
        '" aria-label="查看 ' +
        tag +
        ' 的对照"><img src="/' +
        tag +
        '.jpg" alt="造型 ' +
        tag +
        '"></a>' +
        '<footer><b>' +
        tag +
        '</b>' +
        outbound(source.url, source.author) +
        '<a class="compare" href="/' +
        tag +
        '">看衣橱对照 →</a>' +
        '<a class="next" href="#photo-' +
        next +
        '" aria-label="下一张 ' +
        next +
        '">→</a></footer></article>'
      )
    })
    .join('')
  return layout(
    nav('灰色短夹克', '<span class="right">先看照片，挑想穿的，也可以一张都不选。</span>') +
      '<section class="gallery">' +
      items +
      '</section>' +
      '<div class="lower"><span>相似穿法 · 品牌原图</span><a href="' +
      main +
      '">从自己的衣服开始 ↗</a></div>',
  )
}
function compare({ tag, source, labels, status, tip }) {
  const link = `${main}#${new URLSearchParams({ product, reference: source.image })}`
  const parts = source.pieces
    .map((piece, i) => {
      const own = labels[i]
      return `<div class="row"><span>${html(pieceLabel(piece))}</span><strong>${html(own.startsWith('还差') ? '缺件' : own)}</strong></div>`
    })
    .join('')
  const sequence = photos
    .map((p) => `<a ${p.tag === tag ? 'aria-current="page"' : ''} href="/${p.tag}">${p.tag}</a>`)
    .join('')
  return layout(
    nav('灰色短夹克', `<a class="right" href="/#photo-${tag}">← 只看照片</a>`) +
      '<section class="detail"><img class="detail-photo" src="/' +
      tag +
      '.jpg" alt="原图 ' +
      tag +
      '">' +
      '<div class="description"><div class="series">' +
      sequence +
      '</div>' +
      '<h2>' +
      html(status) +
      '</h2><p>固定测试衣橱 · 10 件 · 待真人验证</p>' +
      '<div class="rows"><div class="row"><span>照片中</span><span>测试衣橱</span></div>' +
      parts +
      '</div>' +
      '<p class="tip">' +
      html(tip) +
      '</p><a class="primary" href="' +
      html(link) +
      '">用我的衣橱对照这张 →</a>' +
      '<p class="small">沿用原夹克链接，重新核对同一张图。不会把测试衣物加入你的衣橱。</p>' +
      '<p class="evidence">' +
      outbound(source.url, `${source.author} · ${source.sku}`) +
      outbound(source.image, '原图') +
      '<a href="/look-' +
      tag +
      '.png">实测截图 ↗</a></p>' +
      '</div></section>',
  )
}

const pages = new Map([['/', gallery()]])
const assets = new Map()
for (const p of photos) {
  pages.set(`/${p.tag}`, compare(p))
  for (const name of [`${p.tag}.jpg`, `look-${p.tag}.png`])
    assets.set(`/${name}`, await readFile(folder + name))
}
const port = 4827
const server = createServer((req, res) => {
  const path = req.url
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  )
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.headers.host !== `127.0.0.1:${port}` || !['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(403).end()
    return
  }
  if (pages.has(path))
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(pages.get(path))
  else if (assets.has(path))
    res
      .writeHead(200, { 'Content-Type': path.endsWith('.jpg') ? 'image/jpeg' : 'image/png' })
      .end(assets.get(path))
  else res.writeHead(path === '/favicon.ico' ? 204 : 404).end()
})
server.listen(port, '127.0.0.1', () => console.log(`本机照片页 http://127.0.0.1:${port}/`))
