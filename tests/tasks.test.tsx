// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { readLocal } from '../src/services/persistence'
import {
  click,
  close,
  defaultRequest,
  entries,
  exampleProduct,
  go,
  input,
  modal,
  mount,
  stage,
  wardrobe,
} from './render'

test('慢预报返回时保留新勾选的行李和手改天气', async () => {
  let respond: (response: Response) => void
  const forecast = new Promise<Response>((resolve) => {
    respond = resolve
  })
  vi.mocked(fetch).mockImplementation((url) =>
    String(url).includes('api.open-meteo') && !String(url).includes('geocoding')
      ? forecast
      : defaultRequest(url),
  )
  await mount(wardrobe)
  go('旅行')
  input('目的地', '上海')
  click('更新预报')
  fireEvent.click(screen.getByLabelText('只带一双鞋'))
  fireEvent.change(screen.getAllByLabelText('温度 °C')[0], { target: { value: '17' } })
  await act(async () => respond(await defaultRequest('api.open-meteo')))
  await screen.findByRole('button', { name: '更新预报' })
  expect((screen.getByLabelText('只带一双鞋') as HTMLInputElement).checked).toBe(true)
  expect((screen.getAllByLabelText('温度 °C')[0] as HTMLInputElement).value).toBe('17')
})

test('来源页选择款色和图库，保存后按款号和图片复核，过期则撤下', async () => {
  await mount()
  go('衣橱')
  click('添加单品')
  click('官网链接', modal())
  input('品牌官网商品页', 'http://example.test', modal())
  click('读取商品', modal())
  expect(modal().getByRole('alert').textContent).toContain('https://')
  input('品牌官网商品页', exampleProduct.url, modal())
  click('读取商品', modal())
  await modal().findByLabelText('选择目标款')
  input('选择目标款', '1', modal())
  expect(modal().getByText(/原价 20 EUR/)).toBeTruthy()
  expect(modal().getByDisplayValue('蓝色')).toBeTruthy()
  input('选择目标款', '0', modal())
  fireEvent.click(modal().getByText(/指定官网上身图/))
  click('商品视图 1', modal())
  click('官网上身参考 2', modal())
  fireEvent.click(modal().getByText(/我已核对/))
  click('确认入橱', modal())
  await waitFor(async () =>
    expect((await readLocal())?.items[0].source).toMatchObject({
      verified: true,
      sku: 'WH',
      modelUrl: exampleProduct.images[1],
    }),
  )
  click(/The Shirt/)
  click('围绕它搭配', modal())
  click('查看模特示意')
  fireEvent.click(await screen.findByRole('button', { name: /官网实拍/ }))
  expect(screen.getByRole('img', { name: /官网单件上身参考/ }).getAttribute('src')).toBe(
    exampleProduct.images[1],
  )
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('product')
      ? Response.json({ ...exampleProduct, variants: [] })
      : defaultRequest(url),
  )
  fireEvent(window, new Event('online'))
  await screen.findByText(/官网图未能复核/)
  expect(screen.queryByRole('img', { name: /官网单件上身参考/ })).toBeNull()
  click(/重新核对 The Shirt/)
  click('更新官网图集', modal())
  await modal().findByText(/原款已无法匹配/)
  expect(modal().getByDisplayValue('白色')).toBeTruthy()
  vi.mocked(fetch).mockImplementation(defaultRequest)
  input('护理要求', '只手洗', modal())
  click('更新官网图集', modal())
  await modal().findByText(/已复核原款/)
  expect(modal().getByDisplayValue('只手洗')).toBeTruthy()
  click('移除官网上身参考', modal())
  click('保存修改', modal())
  await waitFor(async () => expect((await readLocal())?.items[0].source.modelUrl).toBeUndefined())
})

test('手填商品网址，编辑洗护、合并同款、筛选和移除', async () => {
  await mount()
  go('衣橱')
  click('下装')
  click('自己录入')
  click('官网链接', modal())
  input('品牌官网商品页', 'https://example.com/item', modal())
  click('仅保留链接', modal())
  input('单品名称', '斜纹裤', modal())
  input('颜色', '沙色', modal())
  input('标码', 'S', modal())
  input('品牌', 'A', modal())
  input('购入价 ¥', '380', modal())
  fireEvent.click(modal().getByText(/版型、成分与洗护/))
  input('版型', '宽松', modal())
  input('厚度', '轻薄', modal())
  input('标签成分', '麻', modal())
  input('护理要求', '手洗', modal())
  click('休闲', modal())
  fireEvent.click(modal().getByText(/我已核对/))
  click('确认入橱', modal())
  click(/斜纹裤/)
  click('收纳', modal())
  input('可穿状态', '可穿')
  click('清除筛选')
  input('搜索衣橱', '沙色')
  click(/斜纹裤/)
  click('可穿', modal())
  click('下装')
  click('添加单品')
  input('单品名称', '斜纹裤', modal())
  input('颜色', '沙色', modal())
  fireEvent.click(modal().getByText(/我已核对/))
  click('确认入橱', modal())
  expect(modal().getByRole('alert').textContent).toContain('相似')
  click('合并到这件', modal())
  await waitFor(async () =>
    expect((await readLocal())?.items).toMatchObject([
      { care: '手洗', status: '可穿', source: { url: 'https://example.com/item' } },
    ]),
  )
  click(/斜纹裤/)
  click('编辑单品', modal())
  input('购入价 ¥', '350', modal())
  click('保存修改', modal())
  click(/斜纹裤/)
  expect(modal().getByText('¥350')).toBeTruthy()
  click('移除单品', modal())
  click('确认移除', modal())
  await waitFor(async () => expect((await readLocal())?.items.length).toBe(0))
})
test('购物先比缺口，再对比实测旧衣，下单后按退货或留下同步衣橱', async () => {
  const ref = {
    ...entries[1],
    reference: true,
    fit: {
      method: '成衣围度' as const,
      shoulderType: '正肩' as const,
      shoulder: 46,
      chest: 112,
      length: 73,
    },
  }
  await mount({ ...wardrobe, items: [ref, entries[2], entries[3]] })
  go('买不买')
  click('我缺什么')
  input('想补的品类', '上装', modal())
  input('具体用途', '见客', modal())
  input('预算上限 ¥', '900', modal())
  for (const label of [/已核对这个品类/, '需要防雨', '走路多']) fireEvent.click(modal().getByText(label))
  click('用这些条件比较商品', modal())
  expect(screen.getByDisplayValue('900')).toBeTruthy()
  click('换件商品')
  input('商品名称', '休闲衬衫')
  input('颜色', '天蓝')
  input('价格 ¥', '699')
  input('预期用途', '通勤')
  input('购买目的', '更新旧衣')
  input('同类合身参照', ref.id)
  fireEvent.click(screen.getByText(/成衣实测与尺码表/))
  input('成衣量法', '成衣围度')
  input('肩型', '正肩')
  input('尺寸及标签依据', '商家标注')
  input('肩宽 cm', '47')
  input('胸围 cm', '116')
  input('衣长 cm', '76')
  input('本次预算 ¥', '800')
  fireEvent.click(screen.getByText(/已试穿目标尺码/))
  click('对比这件商品')
  for (const cm of [1, 4, 3]) expect(screen.getByText(`多 ${cm} cm`)).toBeTruthy()
  fireEvent.click(screen.getByText('购前每次成本估算'))
  expect(screen.getByText('¥69.90 / 次')).toBeTruthy()
  go('我的')
  go('买不买')
  click('已下单，加入待收货')
  click(/休闲衬衫/)
  click('已退货', modal())
  go('衣橱')
  input('可穿状态', '已退货')
  click(/休闲衬衫/)
  click('更正为待收货', modal())
  go('买不买')
  click(/休闲衬衫/)
  click('确认留下', modal())
  await waitFor(async () =>
    expect((await readLocal())?.items.find((i) => i.name === '休闲衬衫')).toMatchObject({
      status: '可穿',
      price: 699,
      fit: { shoulder: 47 },
    }),
  )
})
test('按天规划、更新预报、复用和移除衣物、出发和结束', async () => {
  await mount(wardrobe)
  go('旅行')
  click('已出发，只用已带衣物')
  expect(screen.getByText(/确认目的地/)).toBeTruthy()
  input('目的地', '上海')
  click('2 天')
  fireEvent.click(screen.getByText('只带一双鞋'))
  click('更新预报')
  await screen.findByText(/已更新 1 天/)
  fireEvent.change(screen.getAllByLabelText('主要活动')[1], { target: { value: '约会' } })
  fireEvent.change(screen.getAllByLabelText('温度 °C')[1], { target: { value: '19' } })
  fireEvent.click(screen.getAllByText('雨雪')[1])
  fireEvent.click(screen.getAllByText('走路多')[1])
  input('贴身换洗（套）', '3')
  fireEvent.click(screen.getByText('已备换洗'))
  fireEvent.click(screen.getAllByRole('button', { name: /移出行李/ })[0])
  click(/恢复可选的/)
  fireEvent.click(screen.getByText('核对额外带上的衣物'))
  click('拍照或添加已带衣物')
  input('单品名称', '随行衬衫', modal())
  input('颜色', '淡蓝', modal())
  fireEvent.click(modal().getByText(/我已核对/))
  click('确认入橱', modal())
  const bag = within(screen.getByRole('complementary'))
  fireEvent.click(bag.getByLabelText('牛仔裤'))
  click('已出发，只用已带衣物')
  expect(stage().getAllByRole('button', { name: /随行衬衫|牛仔裤/ })).toHaveLength(2)
  go('旅行')
  click('结束行程')
  click('新行程')
  click('开始新行程', modal())
  expect((screen.getByLabelText('目的地') as HTMLInputElement).value).toBe('')
  await waitFor(async () => expect((await readLocal())?.trip?.departed).toBe(false))
})
test('跨设备恢复在确认前不写本机，不向备份服务发送原档案', async () => {
  await mount()
  go('我的')
  click('跨设备资料')
  fireEvent.click(await modal().findByRole('button', { name: '恢复' }))
  input('备份账号', 'abc', modal())
  input('备份口令', 'ab', modal())
  fireEvent.click(modal().getByText(/同意登录/))
  click('验证口令并恢复', modal())
  expect(modal().getByRole('alert').textContent).toContain('至少 12 位')
  input('备份口令', crypto.randomUUID(), modal())
  click('验证口令并恢复', modal())
  await modal().findByText(/已找到/)
  const request = vi.mocked(fetch).mock.calls.find(([url]) => String(url).includes('backup'))
  expect(JSON.parse(String(request?.[1]?.body))).not.toHaveProperty('data')
  expect((await readLocal())?.items.length).toBe(0)
  click('确认恢复到本机', modal())
  await waitFor(async () => expect((await readLocal())?.items.length).toBe(entries.length))
  go('我的')
  click('跨设备资料')
  await modal().findByText('创建账号并备份')
  close()
})
