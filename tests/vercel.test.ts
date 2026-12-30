import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { expect, test } from 'vitest'
import ts from 'typescript'
import { createApi } from '../server/api'

test('托管函数转译后，Node 可加载整条本地依赖链中的 JS 和带类型声明的 JSON', () => {
  const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile)
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd())
  const pending = new Set([resolve('api/[endpoint].ts')])
  for (const fileName of pending) {
    const { outputText } = ts.transpileModule(readFileSync(fileName, 'utf8'), {
      fileName,
      compilerOptions: { ...options, noEmit: false },
    })
    for (const { fileName: ref, pos } of ts.preProcessFile(outputText).importedFiles) {
      if (!ref.startsWith('.')) continue
      if (ref.endsWith('.json')) {
        const attributes = outputText.slice(pos + ref.length + 2)
        expect(attributes, fileName).toMatch(/^\s*with\s*\{\s*type:\s*['"]json['"]\s*\}/)
        expect(() => JSON.parse(readFileSync(resolve(dirname(fileName), ref), 'utf8'))).not.toThrow()
        continue
      }
      expect(ref, fileName).toMatch(/\.js$/)
      pending.add(resolve(dirname(fileName), `${ref.slice(0, -3)}.ts`))
    }
  }
  expect(pending.has(resolve('server/api.ts'))).toBe(true)
  expect(pending.has(resolve('server/personal-ai.ts'))).toBe(true)
})

test('托管端只接收 HTTPS 同源请求，连接凭据使用 Secure Cookie，限流按平台提供的来源分开', async () => {
  const api = createApi({ vercel: true })
  const server = createServer(api.handle)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error()
  const base = `http://127.0.0.1:${addr.port}`
  try {
    const { request } = await import('node:http')
    async function submit({
      path = 'assistant',
      host = 'app.example',
      origin = 'https://app.example',
      ip = '192.0.2.1',
      body = {},
      site = 'same-origin',
    }: {
      path?: string
      host?: string
      origin?: string
      ip?: string
      body?: object
      site?: string
    } = {}) {
      return new Promise<{ status?: number; cookie?: string }>((resolve, reject) => {
        const req = request(
          `${base}/api/${path}`,
          {
            method: 'POST',
            headers: {
              Host: host,
              Origin: origin,
              'Sec-Fetch-Site': site,
              'Content-Type': 'application/json',
              'x-vercel-forwarded-for': ip,
            },
          },
          (res) => {
            res.resume()
            res.on('end', () => resolve({ status: res.statusCode, cookie: res.headers['set-cookie']?.[0] }))
          },
        )
        req.on('error', reject)
        req.end(JSON.stringify(body))
      })
    }
    expect((await submit({ origin: 'https://elsewhere.example' })).status).toBe(403)
    expect((await submit({ site: 'cross-site' })).status).toBe(403)
    expect((await submit({ origin: 'http://app.example' })).status).toBe(403)
    expect((await submit({ host: 'localhost', origin: 'http://localhost' })).status).toBe(403)
    for (let i = 0; i < 10; i++) expect((await submit()).status).toBe(503)
    expect((await submit()).status).toBe(429)
    expect((await submit({ ip: '192.0.2.2' })).status).toBe(503)
    const { defaultAI } = await import('../src/services/ai-options')
    const result = await submit({
      path: 'ai-session',
      body: { action: 'connect', key: crypto.randomUUID(), verify: false, options: defaultAI },
    })
    expect(result.status).toBe(200)
    expect(result.cookie).toMatch(/^__Secure-yixu-ai-.*; Secure$/)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    await api.close()
  }
})
