// @vitest-environment jsdom
import { fireEvent, screen, within, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { command } from '../src/domain/assistant'
import { initialData, initialContext, newItem, preferences } from '../src/domain/defaults'
import { dataSchema, withoutSignals } from '../src/domain/schema'
import { choose, rank } from '../src/domain/outfit'
import { noteSelection } from '../src/domain/personalization'
import { createSession } from '../src/state'
import { readLocal } from '../src/services/persistence'
import { click, close, defaultRequest, go, input, modal, mount, stage, wardrobe } from './render'
const basic = initialData()
const pale = { ...newItem(), name: '棉衬衫', color: '米白', cut: '合体' as const }
const navy = { ...newItem(), name: '牛津衬衫', color: '藏青', cut: '宽松' as const }
const data = { ...basic, items: [pale, navy] }
const ctx = initialContext(data)
test('这一轮的愿望可以换搭，不改变下轮、本人记录或长期偏好', () => {
  const s = createSession(data)
  const result = command('今天想穿藏青色宽松的衬衫', s)
  expect(result.look?.pieces).toContain(navy)
  expect(result.ctx?.wish).toMatchObject({ colors: '藏青色', cut: '宽松', category: '上装' })
  expect(result.data).toBeUndefined()
  expect(s.data.profile.preferences).toEqual({})
  expect(createSession(data).ctx.wish).toBeUndefined()
  expect(choose(data, ctx).pieces).toContain(pale)
  const none = command('今天想穿紫色上衣', s)
  expect(none.message).toMatch(/没找到|没有/)
  expect(none.look).toBeUndefined()
})
test('只替换指定的上衣，锁定、待洗和明确的颜色限制均生效', () => {
  const pants = { ...newItem('下装'), name: '长裤', color: '黑' }
  const s = createSession({ ...data, items: [pale, navy, pants] })
  const changed = command('保留长裤，换件藏青色衬衣', s)
  expect(changed.look?.locks).toContain(pants.id)
  expect(changed.look?.pieces).toEqual(s.look.pieces.map((i) => (i.id === pale.id ? navy : i)))
  expect(command('今天想穿藏青色上装', { ...s, look: { ...s.look, locks: [pale.id] } }).message).toMatch(
    /先解锁/,
  )
  expect(
    command('今天想穿藏青色上装', { ...s, data: { ...data, items: [pale, { ...navy, status: '待洗' }] } })
      .look,
  ).toBeUndefined()
  expect(command('以后不穿红色了', s).data).toBeUndefined()
})
test('明确表达的长期颜色、版型、护理和叠穿只进入对应场景，否定句和含混请求不会反向保存', () => {
  const s = createSession(data)
  const changed = command('以后通勤喜欢藏青色、米白，宽松一点，偏好机洗和叠穿', s).data
  expect(changed?.profile.preferences.通勤).toMatchObject({
    colors: '藏青色、米白',
    cut: '宽松',
    layering: true,
    easyCare: true,
  })
  expect(changed?.profile.preferences.休闲).toBeUndefined()
  for (const input of [
    '以后通勤不要宽松',
    '只限今天，别记住宽松',
    '以后都这样',
    '以后通勤喜欢蓝色，休闲喜欢白色',
  ]) {
    expect(command(input, s).data).toBeUndefined()
  }
  const next = command('取消通勤的长期偏好', { ...s, data: changed ?? data })
  expect(next.data?.profile.preferences.通勤).toBeUndefined()
})
test('默认不收集，明确开启后只按场合累计颜色，个人显式偏好优先，备份不带倾向和许可', () => {
  expect(noteSelection(data, ctx, navy)).toBe(data)
  const enabled = { ...data, profile: { ...data.profile, learnColors: true } }
  const first = noteSelection(enabled, ctx, navy)
  expect(rank(navy, first, ctx)).toBe(rank(navy, data, ctx))
  const twice = noteSelection(first, ctx, navy)
  expect(rank(navy, twice, ctx)).toBeGreaterThan(rank(navy, data, ctx))
  const weekend = { ...ctx, scene: '休闲' as const }
  expect(rank(navy, twice, weekend)).toBe(rank(navy, data, weekend))
  const explicit = {
    ...twice,
    profile: { ...twice.profile, preferences: { 通勤: { ...preferences(twice, '通勤'), colors: '米白' } } },
  }
  expect(rank(navy, explicit, ctx)).toBe(rank(navy, data, ctx))
  const hidden = { ...twice, profile: { ...twice.profile, personalized: false } }
  expect(noteSelection(hidden, ctx, navy)).toBe(hidden)
  expect(rank(navy, hidden, ctx)).toBe(rank(navy, data, ctx))
  expect(noteSelection(twice, ctx, { ...navy, id: 'basic-12' })).toBe(twice)
  expect(dataSchema.parse(twice).profile.colorHints?.通勤).toEqual([{ tone: '藏青', count: 2 }])
  expect(JSON.stringify(twice.profile.colorHints)).not.toContain(navy.id)
  expect(JSON.stringify(withoutSignals(twice))).not.toMatch(/learnColors|colorHints/)
})
test('从本人衣物一键选色，提示可隐藏、忘记，单次撤销能还原', async () => {
  await mount({ ...wardrobe, profile: { ...wardrobe.profile, learnColors: true } })
  for (const label of ['锁定', '解锁', '锁定']) {
    click(/牛仔裤/, stage())
    click(label, modal())
  }
  go('我的')
  fireEvent.click(screen.getByText('场景偏好'))
  expect(screen.getByText(/靛蓝.*2 次/)).toBeTruthy()
  click('忘记靛蓝')
  expect(screen.queryByText(/靛蓝.*2 次/)).toBeNull()
  click('撤销')
  expect(screen.getByText(/靛蓝.*2 次/)).toBeTruthy()
  click('常用色选靛蓝')
  expect((screen.getByLabelText('常用色') as HTMLInputElement).value).toBe('靛蓝')
  click('仅重置通勤偏好')
  await waitFor(async () => expect((await readLocal())?.profile.preferences.通勤).toBeUndefined())
  expect(screen.queryByText(/靛蓝.*2 次/)).toBeNull()
  fireEvent.click(screen.getByText('隐私与数据'))
  fireEvent.click(screen.getByLabelText('允许从主动选择中学习常用色'))
  await waitFor(async () => expect((await readLocal())?.profile.learnColors).toBe(false))
  expect((await readLocal())?.profile.colorHints).toBeUndefined()
})
test('本机偏好指令无需上传，模型无法把临时要求变成长期写入', async () => {
  vi.mocked(fetch).mockImplementation(async (url) =>
    String(url).includes('assistant')
      ? Response.json({ instruction: '以后通勤喜欢宽松', answer: '明白' })
      : defaultRequest(url),
  )
  await mount(wardrobe)
  click('询问衣序 AI', within(screen.getByRole('complementary')))
  fireEvent.click(await modal().findByText(/启用在线理解/))
  input('告诉衣序', '今天想穿得松弛一点', modal())
  click('发送', modal())
  await modal().findByText('今天想穿得松弛一点')
  expect((await readLocal())?.profile.preferences.通勤).toBeUndefined()
  const before = vi.mocked(fetch).mock.calls.length
  input('告诉衣序', '以后通勤喜欢宽松', modal())
  click('发送', modal())
  await modal().findByText(/已更新.*长期偏好/)
  expect(vi.mocked(fetch).mock.calls.length).toBe(before)
  close()
})
