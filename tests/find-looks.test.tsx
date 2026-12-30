// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { click, defaultRequest, go, input, modal, mount } from './render'
import { initialData, newItem } from '../src/domain/defaults'
import * as photoTools from '../src/services/photo'
import { readLocal } from '../src/services/persistence'
import { connectAI, disconnectAI } from '../src/services/api'
import { defaultAI } from '../src/services/ai-options'
import type { LookPhoto } from '../src/domain/looks'

const jacket = {
  ...newItem('外套'),
  name: '灰色短夹克',
  color: '灰色',
  cut: '宽松' as const,
  brand: 'Private',
  size: 'M',
}
const pants = { ...newItem('下装'), name: '深蓝直筒牛仔裤', color: '深蓝' }
const shoe = { ...newItem('鞋履'), name: '白色德训鞋', color: '白' }
const canvas = { ...newItem('鞋履'), name: '白帆布鞋', color: '白' }
const clothes = { ...initialData(), items: [jacket, pants, shoe, canvas] }
const base: LookPhoto = {
  url: 'https://www.weekday.com/en-ww/women/jackets-and-coats/jackets/',
  image: 'https://media.weekday.com/assets/01/first.jpg',
  author: 'Weekday',
  title: 'Grey bomber',
  checked: new Date().toISOString(),
  frame: '全身',
  quality: '出色',
  wear: '合上',
  pieces: [
    { kind: '夹克', length: '短', shape: '宽松', color: '灰' },
    { kind: '牛仔裤', length: '长', shape: '直筒', color: '深蓝' },
    { kind: '德训鞋', length: '', shape: '', color: '白' },
  ],
  tip: '把外套拉上，衣摆停在腰部。',
}
const second: LookPhoto = {
  ...base,
  image: 'https://media.weekday.com/assets/01/second.jpg',
  wear: '敞开',
  tip: '敞开外套，露出白色内搭。',
  pieces: [
    base.pieces[0],
    { kind: 'T恤', color: '白', length: '常规', shape: '常规' },
    ...base.pieces.slice(1),
  ],
}
const productUrl =
  'https://www.weekday.com/en-ww/p/women/jackets-and-coats/jackets/cropped-jacket-grey-1234567890/'
function fake(photos: LookPhoto[] = [base, second], reading = base.pieces[0]) {
  const ids = photos.map(() => crypto.randomUUID())
  const calls: { path: string; payload: Record<string, unknown> }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url.endsWith('capabilities'))
        return Response.json({
          assistant: false,
          render: false,
          provider: '',
          sync: false,
          brand: false,
          localLooks: true,
        })
      if (!url.includes('/api/look-')) return defaultRequest(url)
      const payload = JSON.parse(String(options?.body))
      calls.push({ path: url, payload })
      if (url.endsWith('look-piece'))
        return Response.json({ ...reading, collar: '', detail: '', uncertain: false })
      if (url.endsWith('look-search')) return Response.json({ ids, views: photos.map((p) => [p.image]) })
      if (url.endsWith('look-review'))
        return Response.json({ photo: photos[ids.indexOf(payload.id)], examined: 1 })
      if (url.endsWith('look-product'))
        return Response.json({
          url: productUrl,
          checked: new Date().toISOString(),
          brand: 'Weekday',
          basis: 'structured',
          name: 'Cropped bomber jacket',
          images: [],
          selected: 0,
          variants: [{ sku: '1234567890', color: 'Grey' }],
        })
      throw new Error('unexpected request')
    }),
  )
  return calls
}
it('选衣橱主件后才检索。换鞋、翻图、返回保留局部选项，搜索请求只含特征', async () => {
  const calls = fake()
  await mount(clothes)
  click('从一件找穿搭')
  click(/灰色短夹克/, modal())
  expect(calls).toHaveLength(0)
  await waitFor(() =>
    expect(modal().getByRole('button', { name: '用这件找穿搭' }).hasAttribute('disabled')).toBe(false),
  )
  click('用这件找穿搭')
  await screen.findByText('直接复现')
  await screen.findByRole('button', { name: '下一套' })
  expect(calls[0].payload).toEqual({ features: base.pieces[0] })
  const count = calls.length
  expect(
    modal()
      .getByRole('link', { name: /Weekday/ })
      .getAttribute('href'),
  ).toBe(base.url)
  expect(modal().getByText('相似穿法')).toBeTruthy()
  click(/更换.*白色德训鞋/, modal())
  click(/白帆布鞋/, modal())
  await screen.findByText('替代复现')
  expect(modal().getByRole('button', { name: /更换.*白帆布鞋/ }).textContent).toContain('替代白色德训鞋')
  const shot = modal().getByRole('img', { name: /全身造型/ })
  fireEvent.touchStart(shot, { touches: [{ clientX: 220, clientY: 300 }] })
  fireEvent.touchEnd(shot, { changedTouches: [{ clientX: 36, clientY: 310 }] })
  expect(modal().getByText('还差 1 件')).toBeTruthy()
  expect(modal().getByText('白色T恤')).toBeTruthy()
  click('上一套')
  expect(modal().getByRole('button', { name: /更换.*白帆布鞋/ })).toBeTruthy()
  expect(calls).toHaveLength(count)
  expect((await readLocal())?.items).toHaveLength(4)
})
it('商品链接仅作假设，即便是官方照也不能判成本人已拥有，须主动确认', async () => {
  const calls = fake([{ ...base, official: true }])
  await mount({ ...clothes, items: [pants, shoe] })
  click('从一件找穿搭')
  click('商品链接', modal())
  input('商品链接', productUrl, modal())
  await waitFor(() =>
    expect(modal().getByRole('button', { name: '用这件找穿搭' }).hasAttribute('disabled')).toBe(false),
  )
  click('用这件找穿搭')
  await screen.findByText('如果有这件')
  expect(screen.getByText('这件的官方穿法')).toBeTruthy()
  expect((await readLocal())?.items).toHaveLength(2)
  expect(calls.find((r) => r.path.endsWith('look-search'))?.payload.product).toEqual({
    url: productUrl,
    sku: '1234567890',
    color: 'Grey',
  })
  const count = calls.length
  click('我有这件，加入衣橱', modal())
  await screen.findByText('直接复现')
  await waitFor(async () => expect((await readLocal())?.items).toHaveLength(3))
  expect(calls).toHaveLength(count)
})
it('可从衣橱详情出发。无合格图时不填充示例', async () => {
  fake([{ ...base, frame: '局部' }])
  await mount(clothes)
  go('衣橱')
  click(/灰色短夹克/)
  click('用这件找穿搭', modal())
  await screen.findByText(/暂时没有.*全身照/)
  expect(modal().queryByText('相似穿法')).toBeNull()
  expect(modal().queryByText('直接复现')).toBeNull()
})
it('未配置本机模型时显示可用退路，不自动检索或转到在线 AI', async () => {
  await mount()
  click('从一件找穿搭')
  expect(await screen.findByText(/未启用本机视觉/)).toBeTruthy()
  expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('/api/look-'))).toBe(false)
})
it('淘宝分享和短链直接提示交商品截图，不上传口令、追踪参数或请求平台', async () => {
  const calls = fake()
  await mount(clothes)
  click('从一件找穿搭')
  click('商品链接', modal())
  for (const link of [
    '【淘宝】￥隐私￥ https://e.tb.cn/h.example?share_token=secret 点击链接打开',
    'https://item.taobao.com/item.htm?id=100&token=secret',
    'https://detail.tmall.com/item.htm?id=1',
  ]) {
    input('商品链接', link, modal())
    expect(modal().getByText(/链接无法读取.*截图/)).toBeTruthy()
    expect(modal().getByRole('button', { name: '上传商品截图' })).toBeTruthy()
    expect(modal().queryByRole('button', { name: '用这件找穿搭' })).toBeNull()
  }
  expect(calls).toHaveLength(0)
  expect(JSON.stringify(vi.mocked(fetch).mock.calls)).not.toMatch(/taobao|tb\.cn|tmall|secret|隐私/)
})
it('从盲看页回到同一张照片，需要本人点找图，不能把更好复现的另一张当成原图', async () => {
  const calls = fake()
  const fragment = new URLSearchParams({ product: productUrl, reference: second.image })
  window.history.replaceState(null, '', `/?looks#${fragment}`)
  try {
    await mount(clothes)
    await waitFor(() =>
      expect(modal().getByRole('button', { name: '用这件找穿搭' }).hasAttribute('disabled')).toBe(false),
    )
    expect(calls.length).toBe(0)
    click('用这件找穿搭')
    await screen.findByText('如果有这件')
    expect(
      modal()
        .getByRole('img', { name: /全身造型/ })
        .getAttribute('src'),
    ).toBe(second.image)
    expect(modal().getByText('白色T恤')).toBeTruthy()
    expect(JSON.stringify(calls)).not.toContain('second.jpg')
    expect(calls.filter((c) => c.path.endsWith('look-review'))).toHaveLength(1)
  } finally {
    window.history.replaceState(null, '', '/')
  }
})
const uploaded = { image: 'data:image/jpeg;base64,/9j/2Q==', color: '灰' }
const mockFile = new File(['test'], 'private-title.jpg', { type: 'image/jpeg' })
function hosted() {
  const calls: { path: string; payload: Record<string, unknown> }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url.endsWith('capabilities'))
        return Response.json({
          assistant: true,
          render: false,
          provider: 'api.openai.com',
          sync: false,
          brand: false,
          localLooks: false,
          onlineLooks: true,
        })
      if (!url.includes('/api/look-')) return defaultRequest(url)
      const payload = JSON.parse(String(options?.body))
      calls.push({ path: url, payload })
      if (url.endsWith('look-catalog')) return Response.json({ ids: ['a'.repeat(24), 'b'.repeat(24)] })
      if (url.endsWith('look-online')) {
        if (payload.action === 'piece')
          return Response.json({
            ...(calls.length === 1 ? base.pieces[0] : second.pieces[1]),
            collar: '',
            detail: '',
            uncertain: false,
          })
        return Response.json({ photos: [base, second], examined: 2 })
      }
      throw new Error('unexpected request')
    }),
  )
  return calls
}
it('手机可以从商品分享直达，确认之前不请求商品、不启动模型', async () => {
  const calls = hosted()
  window.history.replaceState(null, '', `/?looks#${new URLSearchParams({ product: productUrl })}`)
  try {
    await mount()
    await screen.findByText(/OpenAI/)
    expect(modal().getByLabelText('商品链接')).toHaveProperty('value', productUrl)
    expect(calls).toHaveLength(0)
    expect(modal().getByRole('button', { name: '同意并找穿搭' })).toBeTruthy()
  } finally {
    window.history.replaceState(null, '', '/')
  }
})
it('个人连接在检索中失效时退出等待，不能改用站点密钥', async () => {
  let paid = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url.endsWith('capabilities'))
        return Response.json({
          assistant: true,
          render: false,
          provider: 'api.openai.com',
          sync: false,
          brand: false,
          onlineLooks: true,
          personalLooks: true,
        })
      if (url.endsWith('ai-session'))
        return Response.json({ session: 'p'.repeat(43), expires: Date.now() + 60000, verified: false })
      if (url.endsWith('look-catalog')) return Response.json({ ids: ['a'.repeat(24)] })
      if (url.endsWith('look-online')) {
        paid++
        const body = JSON.parse(String(options?.body))
        expect(body.input.mode).toBe('personal')
        expect(new Headers(options?.headers).get('x-yixu-session')).toBe('p'.repeat(43))
        return Response.json({ error: '个人 AI 连接已结束，请重新连接。' }, { status: 401 })
      }
      return defaultRequest(url)
    }),
  )
  await connectAI('test-'.repeat(6), defaultAI, false, new AbortController().signal)
  try {
    await mount(clothes)
    click('从一件找穿搭')
    click(/灰色短夹克/, modal())
    await screen.findByText(/个人 OpenAI/)
    click('同意并找穿搭', modal())
    await screen.findByText(/个人 AI 连接已结束/)
    expect(paid).toBe(1)
    expect(modal().queryByRole('progressbar')).toBeNull()
  } finally {
    await disconnectAI('site')
  }
})
it('手机相册和补缺各自确认 OpenAI，翻图和换鞋不重复联网', async () => {
  const calls = hosted()
  vi.spyOn(photoTools, 'preparePhoto').mockResolvedValue(uploaded)
  await mount({ ...clothes, items: [pants, shoe, canvas] })
  click('从一件找穿搭')
  fireEvent.change(modal().getByLabelText('选择单品照片'), { target: { files: [mockFile] } })
  await screen.findByText(/OpenAI/)
  expect(modal().queryByText(/仅在本机识别/)).toBeNull()
  expect(calls).toHaveLength(0)
  click('同意并找穿搭', modal())
  await screen.findByText('如果有这件')
  expect(calls.map((c) => c.path)).toEqual(['/api/look-online', '/api/look-catalog', '/api/look-online'])
  expect(calls[0].payload).toEqual({ action: 'piece', photo: uploaded.image, consent: true, mode: 'site' })
  expect(calls[1].payload).toEqual({ features: base.pieces[0] })
  expect(calls[2].payload).toMatchObject({
    action: 'review',
    mode: 'site',
    consent: true,
    query: calls[1].payload,
  })
  expect(JSON.stringify(calls.slice(1))).not.toMatch(/base64|private-title|Private|帆布鞋/)
  click('我有这件，加入衣橱')
  click(/更换.*白色德训鞋/, modal())
  click(/白帆布鞋/, modal())
  click('下一套')
  click(/补充.*白色T恤/, modal())
  fireEvent.change(modal().getByLabelText('拍摄单品'), { target: { files: [mockFile] } })
  await screen.findByText(/OpenAI/)
  expect(calls).toHaveLength(3)
  click('同意并识别', modal())
  await screen.findByText('确认入橱并搭配')
  click('确认入橱并搭配')
  await screen.findByText('直接复现')
  expect(calls).toHaveLength(4)
  expect(calls[3].payload).toMatchObject({ action: 'piece', mode: 'site', consent: true })
})
it('手机从详情选主件不自动触发模型，不上传衣橱照片和名字', async () => {
  const calls = hosted()
  await mount({ ...clothes, items: [{ ...jacket, photo: uploaded.image }, pants, shoe] })
  go('衣橱')
  click(/灰色短夹克/)
  click('用这件找穿搭', modal())
  await screen.findByText(/OpenAI/)
  expect(calls).toHaveLength(0)
  click('同意并找穿搭', modal())
  await screen.findByText('直接复现')
  expect(calls).toHaveLength(2)
  expect(JSON.stringify(calls)).not.toMatch(/base64|Private|灰色短夹克/)
})
it('未选图时只显示入口，选图后提示本机识别和入橱规则', async () => {
  vi.spyOn(photoTools, 'preparePhoto').mockResolvedValue(uploaded)
  const calls = fake()
  await mount()
  click('从一件找穿搭')
  expect(modal().queryByText(/Qwen|识别|入橱|拍下整件衣服/)).toBeNull()
  expect(modal().queryByText('从衣橱选')).toBeNull()
  fireEvent.change(modal().getByLabelText('选择单品照片'), { target: { files: [mockFile] } })
  await screen.findByAltText('选中的单品')
  expect(modal().getByText('仅在本机识别，不自动入橱')).toBeTruthy()
  expect(modal().getByRole('button', { name: '裁剪' })).toBeTruthy()
  expect(calls).toHaveLength(0)
})
it('替代信息紧挨对应单品，穿法只说一次', async () => {
  fake([
    {
      ...base,
      tip: '合上外套，裤脚停在脚踝上方。',
      pieces: [base.pieces[0], { ...base.pieces[1], length: '九分' }, base.pieces[2]],
    },
  ])
  await mount({ ...clothes, items: [jacket, pants, canvas] })
  go('衣橱')
  click(/灰色短夹克/)
  click('用这件找穿搭', modal())
  await screen.findByText('替代复现')
  expect(modal().getByRole('button', { name: /更换.*牛仔裤/ }).textContent).toContain(
    '替代深蓝色九分直筒牛仔裤',
  )
  expect(modal().getByRole('button', { name: /更换.*帆布鞋/ }).textContent).toContain('替代白色德训鞋')
  expect(modal().getByText('合上外套，卷起裤脚露出脚踝。')).toBeTruthy()
})
it.each([false, true])('商品截图默认不随衣物保存，专门允许保留图片为 %s', async (keep) => {
  vi.spyOn(photoTools, 'preparePhoto').mockResolvedValue(uploaded)
  const calls = fake([base])
  await mount({ ...clothes, items: [pants, shoe] })
  click('从一件找穿搭')
  click('商品链接', modal())
  input('商品链接', '【淘宝】https://e.tb.cn/share?param=secret', modal())
  fireEvent.change(modal().getByLabelText('选择商品截图'), { target: { files: [mockFile] } })
  await screen.findByAltText('选中的单品')
  await waitFor(() =>
    expect(modal().getByRole('button', { name: '用这件找穿搭' }).hasAttribute('disabled')).toBe(false),
  )
  expect(calls.length).toBe(0)
  click('用这件找穿搭')
  await screen.findByText('如果有这件')
  const save = modal().getByRole('checkbox', { name: '保留商品截图' })
  expect(save).toHaveProperty('checked', false)
  if (keep) fireEvent.click(save)
  click('我有这件，加入衣橱')
  await screen.findByText('直接复现')
  await waitFor(async () => expect((await readLocal())?.items).toHaveLength(3))
  const saved = (await readLocal())?.items[0]
  expect(saved?.photo).toBe(keep ? uploaded.image : undefined)
  expect(saved?.source.kind).toBe('商品截图')
  expect(saved?.source.url).toBeUndefined()
  expect(JSON.stringify(calls)).not.toMatch(/淘宝|tb\.cn|secret|private-title/)
  expect(calls[0].payload).toEqual({ photo: uploaded.image, consent: true })
})
it('给缺口拍照后单独确认，补完仍在原参考图且没有重搜', async () => {
  vi.spyOn(photoTools, 'preparePhoto').mockResolvedValue(uploaded)
  const calls = fake([second], second.pieces[1])
  await mount(clothes)
  go('衣橱')
  click(/灰色短夹克/)
  click('用这件找穿搭', modal())
  await screen.findByText('白色T恤')
  click(/补充.*白色T恤/, modal())
  fireEvent.change(modal().getByLabelText('拍摄单品'), { target: { files: [mockFile] } })
  await screen.findByText('识别这件')
  click('识别这件')
  await screen.findByText('确认入橱并搭配')
  expect((await readLocal())?.items).toHaveLength(4)
  click('确认入橱并搭配')
  await screen.findByText('直接复现')
  expect(
    modal()
      .getByRole('img', { name: /全身造型/ })
      .getAttribute('src'),
  ).toBe(second.image)
  await waitFor(async () => expect((await readLocal())?.items).toHaveLength(5))
  expect(calls.map((c) => c.path)).toEqual(['/api/look-search', '/api/look-review', '/api/look-piece'])
})
it('从照片页另选自己的相似主件，保留目标图且不申请拥有品牌商品', async () => {
  const calls = fake()
  const fragment = new URLSearchParams({ product: productUrl, reference: second.image })
  window.history.replaceState(null, '', `/?looks#${fragment}`)
  try {
    await mount(clothes)
    click(/灰色短夹克/, modal())
    await waitFor(() =>
      expect(modal().getByRole('button', { name: '用这件找穿搭' }).hasAttribute('disabled')).toBe(false),
    )
    click('用这件找穿搭')
    await screen.findByText('白色T恤')
    expect(
      modal()
        .getByRole('img', { name: /全身造型/ })
        .getAttribute('src'),
    ).toBe(second.image)
    expect(calls.map((c) => c.path)).toEqual(['/api/look-search', '/api/look-review'])
    expect(modal().queryByText('如果有这件')).toBeNull()
    expect((await readLocal())?.items).toHaveLength(4)
  } finally {
    window.history.replaceState(null, '', '/')
  }
})
