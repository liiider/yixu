import { useState } from 'react'
import { ChevronRight, Plus, Search } from 'lucide-react'
import { newItem } from '../domain/defaults'
import { categories, statuses, itemSchema, type Item } from '../domain/schema'
import { duplicates, mergeItems, saveItem } from '../domain/wardrobe'
import { useStore } from '../state'
import { Garment, ItemLine } from './art'
import { Check, PageHead, Sheet } from './controls'
import { ItemFields, MethodQuestion } from './Fields'
import { InputSources } from './InputSources'
import { BatchReview } from './BatchReview'
import { attachPhoto, type Candidate, type BatchPiece } from '../services/photo-reading'
import { GarmentAdjust } from './GarmentAdjust'
import { SyncEntry } from './Sync'

export function Wardrobe() {
  const { data, open, draft, forgetDraft, cloud } = useStore()
  const [category, filter] = useState('全部')
  const [status, show] = useState('全部状态')
  const [text, search] = useState('')
  const entries = data.items.filter(
    (i) =>
      (category === '全部' || i.category === category) &&
      (status === '全部状态' || i.status === status) &&
      [i.name, i.brand, i.color, i.category, i.source.sku, i.material]
        .join(' ')
        .toLowerCase()
        .includes(text.toLowerCase().trim()),
  )
  const add = () =>
    open({ type: 'edit', item: newItem(category === '全部' ? '上装' : (category as Item['category'])) })
  return (
    <main className="page wardrobe">
      <PageHead kicker="01 / Wardrobe" title="我的衣橱">
        <button type="button" className="btn primary" onClick={add}>
          <Plus />
          添加单品
        </button>
      </PageHead>
      {cloud.owner && <SyncEntry compact />}
      {draft && (
        <section className="inset split resume-entry" aria-label="今天暂存的文字">
          <button type="button" className="link" onClick={() => open({ type: 'edit', item: draft })}>
            继续整理「{draft.name}」
          </button>
          <button type="button" className="link" onClick={forgetDraft}>
            移除暂存
          </button>
        </section>
      )}
      <section className="wardrobe-tools">
        <fieldset className="tabs" aria-label="筛选类别">
          {['全部', ...categories].map((c) => (
            <button type="button" key={c} aria-pressed={category === c} onClick={() => filter(c)}>
              {c}
            </button>
          ))}
        </fieldset>
        <div className="filter-bar">
          <label>
            <Search size={16} />
            <input
              className="search"
              type="search"
              aria-label="搜索衣橱"
              placeholder="搜索名称、品牌或颜色"
              value={text}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select aria-label="可穿状态" value={status} onChange={(e) => show(e.target.value)}>
            {['全部状态', ...statuses].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
      </section>
      <div className="split section-top">
        <small>{entries.length} 件单品</small>
        <button type="button" className="link" onClick={() => open({ type: 'basics' })}>
          从基础款快速添加
        </button>
      </div>
      {!data.items.length ? (
        <section className="wardrobe-empty">
          <div className="empty-look">
            {[0, 1, 2, 3].map((art) => (
              <div key={art}>
                <Garment item={{ ...newItem(), art }} />
              </div>
            ))}
          </div>
          <div className="stack">
            <div>
              <div className="overline">YOUR FIRST PIECE</div>
              <h2>从手边的一件开始</h2>
            </div>
            <p>从今天穿的这身开始。给我一张照片、购物截图或商品链接，看看哪些可以直接收进衣橱。</p>
            <div className="row">
              <button type="button" className="btn primary" onClick={() => open({ type: 'basics' })}>
                挑选基础款 <ChevronRight />
              </button>
              <button type="button" className="btn" onClick={add}>
                自己录入
              </button>
            </div>
          </div>
        </section>
      ) : entries.length ? (
        <div className="garment-grid">
          {entries.map((item) => (
            <button type="button" key={item.id} onClick={() => open({ type: 'item', item, detail: true })}>
              <span className="product-image">
                <span className="product-art" aria-hidden="true">
                  <Garment item={item} />
                </span>
                {item.status !== '可穿' && <small>{item.status}</small>}
              </span>
              <strong>{item.name}</strong>
              <small>
                {[item.color, item.brand, item.size, item.reference ? '合身参照' : '']
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </button>
          ))}
        </div>
      ) : (
        <div className="empty">
          <p>没有符合条件的单品</p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              show('全部状态')
              filter('全部')
              search('')
            }}
          >
            清除筛选
          </button>
        </div>
      )}
    </main>
  )
}

export function ItemEditor({
  item: original,
  reference = false,
  target,
  official = false,
  remaining,
}: {
  item: Item
  reference?: boolean
  target?: 'travel' | 'purchase' | 'brand'
  official?: boolean
  remaining?: Item[]
}) {
  const { data, update, close, open, trip, purchase, draft, keepDraft, confirmDraft } = useStore()
  const [item, setItem] = useState(original)
  const [batch, reviewAll] = useState<BatchPiece[]>()
  const [preview, showPreview] = useState<Candidate>()
  const [busy, wait] = useState(false)
  const [pack, setPack] = useState(target === 'travel')
  const [error, fail] = useState('')
  const [separate, split] = useState(false)
  const existing = data.items.find((i) => i.id === item.id)
  const matches = item.name.trim() && (item.color.trim() || item.source.sku) ? duplicates(data, item) : []
  function review(items: Item[]) {
    if (!items.length) {
      close()
      return
    }
    open({ type: 'edit', item: items[0], remaining: items.slice(1), target: pack ? 'travel' : undefined })
  }
  function save(merge?: Item) {
    if (busy) return
    const parsed = itemSchema.safeParse({
      ...item,
      color: item.color.trim() || '颜色待确认',
      source: { ...item.source, verified: true },
      art: item.color !== original.color || item.name !== original.name ? undefined : item.art,
    })
    if (!parsed.success) {
      fail(
        !item.name.trim()
          ? '发张照片、粘贴链接，或用一句话告诉我是哪件。'
          : '这件的金额或尺寸好像不太对，展开资料看看。',
      )
      return
    }
    if (data.items.length >= 1000 && !existing && !merge) {
      fail('本机衣橱已满，请先合并重复的单品。')
      return
    }
    if (matches.length && !merge && !separate) {
      fail('有相似单品，请选择合并或勾选单独保留。')
      return
    }
    const entry = parsed.data
    const next = merge ? mergeItems(data, entry, merge) : saveItem(data, entry)
    const id = merge?.id ?? entry.id
    if (draft?.id === entry.id) confirmDraft(next.items.find((i) => i.id === id))
    const route = next.trip ?? trip
    const packed = [...new Set([...route.packed, id])]
    update(
      {
        data: next,
        ...(target === 'travel' && pack
          ? { trip: { ...route, packed, omitted: route.omitted.filter((p) => p !== id) } }
          : {}),
        ...(target === 'purchase' ? { purchase: { ...purchase, referenceId: id } } : {}),
      },
      merge ? '已合并重复单品' : existing ? '单品已更新' : '已加入衣橱',
      true,
    )
    if (remaining) review(remaining)
    else if (target === 'brand') open({ type: 'inspiration', brand: true })
    else close()
  }
  if (batch)
    return <BatchReview items={batch} pack={pack} review={review} back={() => reviewAll(undefined)} />
  return (
    <Sheet
      title={existing ? '编辑单品' : reference ? '添加合身参照' : '添加单品'}
      footer={
        <button className="btn primary" type="submit" form="edit-item" disabled={busy || !item.name.trim()}>
          {existing ? '保存修改' : '我有这件，确认入橱'}
        </button>
      }
    >
      <form
        className="stack"
        id="edit-item"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        {remaining && (
          <div className="split">
            <small>剩余 {remaining.length + 1} 件待核对</small>
            <button type="button" className="link" onClick={() => review(remaining)}>
              跳过这件
            </button>
          </div>
        )}
        {!item.name && (item.photo || item.art !== undefined || item.source.imageUrl) && (
          <div className="detail-photo small-photo">
            <Garment item={item} />
          </div>
        )}
        {item.name && (
          <section className="draft-summary stack tight" aria-label="单品预览">
            <div className="summary-label">
              <div className="summary-image" aria-hidden="true">
                {preview?.preview ? (
                  <img src={preview.preview} alt="单品裁剪预览" />
                ) : (
                  <Garment item={item} />
                )}
              </div>
              <div>
                <span className="overline">{item.reference ? '合身参照' : '单品预览'}</span>
                <h3>{item.name}</h3>
                {(item.brand || item.price !== undefined) && (
                  <p>
                    {[item.brand, item.price !== undefined ? `¥${item.price}` : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
            </div>
            <GarmentAdjust item={item} setItem={setItem} />
            {preview?.preview && item.photo !== preview.preview && (
              <div className="row draft-crop">
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => {
                    if (preview.preview) setItem(attachPhoto(item, preview.preview, preview.origin))
                  }}
                >
                  只保留这张裁剪图
                </button>
                <small>选用前看看有没有人像或隐私。</small>
              </div>
            )}
          </section>
        )}
        <InputSources
          item={item}
          setItem={(next) => {
            setItem(next)
            fail('')
            split(false)
          }}
          official={official}
          onBusy={wait}
          onPreview={showPreview}
          onBatch={
            existing || (target && target !== 'travel') || reference || remaining ? undefined : reviewAll
          }
        />
        {item.name && !matches.length && <MethodQuestion item={item} setItem={setItem} />}
        <details open={existing && reference ? true : undefined}>
          <summary>{item.name ? '修改单品资料' : '手动填写单品资料'}</summary>
          <div className="stack">
            <ItemFields item={item} setItem={setItem} measuring={reference} />
          </div>
        </details>
        {item.name && !existing && !target && !remaining && !reference && (
          <div className="split resume-entry">
            <small>
              {draft && draft.id !== item.id ? `将替换「${draft.name}」。` : ''}仅当前标签页，今天有效。
              <br />
              不含照片和链接。
            </small>
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => {
                if (!keepDraft(item)) fail('没有暂存成功，请检查单品资料和浏览器存储权限。当前资料还在。')
              }}
            >
              暂存文字，稍后继续
            </button>
          </div>
        )}
        {target === 'travel' && <Check label="同时标为已带上" checked={pack} onChange={setPack} />}
        {!!matches.length && (
          <div className="inset">
            <h3>可能是同一件</h3>
            <p className="muted">合并只补空缺，原来的照片、实测和可穿状态都会留下。</p>
            {matches.map((other) => (
              <div key={other.id}>
                <ItemLine item={other} />
                <button type="button" className="link" onClick={() => save(other)}>
                  合并到这件
                </button>
              </div>
            ))}
            <Check label="是不同的单品，单独保留" checked={separate} onChange={split} />
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
    </Sheet>
  )
}
