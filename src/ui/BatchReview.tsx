import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { type Item, itemSchema, categories } from '../domain/schema'
import { duplicates, saveItem } from '../domain/wardrobe'
import { useStore } from '../state'
import { attachPhoto, type BatchPiece } from '../services/photo-reading'
import { Check, Sheet } from './controls'
import { GarmentAdjust, garmentCategory } from './GarmentAdjust'
import { Garment } from './art'

export function BatchReview({
  items,
  pack = false,
  review,
  back,
}: {
  items: BatchPiece[]
  pack?: boolean
  review: (items: Item[]) => void
  back: () => void
}) {
  const { data, trip, update, close, cloud } = useStore()
  const [drafts, change] = useState(items)
  const [excluded, exclude] = useState<number[]>([])
  const [selected, select] = useState<number>()
  const [savePictures, include] = useState(false)
  const seen = [...data.items]
  const pictures = drafts.filter((d) => d.preview)
  const rows = drafts.map(({ item: raw, preview, uncertain }, index) => {
    const item = { ...raw, color: raw.color || '颜色待确认' }
    const valid = !uncertain && itemSchema.safeParse(item).success
    const duplicate = valid && duplicates({ ...data, items: seen }, item).length > 0
    const checked = !excluded.includes(index) && valid && !duplicate
    if (checked) seen.push(item)
    const value = savePictures && preview ? attachPhoto(item, preview, item.source.kind) : item
    return {
      item: value,
      preview,
      index,
      uncertain,
      checked,
      unavailable: !valid ? '待确认' : duplicate ? '可能已有' : '',
    }
  })
  const chosen = rows.filter((r) => r.checked)
  const full = data.items.length + chosen.length > 1000
  function edit(index: number, item: Item) {
    change(drafts.map((d, i) => (i === index ? { ...d, item, uncertain: false } : d)))
  }
  function save() {
    if (full || !chosen.length) return
    const next = chosen.reduceRight(
      (acc, { item }) => saveItem(acc, { ...item, source: { ...item.source, verified: true } }),
      data,
    )
    const route = pack
      ? { ...trip, packed: [...new Set([...trip.packed, ...chosen.map((r) => r.item.id)])] }
      : undefined
    update(
      { data: next, trip: route },
      pack ? '已加入衣橱并标为已带上' : `已加入 ${chosen.length} 件单品`,
      true,
    )
    close()
  }
  const reviewable = rows.filter((row) => !row.uncertain && !excluded.includes(row.index))
  return (
    <Sheet
      title="确认衣物"
      footer={
        <button type="button" className="btn primary" disabled={!chosen.length || full} onClick={save}>
          {pack ? '确认拥有并带上' : '确认拥有并加入'} {chosen.length} 件
        </button>
      }
    >
      <section className="stack tight batch-review">
        <h3>{pack ? '这趟带上了哪些？' : '哪些是你有的？'}</h3>
        {pack && (
          <small>勾选后会同时加入衣橱和已带清单。已有的单品可在「核对额外带上的衣物」中勾选。</small>
        )}
        {!!pictures.length && (
          <Check
            label={
              cloud.owner
                ? '保存并同步预览小图，请先检查人像和隐私'
                : '将预览小图一起保存，请先检查人像和隐私'
            }
            checked={savePictures}
            onChange={include}
          />
        )}
        {rows.map(({ item, preview, index, uncertain, checked, unavailable }) => {
          const raw = drafts[index].item
          const image = preview ?? drafts[index].hintImage
          const icon = image ? (
            <img alt={`第 ${index + 1} 件图片预览`} src={image} />
          ) : (
            <Garment item={item} />
          )
          return (
            <div className="batch-piece" key={item.id}>
              <div className="batch-line">
                <span className="mini" aria-hidden="true">
                  {icon}
                </span>
                <div>
                  <Check
                    label={[item.name || '选一个品类', item.color, item.size].filter(Boolean).join(' · ')}
                    checked={checked}
                    disabled={!!unavailable}
                    onChange={(yes) =>
                      exclude(yes ? excluded.filter((i) => i !== index) : [...excluded, index])
                    }
                  />
                  <small>{[uncertain ? '' : item.category, unavailable].filter(Boolean).join(' · ')}</small>
                </div>
                {!uncertain && (
                  <button
                    className="icon"
                    type="button"
                    aria-expanded={selected === index}
                    aria-label={`调整第 ${index + 1} 件`}
                    onClick={() => select(selected === index ? undefined : index)}
                  >
                    <ChevronDown size={17} />
                  </button>
                )}
              </div>
              {uncertain && (
                <div className="chips">
                  {categories.map((category) => (
                    <button
                      type="button"
                      key={category}
                      onClick={() => edit(index, garmentCategory(raw, category, raw.name || category))}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              )}
              {selected === index && <GarmentAdjust expanded item={raw} setItem={(i) => edit(index, i)} />}
            </div>
          )
        })}
        {!savePictures && <small>只保存勾选的衣物资料，不保存原图。</small>}
        {rows.some((row) => row.unavailable) && (
          <small>待确认和相似的衣物不会自动加入，可展开调整，或逐件核对。</small>
        )}
        {full && (
          <p className="error" role="alert">
            衣橱空间不够了，少选几件试试。
          </p>
        )}
        <div className="split">
          <button type="button" className="link" onClick={back}>
            重新选择
          </button>
          <button
            type="button"
            className="link"
            disabled={!reviewable.length}
            onClick={() => review(reviewable.map((row) => row.item))}
          >
            逐件核对 {reviewable.length} 件衣物
          </button>
        </div>
      </section>
    </Sheet>
  )
}
