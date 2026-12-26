import { describe, expect, test } from 'vitest'
import {
  catalog,
  confirmBasic,
  initialData,
  initialContext,
  newItem,
  newPurchase,
  newTrip,
} from '../src/domain/defaults'
import { choose, change, reconcile, checkLook, signature } from '../src/domain/outfit'
import { command } from '../src/domain/assistant'
import { analyze, compareFit, cost, gap } from '../src/domain/shopping'
import { plan, onTrip, removeFromPacking } from '../src/domain/travel'
import { dataSchema, type Item } from '../src/domain/schema'

const data = initialData()
const ctx = initialContext(data)
const basics = catalog.map((item, i) => confirmBasic(item, `piece-${i}`))
const full = { ...data, items: basics }
const wear = choose(full, ctx)

describe('今日的组合、锁定与真实衣橱', () => {
  test('新用户看到设计稿的配色，但未确认的基础款绝不入橱', () => {
    const preview = choose(data, ctx)
    expect(preview.pieces.map((i) => i.name)).toEqual(['短外套', '灰针织', '牛仔裤', '德训鞋'])
    expect(checkLook(data, ctx, preview).missing).toEqual(['外套', '上装', '下装', '鞋履'])
    expect(data.items).toHaveLength(0)
    const mine = { ...data, items: [basics[2]] }
    expect(checkLook(mine, ctx, choose(mine, ctx)).missing).toEqual(['外套', '上装', '鞋履'])
    expect(mine.items).toHaveLength(1)
  })
  test('排除待洗、收纳、在途和已退货的单品，状态优先于锁', () => {
    for (const status of ['待洗', '收纳', '待收货', '已退货'] as const) {
      const items = basics.map((i) => (i.id === wear.pieces[2].id ? { ...i, status } : i))
      const next = reconcile({ ...full, items }, ctx, { ...wear, locks: [wear.pieces[2].id] })
      expect(next.locks).toEqual([])
      expect(next.pieces.some((i) => i.status !== '可穿')).toBe(false)
    }
  })
  test('有衣服时换搭只用可穿品，换单件不扰动其他位置', () => {
    const held = { ...wear, locks: [wear.pieces[2].id] }
    expect(change(full, ctx, held).pieces[2]).toEqual(wear.pieces[2])
    const one = change(full, ctx, held, '上装')
    expect(one.pieces.filter((i) => i.category !== '上装')).toEqual(
      wear.pieces.filter((i) => i.category !== '上装'),
    )
    expect(signature(one)).not.toBe(signature(held))
    expect(change(full, ctx, held, '下装')).toEqual(held)
    expect(choose(full, ctx).locks).toEqual([])
    const only = { ...data, items: wear.pieces }
    expect(change(only, ctx, wear)).toEqual(wear)
  })
  test('支持连体装和用户明确排除的品类，高温不强加外套', () => {
    const dress = { ...newItem('连体装'), id: 'one', color: '黑', name: '连衣裙' }
    const closet = { ...data, items: [dress, basics[3]] }
    const hot = { ...ctx, temp: 28 }
    expect(choose(closet, hot).pieces.map((i) => i.category)).toEqual(['连体装', '鞋履'])
    const noShoes = { ...closet, profile: { ...closet.profile, excluded: ['鞋履' as const] } }
    expect(choose(noShoes, hot).pieces).toEqual([dress])
  })
  test('下雨与走路多时选择明确支持相应功能的单品', () => {
    const rainy = { ...ctx, rain: true, walk: true }
    const look = choose(full, rainy)
    expect(look.pieces.find((i) => i.category === '外套')?.rain).toBe(true)
    expect(look.pieces.find((i) => i.category === '鞋履')?.walk).toBe(true)
  })
  test('页面和指令共用锁定状态，歧义不直接执行', () => {
    const look = { ...wear, locks: [wear.pieces[2].id] }
    const result = command('下午见客户，保留这条裤子，换件正式点的上衣', { data: full, ctx, look })
    expect(result.look?.pieces[1].id).not.toEqual(wear.pieces[1].id)
    expect(result.look?.pieces[2].id).toBe(wear.pieces[2].id)
    expect(result.look?.locks).toEqual(look.locks)
    expect(command('换掉这件', { data: full, ctx, look }).look).toBeUndefined()
    expect(command('把这套收藏起来', { data: full, ctx, look }).data).toBeUndefined()
  })
})

describe('只比较可证实的信息', () => {
  const ref: Item = {
    ...basics[1],
    name: '合身衬衫',
    reference: true,
    fit: { method: '成衣围度', shoulderType: '正肩', shoulder: 46, chest: 112, length: 73 },
  }
  const target: Item = {
    ...ref,
    reference: false,
    id: 'new',
    fit: { ...ref.fit, shoulder: 47, chest: 116, length: 76 },
    price: 699,
  }
  test('同量法的成衣差值；缺失量法、不同肩型不误算', () => {
    expect(compareFit(target, ref).diff).toMatchObject({ shoulder: 1, chest: 4, length: 3 })
    expect(compareFit({ ...target, fit: { ...target.fit, method: '未知' } }, ref).diff).toEqual({})
    expect(compareFit({ ...target, fit: { ...target.fit, method: '平铺宽度' } }, ref).diff).toEqual({})
    expect(
      compareFit({ ...target, fit: { ...target.fit, shoulderType: '落肩' } }, ref).diff.shoulder,
    ).toBeUndefined()
    expect(compareFit(target, basics[2]).diff).toEqual({})
    expect(cost(699, 10)).toBe('69.90')
    expect(cost(699, 30)).toBe('23.30')
    expect(cost(undefined, 30)).toBeUndefined()
    expect(cost(699, 0)).toBeUndefined()
  })
  test('有替代、超预算、新增需求未明确时，建议不冒进', () => {
    const request = { ...newPurchase(), item: target, use: '通勤' as const, budget: 800 }
    expect(analyze({ ...full, items: [ref, ...basics] }, request).verdict).toBe('建议暂缓')
    expect(analyze(data, { ...request, budget: 400 }).verdict).toBe('建议暂缓')
    expect(analyze(data, newPurchase()).verdict).toBe('信息不足')
    expect(analyze(data, request).verdict).toBe('建议先试')
    const jacket = { ...request, item: basics[0], rain: true }
    expect(analyze({ ...data, items: [basics[0]] }, jacket).notes.join('')).toContain('防雨')
    expect(gap({ ...data, items: [{ ...basics[3], status: '待洗' }] }, '鞋履', ctx, false)).toContain(
      '待洗',
    )
  })
})

describe('旅行出发和数据边界', () => {
  test('优先复用鞋、外套，去重清单；取出后重算受影响日期', () => {
    const trip = { ...newTrip(), city: '杭州', oneShoe: true }
    const result = plan(full, trip)
    expect(result.days).toHaveLength(3)
    expect(result.list.filter((i) => i.category === '鞋履')).toHaveLength(1)
    expect(new Set(result.list.map((i) => i.id)).size).toBe(result.list.length)
    const shoe = result.list.find((i) => i.category === '鞋履')
    if (!shoe) throw new Error('missing footwear')
    const { next, affected } = removeFromPacking(trip, result, shoe.id)
    expect(affected).toHaveLength(3)
    expect(plan(full, next).list).not.toContainEqual(shoe)
  })
  test('途中不补入未带衣物，含结束日，次日恢复；不凭空生成缺失的衣服', () => {
    const trip = { ...newTrip('2026-12-24'), departed: true, packed: [basics[2].id] }
    expect(onTrip(trip, '2026-12-26')).toBe(true)
    expect(onTrip(trip, '2026-12-27')).toBe(false)
    const result = plan(full, trip)
    expect(result.list.map((i) => i.id)).toEqual(trip.packed)
    expect(result.days[0].issues.length).toBeGreaterThan(0)
  })
  test('拒收篡改后的存档与危险图片地址', () => {
    expect(dataSchema.safeParse(full).success).toBe(true)
    expect(
      dataSchema.safeParse({ ...data, items: [{ ...basics[0], photo: 'javascript:alert(1)' }] }).success,
    ).toBe(false)
    expect(dataSchema.safeParse({ ...data, trip: { ...newTrip(), days: [] } }).success).toBe(false)
  })
})
