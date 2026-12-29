import { lazy, Suspense, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Camera, Crop, ScanText, Upload } from 'lucide-react'
import { categories, type SourceKind } from '../domain/schema'
import { guessCategory } from '../services/contracts'
import { readDescription } from '../domain/intake'
import { listingImage, preparePhoto, type Photo } from '../services/photo'
import { photoInputs } from '../services/vision'
import {
  attachPhoto,
  withoutPhoto,
  scanPhoto,
  type Candidate,
  type Purpose,
} from '../services/photo-reading'
import { Check, Choice } from './controls'
import type { ItemProps } from './Fields'
import { AIEntry } from './AISettings'
import { useStore } from '../state'
const PhotoCrop = lazy(() => import('./PhotoCrop').then(({ PhotoCrop }) => ({ default: PhotoCrop })))

type Frame = Photo & { hint?: string; id: string }
export interface PhotoActions {
  pick: (purpose?: Purpose) => void
  paste: (files: File[]) => void
  clear: () => void
}

type Props = ItemProps & {
  active: boolean
  ref: Ref<PhotoActions>
  provider?: string
  canBatch: boolean
  shopping: boolean
  busy: boolean
  wait: (flag: boolean) => void
  begin: () => void
  offer: (rows: Candidate[], multiple?: boolean) => void
  onProof?: (kind: SourceKind, note: string) => void
}
export function PhotoEntry({
  item,
  setItem,
  ref,
  provider,
  canBatch,
  shopping,
  active,
  busy,
  wait,
  begin,
  offer,
  onProof,
}: Props) {
  const syncing = !!useStore().cloud.owner
  const [kind, choose] = useState<Purpose>('自动判断')
  const [photos, setPhotos] = useState<Frame[]>([])
  const [crop, edit] = useState(false)
  const [message, explain] = useState('')
  const [error, fail] = useState('')
  const [stage, stageOf] = useState('')
  const [scanned, mark] = useState(false)
  const [edited, remember] = useState<Frame>()
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  const current = useRef(item)
  current.current = item
  const first = photos[0]
  const many = photos.length > 1
  const isProof = kind === '水洗标' || kind === '吊牌' || kind === '尺码表'
  const single = kind === '单品照'
  const localText = kind === '自动判断' || kind === '商品截图' || isProof
  useEffect(() => () => pending.current?.abort(), [])

  function clear() {
    setPhotos([])
    remember(undefined)
    fail('')
    explain('')
    stageOf('')
    mark(false)
    edit(false)
  }
  useImperativeHandle(ref, () => ({
    pick: (purpose) => {
      if (purpose) {
        clear()
        choose(purpose)
      }
      gallery.current?.click()
    },
    paste: (files) => void upload(files),
    clear,
  }))
  function start() {
    const run = new AbortController()
    pending.current?.abort()
    pending.current = run
    wait(true)
    fail('')
    explain('')
    return run.signal
  }
  function fresh(signal: AbortSignal) {
    if (signal.aborted) return false
    if (current.current === item) return true
    fail('你刚刚改过资料，我保留了你的改动。想再识别一次也可以。')
    return false
  }
  function done(signal: AbortSignal) {
    if (pending.current?.signal === signal) {
      pending.current = null
      wait(false)
      stageOf('')
    }
  }
  async function upload(files: File[]) {
    if (!files.length || busy) return
    if (files.length > (canBatch ? 10 : 1))
      return fail(canBatch ? '一次最多选 10 张。' : '补充资料时请一次选一张图。')
    clear()
    begin()
    const signal = start()
    try {
      const prepared: Frame[] = []
      for (const file of files) {
        stageOf(`正在整理图片 ${prepared.length + 1} / ${files.length}`)
        const data = await preparePhoto(file, single || kind === '自动判断')
        if (!fresh(signal)) return
        prepared.push({
          ...data,
          id: crypto.randomUUID(),
          hint: readDescription(file.name.replace(/\.[^.]+$/, ''))?.name,
        })
      }
      setPhotos(prepared)
      if (prepared.length > 1) return
      const image = prepared[0]
      if (kind === '自动判断') return
      if (single) {
        const base = {
          ...item,
          color: item.color || image.color,
          category: !item.name && item.category === '上装' ? guessCategory(files[0].name) : item.category,
          evidence: item.evidence === '未填写' ? ('图像推测' as const) : item.evidence,
        }
        setItem(attachPhoto(base, image.cutout || image.image, '单品照'))
        explain(image.cutout ? '已分离背景，想用原图也可以。' : '已按画面中央估计主色，看看准不准。')
      } else if (!isProof && !item.source.url && !item.source.verified && !item.name) {
        setItem({ ...item, source: { ...item.source, kind, at: new Date().toISOString() } })
      }
      onProof?.(kind, '已提供图片，内容待本人核对')
    } catch (e) {
      if (!signal.aborted)
        fail(e instanceof Error && e.name === 'Error' ? e.message : '这张图没能打开，可以换张截图再试。')
    } finally {
      done(signal)
    }
  }
  async function recognize(online: boolean) {
    if (!first || busy) return
    const signal = start()
    const candidates: Candidate[] = []
    let missed = 0
    let note = ''
    begin()
    try {
      for (const [index, photo] of photos.entries()) {
        signal.throwIfAborted()
        const position = many ? `${index + 1} / ${photos.length} · ` : ''
        stageOf(position + (online ? '正在辨认衣物…' : '正在准备本机识别…'))
        const before = candidates.length
        try {
          if (online) {
            const visible = !many && saved && item.photo ? { ...photo, image: item.photo } : photo
            const result = await scanPhoto(visible, kind, item.size, shopping, signal)
            if (result.note) note = result.note
            if (!result.candidates.length) missed++
            else if (many && result.candidates.length > 1 && !['单品照', '穿搭照'].includes(result.origin))
              missed++
            else candidates.push(...result.candidates)
          } else {
            const { readScreenshot } = await import('../services/ocr')
            const reading = await readScreenshot(
              photo.image,
              signal,
              (p) => stageOf(`${position}正在本机读图 ${p}%`),
              isProof || !!item.name,
            )
            if (reading)
              candidates.push({
                reading,
                origin: isProof ? kind : '商品截图',
                preview: isProof ? undefined : await listingImage(photo.image),
              })
            else missed++
          }
        } catch (e) {
          if (!many) throw e
          missed++
        }
        if (many && candidates.length === before)
          candidates.push({
            reading: {},
            origin: kind === '自动判断' ? '单品照' : kind,
            hintImage: photo.image,
          })
      }
      if (!fresh(signal)) return
      if (!candidates.length || missed === photos.length) {
        fail(
          online
            ? '暂时没认清这件。试试截近一点，或点选下方品类。'
            : '没读清商品标题。试试只框住标题和款色，或直接点选品类。',
        )
        return
      }
      mark(true)
      explain(
        missed
          ? `有 ${missed} 张没看清，可稍后单独补。`
          : online
            ? ''
            : '已在本机读出可辨认的文字，请核对款色和价格。',
      )
      offer(candidates, many)
      onProof?.(candidates[0].origin, note || '已从图片整理，待核对')
    } catch (e) {
      if (!signal.aborted)
        fail(
          online && e instanceof Error
            ? e.message
            : '本机读图暂时不可用，照片还在。可以点选品类或粘贴标题。',
        )
    } finally {
      done(signal)
    }
  }
  function localBatch() {
    offer(
      photos.map((frame) => ({
        reading: {
          name: frame.hint,
          category: frame.hint ? guessCategory(frame.hint) : undefined,
          color: frame.color,
        },
        origin: '单品照',
        preview: frame.cutout || frame.image,
      })),
      true,
    )
  }
  const saved = first && !!item.photo && (item.photo === first.image || item.photo === first.cutout)

  const saveImage = first?.cutout && (single || kind === '自动判断') ? first.cutout : first?.image
  const compact = scanned && !shopping && !busy && item.name && !error && !crop
  return (
    <>
      <input
        hidden
        ref={gallery}
        type="file"
        multiple={canBatch && !isProof}
        accept="image/jpeg,image/webp,image/png"
        aria-label="选择相册图片"
        onChange={(e) => {
          void upload(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      <input
        hidden
        ref={camera}
        type="file"
        accept="image/jpeg,image/webp,image/png"
        capture="environment"
        aria-label="拍摄图片"
        onChange={(e) => {
          void upload(Array.from(e.target.files ?? []))
          e.target.value = ''
        }}
      />
      {active && compact && (
        <div className="split review-privacy">
          <small>{item.photo ? '保存时会留下选中的单品图。' : '只收下资料，原图不留在衣橱。'}</small>
          <button type="button" className="link" onClick={() => mark(false)}>
            再看原图
          </button>
        </div>
      )}
      {active && !compact && (
        <section className="inset stack tight photo-reading" aria-label="从图片整理">
          {!crop && (
            <>
              <div className="row">
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() => gallery.current?.click()}
                >
                  <Upload />
                  相册或文件
                </button>
                <button
                  className="btn"
                  type="button"
                  disabled={busy}
                  onClick={() => camera.current?.click()}
                >
                  <Camera />
                  拍照
                </button>
              </div>
              <Choice
                label="图片用途"
                value={kind}
                options={photoInputs}
                disabled={busy}
                onChange={(purpose) => {
                  choose(purpose)
                  mark(false)
                  explain('')
                  fail('')
                  begin()
                  if (!first || many) return
                  if (purpose === '单品照')
                    setItem(
                      attachPhoto(
                        { ...item, color: item.color || first.color },
                        first.cutout || first.image,
                        '单品照',
                      ),
                    )
                  else if (saved) setItem(withoutPhoto(item))
                }}
              />
              {!first && (
                <small>
                  {single ? (syncing ? '入橱后同步单品图。' : '确认后保存单品图。') : '先在本机预览。'}
                  {canBatch && !isProof ? '最多 10 张，' : ''}每张 12 MB 以内，支持 JPG、PNG、WebP。
                </small>
              )}
              <AIEntry compact disabled={busy} />
            </>
          )}
          {first &&
            (crop ? (
              <Suspense fallback={<small>正在打开裁剪…</small>}>
                <PhotoCrop
                  src={first.image}
                  cancel={() => edit(false)}
                  finish={(result) => {
                    remember(edited ?? first)
                    setPhotos([{ ...result, id: first.id }])
                    mark(false)
                    edit(false)
                    fail('')
                    explain('之后只识别选中的区域。')
                    begin()
                    if (saved)
                      setItem(
                        attachPhoto(
                          item,
                          result.cutout || result.image,
                          single ? '单品照' : kind === '自动判断' ? '穿搭照' : kind,
                        ),
                      )
                  }}
                />
              </Suspense>
            ) : (
              <>
                {many ? (
                  <div className="photo-sequence">
                    {photos.map((photo, i) => (
                      <img src={photo.image} alt={`第 ${i + 1} 张预览`} key={photo.id} />
                    ))}
                  </div>
                ) : (
                  <>
                    <div className="evidence-preview">
                      <img src={saved ? item.photo : first.image} alt="本次上传预览" />
                    </div>
                    <div className="row">
                      <button type="button" className="link" disabled={busy} onClick={() => edit(true)}>
                        <Crop size={15} />
                        裁剪图片
                      </button>
                      {edited && (
                        <button
                          type="button"
                          className="link"
                          disabled={busy}
                          onClick={() => {
                            setPhotos([edited])
                            remember(undefined)
                            mark(false)
                            begin()
                            explain('')
                            if (saved)
                              setItem(
                                attachPhoto(
                                  item,
                                  edited.cutout || edited.image,
                                  single ? '单品照' : kind === '自动判断' ? '穿搭照' : kind,
                                ),
                              )
                          }}
                        >
                          还原选区
                        </button>
                      )}
                      {saved && first.cutout && (
                        <button
                          type="button"
                          className="link"
                          disabled={busy}
                          onClick={() =>
                            setItem(
                              attachPhoto(
                                item,
                                item.photo === first.image ? (first.cutout as string) : first.image,
                                item.source.photoKind ?? '单品照',
                              ),
                            )
                          }
                        >
                          {item.photo === first.image ? '用去背景图' : '用原图'}
                        </button>
                      )}
                    </div>
                  </>
                )}
                {provider && (
                  <>
                    <small>
                      同意后，{many ? `${photos.length} 张预览图（每张一次请求）` : '这张预览图'}
                      、用途和目标尺码将交给 {provider} 识别。请先裁掉隐私信息。
                    </small>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={busy}
                      onClick={() => void recognize(true)}
                    >
                      同意并在线识别
                    </button>
                  </>
                )}
                {localText && (
                  <>
                    <button
                      type="button"
                      className={`btn ${!provider ? 'primary' : ''}`}
                      disabled={busy}
                      onClick={() => void recognize(false)}
                    >
                      <ScanText size={17} />
                      在本机读截图
                    </button>
                    {!scanned && (
                      <small>
                        {syncing
                          ? '识别在本机完成，入橱时只同步你保留的图片。'
                          : '只在这里读商品文字，图片不上传。'}
                        首次使用会加载约 9 MB 的识别文件。
                      </small>
                    )}
                  </>
                )}
                {many && (
                  <button className="link" type="button" disabled={busy} onClick={localBatch}>
                    每张一件，在本机挑选品类
                  </button>
                )}
                {!many && (
                  <>
                    {!single && (
                      <Check
                        label={
                          saveImage === first.cutout
                            ? syncing
                              ? '保存并同步去背景图（可能含人像）'
                              : '同意将这张图片的去背景图保存在本机（可能含人像）'
                            : syncing
                              ? '随单品保存并同步这张图片（可能含人像）'
                              : '同意将这张图片随单品保存在本机（可能含人像）'
                        }
                        checked={saved}
                        disabled={busy}
                        onChange={(save) =>
                          setItem(
                            save
                              ? attachPhoto(item, saveImage, kind === '自动判断' ? '穿搭照' : kind)
                              : withoutPhoto(item),
                          )
                        }
                      />
                    )}
                    {(!item.name || error) && !isProof && (
                      <div className="stack tight">
                        <small>
                          {kind === '商品截图'
                            ? '也可以先选品类，颜色稍后点选。'
                            : `点一下品类就能先收进衣橱。主色估为${first.color}。`}
                        </small>
                        <div className="chips">
                          {categories.map((category) => (
                            <button
                              type="button"
                              key={category}
                              disabled={busy}
                              onClick={() => {
                                begin()
                                const source =
                                  kind === '商品截图' ? '商品截图' : kind === '穿搭照' ? '穿搭照' : '单品照'
                                const name =
                                  first.hint && guessCategory(first.hint) === category
                                    ? first.hint
                                    : category
                                offer([
                                  {
                                    reading: {
                                      category,
                                      name,
                                      color: kind === '商品截图' ? undefined : first.color,
                                    },
                                    origin: source,
                                    preview: kind === '自动判断' ? first.cutout : undefined,
                                  },
                                ])
                                mark(!single)
                                explain('')
                                fail('')
                              }}
                            >
                              {category}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            ))}
          {stage && (
            <div className="split">
              <small role="status">{stage}</small>
              <button
                type="button"
                className="link"
                onClick={() => {
                  const controller = pending.current
                  if (controller) {
                    controller.abort()
                    done(controller.signal)
                    explain('已停止整理。')
                  }
                }}
              >
                停止
              </button>
            </div>
          )}
          {message && <small role="status">{message}</small>}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </section>
      )}
    </>
  )
}
