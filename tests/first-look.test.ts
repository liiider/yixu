import { describe, expect, test } from 'vitest'
import { initialData, initialContext, newItem, newPurchase } from '../src/domain/defaults'
import { command } from '../src/domain/assistant'
import { analyze, compareFit, fittingRoom } from '../src/domain/shopping'
import type { Item } from '../src/domain/schema'

const ref: Item = {
  ...newItem(),
  name: '牛津纺衬衫',
  color: '白色',
  reference: true,
  evidence: '本人实测',
  fit: { method: '成衣围度', shoulderType: '正肩', shoulder: 46, chest: 112, length: 73 },
}
const shirt = (fit: Partial<Item['fit']>): Item => ({
  ...ref,
  id: crypto.randomUUID(),
  name: '蓝衬衫',
  reference: false,
  fit: { ...ref.fit, ...fit },
})

describe('先说穿着感受，需要时再看数字', () => {
  test('对话和购买页用同一份参照，问合身只回答动作', () => {
    const data = { ...initialData(), items: [ref] }
    const result = command('穿上会不会紧？', {
      data,
      ctx: initialContext(data),
      look: { pieces: [], locks: [] },
      page: '买不买',
      purchase: { ...newPurchase(), item: shirt({ chest: 106 }) },
    })
    expect(result.message).toMatch(/伸手|抱/)
    expect(result.message).not.toMatch(/cm|厘米|暂缓|购买/)
    expect(result.purchase).toBeUndefined()
  })
  test('不把同一大类当成同款，可机洗和不可干洗不会误报需要干洗', () => {
    const data = initialData()
    const trousers = { ...newItem('下装'), name: '西装裤', color: '黑色', care: '可机洗，不可干洗' }
    const shorts = { ...newItem('下装'), name: '运动短裤', color: '黑色' }
    const pref = {
      styles: [],
      colors: '',
      cut: '未指定' as const,
      walk: false,
      layering: false,
      easyCare: true,
      sensitivity: '',
    }
    const result = analyze(
      { ...data, items: [shorts], profile: { ...data.profile, preferences: { 通勤: pref } } },
      { ...newPurchase(), item: trousers, use: '通勤' },
    )
    expect(result.alternative).toBeUndefined()
    expect(result.verdict).toBe('建议先试')
    expect(result.notes.join('')).not.toMatch(/运动短裤|洗衣机/)
  })
  test.each([0.5, -0.5, 0])('细小差值 %s 仍能复核，不据此断言体感', (delta) => {
    const target = shirt({ chest: 112 + delta })
    const advice = fittingRoom(target, ref)
    expect(compareFit(target, ref).diff.chest).toBe(delta)
    expect(advice).toContain('牛津纺衬衫')
    expect(advice).toMatch(/接近|相近/)
    expect(advice).not.toMatch(/\d|厘米|cm|勒|紧|宽松|一定|肯定/)
  })
  test('把注意力放在动作上，优先看影响活动的差别', () => {
    expect(fittingRoom(shirt({ chest: 106, length: 77 }), ref)).toMatch(/伸手|伸直|抬手|抱/)
    expect(fittingRoom(shirt({ length: 77 }), ref)).toContain('下摆')
    const jeans = { ...newItem('下装'), name: '直筒裤', fit: { ...ref.fit, waist: 78 } }
    expect(fittingRoom({ ...jeans, fit: { ...jeans.fit, waist: 74 } }, jeans)).toMatch(/坐下/)
    expect(fittingRoom(shirt({ chest: 106 }), ref)).not.toMatch(/\d|厘米|cm|一定/)
  })
  test('量法不兼容、不同肩型、没有参照时不制造确定感', () => {
    const diff = shirt({ method: '平铺宽度', chest: 56 })
    expect(fittingRoom(diff, ref)).not.toMatch(/接近|更窄|更宽|紧了|宽松/)
    expect(fittingRoom(shirt({ shoulderType: '落肩', shoulder: 60 }), ref)).not.toContain('肩宽')
    expect(fittingRoom(newItem('鞋履'))).toContain('走')
  })
  test('情境优先，用已有的衣物给出可操作的建议', () => {
    const result = analyze(
      { ...initialData(), items: [ref] },
      { ...newPurchase(), use: '通勤', item: shirt({ chest: 112.5 }) },
    )
    expect(result.verdict).toBe('建议暂缓')
    expect(result.notes.join('')).toContain(ref.name)
    expect(result.notes.join('')).not.toMatch(/差值|用途重合|功能缺口|确认价格和预算|cm|厘米/)
    expect(result.notes.length).toBeLessThanOrEqual(2)
  })
})
