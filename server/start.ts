import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApi, settings, type Settings } from './api.ts'
import { ocrMime } from './ocr-assets.ts'

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}
export function createSite(options: Settings = {}) {
  const api = createApi(options)
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com",
    )
    const path = (req.url ?? '/').split('?')[0]
    if (path.startsWith('/api/')) return api.handle(req, res)
    if (!['GET', 'HEAD'].includes(req.method ?? '')) {
      res.writeHead(405)
      res.end()
      return
    }
    const file = path === '/' ? 'index.html' : path.slice(1)
    const ocr = ocrMime(file)
    if (ocr && file.endsWith('.js'))
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'",
      )
    const content = ocr ?? mime[extname(file)]
    if ((!ocr && !/^(?:(?:assets|looks)\/)?[a-zA-Z0-9_-]+\.[a-z]+$/.test(file)) || !content) {
      res.writeHead(404)
      res.end()
      return
    }
    try {
      const buffer = await readFile(join('dist', file))
      res.writeHead(200, { 'Content-Type': content, 'Cache-Control': 'no-cache' })
      res.end(req.method === 'GET' ? buffer : undefined)
    } catch {
      res.writeHead(404)
      res.end()
    }
  })
  server.on('close', () => {
    void api.close()
  })
  return server
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4316)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 需要有效的端口号。')
  const server = createSite(settings(process.env))
  server.listen(port, '127.0.0.1', () => console.log(`衣序  http://127.0.0.1:${port}`))
}
