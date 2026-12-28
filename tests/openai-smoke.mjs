// Run explicitly. Only synthetic descriptions and a repository-owned sample are sent.
import { readFile } from 'node:fs/promises'
import { settings } from '../server/api.ts'
import { createProvider } from '../server/ai.ts'
import { itinerarySchema, visionSchema } from '../src/services/vision.ts'

const config = settings(process.env).ai
if (!process.env.OPENAI_API_KEY?.trim()) {
  console.log('SKIPPED · 服务进程未收到 OPENAI_API_KEY，未向模型发送任何请求。')
  process.exitCode = 2
} else if (process.env.YIXU_AI_BASE_URL?.trim() || config?.base !== 'https://api.openai.com/v1') {
  console.log('SKIPPED · 当前设置了自定义服务，未发送 OpenAI 凭证。')
  process.exitCode = 2
} else {
  const provider = createProvider(config)
  let stage = '单品描述'
  try {
    const result = visionSchema.parse(
      await provider.run('recognize', { description: '一件黑色短外套，M码，价格 699元。' }),
    )
    if (!result.items.some((i) => i.category === '外套' && i.size === 'M' && i.price === 699))
      throw new Error()
    stage = '行程'
    const trip = itinerarySchema.parse(
      await provider.run('itinerary', {
        today: '2026-05-01',
        description: '明天去上海两天，第一天见客户，第二天步行。',
      }),
    )
    if (trip.start !== '2026-05-02' || !trip.city?.startsWith('上海') || trip.days?.length !== 2)
      throw new Error()
    stage = '示例图片'
    const bytes = await readFile(new URL('../public/looks/core.webp', import.meta.url))
    const resultPhoto = visionSchema.parse(
      await provider.run('recognize', {
        kind: '自动判断',
        photo: `data:image/webp;base64,${bytes.toString('base64')}`,
        size: '',
      }),
    )
    if (
      !resultPhoto.items.some((i) => i.category && i.name) ||
      resultPhoto.items.some((i) => i.fit || i.price !== undefined)
    )
      throw new Error()
    console.log('PASS · OpenAI 已通过单品描述、行程和示例图片识别检查。')
  } catch {
    console.error(`FAIL · ${stage} 未通过。请检查网络、模型权限、额度及识别结果。已隐藏原始响应。`)
    process.exitCode = 1
  }
}
