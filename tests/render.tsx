import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { App } from '../src/App'
import { catalog, confirmBasic, initialData, localDate } from '../src/domain/defaults'
import type { Data, Page } from '../src/domain/schema'
import { readLocal, writeLocal } from '../src/services/persistence'

export const entries = catalog.map((item, index) => confirmBasic(item, `owned-${index}`))
export const wardrobe = { ...initialData(), items: entries }
export const exampleProduct = {
  name: 'The Shirt',
  brand: 'Example',
  url: 'https://www.asket.com/test',
  checked: new Date().toISOString(),
  material: '棉',
  images: ['https://images.asket.com/flat.png', 'https://images.asket.com/model.png'],
  variants: [
    {
      sku: 'WH',
      color: '白色',
      size: 'L',
      gallery: ['https://images.asket.com/flat.png', 'https://images.asket.com/model.png'],
      price: 699,
      currency: 'CNY',
    },
    {
      sku: 'BL',
      color: '蓝色',
      size: 'M',
      image: 'https://images.asket.com/blue.png',
      price: 20,
      currency: 'EUR',
    },
  ],
}
export const defaultRequest = async (url: string | URL | Request) => {
  const path = String(url)
  if (path.includes('capabilities'))
    return Response.json({
      assistant: true,
      render: true,
      sync: true,
      brand: false,
      provider: 'models.example',
    })
  if (path.includes('/api/product')) return Response.json(exampleProduct)
  if (path.includes('/api/library'))
    return Response.json({
      checked: new Date().toISOString(),
      notices: [],
      open: [],
      brand: [],
      articles: [{ title: 'Winter', url: 'https://www.vogue.com/fashion', date: localDate() }],
      stale: false,
    })
  if (path.includes('/api/assistant')) return Response.json({ instruction: '换件上衣', answer: '已理解' })
  if (path.includes('/api/render')) return Response.json({ image: 'data:image/png;base64,YWJj' })
  if (path.includes('/api/recognize'))
    return Response.json({
      items: [{ name: '白衬衫', color: '白色', size: 'L', fit: { chest: 116 } }],
      note: '核对目标尺码',
    })
  if (path.includes('geocoding-api'))
    return Response.json({ results: [{ name: '上海', latitude: 31, longitude: 121 }] })
  if (path.includes('api.open-meteo'))
    return Response.json({
      daily: { time: [localDate()], temperature_2m_max: [12], weather_code: [63] },
      current: { temperature_2m: 10, weather_code: 61 },
    })
  if (path.includes('/api/backup'))
    return Response.json({ updated: new Date().toISOString(), data: wardrobe })
  throw new Error(`未模拟此请求 ${path}`)
}
beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  vi.stubGlobal('fetch', vi.fn(defaultRequest))
  vi.stubGlobal('scrollTo', vi.fn())
  HTMLElement.prototype.scrollIntoView = vi.fn()
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
})
afterEach(async () => {
  cleanup()
  await readLocal()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
export async function mount(data?: Data) {
  if (data) await writeLocal(data)
  const view = render(<App />)
  await waitFor(() => expect(view.container.querySelector('[aria-busy=false]')).toBeTruthy())
}
export const modal = () => within(screen.getByRole('dialog'))
export const stage = () => within(screen.getByRole('region', { name: '单品组合' }))
export function click(name: string | RegExp, scope: Pick<typeof screen, 'getByRole'> = screen) {
  fireEvent.click(scope.getByRole('button', { name }))
}
export function go(name: Page) {
  click(name, within(screen.getByRole('navigation')))
}
export function input(label: string, value: string, scope: Pick<typeof screen, 'getByLabelText'> = screen) {
  fireEvent.change(scope.getByLabelText(label, { exact: true }), { target: { value } })
}
export const close = () => click('关闭', modal())
