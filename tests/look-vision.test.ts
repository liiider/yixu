import { afterEach, expect, it, vi } from 'vitest'
import { createVision } from '../server/look-vision'
import { observationSchema } from '../src/domain/looks'

const sample = 'data:image/jpeg;base64,/9j/2Q=='
const response = { frame: '局部', quality: '不清楚', pieces: [], wear: '无外套', tip: '' }
afterEach(() => vi.unstubAllGlobals())

it('本机模型按结构核对每张图，不接收图片 URL，不使用账号或在线密钥', async () => {
  const request = vi.fn().mockResolvedValue(
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              构图: '局部',
              鞋: '无',
              下装: '无',
              上衣: '无',
              外套: '无',
              外套下摆: '无',
              轮廓: '无',
              开合: '无',
              画面: '模糊',
              穿法: '',
            }),
          },
        },
      ],
    }),
  )
  vi.stubGlobal('fetch', request)
  expect(() => createVision(70000)).toThrow()
  expect(() => createVision(0)).toThrow()
  const vision = createVision(18463)
  await expect(vision.observe('https://example.org/coat')).rejects.toThrow()
  expect(request).not.toHaveBeenCalled()
  expect(await vision.observe(sample)).toEqual(response)
  expect(request).toHaveBeenCalledTimes(1)
  const [address, options] = request.mock.calls[0]
  expect(address).toBe('http://127.0.0.1:18463/v1/chat/completions')
  expect(options.redirect).toBe('error')
  expect(options.headers.Authorization).toBeUndefined()
  expect(options.body).toContain(sample)
  expect(observationSchema.safeParse({ ...response, pieces: [{ kind: '地址' }] }).success).toBe(false)
})

it('模型超时、返回格式不符时清晰报错，不猜造型或泄漏内部错误', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockRejectedValueOnce(new Error('private details'))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '{}' } }] })),
  )
  const vision = createVision(18463)
  await expect(vision.observe(sample)).rejects.toMatchObject({
    status: 503,
    message: expect.stringMatching(/本机视觉/),
  })
  await expect(vision.recognize(sample)).rejects.toMatchObject({
    status: 422,
    message: expect.stringMatching(/本机视觉/),
  })
})
it('全身长裤另核对是否露踝，不将触鞋裤脚或未知裤脚缩短', async () => {
  const scene = {
    构图: '全身',
    鞋: '黑平底鞋',
    下装: '黑直筒长裤',
    上衣: '无',
    外套: '灰色短夹克',
    外套下摆: '齐腰',
    轮廓: '宽松',
    开合: '合上',
    画面: '清楚',
    穿法: '夹克配长裤和平底鞋',
  }
  const reply = (input: unknown) =>
    Response.json({ choices: [{ message: { content: JSON.stringify(input) } }] })
  const request = vi.fn()
  vi.stubGlobal('fetch', request)
  for (const hem of ['露出脚踝', '接触鞋面', '看不清']) {
    request.mockResolvedValueOnce(reply(scene)).mockResolvedValueOnce(reply({ 裤脚: hem }))
    const result = await createVision(18463).observe(sample)
    expect(result.pieces[1].length).toBe(hem === '露出脚踝' ? '九分' : '长')
    if (hem === '露出脚踝') expect(result.tip).toMatch(/踝/)
  }
})
