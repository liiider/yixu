import react from '@vitejs/plugin-react'
import { existsSync } from 'node:fs'
import { defineConfig, type ViteDevServer, type PreviewServer } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { manifest } from './src/manifest.ts'
import { createApi, settings } from './server/api.ts'

function attachApi(server: ViteDevServer | PreviewServer) {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const api = createApi(settings(process.env))
  server.middlewares.use((req, res, next) => {
    if (req.url?.startsWith('/api/')) void api.handle(req, res)
    else next()
  })
  server.httpServer?.once('close', () => {
    void api.close()
  })
}

export default defineConfig({
  server: {
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/.local/**',
        '**/.codex/**',
        '**/.npm-cache/**',
      ],
    },
  },
  plugins: [
    react(),
    { name: 'yixu-api', configureServer: attachApi, configurePreviewServer: attachApi },
    VitePWA({
      manifest,
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['*.{html,svg}', 'registerSW.js', 'assets/*.{js,css}', 'looks/*.webp'],
        dontCacheBustURLsMatching: /-[a-zA-Z0-9_-]{8,}\.js$/,
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
  build: {
    emptyOutDir: false,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
})
