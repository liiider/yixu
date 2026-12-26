import { describe, expect, test } from 'vitest'
import {
  catalog,
  confirmBasic,
  initialContext,
  initialData,
  newItem,
  newPurchase,
  newTrip,
  preferences,
} from '../src/domain/defaults'
import { command, intentCategory } from '../src/domain/assistant'
import {
  choose,
  toggleLock,
  modelIndex,
  checkLook,
  available,
  alternatives,
  change,
} from '../src/domain/outfit'
import { duplicates, mergeItems, removeItem, saveItem } from '../src/domain/wardrobe'
import { analyze, ease, gap } from '../src/domain/shopping'
import type { Item } from '../src/domain/schema'
import { createSession, transition } from '../src/state'

const items = catalog.map((i) => confirmBasic(i))
const data = { ...initialData(), items }
const ctx = initialContext(data)
const base = createSession(data)
const look = base.look
const changeWith = (input: string) => command(input, base)
describe('场景要求', () => {
  test('整套替换也优先满足明确场合、雨雪和步行，缺替代时保留合适的单品', () => {
    const day = { ...ctx, scene: '见客' as const, rain: true, walk: true }
    const original = choose(data, day)
    const next = change(data, day, original)
    expect(next.pieces.find((i) => i.category === '外套')?.rain).toBe(true)
    expect(next.pieces.find((i) => i.category === '鞋履')?.walk).toBe(true)
    expect(next.pieces.find((i) => i.category === '下装')?.scenes).toContain('见客')
  })
  test('仅能配一双鞋或场合不匹配时，不能推断新衬衫能组成实穿方案', () => {
    const buy = {
      ...newPurchase(),
      item: { ...items[1], price: 500 },
      use: '通勤' as const,
      budget: 800,
      tested: true,
    }
    expect(analyze({ ...data, items: [items[3]] }, buy).verdict).toBe('建议先试')
    expect(analyze({ ...data, items: [items[0], items[6], items[3]] }, buy).verdict).toBe('建议先试')
  })
  test('明确要求的替换必须符合该要求，不能按当前索引取下一件', () => {
    const formal = changeWith('保留牛仔裤，换件正式的上衣去见客户')
    expect(formal.look?.pieces.find((p) => p.category === '上装')?.scenes).toContain('见客')
    const withOnePair = { ...data, items: items.filter((i) => !i.walk || i.id === items[3].id) }
    const walk = command('换双更耐走的鞋', { data: withOnePair, ctx, look })
    expect(walk.look?.pieces.find((p) => p.category === '鞋履')?.walk).toBe(true)
    expect(walk.message).toContain('保留')
    expect(changeWith('锁定裤子').look?.locks).toContain(items[2].id)
    expect(command('解锁裤子', { data, ctx, look: toggleLock(look, items[2].id) }).look?.locks).toEqual([])
    expect(changeWith('这条裤子在洗').data?.items[2].status).toBe('待洗')
    expect(command('换一套', { ...base, look: toggleLock(look, items[0].id) }).look?.pieces[0]).toEqual(
      items[0],
    )
    expect(changeWith('撤销').undo).toBe(true)
  })
  test.each([
    ['下雨', '通勤'],
    ['约会', '约会'],
    ['休闲', '休闲'],
    ['聚餐', '聚餐'],
    ['步行', '步行'],
    ['要见客户', '见客'],
    ['上班', '通勤'],
  ])('理解 %s', (text, scene) => {
    expect(changeWith(text).ctx?.scene).toBe(scene)
    expect(changeWith(text).data).toBeUndefined()
  })
  test('支持跨页面语境，长期偏好需明示', () => {
    expect(intentCategory('穿连衣裙')).toBe('连体装')
    expect(intentCategory('换夹克')).toBe('外套')
    expect(changeWith('以后出差优先考虑走路舒适').data?.profile.preferences.旅行?.walk).toBe(true)
    expect(changeWith('以后通勤要机洗').data?.profile.preferences.通勤?.easyCare).toBe(true)
    expect(changeWith('以后休闲喜欢宽松').data?.profile.preferences.休闲?.cut).toBe('宽松')
    expect(changeWith('以后都这样').data).toBeUndefined()
    const buy = command('通勤，预算 600 元，需要防雨', { ...base, page: '买不买' })
    expect(buy.purchase).toMatchObject({ budget: 600, rain: true, use: '通勤' })
    expect(command('雨天还缺什么外套', { ...base, page: '买不买' }).message).toContain('外套')
    const travel = command('第二天有雨', { ...base, page: '旅行' })
    expect(travel.trip?.days[1].rain).toBe(true)
    expect(command('只带一双鞋', { ...base, page: '旅行' }).trip?.oneShoe).toBe(true)
    expect(command('放宽鞋子要求', { ...base, page: '旅行' }).trip?.oneShoe).toBe(false)
    expect(
      command('第三天聚餐', {
        ...base,
        trip: { ...base.trip, days: base.trip.days.slice(0, 1) },
        page: '旅行',
      }).trip,
    ).toBeUndefined()
  })
  test('风格组合图仅匹配真实的同一组款色，温度和个性化会影响组合', () => {
    expect(modelIndex(look)).toBe(0)
    const swapped = change(initialData(), ctx, choose(initialData(), ctx))
    expect(modelIndex(swapped)).toBe(1)
    expect(modelIndex({ ...look, pieces: look.pieces.map((p) => ({ ...p, color: '改色' })) })).toBe(-1)
    const pref = preferences(data, '通勤')
    const personalized = {
      ...data,
      profile: {
        ...data.profile,
        preferences: {
          通勤: {
            ...pref,
            walk: true,
            layering: true,
            colors: '棕、白',
            styles: ['轻户外' as const],
            cut: '宽松' as const,
          },
        },
      },
    }
    expect(choose(personalized, ctx).pieces[2].name).toBe('休闲裤')
    expect(choose(data, { ...ctx, temp: -8 }).pieces[0].name).toBe('羽绒服')
    expect(choose(data, { ...ctx, temp: 29 }).pieces.some((p) => p.category === '外套')).toBe(false)
    expect(available(data, { ...ctx, restricted: true })).toEqual([])
    expect(alternatives(data, { ...ctx, restricted: true }, '上装')).toEqual([])
    expect(checkLook(data, { ...ctx, scene: '见客', rain: true }, look).issues.length).toBeGreaterThan(1)
    expect(toggleLock(look, 'missing')).toEqual(look)
  })
})
describe('本人数据和备份', () => {
  test('调整参照、识别重复和重定向旅行清单', () => {
    const old = { ...items[1], reference: true, price: 120, brand: '旧品牌' }
    const dup = { ...old, id: 'new', price: undefined, brand: '', name: old.name }
    const pair = saveItem(saveItem(data, old), dup)
    expect(pair.items.find((i) => i.id === old.id)?.reference).toBe(false)
    expect(duplicates(pair, dup)[0].id).toBe(old.id)
    const trip = { ...newTrip(), packed: [dup.id, old.id], omitted: [dup.id] }
    const merged = mergeItems({ ...pair, trip }, dup, old)
    expect(merged.trip?.packed).toEqual([old.id])
    expect(merged.items[0]).toMatchObject({ brand: '旧品牌', price: 120 })
    expect(removeItem(merged, old.id).trip?.packed).toEqual([])
    expect(() => saveItem(data, catalog[1])).toThrow()
  })
  test('途中行李只能是本人确认的已带项，结束后恢复', () => {
    const trip = { ...base.trip, departed: true, packed: [items[0].id] }
    const away = transition(base, { trip })
    expect(away.ctx.restricted).toBe(true)
    expect(away.look.pieces).toEqual([items[0]])
    const again = createSession({ ...data, trip })
    expect(again.ctx.restricted).toBe(true)
    const back = transition(away, { trip: { ...trip, departed: false } })
    expect(back.look.pieces).toHaveLength(4)
  })
  test('合身授权、统一平铺宽度、预算和使用条件', () => {
    const shirt: Item = {
      ...newItem(),
      name: '丝绸衬衫',
      color: '蓝色',
      price: 400,
      fit: { method: '平铺宽度', chest: 56, shoulderType: '正肩' },
    }
    const basis = { ...data, profile: { ...data.profile, body: { chest: 100 }, consent: true } }
    expect(ease(data, shirt)).toEqual([])
    expect(ease(basis, shirt)).toEqual(['胸围松量 +12 cm'])
    const buy = {
      ...newPurchase(),
      item: shirt,
      use: '通勤' as const,
      budget: 600,
      tested: true,
      motive: '更新旧衣' as const,
    }
    expect(analyze(basis, buy).verdict).toBe('值得考虑')
    expect(analyze(basis, { ...buy, item: { ...items[7], price: 400 }, walk: true }).verdict).toBe(
      '建议先试',
    )
    const careful = {
      ...basis,
      profile: {
        ...basis.profile,
        preferences: { 通勤: { ...preferences(data, '通勤'), easyCare: true } },
      },
    }
    expect(analyze(careful, { ...buy, item: { ...shirt, care: '仅干洗' } }).verdict).toBe('建议暂缓')
    expect(gap(data, '上装', ctx, true)).toContain('灰针织')
    expect(gap({ ...data, items: [items[0]] }, '外套', { ...ctx, rain: true }, true, 500)).toContain('500')
  })
})
