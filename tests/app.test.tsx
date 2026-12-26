import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'
import { App } from '../src/App'
import { manifest } from '../src/manifest'

test('the entry page identifies the app without network data', () => {
  const html = renderToStaticMarkup(<App />)
  expect(html).toContain('<h1>衣序 Yixu</h1>')
})

test('the installed app launches at the same origin root in a standalone window', () => {
  expect(manifest).toMatchObject({
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    short_name: '衣序',
    lang: 'zh-CN',
  })
})

test.each([192, 512])('the %i px install icon is a matching square PNG', (size) => {
  const icon = manifest.icons.find(({ sizes }) => sizes === `${size}x${size}`)
  expect(icon?.type).toBe('image/png')
  const png = readFileSync(`public${icon?.src}`)
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([size, size])
})
