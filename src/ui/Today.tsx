import { LockKeyhole, Layers, ScanSearch } from 'lucide-react'
import { dayLabel, isSample, localDate } from '../domain/defaults'
import { choose, change, checkLook, modelIndex, signature } from '../domain/outfit'
import type { Item } from '../domain/schema'
import { useStore } from '../state'
import { AssistantButton, Segment } from './controls'
import { Garment, LookPhoto } from './art'
import { ModelView, Sketch } from './Model'

function Actions() {
  const { data, ctx, look, update, notify } = useStore()
  function swap() {
    const next = change(data, ctx, look)
    if (signature(next) === signature(look)) notify('没有合适的替代，已保留当前搭配')
    else update({ look: next }, '已换一套', true)
  }
  return (
    <div className="today-actions">
      <button type="button" className="btn swap" onClick={swap}>
        换一套
      </button>
      <AssistantButton />
    </div>
  )
}
function Preview() {
  const { look, model, setModel } = useStore()
  const index = modelIndex(look)
  return (
    <button
      type="button"
      className="view-toggle"
      onClick={() => setModel(!model)}
      aria-label={model ? '查看单品组合' : '查看模特示意'}
    >
      <span className="view-thumb">
        {model ? <Layers /> : index >= 0 ? <LookPhoto index={index} /> : <Sketch look={look} />}
      </span>
      <span>
        {model ? '单品' : '模特'}
        <small>{model ? '组合' : index >= 0 ? 'AI 示意' : '看效果'}</small>
      </span>
    </button>
  )
}
function FlatPiece({ item }: { item: Item }) {
  const { look, open } = useStore()
  const held = look.locks.includes(item.id)
  return (
    <button
      type="button"
      aria-label={item.name + (held ? '，已锁定' : '') + (isSample(item) ? '，待确认' : '')}
      className={`flat-piece cat-${item.category}`}
      onClick={() => open({ type: 'item', item })}
    >
      <Garment item={item} />
      {held && (
        <span className="lock-mark">
          <LockKeyhole />
        </span>
      )}
    </button>
  )
}
export function Today() {
  const { ctx, data, look, model, open, update, go } = useStore()
  const checks = checkLook(data, ctx, look)
  const held = (item: Item) => look.locks.includes(item.id)
  const tomorrow = ctx.date !== localDate()
  const hour = new Date().getHours()
  const greeting = tomorrow
    ? '明日穿搭'
    : hour < 11
      ? '早安'
      : hour < 14
        ? '中午好'
        : hour < 18
          ? '下午好'
          : '晚上好'
  const status = checks.ready ? '这套可以直接穿' : '待确认'
  const hasLayer = look.pieces.some((i) => i.category === '外套')
  const hasDress = look.pieces.some((i) => i.category === '连体装')
  return (
    <main className="today" aria-label="今日穿搭">
      <section aria-label={model ? '模特示意' : '单品组合'} className="canvas">
        {model ? (
          <ModelView key={signature(look)} />
        ) : (
          <div
            key={signature(look)}
            className={
              'composition count-' +
              look.pieces.length +
              (hasLayer ? ' layered' : ' light') +
              (hasDress ? ' dress' : '')
            }
          >
            {look.pieces.map((item) => (
              <FlatPiece key={item.id} item={item} />
            ))}
            {!look.pieces.length && (
              <div className="empty">
                <h2>还没有可用单品</h2>
                <p>
                  {ctx.restricted ? '请核对随行衣物和可穿状态。' : '可以补充单品，或检查参与搭配的品类。'}
                </p>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => go(ctx.restricted ? '旅行' : '衣橱')}
                >
                  {ctx.restricted ? '查看行李' : '整理衣橱'}
                </button>
              </div>
            )}
          </div>
        )}
        <div className="scene-box">
          <Segment
            compact
            label="切换场景"
            options={['通勤', '约会', '休闲'] as const}
            value={ctx.scene}
            onChange={(scene) => {
              const next = { ...ctx, scene, wish: undefined }
              update(
                {
                  ctx: next,
                  look: choose(data, next, { keep: look.pieces.filter(held), locks: look.locks }),
                },
                '已切换场景',
                true,
              )
            }}
          />
          {ctx.restricted && <small>旅途中</small>}
        </div>
        {!checks.ready && !model && (
          <button className="pending-mobile" type="button" onClick={() => open({ type: 'overview' })}>
            待确认
          </button>
        )}
        {!!look.pieces.length && <Preview />}
        <div className="mobile-only">
          <Actions />
        </div>
      </section>
      <button className="btn primary look-launch" type="button" onClick={() => open({ type: 'find' })}>
        <ScanSearch /> 从一件找穿搭
      </button>
      <aside className="summary" aria-label="搭配清单">
        <div>
          <h2>
            {greeting}
            {!tomorrow && data.profile.name ? `，${data.profile.name}` : ''}
          </h2>
          <div className="summary-meta">
            <span>
              {dayLabel(ctx.date)} · {ctx.scene}
            </span>
            <button type="button" onClick={() => open({ type: 'overview' })}>
              {status}
            </button>
          </div>
        </div>
        <div className="piece-list">
          {look.pieces.map((item) => (
            <button type="button" key={item.id} onClick={() => open({ type: 'item', item })}>
              <span>{item.name}</span>
              {held(item) && <i role="img" aria-label="已锁定" />}
            </button>
          ))}
        </div>
        <Actions />
      </aside>
    </main>
  )
}
