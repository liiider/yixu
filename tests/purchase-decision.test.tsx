// @vitest-environment jsdom
import { screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { initialData, newPurchase, newItem, preferences } from '../src/domain/defaults'
import { analyze } from '../src/domain/shopping'
import { shoppingConditions } from '../src/domain/purchase-intent'
import type { Item } from '../src/domain/schema'
import { readLocal } from '../src/services/persistence'
import { click, go, input, mount, entries, modal, close } from './render'
const shirt: Item = {
  ...newItem(),
  name: '棉衬衫',
  color: '藏青',
  size: 'M',
  price: 399,
  fit: { method: '成衣围度', shoulderType: '正肩', chest: 110, length: 70 },
}
const outfit = [entries[0], entries[2], entries[3]]
const base = { ...initialData(), items: outfit }
const buy = { ...newPurchase(), item: shirt, use: '通勤' as const }
test('购物意图只读本次明示的需求、目的与单一人民币预算，不捏造商品能力', () => {
  expect(shoppingConditions('上班坐地铁，打算替换旧衣，需要防雨，预算不超过1,200元，走路多')).toEqual({
    use: '通勤',
    rain: true,
    budget: 1200,
    walk: true,
    motive: '更新旧衣',
  })
  expect(shoppingConditions('单纯喜欢，预算 50 美元')).toEqual({ motive: '单纯喜欢' })
  for (const s of [
    '预算 300-500 元',
    '预算300或预算500',
    '预算 9.999 元',
    '预算100欧元',
    '预算 2000 到 3000',
  ])
    expect(shoppingConditions(s).budget).toBeUndefined()
  expect(shoppingConditions('不需要防雨，不用久走，不想替换旧衣')).toEqual({})
  expect(shoppingConditions('标注防雨，防雨夹克399元')).toEqual({})
})
test('只问一个关键问题。试过、价格合适、能组成整套才值得考虑，试穿不适优先', () => {
  expect(analyze(base, buy).next).toBe('试穿')
  const tested = { ...buy, tested: true }
  expect(analyze(base, tested).next).toBe('预算')
  expect(analyze(base, { ...tested, item: { ...shirt, price: undefined } }).next).toBe('价格')
  const ok = { ...tested, acceptedPrice: 399 }
  expect(analyze(base, ok).verdict).toBe('值得考虑')
  expect(analyze(base, { ...ok, item: { ...shirt, price: 400 } }).verdict).not.toBe('值得考虑')
  expect(analyze(base, { ...ok, budget: 300 }).verdict).toBe('建议暂缓')
  const uncomfortable = analyze(base, { ...ok, concern: '肩背有点紧' })
  expect(uncomfortable.verdict).toBe('建议暂缓')
  expect(uncomfortable.notes[0]).toMatch(/肩背/)
  expect(analyze({ ...base, items: [] }, ok).verdict).not.toBe('值得考虑')
  const careful = {
    ...base,
    profile: { ...base.profile, preferences: { 通勤: { ...preferences(base, '通勤'), easyCare: true } } },
  }
  expect(analyze(careful, ok).next).toBe('护理')
  expect(analyze(careful, { ...ok, item: { ...shirt, care: '可机洗' } }).verdict).toBe('值得考虑')
})
test('相似的旧衣可一键对比，不默认认定合身。已有同款在路上或收纳时须提醒，不把待收货当可穿', () => {
  const old = { ...shirt, id: 'old', name: '白衬衫', color: '白', fit: { ...shirt.fit, chest: 114 } }
  const basis = { ...base, items: [old, ...outfit] }
  const info = analyze(basis, buy)
  expect(info.ref).toBeUndefined()
  expect(info.suggestion).toEqual(old)
  expect(info.alternativeLook?.pieces).toContainEqual(old)
  expect(info.alternativeLook?.pieces).not.toContainEqual(shirt)
  expect(analyze(basis, { ...buy, referenceId: old.id }).feeling).toMatch(/胸前/)
  const next = { ...buy, tested: true, budget: 500 }
  for (const status of ['待收货', '待洗', '收纳'] as const) {
    const other = { ...shirt, id: 'old', status }
    const result = analyze({ ...base, items: [other, ...outfit] }, next)
    expect(result.repeated?.id).toBe(other.id)
    expect(result.verdict).toBe('建议暂缓')
    expect(result.notes.join('')).toContain(status)
    expect(result.alternative).toBeUndefined()
    expect(result.paired).not.toContain(other)
    expect(analyze({ ...base, items: [{ ...other, size: 'L' }, ...outfit] }, next).repeated).toBeUndefined()
  }
  expect(
    analyze({ ...base, items: [{ ...shirt, id: 'r', status: '已退货' }, ...outfit] }, next).repeated,
  ).toBeUndefined()
})
test('试衣间与价格用点选完成，反馈只影响这一件，换件时清空', async () => {
  await mount(base)
  go('买不买')
  input('描述这件衣服', '通勤藏青衬衫，M码，399元')
  click('本机整理')
  click('有点不舒服')
  click('肩背有点紧')
  expect(screen.getByText('建议暂缓')).toBeTruthy()
  click('重新试穿')
  click('试过了，穿着舒服')
  click('这个价格可以接受')
  expect(screen.getByText('值得考虑')).toBeTruthy()
  click('换件商品')
  input('描述这件衣服', '白色针织衫，399元')
  click('本机整理')
  expect(screen.getByText('建议先试')).toBeTruthy()
  expect((await readLocal())?.items.length).toBe(3)
})
test('缺价格可直接补截图或手动核对，修改金额保留试穿感受，修改标码重新判断', async () => {
  await mount(base)
  go('买不买')
  input('描述这件衣服', '藏青衬衫M码')
  click('本机整理')
  click('试过了，穿着舒服')
  click('用截图补价格')
  expect((screen.getByDisplayValue('商品截图') as HTMLSelectElement).value).toBe('商品截图')
  click('核对人民币到手价')
  expect(document.activeElement).toBe(screen.getByLabelText('价格 ¥'))
  input('价格 ¥', '299')
  click('这个价格可以接受')
  expect(screen.getByText('值得考虑')).toBeTruthy()
  input('标码', 'L')
  expect(screen.getByText('试过了，穿着舒服')).toBeTruthy()
  expect(screen.queryByText('值得考虑')).toBeNull()
})
test('待收货可能重复时先确认，取消不改衣橱，另买一件仍可撤销', async () => {
  const old = { ...shirt, name: '衬衫', status: '待收货' as const }
  await mount({ ...base, items: [old, ...outfit] })
  go('买不买')
  input('描述这件衣服', '通勤藏青衬衫，M码，399元')
  click('本机整理')
  click('已下单，加入待收货')
  expect(modal().getByText('又买了一件吗？')).toBeTruthy()
  close()
  expect((await readLocal())?.items).toHaveLength(4)
  click('已下单，加入待收货')
  click('是，另记一件', modal())
  await waitFor(async () => expect((await readLocal())?.items).toHaveLength(5))
  click('撤销')
  await waitFor(async () => expect((await readLocal())?.items).toHaveLength(4))
})
