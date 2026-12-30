// Start the private trial from the project root without loading any .env file.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
if (resolve(root) !== process.cwd()) throw new Error('请在衣序项目根目录运行。')
if (process.env.VERCEL_ENV || process.env.YIXU_PUBLIC_ORIGIN) throw new Error('请使用本机环境。')
await access('dist/index.html')
const base = resolve('.local/mvp-looks')
const model = 'http://127.0.0.1:18463'
const app = 'http://127.0.0.1:4826'
const photos = 'http://127.0.0.1:4827/'
const env = {
  ...process.env,
  YIXU_PERSONAL_LOOKS: '1',
  YIXU_VISION_PORT: '18463',
  PORT: '4826',
  YIXU_CLOUD: '0',
  YIXU_SYNC: '0',
  OPENAI_API_KEY: '',
  YIXU_AI_KEY: '',
  YIXU_AI_BASE_URL: '',
  YIXU_LOOKBOOK_URL: '',
  YIXU_PRODUCT_HOSTS: '',
  YIXU_MEDIA_HOSTS: '',
  LLAMA_CACHE: resolve(base, 'runtime'),
}

async function probe(url) {
  try {
    return await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3500) })
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return
    throw error
  }
}
async function ensure(url, command) {
  const running = await probe(url)
  if (running?.ok) return running
  const [file, ...args] = await command()
  if (running) throw new Error('端口已经在用，未覆盖现有服务。')
  const child = spawn(file, args, { env, windowsHide: true, detached: true, stdio: 'ignore' })
  await new Promise((ok, fail) => {
    child.once('error', fail)
    child.once('spawn', ok)
  })
  child.unref()
  console.log('已启动本机进程', child.pid)
  for (let second = 0; second < 100; second++) {
    await delay(1000)
    if (child.exitCode !== null) throw new Error('服务启动失败，请核对模型和端口。')
    const response = await probe(url)
    if (response?.ok) return response
    await response?.body?.cancel()
  }
  throw new Error('服务启动超时，请核对本机资源。')
}

const health = await ensure(`${model}/health`, async () => {
  const exe = resolve(base, 'llama-b13800/llama-server.exe')
  if (
    createHash('sha256')
      .update(await readFile(exe))
      .digest('hex') !== '9b6692a08019999545ea8683015f118dadfd2f286964708098b75d9ec6214144'
  )
    throw new Error('请核对 llama.cpp b13800 Windows CPU 运行文件，见 docs/MVP-LOCAL.md。')
  const weights = resolve(base, 'Qwen3VL-4B-Instruct-Q4_K_M.gguf')
  const projector = resolve(base, 'mmproj-Qwen3VL-4B-Instruct-Q8_0.gguf')
  await Promise.all([access(weights), access(projector)])
  return [
    exe,
    '-m',
    weights,
    '--mmproj',
    projector,
    '--offline',
    '--host',
    '127.0.0.1',
    '--port',
    '18463',
    '-a',
    'qwen3vl-local',
    '--no-webui',
    '-c',
    '4096',
    '-np',
    '1',
    '-t',
    '7',
    '-tb',
    '8',
    '--cache-ram',
    '0',
    '--image-min-tokens',
    '64',
    '--image-max-tokens',
    '256',
    '--no-cache-prompt',
    '--log-disable',
  ]
})
const models = await probe(`${model}/v1/models`)
if (
  (await health.json()).status !== 'ok' ||
  !(await models?.json())?.data?.some((row) => row.id === 'qwen3vl-local')
)
  throw new Error('视觉服务不匹配。')
const site = await (
  await ensure(`${app}/api/capabilities`, () => [process.execPath, 'server/start.ts'])
).json()
if (!site.localLooks || site.cloud || site.sync || site.assistant || site.render)
  throw new Error('4826 端口不是本次的私人预览服务。')
console.log('衣橱', `${app}/?looks`)
async function latest() {
  const folders = await readdir(base, { withFileTypes: true })
  for (const row of folders.sort((a, b) => b.name.localeCompare(a.name))) {
    if (!row.isDirectory() || !/^run-\d{13}$/.test(row.name)) continue
    if ((await readdir(resolve(base, row.name))).includes('verification.json')) return row.name
  }
}
const run = await latest()
if (run) {
  const page = await ensure(photos, () => [process.execPath, 'tests/looks-gallery.mjs', run])
  if (!(await page.text()).includes('class="gallery"')) throw new Error('请检查 4827 端口。')
  console.log('先看照片', photos)
}
