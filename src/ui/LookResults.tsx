import { ArrowUpRight, ChevronLeft, ChevronRight, LockKeyhole, Plus } from 'lucide-react'
import { useRef, useState } from 'react'
import { pieceLabel, type LookPhoto } from '../domain/looks'
import { matchPhoto, type Selections } from '../domain/recreate'
import type { LookMode, MainPiece } from '../services/looks'
import { withoutPhoto } from '../services/photo-reading'
import { useStore } from '../state'
import { Garment } from './art'
import { Check } from './controls'
import { LookSwap, useAddWearable } from './LookSwap'

function stylingTip(tip: string, rollHem: boolean) {
  if (!rollHem || /卷.*裤脚/.test(tip)) return tip
  const steps = tip.split(/[，。]/).filter((step) => step && !/露踝|脚踝/.test(step))
  return `${[...steps, '卷起裤脚露出脚踝'].join('，')}。`
}

type Props = {
  mode: LookMode | 'book'
  photos: LookPhoto[]
  main: MainPiece
  updateMain: (piece: MainPiece) => void
  freeze: (images: string[]) => void
  progress: string
  notice: string
}

export function LookResults({ mode, photos, main, updateMain, freeze, progress, notice }: Props) {
  const { data, ctx } = useStore()
  const [active, show] = useState(0)
  const [swap, setSwap] = useState<number>()
  const [failed, setFailed] = useState<string[]>([])
  const [choices, saveChoices] = useState<Record<string, Selections>>({})
  const [keepScreenshot, keep] = useState(false)
  const screenshot = main.item.source.photoKind === '商品截图'
  const { add, error, cloud } = useAddWearable()
  const finger = useRef<{ x: number; y: number }>(undefined)
  const shown = photos.filter((row) => !failed.includes(row.image))
  if (!shown.length)
    return (
      <div className="look-options">
        <h3>原图暂时打不开，未计入结果。</h3>
        {photos.filter((p) => p.url).map((p) => (
          <a href={p.url} target="_blank" rel="noreferrer" key={p.image}>
            查看 {p.author} 来源页 ↗
          </a>
        ))}
      </div>
    )
  const at = active % shown.length
  const photo = shown[at]
  const { slots, status, missing } = matchPhoto(photo, main, data, ctx, choices[photo.image])
  const label = status === '仅作外层参考' ? status : !main.owned ? '如果有这件' : status === '缺件' ? `还差 ${missing} 件` : status
  function switchBy(step: number) {
    if (swap !== undefined || shown.length < 2) return
    const next = (at + step + shown.length) % shown.length
    freeze([...Object.keys(choices), shown[next].image])
    show(next)
  }
  function choose(id: string) {
    if (swap === undefined) return
    saveChoices((old) => ({ ...old, [photo.image]: { ...old[photo.image], [swap]: id } }))
    setSwap(undefined)
  }
  function confirm() {
    freeze([...Object.keys(choices), photo.image])
    const omit = screenshot && !keepScreenshot
    const saved = add(omit ? withoutPhoto(main.item) : main.item)
    if (saved)
      updateMain({ ...main, item: saved, preview: omit ? main.item.photo : main.preview, owned: true })
  }
  const instruction = stylingTip(
    photo.tip,
    slots.some((slot) => slot.rollHem),
  )
  return (
    <section
      className="look-result"
      aria-label="参考穿搭与我的衣橱"
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault()
          switchBy(event.key === 'ArrowRight' ? 1 : -1)
        }
      }}
    >
      <div
        className="look-picture"
        onTouchStart={(e) => {
          const t = e.touches[0]
          finger.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : undefined
        }}
        onTouchCancel={() => {
          finger.current = undefined
        }}
        onTouchEnd={(e) => {
          const from = finger.current
          finger.current = undefined
          const to = e.changedTouches[0]
          if (!from || !to) return
          const dx = to.clientX - from.x
          if (Math.abs(dx) > 42 && Math.abs(dx) > 1.35 * Math.abs(to.clientY - from.y))
            switchBy(dx < 0 ? 1 : -1)
        }}
      >
        <img
          key={photo.image}
          alt={`${photo.author} · ${photo.title} 全身造型`}
          referrerPolicy="no-referrer"
          draggable={false}
          src={photo.preview ?? photo.image}
          onError={() => setFailed((old) => [...old, photo.image])}
        />
      </div>
      <div className="look-caption">
        <div className="look-source">
          <span>{photo.local ? photo.local.scenes.join(' · ') : photo.official ? '这件的官方穿法' : '相似穿法'}</span>
          {photo.local?.origin === 'personal' && <strong>个人收藏</strong>}
          {photo.url && (
            <a target="_blank" href={photo.url} title={photo.title} rel="noreferrer">
              {photo.author}
              <ArrowUpRight />
            </a>
          )}
          {!photo.local && (
            <a target="_blank" href={photo.image} rel="noreferrer">
              原图
            </a>
          )}
        </div>
        {shown.length > 1 && swap === undefined && (
          <div className="look-page">
            <button type="button" className="icon" aria-label="上一套" onClick={() => switchBy(-1)}>
              <ChevronLeft />
            </button>
            <span aria-live="polite">
              {at + 1} / {shown.length}
            </span>
            <button type="button" className="icon" aria-label="下一套" onClick={() => switchBy(1)}>
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      {swap !== undefined ? (
        <LookSwap
          mode={mode}
          main={main}
          photo={photo}
          index={swap}
          selected={slots[swap].item?.id}
          choose={choose}
          back={() => setSwap(undefined)}
        />
      ) : (
        <div className="look-match">
          <div className="look-heading">
            <h3>{label}</h3>
            {!main.owned ? (
              <button className="link" type="button" onClick={confirm}>
                我有这件，加入衣橱
              </button>
            ) : (
              <small>我的衣橱</small>
            )}
          </div>
          {!main.owned && screenshot && (
            <Check label="保留商品截图" checked={keepScreenshot} onChange={keep} />
          )}
          {!main.owned && cloud && <small className="look-confirm">入橱后同步到当前账号</small>}
          {error && <p role="alert">{error}</p>}
          <div className="look-pieces">
            {slots.map(({ target, item, locked, match, note, checkFit }, index) => {
              const name =
                locked && !main.owned ? pieceLabel(main.features) : (item?.name ?? pieceLabel(target))
              const difference = locked || checkFit
                ? (!locked || main.owned) && note
                : match === '替代' && (
                    <>
                      <span>替代{target.color && `${target.color}色`}</span>
                      <span>{pieceLabel({ ...target, color: '' })}</span>
                    </>
                  )
              const garment = locked && item && main.preview ? { ...item, photo: main.preview } : item
              const content = (
                <>
                  <span className="look-thumb">
                    {garment ? <Garment item={garment} /> : <Plus />}
                    {locked && <LockKeyhole />}
                  </span>
                  <small className="look-name">{name}</small>
                  {difference && <small className="look-difference">{difference}</small>}
                </>
              )
              return locked ? (
                <div className="look-lock" key={target.kind}>
                  <span className="sr">主件已锁定</span>
                  {content}
                </div>
              ) : (
                <button
                  key={target.kind}
                  type="button"
                  className={match === '缺件' ? 'is-missing' : ''}
                  onClick={() => {
                    freeze([...Object.keys(choices), photo.image])
                    setSwap(index)
                  }}
                  aria-label={item ? `更换${name}` : `补充，${note}`}
                  aria-description={match === '替代' ? note : undefined}
                >
                  {content}
                </button>
              )
            })}
          </div>
          <p className="look-tip">{instruction}</p>
        </div>
      )}
      {(progress || notice) && (
        <small className="look-progress" role="status">
          {progress || notice}
        </small>
      )}
    </section>
  )
}
