import { useState } from 'react'
import { type Item, itemSchema } from '../domain/schema'
import { duplicates, saveItem } from '../domain/wardrobe'
import { useStore } from '../state'
import { Check } from './controls'

export function BatchReview({ items, review }: { items: Item[]; review: (items: Item[]) => void }) {
  const { data, update, close } = useStore()
  const [excluded, exclude] = useState<number[]>([])
  const seen = [...data.items]
  const rows = items.map((item, index) => {
    const valid = itemSchema.safeParse(item).success
    const duplicate = valid && duplicates({ ...data, items: seen }, item).length > 0
    seen.push(item)
    return { item, index, unavailable: !valid ? '待补充' : duplicate ? '可能已有' : '' }
  })
  const chosen = rows.filter((r) => !r.unavailable && !excluded.includes(r.index))
  const full = data.items.length + chosen.length > 1000
  function save() {
    if (full || !chosen.length) return
    const next = chosen.reduce(
      (acc, { item }) => saveItem(acc, { ...item, source: { ...item.source, verified: true } }),
      data,
    )
    update({ data: next }, `已加入 ${chosen.length} 件单品`, true)
    close()
  }
  return (
    <section className="stack tight batch-review">
      <h3>哪些是你有的？</h3>
      {rows.map(({ item, index, unavailable }) => (
        <div key={item.id} className="split">
          {unavailable ? (
            <small>
              {item.name || item.category} · {unavailable}
            </small>
          ) : (
            <Check
              label={[item.name, item.color, item.size].filter(Boolean).join(' · ')}
              checked={!excluded.includes(index)}
              onChange={(yes) => exclude(yes ? excluded.filter((i) => i !== index) : [...excluded, index])}
            />
          )}
          <small>{item.category}</small>
        </div>
      ))}
      <small>只保存勾选的衣物资料，不保存原图。相似或资料不全的单品可逐件确认。</small>
      {full && (
        <p className="error" role="alert">
          衣橱空间不够了，少选几件试试。
        </p>
      )}
      <button type="button" className="btn primary" disabled={!chosen.length || full} onClick={save}>
        确认拥有并加入 {chosen.length} 件
      </button>
      <button type="button" className="link" onClick={() => review(items)}>
        逐件核对 {items.length} 件衣物
      </button>
    </section>
  )
}
