// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { click, defaultRequest, entries, go, input, modal, mount } from './render'
import { initialData, addDays, localDate } from '../src/domain/defaults'
import { readLocal } from '../src/services/persistence'
import { exampleLook } from './fixtures'

test('图册核对在本机完成，关联后保留用户的原尺寸和来源', async () => {
  const piece = exampleLook.pieces[0]
  const item = {
    ...entries[0],
    brand: exampleLook.author,
    source: { kind: '商品截图' as const, at: new Date().toISOString(), sku: piece.sku, verified: true },
    fit: { method: '成衣围度' as const, shoulderType: '正肩' as const, chest: 108 },
    evidence: '本人实测' as const,
  }
  vi.mocked(fetch).mockImplementation(async (url) => {
    if (String(url).includes('capabilities'))
      return Response.json({ assistant: false, render: false, sync: false, brand: true, provider: '' })
    if (String(url).includes('/library'))
      return Response.json({
        checked: new Date().toISOString(),
        stale: false,
        notices: [],
        articles: [],
        open: [],
        brand: [exampleLook],
      })
    return defaultRequest(url)
  })
  await mount({ ...initialData(), items: [item] })
  go('衣橱')
  click(/短外套/)
  click('编辑单品', modal())
  fireEvent.click(await modal().findByText('关联同款来源'))
  const catalogCalls = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('library'))
  expect(catalogCalls.length).toBeGreaterThan(0)
  for (const [url, options] of catalogCalls) {
    expect(String(url)).not.toContain(piece.sku)
    expect(options?.body).toBeUndefined()
  }
  click('保存修改', modal())
  await waitFor(async () =>
    expect((await readLocal())?.items[0]).toMatchObject({
      source: {
        kind: '品牌图册',
        sku: piece.sku,
        imageUrl: piece.image,
        url: piece.url,
        proofs: ['商品截图'],
      },
      fit: { chest: 108 },
      evidence: '本人实测',
    }),
  )
})

test('购物候选切换时，名称、价格、款号和颜色整件切换', async () => {
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('recognize')
      ? Response.json({
          items: [
            { name: '短风衣', color: '米白', price: 499, category: '外套', size: 'M', sku: 'A01' },
            { name: '长风衣', color: '藏青', price: 599, category: '外套', size: 'M', sku: 'A02' },
          ],
        })
      : defaultRequest(url),
  )
  await mount()
  go('买不买')
  input('描述这件衣服', '米白短风衣 A01 M码 499元，藏青长风衣 A02 M码 599元')
  fireEvent.click(await screen.findByRole('button', { name: '发给 AI 整理' }))
  fireEvent.click(await screen.findByRole('button', { name: '短风衣 M 米白' }))
  expect(screen.getByDisplayValue('499')).toBeTruthy()
  click('长风衣 M 藏青')
  expect(screen.getByDisplayValue('599')).toBeTruthy()
  expect(screen.getByDisplayValue('藏青')).toBeTruthy()
  click('已下单，加入待收货')
  await waitFor(async () =>
    expect((await readLocal())?.items[0]).toMatchObject({
      status: '待收货',
      source: { sku: 'A02' },
      name: '长风衣',
    }),
  )
})

test('旅行一句话先给预览，本机确认前不保存、不发城市', async () => {
  await mount()
  go('旅行')
  input('说说这趟旅行', '明天去杭州两天，第一天见客户，第二天走路多，只带一双鞋')
  click('整理行程')
  expect((await readLocal())?.trip).toBeUndefined()
  expect(vi.mocked(fetch).mock.calls.some(([u]) => String(u).includes('meteo'))).toBe(false)
  click('按这个安排行李')
  await waitFor(async () =>
    expect((await readLocal())?.trip).toMatchObject({
      city: '杭州',
      start: addDays(localDate(), 1),
      oneShoe: true,
      days: [{ scene: '见客' }, { walk: true }],
      packed: [],
      departed: false,
    }),
  )
})

test('不明量法时只问关键的一句，用户明确后才显示参照差值', async () => {
  const ref = {
    ...entries[1],
    reference: true,
    fit: { method: '成衣围度' as const, shoulderType: '正肩' as const, length: 68 },
  }
  await mount({ ...initialData(), items: [ref] })
  go('买不买')
  input('描述这件衣服', '黑色针织衫，衣长 72 cm')
  click('本机整理')
  expect(screen.queryByText('多 4 cm')).toBeNull()
  click('成衣围度')
  expect(screen.getByText('多 4 cm')).toBeTruthy()
  expect(screen.getByText(/下摆会长些/)).toBeTruthy()
})

test('一句话本机整理并一次确认入橱，默认收起手填，不上传', async () => {
  await mount()
  go('衣橱')
  click('添加单品')
  expect(modal().getByLabelText('单品名称').closest('details')?.open).toBe(false)
  input('描述这件衣服', '白色衬衫，M码，299元', modal())
  click('本机整理', modal())
  expect(modal().getByDisplayValue('白色')).toBeTruthy()
  expect(modal().getByDisplayValue('299')).toBeTruthy()
  expect(vi.mocked(fetch).mock.calls.filter(([u]) => String(u).includes('recognize'))).toHaveLength(0)
  expect((await readLocal())?.items ?? []).toHaveLength(0)
  click('我有这件，确认入橱', modal())
  await waitFor(async () =>
    expect((await readLocal())?.items[0]).toMatchObject({
      name: '衬衫',
      category: '上装',
      size: 'M',
      color: '白色',
      price: 299,
    }),
  )
})
test('买前不填表就有搭配建议，数字收起，场合和预算可调整', async () => {
  const ref = {
    ...entries[1],
    name: '白衬衫',
    reference: true,
    fit: { method: '成衣围度' as const, shoulderType: '正肩' as const, chest: 112 },
  }
  await mount({ ...initialData(), items: [ref, entries[2], entries[3]] })
  go('买不买')
  input('描述这件衣服', '上班穿天蓝衬衫 M码，成衣胸围112.5cm，699元，预算800元')
  click('本机整理')
  expect(screen.getByDisplayValue('800')).toBeTruthy()
  expect(screen.getByText('建议暂缓')).toBeTruthy()
  expect(screen.getByText(/接近/)).toBeTruthy()
  const detail = screen.getByText('多 0.5 cm').closest('details')
  expect(detail?.open).toBe(false)
  fireEvent.click(screen.getByText('查看尺寸依据'))
  expect(detail?.open).toBe(true)
  expect((await readLocal())?.items).toHaveLength(3)
})
test('在线提取只传单次描述，模型返回多件时可排除重复，一次确认入橱', async () => {
  const duplicate = entries[1]
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('/recognize')
      ? Response.json({
          items: [
            { name: duplicate.name, category: duplicate.category, color: duplicate.color },
            { name: '直筒裤', category: '下装', color: '深灰' },
            { name: '长靴', category: '鞋履', color: '黑色' },
          ],
        })
      : defaultRequest(url),
  )
  await mount({ ...initialData(), items: [duplicate] })
  go('衣橱')
  click('添加单品')
  input('描述这件衣服', '灰针织、深灰直筒裤、黑色长靴', modal())
  fireEvent.click(await modal().findByRole('button', { name: '发给 AI 整理' }))
  const confirm = await screen.findByRole('button', { name: '确认拥有并加入 2 件' })
  expect(modal().getByRole('heading', { name: '确认衣物' })).toBeTruthy()
  const request = vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes('/recognize'))
  expect(JSON.parse(String(request?.[1]?.body))).toEqual({ description: '灰针织、深灰直筒裤、黑色长靴' })
  expect((await readLocal())?.items).toHaveLength(1)
  fireEvent.click(confirm)
  await waitFor(async () =>
    expect((await readLocal())?.items.map((i) => i.name).sort()).toEqual(
      [duplicate.name, '直筒裤', '长靴'].sort(),
    ),
  )
})
test('在线失败后保留输入，本机重试可用，按回车不触发入橱', async () => {
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('recognize') ? new Response(null, { status: 500 }) : defaultRequest(url),
  )
  await mount()
  go('衣橱')
  click('添加单品')
  input('描述这件衣服', '我还没想好', modal())
  click('本机整理', modal())
  expect(modal().getByText(/我还没看清是哪件/)).toBeTruthy()
  input('描述这件衣服', '白色牛津纺衬衫 M码', modal())
  fireEvent.click(await modal().findByRole('button', { name: '发给 AI 整理' }))
  await modal().findByText(/暂时连不上/)
  const field = modal().getByLabelText('描述这件衣服')
  expect((field as HTMLInputElement).value).toContain('牛津纺')
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(modal().getByDisplayValue('牛津纺衬衫')).toBeTruthy()
  expect((await readLocal())?.items ?? []).toHaveLength(0)
})

test('未辨明品类时只需点选，不给自己的单品擅自指派上装', async () => {
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('recognize')
      ? Response.json({ items: [{ name: '旅行款', color: '天蓝' }] })
      : defaultRequest(url),
  )
  await mount()
  go('衣橱')
  click('添加单品')
  input('描述这件衣服', '天蓝旅行款', modal())
  fireEvent.click(await modal().findByRole('button', { name: '发给 AI 整理' }))
  await modal().findByText('这是哪类衣物的资料？')
  click('外套', modal())
  click('我有这件，确认入橱', modal())
  await waitFor(async () =>
    expect((await readLocal())?.items[0]).toMatchObject({
      name: '旅行款',
      category: '外套',
      color: '天蓝',
    }),
  )
})

test('行程不明确时先补关键条件，可以退回重选', async () => {
  await mount()
  go('旅行')
  input('说说这趟旅行', '还没想好')
  fireEvent.keyDown(screen.getByLabelText('说说这趟旅行'), { key: 'Enter' })
  expect(screen.getByText(/这趟去哪儿、待几天/)).toBeTruthy()
  input('说说这趟旅行', '明天出发')
  click('整理行程')
  input('这趟去哪儿？', '成都')
  fireEvent.click(screen.getAllByText('2 天')[0])
  click('重新整理')
  input('说说这趟旅行', '去苏州两天')
  click('整理行程')
  input('哪天出发？', '2027-01-02')
  click('按这个安排行李')
  await waitFor(async () =>
    expect((await readLocal())?.trip).toMatchObject({ start: '2027-01-02', city: '苏州' }),
  )
})
