import { readFile } from 'node:fs/promises'
import type { Plugin } from 'vite'

// Exact, versioned public paths only. The model and worker are served by this
// installation, independently of whether a remote vision provider is enabled.
const assets = new Map([
  ['worker.js', 'tesseract.js/dist/worker.min.js'],
  ['core.js', 'tesseract.js-core/tesseract-core-lstm.wasm.js'],
  ['chi_sim.traineddata.gz', '@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz'],
  ['eng.traineddata.gz', '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'],
  ['LICENSE.txt', 'tesseract.js/LICENSE.md'],
  ['NOTICE.txt', 'tesseract.js/dist/worker.min.js.LICENSE.txt'],
])
const prefix = 'ocr-v7/'
export function ocrMime(file: string) {
  if (!file.startsWith(prefix) || !assets.has(file.slice(prefix.length))) return
  return file.endsWith('.js')
    ? 'text/javascript; charset=utf-8'
    : file.endsWith('.gz')
      ? 'application/gzip'
      : 'text/plain; charset=utf-8'
}
export function ocrAssets(): Plugin {
  return {
    name: 'yixu-on-device-ocr',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = req.url?.slice(1) ?? ''
        const type = ocrMime(file)
        if (!type) return next()
        const path = assets.get(file.slice(prefix.length))
        if (!path) return next()
        readFile(`node_modules/${path}`)
          .then((data) => {
            res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' })
            res.end(data)
          })
          .catch(next)
      })
    },
    async generateBundle() {
      for (const [file, path] of assets)
        this.emitFile({
          type: 'asset',
          fileName: prefix + file,
          source: await readFile(`node_modules/${path}`),
        })
    },
  }
}
