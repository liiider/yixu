// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { initialData, newItem } from '../src/domain/defaults'
import type { Category, Item } from '../src/domain/schema'
import { exactLook, fromBrand, currentCatalog } from '../src/services/contracts'
import { Sketch } from '../src/ui/Model'
import { exampleLook } from './fixtures'
import { mount, click, modal, defaultRequest } from './render'

const garment = (category: Category, name: string): Item => ({ ...newItem(category), name, color: '浅蓝' })
test.each([
  ['下装', '百褶半身裙', '半身裙'],
  ['下装', '运动短裤', '短裤'],
  ['上装', '短袖 T 恤', '短袖'],
  ['鞋履', '长靴', '高筒靴'],
  ['连体装', '连体裤', '连体裤'],
  ['连体装', '碎花连衣裙', '连衣裙'],
  ['外套', '长风衣', '长外套'],
  ['外套', '羽绒服', '绗缝外套'],
  ['上装', '白衬衫', '翻领'],
] as const)('配色示意按真实品类绘制 %s %s', (category, name, style) => {
  const view = render(<Sketch look={{ pieces: [garment(category, name)], locks: [] }} />)
  expect(view.container.querySelector(`[data-shape="${style}"]`)).toBeTruthy()
  expect(view.container.querySelectorAll('[data-shape]')).toHaveLength(1)
  expect(view.container.querySelector('svg')?.textContent).toContain(name)
})
const pieces = exampleLook.pieces.map((_, i) => {
  const p = fromBrand(exampleLook, i)
  return { ...p, source: { ...p.source, verified: true } }
})
test('图册时效独立于时尚报道，授权到期或未复核则不参与同款匹配', () => {
  const saved = {
    checked: new Date().toISOString(),
    notices: [],
    open: [],
    brand: [exampleLook],
    articles: [],
    stale: true,
  }
  expect(currentCatalog(saved, '2026-12-01')).toEqual([])
  expect(currentCatalog({ ...saved, brandStale: false }, '2026-12-01')).toEqual([exampleLook])
  expect(currentCatalog({ ...saved, brandStale: false }, '2100-12-31')).toEqual([])
})
test('同色同款还要在可穿范围和授权期内，款号单独相同不能借图', () => {
  const date = '2026-12-26'
  const match = (first: Item) => exactLook([exampleLook], [first, ...pieces.slice(1)], date)
  const first = pieces[0]
  expect(match({ ...first, color: 'Charcoal' })).toEqual(exampleLook)
  expect(match({ ...first, status: '待洗' })).toBeUndefined()
  expect(match({ ...first, source: { ...first.source, expires: '2025-01-01' } })).toBeUndefined()
  expect(match({ ...first, brand: '不同品牌' })).toBeUndefined()
  expect(match({ ...first, source: { ...first.source, verified: false } })).toBeUndefined()
})
test('展示来源时能对照衣橱，断网后收起品牌图，重新联网并核验后恢复', async () => {
  const response = {
    checked: new Date().toISOString(),
    notices: [],
    open: [],
    brand: [exampleLook],
    articles: [],
    stale: false,
  }
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('library') ? Response.json(response) : defaultRequest(url),
  )
  await mount({ ...initialData(), items: pieces })
  click('查看模特示意')
  const live = () => screen.queryByRole('img', { name: exampleLook.title })
  await waitFor(() => expect(live()).toBeTruthy())
  expect(screen.getByText(/授权至 2099-12-31/)).toBeTruthy()
  click('对照单品')
  const rail = screen.getByRole('group', { name: '对照本套单品' })
  expect(within(rail).getAllByRole('button')).toHaveLength(4)
  click(/短外套/, within(rail))
  expect(modal().getByText('锁定')).toBeTruthy()
  click('关闭', modal())
  click('收起对照')
  await act(async () => {
    window.dispatchEvent(new Event('offline'))
  })
  expect(live()).toBeNull()
  expect(screen.getByText(/暂时无法复核/)).toBeTruthy()
  await act(async () => {
    window.dispatchEvent(new Event('online'))
  })
  await waitFor(() => expect(live()).toBeTruthy())
  fireEvent.error(live() as HTMLImageElement)
  expect(screen.getByText(/实拍暂时打不开/)).toBeTruthy()
  expect(live()).toBeNull()
  click('刷新图册匹配')
  await waitFor(() => expect(live()).toBeTruthy())
})
