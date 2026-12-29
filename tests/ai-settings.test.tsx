// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { test, expect, vi } from 'vitest'
import { click, defaultRequest, go, input, mount, modal } from './render'
import { readLocal } from '../src/services/persistence'
import { defaultAI } from '../src/services/ai-options'
import { request } from '../src/services/api'
import { visionSchema } from '../src/services/vision'

test('从当前草稿连接个人模型，更改提示词，不向商品服务和备份泄漏密钥，断开后不代用站点额度', async () => {
  const key = crypto.randomUUID(),
    session = 'x'.repeat(43)
  const network = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url) === '/api/ai-session') {
      const payload = JSON.parse(String(init?.body))
      return Response.json(
        payload.action === 'connect'
          ? { verified: true, session, expires: Date.now() + 3600000 }
          : { ok: true },
      )
    }
    return defaultRequest(url)
  })
  vi.stubGlobal('fetch', network)
  await mount()
  go('衣橱')
  click('添加单品')
  input('描述这件衣服', '浅灰针织衫', modal())
  click('本机整理', modal())
  click('照片或截图', modal())
  click('AI 设置', modal())
  const settings = within(screen.getByRole('dialog', { name: 'AI 设置' }))
  expect(settings.getByLabelText('个人 OpenAI 密钥').getAttribute('type')).toBe('password')
  input('个人 OpenAI 密钥', 'short', settings)
  click('验证并连接', settings)
  await settings.findByRole('alert')
  expect(network.mock.calls.some(([url]) => url === '/api/ai-session')).toBe(false)
  input('个人 OpenAI 密钥', key, settings)
  input('识别与对话模型', 'gpt-4.1-mini', settings)
  fireEvent.click(settings.getByText('自定义提示词'))
  input('衣物识别提示词', '偏好文字', settings)
  click('恢复默认提示词', settings)
  expect(settings.getByDisplayValue(defaultAI.prompts.recognize)).toBeTruthy()
  input('衣物识别提示词', '写清楚领口样式', settings)
  click('验证并连接', settings)
  await settings.findByRole('status')
  expect((settings.getByLabelText('个人 OpenAI 密钥') as HTMLInputElement).value).toBe('')
  expect(document.body.innerHTML.includes(key)).toBe(false)
  click('完成', settings)
  expect(modal().getByDisplayValue('针织衫')).toBeTruthy()
  await request('recognize', visionSchema, { description: '白衬衫' })
  const recognition = network.mock.calls.find(([url]) => url === '/api/recognize')?.[1]
  expect(new Headers(recognition?.headers).get('X-Yixu-Session')).toBe(session)
  expect(JSON.parse(String(recognition?.body))).toMatchObject({
    options: { model: 'gpt-4.1-mini', prompts: { recognize: '写清楚领口样式' } },
    input: { description: '白衬衫' },
  })
  expect(recognition?.redirect).toBe('error')
  for (const [url, options] of network.mock.calls) {
    if (url !== '/api/ai-session') expect(JSON.stringify(options).includes(key)).toBe(false)
    if (!['/api/ai-session', '/api/recognize'].includes(String(url)))
      expect(JSON.stringify(options ?? {}).includes(session)).toBe(false)
  }
  expect(
    [JSON.stringify(await readLocal()), JSON.stringify(localStorage), JSON.stringify(sessionStorage)]
      .join('')
      .includes(key),
  ).toBe(false)
  click('AI 设置', modal())
  const second = within(screen.getByRole('dialog', { name: 'AI 设置' }))
  expect(second.getByDisplayValue('写清楚领口样式')).toBeTruthy()
  click('断开个人 AI', second)
  await second.findByRole('status')
  await expect(request('recognize', visionSchema, {})).rejects.toThrow(/暂停/)
  click('使用本站 AI', second)
  await waitFor(() => expect(second.getByText('已切回本站 AI。')).toBeTruthy())
  click('完成', second)
  expect(modal().getByDisplayValue('针织衫')).toBeTruthy()
})
test('我的提供默认模型、图像生成开关和可编辑提示词', async () => {
  await mount()
  go('我的')
  click('AI 设置')
  expect(modal().getByDisplayValue(defaultAI.model)).toBeTruthy()
  fireEvent.click(modal().getByText('图像生成与连接选项'))
  fireEvent.click(modal().getByLabelText(/允许生成模特/))
  expect(modal().getByDisplayValue(defaultAI.imageModel)).toBeTruthy()
  expect(modal().getByDisplayValue(defaultAI.prompts.render)).toBeTruthy()
  click('还原默认参数', modal())
  expect(modal().queryByLabelText('图像生成模型')).toBeNull()
  click('关闭', modal())
  expect(screen.queryByRole('dialog')).toBeNull()
})
