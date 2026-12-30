import { ArrowLeftRight, ArrowUpRight, Check, Lock, LockOpen, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { catalog, confirmBasic, isSample, newItem } from '../domain/defaults'
import { alternatives, change, checkLook, choose, reconcile, signature, toggleLock } from '../domain/outfit'
import { noteSelection } from '../domain/personalization'
import { type Item, measureLabels, measures, statuses } from '../domain/schema'
import { removeItem, saveItem } from '../domain/wardrobe'
import { variantConflict } from '../domain/identity'
import { useStore } from '../state'
import { Garment, ItemLine } from './art'
import { Sheet } from './controls'

export function SourceLine({ item }: { item: Item }) {
  const s = item.source
  const changed = variantConflict(item)
  return (
    <div className="source-line">
      <small>
        {[s.kind, s.provider, !changed && s.sku, !changed && s.priceLabel, s.at.slice(0, 10)]
          .filter(Boolean)
          .join(' · ')}
      </small>
      {changed && (
        <small role="status">这件和原款有出入，已收起原款图片。可以重新选款，或用自己的照片。</small>
      )}
      {s.url && (
        <a href={s.url} target="_blank" rel="noreferrer">
          查看原始来源 <ArrowUpRight size={13} />
        </a>
      )}
      {s.license && <small>{s.license}</small>}
      {s.sharedUrl && s.sharedUrl !== s.url && (
        <a href={s.sharedUrl} target="_blank" rel="noreferrer">
          查看原商品链接 <ArrowUpRight size={13} />
        </a>
      )}
      {s.expires && <small>品牌图片授权至 {s.expires}</small>}
      {!!s.proofs?.length && <small>补充依据 · {s.proofs.join('、')}</small>}
      {item.photo && s.photoKind && (
        <small>
          单品图片 · {s.photoKind} · {s.photoAt?.slice(0, 10)}
        </small>
      )}
    </div>
  )
}
export function ItemSheet({ item, detail = false }: { item: Item; detail?: boolean }) {
  const { data, ctx, look, open, close, update, start, page, notify, cloud } = useStore()
  const [info, show] = useState(detail)
  const held = look.locks.includes(item.id)
  const sample = isSample(item)
  const wearable = item.status === '可穿'
  const options = alternatives(data, ctx, item.category).filter((p) => p.id !== item.id)
  function confirm() {
    const entry = confirmBasic(item)
    const next = saveItem(data, entry)
    const pieces = look.pieces.map((p) => (p.id === item.id ? entry : p))
    const locks = look.locks.map((id) => (id === item.id ? entry.id : id))
    update({ data: next, look: reconcile(next, ctx, { pieces, locks }) }, '已确认并加入衣橱', true)
    close()
  }
  function status(value: Item['status']) {
    const entry = { ...item, status: value, reference: value === '已退货' ? false : item.reference }
    update({ data: saveItem(data, entry) }, value === '可穿' ? '已加入可穿衣橱' : `已设为${value}`, true)
    close()
  }
  function replace(next?: Item) {
    const result = next
      ? { ...look, pieces: look.pieces.map((p) => (p.id === item.id ? next : p)) }
      : change(data, ctx, look, item.category)
    if (signature(result) !== signature(look))
      update(
        { look: result, data: next ? noteSelection(data, ctx, next) : data },
        `已更换${item.category}`,
        true,
      )
    else notify('暂时没有更合适的，先留这件。')
    close()
  }
  function erase() {
    open({
      type: 'confirm',
      title: '移除单品',
      body: cloud.owner
        ? `将从衣橱和行李中移除「${item.name}」。这件单品及其照片也会从云端和其他设备的衣橱移除。`
        : `将从衣橱和行李中移除「${item.name}」及其本机图片。`,
      action: '确认移除',
      confirm: () => update({ data: removeItem(data, item.id) }, '已移除单品'),
    })
  }
  return (
    <Sheet
      title={info ? '单品详情' : item.name}
      footer={
        sample ? (
          <button className="btn primary" type="button" onClick={confirm}>
            <Check />
            我有这件，加入衣橱
          </button>
        ) : info ? (
          <>
            <button type="button" className="btn" onClick={() => open({ type: 'edit', item })}>
              编辑单品
            </button>
            {wearable && (
              <button
                type="button"
                className="btn primary"
                disabled={
                  data.profile.excluded.includes(item.category) ||
                  Boolean(ctx.restricted && !data.trip?.packed.includes(item.id))
                }
                onClick={() => start(item)}
              >
                围绕它搭配
              </button>
            )}
          </>
        ) : (
          <button className="btn primary" type="button" onClick={() => show(true)}>
            查看详情
          </button>
        )
      }
    >
      <div className="stack">
        <div className="detail-photo">
          <Garment item={item} />
        </div>
        <div className="split">
          <div>
            <h3>{item.name}</h3>
            <small>
              {[item.category, item.color, item.size, sample ? '建议款 · 待确认' : item.status]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </div>
          {!info && sample && (
            <button className="link" type="button" onClick={() => show(true)}>
              查看详情
            </button>
          )}
        </div>
        {!sample && wearable && (
          <button type="button" className="btn" onClick={() => open({ type: 'find', item })}>
            用这件找穿搭
          </button>
        )}
        {!info && (
          <>
            <div className="row">
              <button
                className="btn"
                type="button"
                onClick={() => {
                  update(
                    { look: toggleLock(look, item.id), data: held ? data : noteSelection(data, ctx, item) },
                    held ? '已解锁' : `本轮换搭会保留${item.name}`,
                    true,
                  )
                  close()
                }}
              >
                {held ? <LockOpen /> : <Lock />}
                {held ? '解锁' : '锁定'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={held || !options.length}
                onClick={() => replace()}
              >
                <ArrowLeftRight />
                换一件
              </button>
              {!sample && (
                <button className="btn" type="button" onClick={() => status('待洗')}>
                  这件在洗
                </button>
              )}
            </div>
            {held ? (
              <small>解锁后可更换</small>
            ) : options.length ? (
              <section>
                <h3>{sample ? '手边有哪件？' : '可替换单品'}</h3>
                {options.map((p) => (
                  <ItemLine key={p.id} item={p} onClick={() => replace(p)} />
                ))}
              </section>
            ) : (
              <p className="muted">没有同类可替换单品。</p>
            )}
            {!ctx.restricted && (
              <button
                className="btn"
                type="button"
                onClick={() => open({ type: 'edit', item: newItem(item.category) })}
              >
                <Plus />
                添加我的{item.category}
              </button>
            )}
          </>
        )}
        {info && (
          <>
            <SourceLine item={item} />
            <details>
              <summary>查看版型、洗护和尺寸</summary>
              <div className="stack tight">
                <dl className="spec">
                  {Object.entries({
                    品牌: item.brand,
                    材质: item.material,
                    洗护: item.care,
                    购入价: item.price === undefined ? '' : `¥${item.price}`,
                    版型: item.cut,
                    适用场合: item.scenes.join('、'),
                    功能: [item.walk ? '适合久走' : '', item.rain ? '可防雨' : '']
                      .filter(Boolean)
                      .join('、'),
                  })
                    .filter(([, value]) => value)
                    .map(([key, value]) => (
                      <div key={key}>
                        <dt>{key}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                </dl>
                {measures[item.category].some((k) => item.fit[k] !== undefined) && (
                  <div className="note">
                    <strong>
                      {item.reference ? '合身参照 · ' : ''}
                      {item.fit.method}
                    </strong>
                    <p>
                      {measures[item.category]
                        .filter((k) => item.fit[k] !== undefined)
                        .map(
                          (k) =>
                            `${item.fit.method === '平铺宽度' ? measureLabels[k].replace('围', '宽') : measureLabels[k]} ${item.fit[k]} cm`,
                        )
                        .join(' · ')}
                    </p>
                    {item.source.fitQuote && (
                      <small>
                        {item.source.fitKind} · {item.source.fitAt?.slice(0, 10)} · 识别摘录　
                        {item.source.fitQuote}
                      </small>
                    )}
                  </div>
                )}
              </div>
            </details>
            {sample ? (
              <button
                className="btn"
                type="button"
                onClick={() => open({ type: 'edit', item: confirmBasic(item) })}
              >
                调整后再入橱
              </button>
            ) : (
              <>
                <div className="chips">
                  {item.status === '待收货' ? (
                    <>
                      <button type="button" onClick={() => status('可穿')}>
                        确认留下
                      </button>
                      <button type="button" onClick={() => status('已退货')}>
                        已退货
                      </button>
                    </>
                  ) : item.status === '已退货' ? (
                    <button type="button" onClick={() => status('待收货')}>
                      更正为待收货
                    </button>
                  ) : (
                    statuses.slice(0, 3).map((s) => (
                      <button
                        type="button"
                        key={s}
                        aria-pressed={item.status === s}
                        onClick={() => status(s)}
                      >
                        {s}
                      </button>
                    ))
                  )}
                </div>
                {wearable && (
                  <button
                    className="btn"
                    type="button"
                    onClick={() =>
                      open({ type: 'edit', item: { ...item, reference: true }, reference: true })
                    }
                  >
                    {item.reference ? '修改' : '设为'}合身参照
                  </button>
                )}
                <div className="split">
                  <button className="link" type="button" onClick={erase}>
                    <Trash2 />
                    移除单品
                  </button>
                  {page === '今日' && (
                    <button type="button" className="link" onClick={() => show(false)}>
                      返回换搭
                    </button>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}

export function Overview() {
  const { data, ctx, look, open, go } = useStore()
  const checks = checkLook(data, ctx, look)
  return (
    <Sheet title={checks.ready ? '这套可以直接穿' : '需要确认的单品'}>
      <div className="stack">
        {!!checks.missing.length && <p>待确认 · {checks.missing.join('、')}</p>}
        {!!checks.issues.length && <p className="note">{checks.issues.join('。')}</p>}
        <div>
          {look.pieces.map((item) => (
            <ItemLine
              key={item.id}
              item={item}
              locked={look.locks.includes(item.id)}
              onClick={() => open({ type: 'item', item })}
            />
          ))}
        </div>
        <button
          className="btn primary"
          type="button"
          onClick={() =>
            ctx.restricted ? go('旅行') : open({ type: 'edit', item: newItem(checks.missing[0]) })
          }
        >
          {ctx.restricted ? '核对行李' : '添加自己的衣物'}
        </button>
        {!ctx.restricted && (
          <button type="button" className="btn" onClick={() => open({ type: 'basics' })}>
            挑选已有基础款
          </button>
        )}
      </div>
    </Sheet>
  )
}

export function Basics() {
  const { data, ctx, look, update, close } = useStore()
  const [picked, select] = useState<Item[]>([])
  function add() {
    const items = picked.map((p) => confirmBasic(p))
    const next = { ...data, items: [...items, ...data.items] }
    const keep = look.pieces.map((p) => items.find((i) => i.art === p.art) ?? p).filter((i) => !isSample(i))
    const locks = look.locks.map((id) => items.find((i) => `basic-${i.art}` === id)?.id ?? id)
    update(
      { data: next, look: choose(next, ctx, { keep, locks }) },
      `已将 ${items.length} 件基础款加入衣橱`,
      true,
    )
    close()
  }
  return (
    <Sheet
      title="手边有哪几件？"
      wide
      footer={
        <button className="btn primary" type="button" disabled={!picked.length} onClick={add}>
          确认拥有并入橱 · {picked.length}
        </button>
      }
    >
      <p className="muted">示意图可换成实拍照</p>
      <div className="basic-grid">
        {catalog.map((item) => {
          const owned = data.items.find((i) => i.art === item.art && i.status !== '已退货')
          const active = picked.includes(item)
          return (
            <button
              type="button"
              key={item.id}
              aria-pressed={active}
              disabled={!!owned}
              onClick={() => select(active ? picked.filter((p) => p !== item) : [...picked, item])}
            >
              <span aria-hidden="true">
                <Garment item={item} />
                {active && <Check />}
              </span>
              {item.name}
              {owned ? ` · ${owned.status}` : ''}
            </button>
          )
        })}
      </div>
    </Sheet>
  )
}
