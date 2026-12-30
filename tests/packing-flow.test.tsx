// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { initialData, newItem, newTrip } from '../src/domain/defaults'
import { readTripScreenshot } from '../src/domain/itinerary'
import { plan } from '../src/domain/travel'
import { readLocal } from '../src/services/persistence'
import { click, go, mount, wardrobe, input, modal, defaultRequest } from './render'

const today = '2026-12-30'
test('每日天气只出现一次，日期可直接展开修改。填目的地后才显示预报隐私提示', async () => {
  await mount()
  go('旅行')
  expect(screen.queryByRole('link', { name: 'Open-Meteo' })).toBeNull()
  expect(screen.getAllByText('天气待确认')).toHaveLength(3)
  expect(screen.queryByText(/天气待临近确认/)).toBeNull()
  expect(screen.getAllByText(/缺少/)).toHaveLength(1)
  expect(screen.getByText(/全程缺少.*鞋履/)).toBeTruthy()
  const summary = screen.getByText(/步行/, { selector: 'h3' }).closest('summary')
  expect(summary?.textContent).not.toContain('走路多')
  if (!summary) throw new Error('缺少每日行程入口')
  fireEvent.click(summary)
  expect(summary.closest('details')?.open).toBe(true)
  fireEvent.change(screen.getAllByLabelText('温度 °C')[1], { target: { value: '16' } })
  expect(summary.textContent).toContain('16 °C')
  expect(screen.getAllByText('天气待确认')).toHaveLength(2)
  fireEvent.change(screen.getAllByLabelText('温度 °C')[1], { target: { value: '32' } })
  expect(screen.queryByText(/全程缺少/)).toBeNull()
  expect(screen.getAllByText(/缺少/)).toHaveLength(3)
  input('目的地', '上海')
  expect(screen.getByRole('link', { name: 'Open-Meteo' })).toBeTruthy()
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('meteo'))).toBe(false)
})
test('本机行程截图只提取目的地、日期和每天需求，剔除订单和联系人，支持跨年', () => {
  const draft = readTripScreenshot(
    '联系人：赵小青 13800000001\n订单号 908243763\n目的地：杭州\n12月31日 至 1月2日\n第1天 见客户\nDay 2 逛博物馆 有雨\n第三天 聚餐\n只带一双鞋',
    today,
  )
  expect(draft).toMatchObject({
    city: '杭州',
    start: '2026-12-31',
    oneShoe: true,
    days: [{ scene: '见客' }, { scene: '步行', rain: true, walk: true }, { scene: '聚餐' }],
  })
  expect(JSON.stringify(draft)).not.toMatch(/赵小青|13800|90824|联系人/)
  expect(readTripScreenshot('乘客 赵小青 13800000001\n订单编号：20261230', today)).toBeUndefined()
  expect(readTripScreenshot('目的地 北京\n1月3日-6日', today)).toBeUndefined()
  expect(readTripScreenshot('目的地 北京\n2027-01-03\n一天', today)).toMatchObject({
    city: '北京',
    start: '2027-01-03',
    days: [{}],
  })
  expect(readTripScreenshot('去深圳三天\n日期 2027年1月5日', today)).toMatchObject({
    city: '深圳',
    start: '2027-01-05',
  })
  expect(readTripScreenshot('目的地 上海\n2027-02-29 至 2027-03-01', today)).toBeUndefined()
  expect(readTripScreenshot('上海 → 杭州\n2027-01-03 至 2027-01-04', today)).toMatchObject({
    city: '杭州',
    start: '2027-01-03',
    days: [{}, {}],
  })
  expect(readTripScreenshot('目的地 上海\n目的地 北京\n1月5日 两天', today)?.city).toBeUndefined()
})
test('优先选能覆盖全程的一双鞋，换洗不足和降雨冲突提示到具体日期', () => {
  const trip = { ...newTrip(today), oneShoe: true, city: '绍兴' }
  const a = {
    ...newItem('鞋履'),
    name: '走路鞋',
    color: '白',
    scenes: ['步行', '休闲'] as const,
    walk: true,
  }
  const b = { ...newItem('鞋履'), name: '皮鞋', color: '黑', scenes: ['见客'] as const }
  const c = {
    ...newItem('鞋履'),
    name: '合适的鞋',
    color: '藏青',
    scenes: [...trip.days.map((d) => d.scene)],
    walk: true,
  }
  const data = {
    ...initialData(),
    items: [
      { ...a, scenes: [...a.scenes] },
      { ...b, scenes: [...b.scenes] },
      c,
      { ...newItem(), name: '衬衫', color: '白' },
    ],
  }
  const full = plan(data, trip)
  expect(full.list.filter((i) => i.category === '鞋履')).toEqual([c])
  expect(full.days[1].issues.join('')).toMatch(/换洗/)
  expect(full.days[0].issues.join('')).not.toMatch(/换洗/)
  const conflict = plan({ ...data, items: data.items.filter((i) => i.id !== c.id) }, trip)
  expect(conflict.days.some((d) => d.issues.some((s) => s.includes('一双鞋')))).toBe(true)
})
test('没有在线模型也有行程截图入口，批量确认只包括当前计划，能撤销', async () => {
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('capabilities')
      ? Response.json({ assistant: false, render: false, sync: false, brand: false })
      : defaultRequest(url),
  )
  await mount(wardrobe)
  go('旅行')
  expect(screen.getByLabelText('选择行程截图')).toBeTruthy()
  input('说说这趟旅行', '今天去杭州两天，第一天上班，第二天休闲')
  click('整理行程')
  fireEvent.click(screen.getByText('调整这份草稿'))
  input('确认目的地', '苏州')
  expect((await readLocal())?.trip).toBeUndefined()
  click('按这个安排行李')
  click(/确认带齐/)
  const count = await waitFor(async () => {
    const trip = (await readLocal())?.trip
    expect(trip?.city).toBe('苏州')
    expect(trip?.packed.length).toBeGreaterThan(0)
    return trip?.packed.length ?? 0
  })
  expect(count).toBeLessThan(wardrobe.items.length)
  click('撤销')
  await waitFor(async () => expect((await readLocal())?.trip?.packed).toEqual([]))
})
test('旅行补录多件可一次确认，已带清单和衣橱一起撤销', async () => {
  await mount()
  go('旅行')
  fireEvent.click(screen.getByText('额外衣物'))
  click('拍照或添加已带衣物')
  input('描述这件衣服', '白衬衫、牛仔裤、运动鞋', modal())
  click('本机整理', modal())
  click('确认拥有并带上 3 件', modal())
  await waitFor(async () => {
    const saved = await readLocal()
    expect(saved?.items.length).toBe(3)
    expect(saved?.trip?.packed.slice().sort()).toEqual(saved?.items.map((i) => i.id).sort())
  })
  click('撤销')
  await waitFor(async () => expect((await readLocal())?.items.length ?? 0).toBe(0))
})
