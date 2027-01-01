// @vitest-environment jsdom
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import samples from '../docs/five-looks.json'
import { click, input, modal, mount, defaultRequest, close } from './render'
import { initialData, newItem } from '../src/domain/defaults'
import { asPhoto, bookSchema, combineBooks, personalSchema, draftSchema } from '../src/domain/lookbook'
import { readLocal, readSavedLooks, saveLook } from '../src/services/persistence'
import * as upload from '../src/services/outfit-upload'

const photo = 'data:image/jpeg;base64,/9j/2Q=='
const { frame, quality, pieces, wear, scenes, tip, scope } = samples[0]
const reading = { frame, quality, wear, scenes, tip, scope, pieces: pieces.map(({kind,color,length,shape}) => ({kind,color,length,shape})) }
const saved = {
  ...reading, title: '周五穿搭', photo, sha256: samples[0].sha256,
  origin: 'personal', id: crypto.randomUUID(), checked: new Date().toISOString(),
}

it('共用穿法校验，个人图与官方图同图只显示一次，保留来源', () => {
  const personal = personalSchema.parse(saved)
  const official = bookSchema.parse(samples)
  const all = combineBooks(official, [personal])
  expect(all).toHaveLength(5)
  expect(all[0].preview).toBe(photo)
  expect(all[0].local?.origin).toBe('personal')
  expect(all[0].url).toBe(samples[0].url)
  expect(asPhoto(official[0]).local?.origin).toBe('official')
  expect(draftSchema.safeParse({ ...reading, pieces: pieces.slice(0, 2) }).success).toBe(false)
  expect(draftSchema.safeParse({ ...reading, frame: '局部' }).success).toBe(false)
  expect(personalSchema.safeParse({ ...saved, photo: 'https://test.example/photo.jpg' }).success).toBe(false)
  expect(personalSchema.safeParse({ ...saved, url: 'https://test.example' }).success).toBe(false)
  expect(bookSchema.safeParse([saved]).success).toBe(false)
})

it('个人库写入去重，拒绝把访客收藏读写到别的账号', async () => {
  const row = personalSchema.parse(saved)
  await saveLook(undefined, row)
  await expect(saveLook(undefined, { ...row, id: crypto.randomUUID() })).rejects.toThrow(/已收藏/)
  await expect(readSavedLooks(crypto.randomUUID())).rejects.toThrow()
  await expect(saveLook(crypto.randomUUID(), row)).rejects.toThrow()
  expect(await readSavedLooks(undefined)).toEqual([row])
  expect(await readLocal()).toBeUndefined()
})

it('无官方库也能上传，识别后可修改并确认，重开从衣橱反查，收藏不添衣', async () => {
  const calls: string[] = []
  vi.spyOn(upload, 'prepareOutfit').mockResolvedValue({ photo, sha256: saved.sha256 })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/capabilities')) return Response.json({
      assistant: false, render: false, sync: false, brand: false, provider: '', localLooks: true,
    })
    if (url.startsWith('/api/look')) calls.push(url)
    if (url.endsWith('/look-outfit')) return Response.json(reading)
    return defaultRequest(url)
  }))
  const jacket = { ...newItem('外套'), name: '藏青短夹克', color: '藏青', cut: '合体' as const }
  await mount({ ...initialData(), items: [jacket] })
  click('从一件找穿搭')
  await screen.findByText('收藏穿搭')
  click('收藏穿搭', modal())
  const file = new File(['test'], 'screenshot.jpg', { type: 'image/jpeg' })
  fireEvent.change(modal().getByLabelText('选择穿搭截图'), { target: { files: [file] } })
  await screen.findByText('本机识别整套')
  expect(calls).toEqual([])
  click('本机识别整套', modal())
  await screen.findByText('确认收藏')
  input('穿搭名称', '周五穿搭', modal())
  fireEvent.click(modal().getByText('季节和风格（选填）'))
  click('春', modal())
  click('日系', modal())
  expect(await readSavedLooks(undefined)).toHaveLength(0)
  click('确认收藏', modal())
  await screen.findByText('周五穿搭')
  expect(modal().getByText('春 · 日系')).toBeTruthy()
  expect((await readLocal())?.items).toHaveLength(1)
  close()
  click('从一件找穿搭')
  await screen.findByText('我的收藏 · 1')
  click('藏青短夹克', modal())
  click('用这件找穿搭', modal())
  await waitFor(() => expect(modal().getByText('还差 3 件')).toBeTruthy())
  expect(modal().getByText('个人收藏')).toBeTruthy()
  expect(calls).toEqual(['/api/look-outfit'])
})
