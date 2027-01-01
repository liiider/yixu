import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { isSample } from '../domain/defaults'
import { categoryFor, kinds, pieceLabel, type Kind, type LookPhoto } from '../domain/looks'
import { corresponds, mergePhotos, selectPhotos } from '../domain/recreate'
import type { Item } from '../domain/schema'
import { useAIConnection, useSiteCapabilities } from '../services/api'
import type { Product } from '../services/contracts'
import {
  fromWardrobe,
  manualPiece,
  resolveInput,
  referenceInput,
  searchLooks,
  type InputPiece,
  type LookMode,
  type MainPiece,
  type Progress,
} from '../services/looks'
import { useStore } from '../state'
import { Segment, Sheet } from './controls'
import { Garment } from './art'
import { LookInput } from './LookInput'
import { LookResults } from './LookResults'
import { BookActions, PersonalLooks, useBooks } from './PersonalLooks'
import { SaveOutfit } from './SaveOutfit'

function correction(piece: MainPiece, kind: Kind): MainPiece {
  const features = { ...piece.features, kind }
  const category = categoryFor[kind]
  if (kind === piece.features.kind) return { ...piece, checkKind: false }
  const item = piece.owned ? piece.item : { ...piece.item, name: pieceLabel(features), category }
  return { ...piece, item, features, product: undefined, checkKind: false }
}

export function FindLooks({ item }: { item?: Item }) {
  const owner = useStore().cloud.owner?.id
  return <Finder key={owner ?? 'guest'} owner={owner} item={item} />
}

function Finder({ item, owner }: { item?: Item; owner?: string }) {
  const { data, ctx, start, close } = useStore()
  const site = useSiteCapabilities()
  const connection = useAIConnection()
  const mode =
    site &&
    (site.localLooks
      ? 'local'
      : typeof connection === 'object' && site.personalLooks
        ? 'personal'
        : connection === 'site' && site.onlineLooks
          ? 'site'
          : false)
  const [usedMode, setUsedMode] = useState<LookMode | 'book'>('local')
  const [input, choose] = useState<InputPiece | undefined>(() => (item ? { item } : referenceInput()))
  const [brand, setBrand] = useState(() => !!input && 'link' in input)
  const books = useBooks(owner, !!site?.lookbook)
  const book = books.photos
  const inBook = !!book.length && !brand && !input?.reference
  const [gallery, showGallery] = useState(false)
  const [upload, showUpload] = useState(false)
  const [main, setMain] = useState<MainPiece>()
  const [variants, setVariants] = useState<Product>()
  const [busy, setBusy] = useState('')
  const [error, fail] = useState('')
  const [progress, setProgress] = useState<Progress>()
  const [photos, setPhotos] = useState<LookPhoto[]>([])
  const [empty, setEmpty] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const controller = useRef<AbortController>(undefined)
  const hold = useRef(new Set<string>())
  function reset() {
    controller.current?.abort()
    hold.current = new Set()
    setBusy('')
    fail('')
    setMain(undefined)
    setVariants(undefined)
    setProgress(undefined)
    setEmpty(false)
    setPhotos([])
  }
  function viewSaved(photo: LookPhoto) {
    const items = data.items.filter((i) => !isSample(i) && i.status === '可穿').map(fromWardrobe)
    const anchor = photo.pieces.map((target) =>
      items.find((i) => corresponds(target, i.features)),
    ).find((i) => !!i)
    reset()
    setUsedMode('book')
    setMain(anchor ?? manualPiece(photo.pieces[0]))
    setPhotos([photo])
  }
  function matchBook(value: MainPiece) {
    reset()
    setUsedMode('book')
    if (!value.features.color) return fail('请先给这件衣服补充颜色。')
    setMain(value)
    if (value.checkKind) return
    const hits = selectPhotos(book, value, data, ctx)
    setPhotos(hits)
    setEmpty(!hits.length)
  }
  async function submit(source: InputPiece, confirmed?: MainPiece) {
    if (inBook && 'item' in source) return matchBook(confirmed ?? fromWardrobe(source.item))
    if (!mode || (inBook && (mode !== 'local' || !('photo' in source)))) return fail('请先检查 AI 设置。')
    reset()
    choose(source)
    setUsedMode(mode)
    controller.current = new AbortController()
    const { signal } = controller.current
    setBusy(
      'item' in source
        ? '核对单品'
        : 'photo' in source
          ? mode === 'local'
            ? '本机识别中'
            : '正在识别单品'
          : '读取款色',
    )
    try {
      const value = confirmed ?? (await resolveInput(source, data, signal, mode))
      signal.throwIfAborted()
      if ('variants' in value) {
        setVariants(value.variants)
        return
      }
      if (inBook) return matchBook(value)
      if (!value.features.color) throw new Error('没看清颜色，请换张单品照或截图。')
      setMain(value)
      if (value.checkKind) return
      setBusy('查找品牌造型照')
      const run = await searchLooks(
        value,
        signal,
        (current) => {
          if (signal.aborted) return
          setProgress(current)
          const ranked = selectPhotos(current.photos, value, data, ctx)
          const held = hold.current
          setPhotos((old) => mergePhotos(old, ranked, held))
        },
        source.reference,
        mode,
      )
      if (!signal.aborted && !run.photos.length) {
        if (source.reference) fail('未能匹配所选照片，请换件衣服。')
        setEmpty(true)
      }
    } catch (problem) {
      if (signal.aborted) return
      fail(problem instanceof Error ? problem.message : '暂时无法找图，请稍后再试。')
    } finally {
      if (!signal.aborted) setBusy('')
    }
  }
  // A hosted search always needs explicit consent, even from an item's sheet.
  const local = !!site && books.ready && (inBook || mode === 'local')
  const launch = useEffectEvent((target: Item) => {
    if (!gallery && !upload && !busy && !main) void submit({ item: target })
  })
  // Finishing a book read must not cancel a manual photo request already in flight.
  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    let active = true
    if (local && item)
      queueMicrotask(() => {
        if (active) launch(item)
      })
    return () => {
      active = false
    }
  }, [local, item])

  const steps = progress?.total
    ? `核对全身造型 · ${Math.min(progress.done + 1, progress.total)} / ${progress.total}`
    : busy
  const source = input && 'photo' in input ? input.photo.image : undefined
  const label = main ? pieceLabel(main.features) : upload ? '收藏穿搭' : gallery ? '我的收藏' : '找穿搭'
  const note = error || progress?.notice || (progress?.failed ? '部分原图未能打开，已跳过。' : '')
  const showBack = !!(busy || main || variants || empty)
  const screen = showBack ? 'result' : upload ? 'upload' : gallery ? 'gallery' : 'finder'
  useLayoutEffect(() => {
    const body = panel.current?.closest('.sheet-body')
    if (body && screen) body.scrollTop = 0
  }, [screen])
  const back = showBack ? reset : upload ? () => showUpload(false) : gallery ? () => showGallery(false) : undefined
  return (
    <Sheet title={label} onBack={back}>
      <div className="look-finder" ref={panel}>
        {main && photos.length ? (
          <LookResults
            mode={usedMode}
            photos={photos}
            main={main}
            updateMain={setMain}
            freeze={(images) => {
              hold.current = new Set(images)
            }}
            progress={busy ? steps : ''}
            notice={note}
          />
        ) : upload ? (
          <SaveOutfit
            mode={mode}
            owner={owner}
            official={books.official}
            saved={books.saved}
            finish={(entry) => {
              books.add(entry)
              choose(undefined)
              setBrand(false)
              showUpload(false)
              showGallery(true)
            }}
          />
        ) : gallery ? (
          <PersonalLooks photos={book} open={viewSaved} upload={() => showUpload(true)} />
        ) : busy ? (
          <div className="look-wait" role="status">
            <div>
              {main ? (
                <Garment item={main.preview ? { ...main.item, photo: main.preview } : main.item} />
              ) : source ? (
                <img src={source} alt="正在识别的衣物" />
              ) : null}
            </div>
            <p>{steps}</p>
            {main?.reading && (
              <small>{[main.reading.collar, main.reading.detail].filter(Boolean).join(' · ')}</small>
            )}
            <progress
              aria-label="找图进度"
              max={progress?.total || 1}
              value={progress?.total ? progress.done : undefined}
            />
            {usedMode === 'local' && <small>首次找图可能需要几分钟</small>}
            <button type="button" className="link" onClick={reset}>
              停止查找
            </button>
          </div>
        ) : variants ? (
          <div className="look-options">
            <h3>选哪个颜色？</h3>
            {variants.variants.map((v, index) =>
              v.color && variants.variants.findIndex((p) => p.color === v.color) === index ? (
                <button
                  className="btn"
                  type="button"
                  key={v.color}
                  onClick={() => void submit({ product: variants, index })}
                >
                  {v.color}
                </button>
              ) : null,
            )}
            <button type="button" className="link" onClick={reset}>
              改用商品截图
            </button>
          </div>
        ) : main?.checkKind && input ? (
          <div className="look-options">
            <h3>确认品类</h3>
            <div className="chips">
              {[
                main.features.kind,
                ...kinds.filter(
                  (k) => k !== main.features.kind && (!main.owned || categoryFor[k] === main.item.category),
                ),
              ].map((k) => (
                <button
                  key={k}
                  type="button"
                  className="btn"
                  onClick={() => void submit(input, correction(main, k))}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
        ) : main && (empty || error) ? (
          <div className="look-options">
            <h3>{error || (inBook ? '本机样板里没有匹配的穿搭' : '暂时没有匹配的全身照')}</h3>
            {progress?.failed && <p>已跳过无法打开的原图</p>}
            <button type="button" className="btn primary" onClick={reset}>
              换一件
            </button>
            <button
              type="button"
              className="link"
              onClick={() => (main.owned ? start(main.item) : close())}
            >
              回到本机搭配
            </button>
          </div>
        ) : (
          <>
            {!input?.reference && (
              <BookActions count={books.saved.length} upload={() => showUpload(true)} gallery={() => showGallery(true)} />
            )}
            {books.warning && <p className="look-privacy" role="alert">{books.warning}</p>}
            {!!book.length && (mode || brand) && !input?.reference && (
              <div className="look-source-choice">
                <Segment
                  label="找图范围"
                  value={brand ? '品牌找图' : '本机样板'}
                  options={['本机样板', '品牌找图']}
                  onChange={(next) => {
                    if (input && 'link' in input) choose(undefined)
                    fail('')
                    setBrand(next === '品牌找图')
                  }}
                />
              </div>
            )}
            {!books.ready && site?.lookbook ? (
              <p className="look-privacy" role="status">正在读取本机样板…</p>
            ) : (
              <LookInput
                value={input}
                change={choose}
                submit={submit}
                book={inBook ? book : undefined}
                matchBook={matchBook}
                mode={mode}
                personalLooks={site?.personalLooks}
                error={error}
                onError={fail}
              />
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}
