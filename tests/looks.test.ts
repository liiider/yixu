import { describe, expect, it } from 'vitest'
import { catalog, initialContext, initialData, newItem } from '../src/domain/defaults'
import type { Item } from '../src/domain/schema'
import {
  describeItem,
  mergePhotos,
  matchPhoto,
  selectPhotos,
  usefulPhoto,
  wearableChoices,
} from '../src/domain/recreate'
import { type Features, type LookPhoto, querySchema } from '../src/domain/looks'

const jacket = { ...newItem('外套'), name: '灰色短夹克', color: '灰色', cut: '宽松' } satisfies Item
const tee = { ...newItem(), name: '白 T 恤', color: '白色', cut: '合体' } satisfies Item
const jeans = { ...newItem('下装'), name: '深蓝直筒牛仔裤', color: '靛蓝', cut: '合体' } satisfies Item
const trainers = { ...newItem('鞋履'), name: '白色德训鞋', color: '白' }
const anchor: Features = { kind: '夹克', color: '灰', length: '短', shape: '宽松' }
const photo: LookPhoto = {
  image: 'https://images.asket.com/model.jpg',
  url: 'https://www.asket.com/one',
  author: 'Test',
  title: 'Test jacket',
  checked: new Date().toISOString(),
  frame: '全身',
  quality: '清楚',
  tip: '敞开夹克，露出白色内搭。',
  wear: '敞开',
  pieces: [
    anchor,
    { kind: 'T恤', color: '白', shape: '常规', length: '常规' },
    { kind: '牛仔裤', color: '深蓝', shape: '直筒', length: '长' },
    { kind: '德训鞋', color: '白', shape: '', length: '' },
  ],
}
const data = { ...initialData(), items: [jacket, tee, jeans, trainers] }
const ctx = initialContext(data)
const chosen = { item: jacket, features: anchor, owned: true }
it('后台核对发现更可穿的晚到照片时，保留正在替换的参考图并更新其余位置', () => {
  const prior = { ...photo, image: 'https://images.asket.com/prior.jpg', wear: '合上' as const }
  const other = { ...photo, image: 'https://images.asket.com/other.jpg', wear: '半开' as const }
  const late = {
    ...photo,
    image: 'https://images.asket.com/late.jpg',
    pieces: photo.pieces.slice(1),
    wear: '无外套' as const,
  }
  const ranked = [late, photo, other]
  expect(mergePhotos([photo, prior, other], ranked, new Set([prior.image]))).toEqual([late, prior, photo])
  expect(mergePhotos([photo, prior, other], ranked, new Set([photo.image, other.image]))).toEqual([
    photo,
    late,
    other,
  ])
})
const changeAnchor = (patch: Partial<Features>) => ({
  ...photo,
  pieces: [{ ...anchor, ...patch }, ...photo.pieces.slice(1)],
})
describe('只用单品外观查找真人造型', () => {
  it('提取实际品类、廓形和衣长，不把原始资料塞进查询', () => {
    const owned = { ...jacket, brand: 'hidden', name: '炭灰短款翻领飞行夹克' }
    expect(describeItem(owned)).toEqual(anchor)
    expect(describeItem(jeans)).toMatchObject(photo.pieces[2])
    expect(describeItem({ ...jeans, name: '宽腿裤', cut: '未指定' }).shape).toBe('宽松')
    expect(describeItem({ ...jacket, name: '长款风衣' })).toMatchObject({ kind: '风衣', length: '长' })
    expect(describeItem({ ...tee, name: '衣服', color: '颜色待确认' }).color).toBe('')
    expect(querySchema.safeParse({ features: anchor }).success).toBe(true)
    for (const details of [
      { photo: 'secret' },
      { items: [tee] },
      { features: { ...anchor, name: 'secret' } },
      { features: { ...anchor, color: 'secret' } },
    ])
      expect(querySchema.safeParse({ features: anchor, ...details }).success).toBe(false)
  })
  it('拒绝大衣、颜色或主轮廓不符、无鞋、局部、建议空泛和无法核实的图', () => {
    expect(usefulPhoto(photo, anchor)).toBe(true)
    for (const bad of [
      changeAnchor({ kind: '大衣', length: '长' }),
      changeAnchor({ color: '黑' }),
      changeAnchor({ shape: '修身' }),
      changeAnchor({ length: '常规' }),
      changeAnchor({ length: '' }),
      changeAnchor({ color: '' }),
      { ...photo, frame: '局部' as const },
      { ...photo, quality: '不清楚' as const },
      { ...photo, tip: '好看' },
      { ...photo, pieces: photo.pieces.slice(0, 3) },
      { ...photo, pieces: [anchor, ...photo.pieces] },
      { ...photo, pieces: [anchor, photo.pieces[3]] },
    ])
      expect(usefulPhoto(bad, anchor)).toBe(false)
  })
  it('只在淘汰不合格照片后按复现程度排序，同角度换人不重复，最多三套', () => {
    const missing = {
      ...photo,
      image: `${photo.image}?x=1`,
      pieces: photo.pieces.map((p) => (p.kind === '牛仔裤' ? { ...p, kind: '半身裙' as const } : p)),
    }
    const dupe = { ...photo, image: `${photo.image}?x=2`, tip: '把衣襟敞开，露出里面的白T。' }
    const alt = {
      ...photo,
      image: `${photo.image}?x=3`,
      wear: '合上' as const,
      pieces: photo.pieces.filter((p) => p.kind !== 'T恤'),
    }
    const picks = selectPhotos(
      [missing, photo, dupe, alt, changeAnchor({ color: '白' })],
      chosen,
      data,
      ctx,
    )
    expect(picks.map((p) => p.image)).toEqual([photo.image, alt.image, missing.image])
    expect(selectPhotos([photo, dupe], chosen, data, ctx)).toHaveLength(1)
    expect(
      selectPhotos(
        [
          missing,
          photo,
          alt,
          {
            ...missing,
            image: `${photo.image}?x=4`,
            wear: '合上',
            pieces: missing.pieces.filter((p) => p.kind !== 'T恤'),
          },
        ],
        chosen,
        data,
        ctx,
      ),
    ).toHaveLength(3)
  })
})
it('换同类白球鞋、换拍摄角度只算一套，不把相似造型凑满三张', () => {
  const alternate = {
    ...photo,
    image: `${photo.image}?other`,
    pieces: [...photo.pieces.slice(0, -1), { ...photo.pieces[3], kind: '帆布鞋' as const }],
  }
  expect(selectPhotos([photo, alternate], chosen, data, ctx)).toEqual([photo])
})
it('九分裤可用同轮廓长裤卷起裤脚替代，清楚说明改法，阔腿裤不凑数', () => {
  const cropped = {
    ...photo,
    pieces: photo.pieces.map((p) => (p.kind === '牛仔裤' ? { ...p, length: '九分' as const } : p)),
  }
  const result = matchPhoto(cropped, chosen, data, ctx)
  expect(result.status).toBe('替代复现')
  expect(result.slots[2].note).toMatch(/卷.*脚踝/)
  const wide = { ...jeans, name: '阔腿牛仔裤' }
  expect(matchPhoto(cropped, chosen, { ...data, items: [jacket, tee, wide, trainers] }, ctx).status).toBe(
    '缺件',
  )
  expect(describeItem({ ...jeans, name: '九分直筒牛仔裤' }).length).toBe('九分')
})
it('长靴不能用短靴填补，宽松短夹克与合体造型有差异要写清', () => {
  const boots = { ...trainers, name: '黑色短靴', color: '黑色' }
  const target = {
    ...photo,
    pieces: [
      { ...anchor, shape: '常规' as const },
      ...photo.pieces.slice(1, -1),
      { kind: '靴子' as const, color: '黑' as const, length: '长' as const, shape: '' as const },
    ],
  }
  const result = matchPhoto(target, chosen, { ...data, items: [jacket, tee, jeans, boots] }, ctx)
  expect(result.slots[3].match).toBe('缺件')
  expect(result.slots[3].note).toContain('高筒靴')
  expect(result.slots[0].match).toBe('替代')
  expect(result.slots[0].note).toContain('宽松')
})
it('未知轮廓不能判作完全一致，拒绝纯夸赞和与主件无关的建议', () => {
  const unclear = {
    ...photo,
    pieces: photo.pieces.map((p) => (p.kind === '牛仔裤' ? { ...p, shape: '' as const } : p)),
  }
  expect(matchPhoto(unclear, chosen, data, ctx).status).not.toBe('直接复现')
  expect(usefulPhoto({ ...photo, tip: '非常好看，时尚大方。' }, anchor)).toBe(false)
})
describe('逐件用本人可穿实物复现', () => {
  it('同主色、款式和比例为直接，保留主件，替换只影响指定位置', () => {
    const canvas = { ...trainers, id: 'canvas', name: '白帆布鞋' }
    const more = { ...data, items: [canvas, ...data.items] }
    const first = matchPhoto(photo, chosen, more, ctx)
    expect(first.status).toBe('直接复现')
    expect(first.slots.map((x) => x.item)).toEqual(data.items)
    const swapped = matchPhoto(photo, chosen, more, ctx, { 0: 'canvas', 3: 'canvas' })
    expect(swapped.slots.map((x) => x.item)).toEqual([jacket, tee, jeans, canvas])
    expect(swapped.status).toBe('替代复现')
    expect(swapped.slots[3].note).toMatch(/白帆布鞋.*德训鞋/)
    expect(wearableChoices(photo, 0, chosen, more, ctx)).toEqual([])
    expect(wearableChoices(photo, 3, chosen, more, ctx).map((x) => x.item?.id)).toEqual([
      trainers.id,
      canvas.id,
    ])
  })
  it('主件未拥有、待洗、禁用、非随行、场合或已知天气不符不计复现', () => {
    const check = (items: Item[]) => matchPhoto(photo, chosen, { ...data, items }, ctx).status
    expect(matchPhoto(photo, { ...chosen, owned: false }, data, ctx).status).toBe('缺件')
    expect(check([...data.items.slice(1), { ...jacket, status: '待收货' }])).toBe('缺件')
    expect(check([jacket, tee, jeans, { ...trainers, status: '待洗' }])).toBe('缺件')
    expect(check([jacket, tee, jeans, { ...trainers, scenes: ['约会'] }])).toBe('缺件')
    expect(
      matchPhoto(photo, chosen, { ...data, profile: { ...data.profile, excluded: ['下装'] } }, ctx).status,
    ).toBe('缺件')
    for (const other of [
      { ...ctx, restricted: true },
      { ...ctx, walk: true },
      { ...ctx, rain: true, source: '手动' as const },
      { ...ctx, temp: 1, source: '预报' as const },
    ])
      expect(matchPhoto(photo, chosen, data, other).status).toBe('缺件')
    expect(matchPhoto(photo, chosen, data, { ...ctx, source: '示例', temp: 0 }).status).toBe('直接复现')
  })
  it('不猜没露出的内搭，短裤、紧身裤、色差过大、品类不明、基础示意均不能补长直筒裤', () => {
    const closed = { ...photo, wear: '合上' as const, pieces: photo.pieces.filter((p) => p.kind !== 'T恤') }
    expect(matchPhoto(closed, chosen, { ...data, items: [jacket, jeans, trainers] }, ctx).status).toBe(
      '直接复现',
    )
    for (const wrong of [
      { ...jeans, name: '短裤' },
      { ...jeans, name: '紧身牛仔裤', cut: '修身' as const },
      { ...jeans, color: '白' },
      { ...jeans, name: '裤子', cut: '未指定' as const },
      catalog[2],
      { ...jeans, id: tee.id },
    ]) {
      const result = matchPhoto(photo, chosen, { ...data, items: [jacket, tee, wrong, trainers] }, ctx)
      expect(result.slots[2].item).toBeUndefined()
      expect(result.slots[2].note).toContain('还差')
      expect(result.status).toBe('缺件')
    }
  })
  it('允许同轮廓的深色替换，不能把近似下装全算直接', () => {
    const slacks = { ...jeans, name: '深咖直筒西裤', color: '深咖' }
    const result = matchPhoto(photo, chosen, { ...data, items: [jacket, tee, slacks, trainers] }, ctx)
    expect(result.status).toBe('替代复现')
    expect(result.slots[2].note).toMatch(/深咖直筒西裤.*深蓝.*牛仔裤/)
  })
})
