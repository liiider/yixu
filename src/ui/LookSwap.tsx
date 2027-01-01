import { ArrowLeft, Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { pieceLabel, type LookPhoto } from '../domain/looks'
import { wearableChoices, type Anchor } from '../domain/recreate'
import type { Item } from '../domain/schema'
import { duplicates, saveItem } from '../domain/wardrobe'
import { manualPiece, pieceFromPhoto, providerName, recognizePiece, type LookMode } from '../services/looks'
import type { Photo } from '../services/photo'
import { useStore } from '../state'
import { Garment } from './art'
import { PhotoButtons } from './LookInput'

export function useAddWearable() {
  const { data, update, cloud } = useStore()
  const [error, fail] = useState('')
  const [repeat, confirm] = useState<string>()
  function add(item: Item) {
    if (data.items.some((row) => row.id === item.id) || data.items.length >= 1000) {
      fail('请先在衣橱中核对这件衣服或剩余容量。')
      return
    }
    if (duplicates(data, item).length && repeat !== item.id) {
      confirm(item.id)
      fail('已有相似单品。若是另一件，请再次确认。')
      return
    }
    try {
      const next = saveItem(data, { ...item, source: { ...item.source, verified: true } })
      update({ data: next }, '已加入衣橱', true)
      fail('')
      return next.items[0]
    } catch {
      fail('保存失败，请核对图片和资料。')
    }
  }
  return { add, error, fail, cloud: !!cloud.owner }
}

type Props = {
  mode: LookMode | 'book'
  photo: LookPhoto
  index: number
  main: Anchor
  selected?: string
  back: () => void
  choose: (id: string) => void
}
export function LookSwap({ mode, photo, index, main, selected, back, choose }: Props) {
  const { data, ctx } = useStore()
  const options = wearableChoices(photo, index, main, data, ctx)
  const target = pieceLabel(photo.pieces[index])
  const { add, error, fail, cloud } = useAddWearable()
  const [upload, preview] = useState<Photo>()
  const [entry, setEntry] = useState<Item>()
  const [busy, setBusy] = useState(false)
  const controller = useRef<AbortController>(undefined)
  useEffect(() => () => controller.current?.abort(), [])
  async function recognize(input: Photo) {
    if (mode === 'book') return
    controller.current?.abort()
    controller.current = new AbortController()
    const { signal } = controller.current
    setBusy(true)
    fail('')
    try {
      const reading = await recognizePiece(input.image, signal, mode)
      signal.throwIfAborted()
      if (!reading.color || reading.uncertain) return fail('没看清款式或颜色，请换张照片。')
      const item = pieceFromPhoto(input, reading)
      const test = { ...data, items: [...data.items, item] }
      if (!wearableChoices(photo, index, main, test, ctx).some((opt) => opt.item?.id === item.id)) {
        fail(`${item.name}不符合本次搭配，未入橱。`)
        return
      }
      setEntry(item)
    } catch (reason) {
      if (!signal.aborted) fail(reason instanceof Error ? reason.message : '识别失败，请重试或换张照片。')
    } finally {
      if (!signal.aborted) setBusy(false)
    }
  }
  function describe(input?: Photo) {
    const item = manualPiece(photo.pieces[index], input).item
    const test = { ...data, items: [...data.items, item] }
    if (!wearableChoices(photo, index, main, test, ctx).some((opt) => opt.item?.id === item.id)) {
      fail('这件暂不适合今天的条件，未入橱。')
      return
    }
    preview(input)
    setEntry(item)
    fail('')
  }
  function confirm(item: Item) {
    const saved = add(item)
    if (saved) choose(saved.id)
  }
  return (
    <section className="look-swap" aria-label="从我的衣橱替换">
      <div className="look-swap-title">
        <button type="button" className="icon" onClick={back} aria-label="返回这套">
          <ArrowLeft />
        </button>
        <h3>{target}</h3>
      </div>
      {upload || entry ? (
        <div className="look-add">
          {upload && <img src={upload.cutout ?? upload.image} alt="待确认的新衣物" />}
          <div>
            <p>
              {mode === 'book'
                ? `请核对你的单品是否为${target}，此处按样板手动添加。`
                : entry?.name ?? (mode === 'local' ? '仅在本机识别' : `将此图发给 ${providerName(mode)} 识别`)}
            </p>
            {entry && cloud && <small>入橱后会同步到当前账号。</small>}
            {entry ? (
              <button className="btn primary" type="button" onClick={() => confirm(entry)}>
                确认入橱并搭配
              </button>
            ) : upload && (
              <button
                className="btn primary"
                type="button"
                disabled={busy}
                onClick={() => void recognize(upload)}
              >
                {busy ? '正在识别…' : mode === 'local' ? '识别这件' : '同意并识别'}
              </button>
            )}
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => {
                preview(undefined)
                setEntry(undefined)
                fail('')
              }}
            >
              重选
            </button>
          </div>
        </div>
      ) : (
        <>
          {options.length ? (
            <div className="look-grid">
              {options.map(
                ({ item, match }) =>
                  item && (
                    <button
                      key={item.id}
                      type="button"
                      aria-label={`${item.name}，${match}`}
                      aria-pressed={item.id === selected}
                      onClick={() => choose(item.id)}
                    >
                      <span>
                        <Garment item={item} />
                        {item.id === selected && <Check />}
                      </span>
                      <small>{item.name}</small>
                    </button>
                  ),
              )}
            </div>
          ) : (
            <p>衣橱暂无合适单品</p>
          )}
          <div className="look-methods">
            <PhotoButtons onPhoto={mode === 'book' ? describe : preview} onError={fail} />
            {mode === 'book' && (
              <button type="button" onClick={() => describe()}>我有这件</button>
            )}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
