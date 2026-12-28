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

export function Wardrobe() {
  const { data, open } = useStore()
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
            <p>拍张照片、粘贴官网链接，或写下名称和颜色。也可以直接挑选你已经有的基础款。</p>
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
  const { data, update, close, open, trip, purchase } = useStore()
  const [item, setItem] = useState(original)
  const [batch, reviewAll] = useState<Item[]>()
  const [pack, setPack] = useState(target === 'travel')
  const [error, fail] = useState('')
  const [separate, split] = useState(false)
  const existing = data.items.find((i) => i.id === item.id)
  const matches = item.name.trim() && item.color.trim() ? duplicates(data, item) : []
  function review(items: Item[]) {
    if (!items.length) {
      close()
      return
    }
    open({ type: 'edit', item: items[0], remaining: items.slice(1) })
  }
  function save(merge?: Item) {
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
    return (
      <Sheet title="确认衣物">
        <BatchReview items={batch} review={review} />
        <button type="button" className="link" onClick={() => reviewAll(undefined)}>
          重新选择
        </button>
      </Sheet>
    )
  return (
    <Sheet
      title={existing ? '编辑单品' : reference ? '添加合身参照' : '添加单品'}
      footer={
        <button className="btn primary" type="submit" form="edit-item" disabled={!item.name.trim()}>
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
        {(item.photo || item.art !== undefined || item.source.imageUrl) && (
          <div className="detail-photo small-photo">
            <Garment item={item} />
          </div>
        )}
        <InputSources
          item={item}
          setItem={(next) => {
            setItem(next)
            fail('')
            split(false)
          }}
          official={official}
          onBatch={existing || target || reference || remaining ? undefined : reviewAll}
        />
        {item.name && (
          <section className="draft-summary">
            <span className="overline">
              {item.category}
              {item.reference ? ' · 合身参照' : ''}
            </span>
            <h3>{item.name}</h3>
            <p>
              {[
                item.color || '颜色待确认',
                item.brand,
                item.size,
                item.price !== undefined ? `¥${item.price}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </section>
        )}
        {item.name && <MethodQuestion item={item} setItem={setItem} />}
        <details open={existing && reference ? true : undefined}>
          <summary>{item.name ? '修改单品资料' : '手动填写单品资料'}</summary>
          <div className="stack">
            <ItemFields item={item} setItem={setItem} measuring={reference} />
          </div>
        </details>
        {target === 'travel' && <Check label="同时标为已带上" checked={pack} onChange={setPack} />}
        {!!matches.length && (
          <div className="inset">
            <h3>可能是同一件</h3>
            <p className="muted">合并会保留使用中的编号，并补充当前资料。</p>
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
