import { z } from 'zod'

export const aiActions = ['recognize', 'assistant', 'itinerary', 'render'] as const
export type AIAction = (typeof aiActions)[number]
export function isAIAction(path: string): path is AIAction {
  return aiActions.some((value) => value === path)
}

const prompt = z
  .string()
  .trim()
  .min(1)
  .max(1200)
  .refine((value) => !/(?:sk-|bearer\s+)[\w-]{15,}/i.test(value))
const model = z
  .string()
  .trim()
  .max(90)
  .regex(/^(?!sk-)[a-zA-Z0-9][\w.-]*$/)
export const aiOptions = z
  .object({
    model,
    detail: z.enum(['high', 'auto', 'low']),
    render: z.boolean(),
    imageModel: model,
    prompts: z.object({ recognize: prompt, assistant: prompt, itinerary: prompt, render: prompt }).strict(),
  })
  .strict()
export type AIOptions = z.infer<typeof aiOptions>
export const defaultAI: AIOptions = {
  model: 'gpt-5.4-mini',
  detail: 'high',
  render: false,
  imageModel: 'gpt-image-1.5',
  prompts: {
    recognize:
      '先找画面里的主商品。用简短中文写出一眼能认出的款式和主色。只把明确选中的尺码当作标码，品牌、价格、材质和尺寸看不清就留空。',
    assistant:
      '像熟悉我衣橱的朋友，先说穿上身的感觉，再给一个好做的动作。温和、简短，不评价身材，不报微小的尺寸差。',
    itinerary: '按先后顺序整理目的地和每天的安排。区分见客与散步，只保留会影响穿着的事实。',
    render: '自然站姿，柔和的日光，浅灰背景。让衣物的颜色、层次和廓形清晰可见。',
  },
}
export const sessionResult = z.object({
  session: z.string().regex(/^[\w-]{43}$/),
  expires: z.number().int().positive(),
  verified: z.boolean(),
})
