import { expect, test } from 'vitest'
import { initialData, initialContext, newItem, preferences } from '../src/domain/defaults'
import { change, checkLook, choose, signature, toggleLock } from '../src/domain/outfit'
import type { Item, Category } from '../src/domain/schema'

const coat = (name: string, color: string, features: Partial<Item> = {}) =>
  piece('外套', name, color, features)
const piece = (category: Category, name: string, color: string, features: Partial<Item> = {}): Item => ({
  ...newItem(category),
  name,
  color,
  ...features,
})
const shirt = piece('上装', '衬衫', '白色')
const trousers = piece('下装', '直筒裤', '黑色')
const shoes = piece('鞋履', '德训鞋', '灰色')
const base = initialData()
const ctx = initialContext(base)
const hot = { ...ctx, temp: 27 }
const owned = (...items: Item[]) => ({ ...base, items })
const only = (category: Category) => (i: Item) => i.category === category

test('锁定一件醒目的衣服后，优先找到接得住它的内搭、裤装和鞋', () => {
  const jacket = coat('夹克', '红色')
  const data = owned(
    jacket,
    piece('上装', '卫衣', '橙色'),
    shirt,
    piece('下装', '阔腿裤', '紫色'),
    trousers,
    piece('鞋履', '运动鞋', '黄色'),
    shoes,
  )
  const result = choose(data, ctx, { keep: [jacket], locks: [jacket.id] })
  expect(result.pieces).toEqual([jacket, shirt, trousers, shoes])
  expect(result.locks).toEqual([jacket.id])
})
test('廓形一起选，修身外套里避免叠宽大厚毛衣，换掉外套可重配', () => {
  const jacket = coat('短外套', '黑色', { cut: '修身' })
  const heavy = piece('上装', '粗针织毛衣', '白色', { cut: '宽松', warmth: '保暖' })
  const data = owned(jacket, heavy, shirt, trousers, shoes)
  expect(choose(data, ctx).pieces.find(only('上装'))).toEqual(shirt)
  expect(choose(data, ctx, { keep: [heavy] }).pieces).toContain(heavy)
})
test('缺少场合标签也能用名称做搭配，保留原始标签，雨天和久走以本人确认优先', () => {
  const tee = piece('上装', '运动背心', '白色')
  const pants = piece('下装', '运动短裤', '黑色')
  const boots = piece('鞋履', '皮鞋', '黑色')
  const shoesForWalking = { ...shoes, walk: true }
  const shell = coat('外套', '紫色', { rain: true })
  const data = owned(coat('西装', '黑色'), shell, tee, shirt, pants, trousers, shoesForWalking, boots)
  const meeting = { ...ctx, scene: '见客' as const }
  const formal = choose(data, meeting)
  expect(formal.pieces.map((i) => i.name)).toEqual(['西装', '衬衫', '直筒裤', '皮鞋'])
  const commute = choose(data, { ...meeting, rain: true, walk: true })
  expect(commute.pieces).toContain(shell)
  expect(commute.pieces).toContain(shoesForWalking)
  expect(shirt.scenes).toEqual([])
  expect(shoesForWalking.rain).toBe(false)
})
test('真实衣物会跟随场景风格，偏好关闭后不偷偷继续使用', () => {
  const stone = piece('上装', '衬衫', '米白')
  const blue = piece('上装', '衬衫', '浅蓝')
  const data = owned(stone, blue, trousers, shoes)
  const pref = { ...preferences(data, '通勤'), styles: ['冷调简约' as const] }
  const chosen = { ...data, profile: { ...data.profile, preferences: { 通勤: pref } } }
  expect(choose(chosen, hot).pieces[0]).toBe(blue)
  expect(choose({ ...chosen, profile: { ...chosen.profile, personalized: false } }, hot)).toEqual(
    choose(data, hot),
  )
})
test('换搭继续探索没有持久化的候选，视觉相同的两件不会轮流占屏', () => {
  const same = piece('上装', '白色衬衣', 'White')
  const knit = piece('上装', '针织衫', '灰色')
  const blue = piece('上装', 'T恤', '蓝色')
  const data = owned(shirt, same, knit, blue, trousers, shoes)
  const one = choose(data, hot)
  const two = change(data, hot, one)
  const three = change(data, hot, two)
  expect(new Set([one, two, three].map((look) => look.pieces[0].color.replace('White', '白色'))).size).toBe(
    3,
  )
  expect(new Set([one, two, three].map(signature)).size).toBe(3)
  expect(Object.keys(data)).toEqual(Object.keys(base))
})
test('连衣裙能和上下装轮换，裤装锁定时不改成连衣裙', () => {
  const dress = piece('连体装', '浅蓝连衣裙', '浅蓝', { scenes: ['约会'], warmth: '轻薄' })
  const data = owned(shirt, trousers, dress, shoes)
  const date = { ...hot, scene: '约会' as const }
  const initial = choose(data, date)
  expect(initial.pieces).toEqual([dress, shoes])
  const next = change(data, date, initial)
  expect(next.pieces).toEqual([shirt, trousers, shoes])
  expect(change(data, date, toggleLock(next, trousers.id))).toEqual(toggleLock(next, trousers.id))
  expect(checkLook(data, date, initial).ready).toBe(true)
})
test('换一套时不会因为新鲜感把薄衣换成过热的厚毛衣', () => {
  const heavy = piece('上装', '加绒毛衣', '灰色', { warmth: '很厚' })
  const cool = { ...shirt, warmth: '轻薄' as const }
  const data = owned(cool, heavy, trousers, shoes)
  const initial = choose(data, hot)
  expect(change(data, hot, initial)).toEqual(initial)
  expect(change(data, hot, initial, '上装')).toEqual(initial)
  const onlyThick = owned(heavy, trousers, shoes)
  expect(checkLook(onlyThick, hot, choose(onlyThick, hot)).ready).toBe(false)
})
test('一千件衣橱也能在合理时间内找到被锁的最后一件，保持类别唯一', () => {
  const items = Array.from({ length: 1000 }, (_, i) =>
    piece(
      (['外套', '上装', '下装', '鞋履'] as const)[i % 4],
      `款式${i}`,
      ['黑色', '红色', '绿色', '浅蓝', '灰色'][i % 5],
    ),
  )
  const data = owned(...items)
  const start = performance.now()
  const last = items[items.length - 1]
  const result = choose(data, ctx, { keep: [last], locks: [last.id] })
  expect(result.pieces).toHaveLength(4)
  expect(new Set(result.pieces.map((i) => i.category)).size).toBe(4)
  expect(result.pieces.at(-1)).toBe(items.at(-1))
  expect(performance.now() - start).toBeLessThan(1200)
})
