import { expect, test } from 'vitest'
import { newTrip } from '../src/domain/defaults'
import { readItinerary, planDraft } from '../src/domain/itinerary'

const today = '2026-12-28'
test('相对日期跨年，逐日提取活动，不把夜数和一双鞋当成天数', () => {
  const info = readItinerary(
    '周五去杭州三天两晚，第一天见客户，第二天逛博物馆，第三天聚餐，只带一双鞋',
    today,
  )
  expect(info).toMatchObject({
    city: '杭州',
    start: '2027-01-01',
    oneShoe: true,
    days: [{ scene: '见客' }, { scene: '步行', walk: true }, { scene: '聚餐' }],
  })
  expect(readItinerary('明天去上海两天，第二天有雨', today)).toMatchObject({
    city: '上海',
    start: '2026-12-29',
    days: [{}, { rain: true }],
  })
  expect(readItinerary('下周二去厦门出差3天', today)).toMatchObject({ city: '厦门', start: '2027-01-05' })
  expect(readItinerary('1月3日到苏州，待两天', today)?.start).toBe('2027-01-03')
  expect(readItinerary('周五到周日去北京出差', today)?.days).toHaveLength(3)
})
test('不猜测空白、错误日期、天数超出范围的行程', () => {
  expect(readItinerary('我要出去玩', today)).toBeUndefined()
  expect(readItinerary('明天去杭州四天', today)).toBeUndefined()
  expect(readItinerary('2月30日去杭州两天', today)).toBeUndefined()
  expect(readItinerary('去杭州', today)?.start).toBeUndefined()
})
test('草稿必须经确认才生效，不继承其他城市天气，不擅自勾选行李', () => {
  const old = {
    ...newTrip(today),
    city: '苏州',
    packed: ['id1'],
    days: [{ scene: '通勤' as const, walk: false, rain: true, source: '预报' as const, temp: 11 }],
  }
  const draft = planDraft({ city: '杭州', days: [{ scene: '约会' }] }, old)
  expect(old.city).toBe('苏州')
  expect(draft.city).toBe('杭州')
  expect(draft.days[0].temp).toBeUndefined()
  expect(draft.days[0].source).toBe('待确认')
  expect(draft.packed).toEqual(['id1'])
  expect(draft.departed).toBe(false)
  expect(planDraft({ days: [{ walk: true }] }, old).days[0]).toMatchObject({
    temp: 11,
    rain: true,
    walk: true,
  })
})
