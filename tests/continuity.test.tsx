// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { newItem, localDate, addDays } from '../src/domain/defaults'
import { startDraft, readDraft, clearDraft, draftKey } from '../src/services/draft'
import * as persistence from '../src/services/persistence'
import { click, mount, go, input, modal, close, wardrobe } from './render'
test('暂存仅限本标签页当天的单品文字，未保存图片、链接、识别摘录或原始消息', () => {
  const item = {
    ...newItem(),
    name: '牛仔夹克',
    color: '蓝',
    photo: 'data:image/png;base64,YWJj',
    source: {
      ...newItem().source,
      url: 'https://www.asket.com/private',
      fitQuote: '私人摘录',
      sku: 'AA-01',
    },
  }
  expect(startDraft(item)?.name).toBe('牛仔夹克')
  const value = sessionStorage.getItem(draftKey)
  expect(value).not.toMatch(/base64|https|私人摘录/)
  expect(readDraft()?.source.sku).toBe('AA-01')
  expect(readDraft(addDays(localDate(), 1))).toBeUndefined()
  expect(sessionStorage.getItem(draftKey)).toBeNull()
  sessionStorage.setItem(draftKey, '{')
  expect(readDraft()).toBeUndefined()
  expect(startDraft({ ...item, id: 'basic-1' })).toBeUndefined()
  clearDraft()
})
test('明确暂存后刷新能继续，未确认不入橱，确认后暂存自动收起', async () => {
  await mount()
  go('衣橱')
  click('添加单品')
  input('描述这件衣服', '白衬衫，M码，299元', modal())
  click('本机整理', modal())
  click('暂存文字，稍后继续', modal())
  expect((await persistence.readLocal())?.items ?? []).toHaveLength(0)
  cleanup()
  await mount()
  click(/继续整理.*衬衫/)
  expect(modal().getByDisplayValue('M')).toBeTruthy()
  click('我有这件，确认入橱', modal())
  await waitFor(async () => expect((await persistence.readLocal())?.items[0].price).toBe(299))
  await waitFor(() => expect(readDraft()).toBeUndefined())
  expect(screen.queryByRole('button', { name: /继续整理/ })).toBeNull()
})
test('普通关闭不会留下草稿，离线有明确提示，恢复网络后提示消失', async () => {
  await mount(wardrobe)
  go('衣橱')
  click('添加单品')
  input('单品名称', '暂时看一看', modal())
  close()
  expect(readDraft()).toBeUndefined()
  fireEvent(window, new Event('offline'))
  expect(screen.getByText('离线')).toBeTruthy()
  fireEvent(window, new Event('online'))
  expect(screen.queryByText('离线')).toBeNull()
})
test('第一次读取失败时不覆盖旧衣橱，重试取回原数据', async () => {
  const spy = vi.spyOn(persistence, 'readLocal').mockRejectedValueOnce(new Error('unavailable'))
  await mount(wardrobe)
  expect(screen.getByRole('alert').textContent).toContain('原有存档未被覆盖')
  expect((await persistence.readLocal())?.items.length).toBe(wardrobe.items.length)
  click('重试读取')
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
  go('衣橱')
  expect(screen.getByText(`${wardrobe.items.length} 件单品`)).toBeTruthy()
  expect(spy.mock.calls.length).toBeGreaterThanOrEqual(3)
})
test('本机保存失败可保留当前更改后重试，系统撤销快捷键不接管文本框', async () => {
  await mount(wardrobe)
  go('衣橱')
  click('添加单品')
  input('单品名称', '居家衫', modal())
  click('暂存文字，稍后继续', modal())
  click(/继续整理.*居家衫/)
  const spy = vi.spyOn(persistence, 'writeLocal').mockRejectedValueOnce(new Error('quota'))
  click('我有这件，确认入橱', modal())
  await screen.findByText('重试保存')
  expect(readDraft()?.name).toBe('居家衫')
  click('重试保存')
  await waitFor(async () => expect((await persistence.readLocal())?.items[0].name).toBe('居家衫'))
  await waitFor(() => expect(screen.queryByText('重试保存')).toBeNull())
  expect(readDraft()).toBeUndefined()
  expect(spy.mock.calls.length).toBe(2)
  fireEvent.keyDown(screen.getByRole('searchbox'), { ctrlKey: true, key: 'z' })
  expect((await persistence.readLocal())?.items[0].name).toBe('居家衫')
  fireEvent.keyDown(document, { ctrlKey: true, key: 'z' })
  await waitFor(async () =>
    expect((await persistence.readLocal())?.items).toHaveLength(wardrobe.items.length),
  )
})
