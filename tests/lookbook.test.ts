import { expect, it } from 'vitest'
import entries from '../docs/five-looks.json'
import { initialContext, initialData, newItem } from '../src/domain/defaults'
import { asPhoto, bookSchema } from '../src/domain/lookbook'
import { matchPhoto, selectPhotos, usefulPhoto } from '../src/domain/recreate'
import { fromWardrobe, manualPiece } from '../src/services/looks'

const photos = bookSchema.parse(entries).map(asPhoto)
const data = { ...initialData(), items: [] }
const ctx = initialContext(data)
const jacket = fromWardrobe({ ...newItem('外套'), name: '藏青短夹克', color: '藏青', cut: '合体' })

it('从已有短夹克找到两套，白裙能反查，颜色不符时不凑数', () => {
  const hits = selectPhotos(photos, jacket, data, ctx)
  expect(hits.map((p) => p.url).sort()).toEqual(['https://oggi.jp/7471186', 'https://oggi.jp/7478699'])
  const skirt = fromWardrobe({ ...newItem('下装'), name: '直筒长裙', color: '白' })
  expect(selectPhotos(photos, skirt, data, ctx).map((p) => p.url)).toEqual(['https://oggi.jp/7478699'])
  const other = fromWardrobe({ ...jacket.item, color: '黑' })
  expect(selectPhotos(photos, other, data, ctx)).toHaveLength(0)
})

it('五套都能由单品找到，保留叠穿，遮挡不会算作整套', () => {
  expect(photos).toHaveLength(5)
  for (const photo of photos) {
    const items = photo.pieces.map((p) => manualPiece(p).item)
    const closet = { ...data, items }
    for (const item of items) {
      const anchor = fromWardrobe(item)
      expect(selectPhotos(photos, anchor, closet, ctx), item.name).toContain(photo)
      const result = matchPhoto(photo, anchor, closet, ctx)
      expect(result.missing, item.name).toBe(0)
      expect(result.status).toBe(photo.author === 'Precious' ? '仅作外层参考' : '直接复现')
      expect(new Set(result.slots.map((s) => s.item?.id)).size).toBe(items.length)
    }
  }
  const layers = photos.find((p) => p.author === 'WEAR')
  if (!layers) throw new Error('缺少叠穿样板')
  expect(layers.pieces).toHaveLength(5)
  expect(usefulPhoto({ ...layers, local: undefined }, layers.pieces[0])).toBe(false)
  const shoe = fromWardrobe({ ...newItem('鞋履'), name: '跑鞋', color: '红色' })
  expect(selectPhotos(photos, shoe, data, ctx)[0]?.local?.scenes).toContain('运动')
})

it('不接收重复、残缺或越界的样板', () => {
  const first = entries[0]
  for (const bad of [
    { ...first, id: '../outside' },
    { ...first, url: 'file:///test' },
    { ...first, pieces: first.pieces.slice(1) },
    { ...first, pieces: [first.pieces[0], ...first.pieces] },
  ]) expect(bookSchema.safeParse([bad]).success).toBe(false)
  expect(bookSchema.safeParse([first, first]).success).toBe(false)
})

it('常规白 T 缺版型时提示核对，日常黑直筒裤不能顶替跑步裤', () => {
  const tee = { ...newItem('上装'), name: '白色T恤', color: '白' }
  const black = { ...newItem('下装'), name: '黑色直筒长裤', color: '黑' }
  const red = { ...newItem('鞋履'), name: '跑鞋', color: '红' }
  const closet = { ...data, items: [jacket.item, tee, black, red] }
  const [casual] = selectPhotos(photos, jacket, closet, ctx)
  const slot = matchPhoto(casual, jacket, closet, ctx).slots.find((s) => s.target.kind === 'T恤')
  expect(slot?.item?.id).toBe(tee.id)
  expect(slot?.note).toContain('版型待核对')
  expect(slot?.match).toBe('替代')
  const shoe = fromWardrobe(red)
  const [running] = selectPhotos(photos, shoe, closet, ctx)
  const pants = matchPhoto(running, shoe, closet, ctx).slots[1]
  expect(pants.match).toBe('缺件')
  expect(pants.note).toContain('运动裤')
})
