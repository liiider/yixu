import { Camera, Link2, ArrowUpRight } from 'lucide-react'
import { useEffect, useRef, useState, useImperativeHandle, type Ref } from 'react'
import { categories, type SourceKind, type Item, type Purchase } from '../domain/schema'
import { itemFromReading } from '../domain/intake'
import { catalog, newItem } from '../domain/defaults'
import { useCapabilities } from '../services/api'
import { attachPhoto, candidateCategory, type BatchPiece, type Candidate } from '../services/photo-reading'
import { QuickEntry } from './QuickEntry'
import { PhotoEntry, type PhotoActions } from './PhotoEntry'
import { ProductEntry, type ProductActions } from './ProductEntry'
import { Garment } from './art'
import type { ItemProps } from './Fields'
import { SourceDetails } from './SourceDetails'

export type Supplement = { pick: (purpose: '水洗标' | '商品截图' | '尺码表') => void }
type Props = ItemProps & {
  ref?: Ref<Supplement>
  shopping?: boolean
  official?: boolean
  onProof?: (kind: SourceKind, note: string) => void
  onBatch?: (items: BatchPiece[]) => void
  onConditions?: (conditions: Partial<Purchase>) => void
  onBusy?: (busy: boolean) => void
  onPreview?: (candidate?: Candidate) => void
}

export function InputSources({
  ref,
  item,
  setItem,
  shopping = false,
  official = false,
  onProof,
  onBatch,
  onConditions,
  onBusy,
  onPreview,
}: Props) {
  const [mode, setMode] = useState<'官网' | '照片' | undefined>(official ? '官网' : undefined)
  const [busy, setBusy] = useState(false)
  const [note, explain] = useState('')
  const [candidates, show] = useState<Candidate[]>([])
  const [unclassified, classify] = useState<Candidate>()
  const [preview, setPreview] = useState<Candidate>()
  function previewCandidate(c?: Candidate) {
    setPreview(c)
    onPreview?.(c)
  }
  const photo = useRef<PhotoActions>(null)
  const product = useRef<ProductActions>(null)
  const group = useRef<HTMLDivElement>(null)
  const caps = useCapabilities()
  const provider = caps?.assistant ? caps.provider : undefined
  const current = useRef<Item | undefined>(item)
  const selection = useRef<{ base: Item; applied?: Item } | undefined>(undefined)
  const canBatch = !!onBatch && !item.name && !item.source.url && !shopping
  const first = !shopping && !item.name && !mode && !item.photo && !item.source.url && !unclassified
  useEffect(() => {
    current.current = item
    return () => {
      current.current = undefined
    }
  }, [item])
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) =>
        file.type.startsWith('image/'),
      )
      if (busy || !files.length || !group.current || (shopping && document.querySelector('dialog[open]')))
        return
      event.preventDefault()
      setMode('照片')
      photo.current?.paste(files)
    }
    const area = group.current
    function drag(event: DragEvent) {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
    }
    function drop(event: DragEvent) {
      if (!event.dataTransfer?.files.length) return
      event.preventDefault()
      if (!busy) {
        setMode('照片')
        photo.current?.paste(Array.from(event.dataTransfer.files))
      }
    }
    document.addEventListener('paste', paste)
    area?.addEventListener('dragover', drag)
    area?.addEventListener('drop', drop)
    return () => {
      document.removeEventListener('paste', paste)
      area?.removeEventListener('dragover', drag)
      area?.removeEventListener('drop', drop)
    }
  }, [busy, shopping])

  function wait(flag: boolean) {
    setBusy(flag)
    onBusy?.(flag)
  }
  function reset() {
    selection.current = undefined
    show([])
    classify(undefined)
    previewCandidate(undefined)
    explain('')
  }
  function applyVision(candidate: Candidate, selected = false) {
    const { reading: result, origin } = candidate
    const category = candidateCategory(result)
    if (!item.name && !category) {
      classify(candidate)
      explain('')
      return
    }
    classify(undefined)
    const changeSize =
      selected &&
      result.size &&
      result.size !== item.size &&
      !item.source.verified &&
      !item.source.url &&
      item.evidence === '图像推测'
    const original =
      selected && origin !== '尺码表' && selection.current?.applied === item ? selection.current.base : item
    const base: Item =
      changeSize && original === item
        ? {
            ...item,
            size: result.size || '',
            fit: { method: '未知', shoulderType: '未知' },
            source: { ...item.source, fitKind: undefined, fitAt: undefined, fitQuote: undefined },
          }
        : original
    const next = itemFromReading(base, { ...result, category }, origin, !base.name && !base.source.verified)
    if (next === base) {
      previewCandidate(undefined)
      explain('这份资料和原来那件对不上，先保留原来的。')
      return
    }
    previewCandidate(candidate)
    if (selection.current) selection.current.applied = next
    setItem(next)
    if (result.size && base.size && base.size !== result.size && result.fit)
      explain('这行的尺码和你选的不一样，先保留原来的尺寸。')
    else if (item.evidence === '本人实测' && result.fit) explain('已保留你亲手量的尺寸。')
    else explain('')
  }
  function offer(rows: Candidate[], multiple = false) {
    if (!rows.length) return
    reset()
    const { origin } = rows[0]
    if (rows.length === 1 && !multiple) return applyVision(rows[0])
    const bySize = item.size
      ? rows.filter((r) => r.reading.size?.toLowerCase() === item.size.toLowerCase())
      : []
    if (canBatch && onBatch && (multiple || ['穿搭照', '手动', '单品照'].includes(origin))) {
      onBatch(
        rows.map(({ reading, origin, preview, hintImage }) => {
          const category = candidateCategory(reading)
          const draft = itemFromReading(newItem(), { ...reading, category }, origin)
          return { item: draft, uncertain: !category, preview, hintImage }
        }),
      )
      return
    }
    selection.current = { base: item }
    show(rows)
    if (origin === '尺码表' && bySize.length === 1) applyVision(bySize[0])
    else explain('选一下你要的那件。')
  }
  function changeMode(next: '照片' | '官网') {
    reset()
    setMode(next === mode ? undefined : next)
  }
  useImperativeHandle(ref, () => ({
    pick: (purpose) => {
      if (busy) return
      reset()
      setMode('照片')
      photo.current?.pick(purpose)
      group.current?.scrollIntoView({ block: 'center' })
    },
  }))
  return (
    <div className="stack tight" ref={group}>
      <div className={`row entry-actions${first ? ' new-piece' : ''}`}>
        <button
          type="button"
          aria-label="照片或截图"
          className={first ? 'photo-lead' : 'btn'}
          disabled={busy}
          aria-expanded={mode === '照片'}
          onClick={() => {
            changeMode('照片')
            if (first) photo.current?.pick()
          }}
        >
          {first ? (
            <>
              <span className="lead-text">
                <Camera size={22} />
                <strong>照片或截图</strong>
                <small>{provider ? '一张穿搭照，一起整理' : '拍单品，或读商品截图'}</small>
              </span>
              <span className="lead-photo" aria-hidden="true">
                <Garment item={catalog[0]} />
              </span>
            </>
          ) : (
            <>
              <Camera />
              照片或截图
            </>
          )}
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          aria-expanded={mode === '官网'}
          onClick={() => changeMode('官网')}
        >
          <Link2 />
          官网链接{first && <ArrowUpRight className="lead-arrow" size={15} />}
        </button>
      </div>
      {!mode && (
        <QuickEntry
          provider={provider}
          disabled={busy}
          shopping={shopping}
          link={(address, description) => {
            reset()
            setMode('官网')
            product.current?.read(address, description)
          }}
          apply={(items, conditions) => {
            if (current.current !== item) return explain('资料已有改动，请再整理一次。')
            offer(items.map((reading) => ({ reading, origin: '手动' })))
            onConditions?.(conditions)
          }}
        />
      )}
      <ProductEntry
        ref={product}
        item={item}
        setItem={setItem}
        active={mode === '官网'}
        busy={busy}
        wait={wait}
        onProof={(name) => onProof?.('官网', name)}
        onFallback={(kind) => {
          reset()
          setMode(kind === '照片' ? '照片' : undefined)
          if (kind === '照片') photo.current?.pick('商品截图')
        }}
      />
      <PhotoEntry
        ref={photo}
        active={mode === '照片'}
        provider={provider}
        busy={busy}
        wait={wait}
        item={item}
        setItem={setItem}
        canBatch={canBatch}
        shopping={shopping}
        begin={reset}
        offer={offer}
        onProof={onProof}
      />
      {candidates.length > 1 && (
        <div className="chips">
          {candidates.map((candidate, i) => {
            const v = candidate.reading
            return (
              <button
                key={[i, v.name].join('-')}
                type="button"
                aria-pressed={preview === candidate}
                onClick={() => applyVision(candidate, true)}
              >
                {[v.name || v.category || `款式 ${i + 1}`, v.size, v.color].filter(Boolean).join(' ')}
              </button>
            )
          })}
        </div>
      )}
      {unclassified && (
        <div className="stack tight inset">
          <strong>这是哪类衣物的资料？</strong>
          <div className="chips">
            {categories.map((category) => (
              <button
                type="button"
                key={category}
                onClick={() =>
                  applyVision({ ...unclassified, reading: { ...unclassified.reading, category } })
                }
              >
                {category}
              </button>
            ))}
          </div>
        </div>
      )}
      {shopping && preview?.preview && (
        <div className="row crop-preview">
          <img src={preview.preview} alt="单品裁剪预览" />
          <div>
            <small>核对一下，画面里只留下这件衣服了吗？</small>
            <button
              type="button"
              className="btn"
              disabled={busy || item.photo === preview.preview}
              onClick={() => {
                if (preview.preview) setItem(attachPhoto(item, preview.preview, preview.origin))
              }}
            >
              {item.photo === preview.preview ? '已选用裁剪图' : '只保留这张裁剪图'}
            </button>
          </div>
        </div>
      )}
      {note && (
        <p role="status" className="muted">
          {note}
        </p>
      )}
      <SourceDetails
        item={item}
        setItem={setItem}
        brand={!!caps?.brand}
        explain={explain}
        onRemovePhoto={() => {
          photo.current?.clear()
          reset()
        }}
      />
    </div>
  )
}
