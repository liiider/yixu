// @vitest-environment jsdom
import { cleanup, screen, waitFor, fireEvent } from '@testing-library/react'
import { test, expect, vi } from 'vitest'
import { readLocal } from '../src/services/persistence'
import { defaultRequest, entries, mount, modal, click, close, go, input } from './render'
import { initialData } from '../src/domain/defaults'

function host() {
  const owner = { id: crypto.randomUUID(), user: 'autumn' }
  const remote = { revision: crypto.randomUUID(), items: [entries[4]] }
  const events: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url === '/api/capabilities')
        return Response.json({ ...(await (await defaultRequest(url)).json()), cloud: true, sync: false })
      if (url !== '/api/cloud' && url !== '/api/identity') return defaultRequest(url)
      const payload = JSON.parse(String(init.body))
      events.push(payload.action)
      switch (payload.action) {
        case 'register':
        case 'login':
          return Response.json(owner)
        case 'pull':
          return Response.json(remote)
        case 'push':
          remote.items = payload.items
          remote.revision = crypto.randomUUID()
          return Response.json({ revision: remote.revision })
        case 'logout':
          return Response.json({ ok: true })
        default:
          throw new Error('Unexpected request')
      }
    }),
  )
  return { remote, events }
}
test('已有访客衣橱无需重录，用户明确登录后自动合并，刷新、退出和换账号入口清晰', async () => {
  const { remote, events } = host()
  await mount({ ...initialData(), items: [entries[2]] })
  go('我的')
  fireEvent.click(await screen.findByRole('button', { name: '登录同步' }))
  expect(modal().getByText(/1 件/)).toBeTruthy()
  expect(events).toEqual([])
  input('衣序账号', 'autumn', modal())
  input('密码', 'abc', modal())
  click('登录并同步', modal())
  expect((await modal().findByRole('alert')).textContent).toContain('12')
  expect(events).toEqual([])
  input('密码', crypto.randomUUID(), modal())
  click('登录并同步', modal())
  await modal().findByText('衣橱已同步')
  expect(events).toEqual(['login', 'pull', 'push'])
  expect(remote.items).toEqual([entries[2], entries[4]])
  expect((await readLocal())?.items).toEqual(remote.items)
  close()
  cleanup()
  await mount()
  go('我的')
  await waitFor(() => expect(events.at(-1)).toBe('pull'))
  click('衣橱同步')
  await modal().findByText('衣橱已同步')
  click('退出登录', modal())
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect((await readLocal())?.items).toHaveLength(0)
  expect(events.at(-1)).toBe('logout')
  expect(remote.items).toHaveLength(2)
})
test('新用户可直接创建衣序账号，无需填写个人档案', async () => {
  const { remote, events } = host()
  remote.items = []
  await mount()
  go('我的')
  fireEvent.click(await screen.findByRole('button', { name: '登录同步' }))
  click('创建账号', modal())
  input('衣序账号', 'autumn', modal())
  input('密码', crypto.randomUUID(), modal())
  click('创建并同步', modal())
  await modal().findByText('衣橱已同步')
  expect(events).toEqual(['register', 'pull'])
})
