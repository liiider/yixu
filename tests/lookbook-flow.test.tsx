// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { click, defaultRequest, input, modal, mount } from './render'
import { initialData, newItem } from '../src/domain/defaults'
import { readLocal } from '../src/services/persistence'
import * as photoTools from '../src/services/photo'
import entries from '../docs/five-looks.json'

const jacket = { ...newItem('外套'), name: '藏青短夹克', color: '藏青', cut: '合体' as const }
const top = { ...newItem('上装'), name: '修身上衣', color: '黑' }
const shoes = { ...newItem('鞋履'), name: '凉鞋', color: '米白' }

async function open(items = [jacket, top, shoes], recognize = false) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('capabilities')) return Response.json({
      assistant: false, render: false, sync: false, provider: '', brand: false, lookbook: true, localLooks: recognize,
    })
    if (url.startsWith('/api/look')) calls.push(url)
    if (url === '/api/lookbook') return Response.json(entries)
    if (url === '/api/look-piece' && recognize)
      return Response.json({
        kind: '夹克', color: '深蓝', shape: '常规', length: '短',
        detail: '', collar: '', uncertain: false,
      })
    return defaultRequest(url)
  }))
  await mount({ ...initialData(), items })
  click('从一件找穿搭')
  await screen.findByText('本机样板 · 5 套')
  return calls
}

it('本机检索按缺件数排序，补裙确认后停在原参考图，切换到裤装不重搜', async () => {
  const calls = await open()
  click('藏青短夹克', modal())
  click('用这件找穿搭', modal())
  await screen.findByText('还差 1 件')
  const image = () => modal().getByRole('img', { name: /全身造型/ }).getAttribute('src')
  expect(image()).toBe('/api/lookbook?image=oggi-10')
  click(/补充.*白色长款直筒半身裙/, modal())
  click('我有这件', modal())
  expect((await readLocal())?.items).toHaveLength(3)
  click('确认入橱并搭配', modal())
  await screen.findByText('直接复现')
  for (const kind of ['半身裙', '凉鞋']) {
    const button = modal().getByRole('button', { name: new RegExp(`更换.*${kind}`) })
    expect(button.querySelector('.silhouette')?.getAttribute('data-kind')).toBe(kind)
  }
  expect(image()).toBe('/api/lookbook?image=oggi-10')
  await waitFor(async () => expect((await readLocal())?.items).toHaveLength(4))
  click('下一套', modal())
  expect(image()).toBe('/api/lookbook?image=oggi-01')
  expect(calls).toEqual(['/api/lookbook'])
})

it('模拟本机识别一张单品照，只在明确点击后识别，搜索和翻页使用本机样板', async () => {
  vi.spyOn(photoTools, 'preparePhoto').mockResolvedValue({ image: 'data:image/jpeg;base64,/9j/2Q==', color: '深蓝' })
  const calls = await open([], true)
  const file = new File(['test'], 'jacket.jpg', { type: 'image/jpeg' })
  fireEvent.change(modal().getByLabelText('选择单品照片'), { target: { files: [file] } })
  await screen.findByAltText('选中的单品')
  expect(calls).toEqual(['/api/lookbook'])
  click('本机识别并找穿搭', modal())
  await screen.findByText('如果有这件')
  click('下一套', modal())
  expect(modal().getByRole('img', { name: /全身造型/ }).getAttribute('src')).toBe('/api/lookbook?image=oggi-10')
  expect(calls).toEqual(['/api/lookbook', '/api/look-piece'])
  expect((await readLocal())?.items).toHaveLength(0)
})

it('空衣橱用商品截图手选单品，查看跑步装后明确确认才入橱，截图默认不保存', async () => {
  vi.spyOn(photoTools, 'preparePhoto').mockResolvedValue({ image: 'data:image/jpeg;base64,/9j/2Q==', color: '红' })
  const calls = await open([])
  const file = new File(['test'], 'private.jpg', { type: 'image/jpeg' })
  fireEvent.change(modal().getByLabelText('选择商品截图'), { target: { files: [file] } })
  await screen.findByAltText('选中的单品')
  input('确认图中单品', '红色运动鞋', modal())
  click('用这件找穿搭', modal())
  await screen.findByText('如果有这件')
  expect(modal().getByText('运动')).toBeTruthy()
  expect((await readLocal())?.items).toHaveLength(0)
  click('我有这件，加入衣橱', modal())
  await waitFor(async () => expect((await readLocal())?.items).toHaveLength(1))
  const saved = (await readLocal())?.items[0]
  expect(saved?.source.kind).toBe('商品截图')
  expect(saved?.photo).toBeUndefined()
  expect(calls).toEqual(['/api/lookbook'])
})
