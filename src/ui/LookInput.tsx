import { Camera, Image as Album, Link2, Plus, ScanLine } from 'lucide-react'
import { lazy, Suspense, type RefObject, useEffect, useRef, useState } from 'react'
import { isSample } from '../domain/defaults'
import { pieceLabel, type LookPhoto } from '../domain/looks'
import { preparePhoto, type Photo } from '../services/photo'
import { manualPiece, providerName, screenshotFirst, type LookMode, type InputPiece, type MainPiece } from '../services/looks'
import { useStore } from '../state'
import { Garment } from './art'
import { Choice, Text } from './controls'
const PhotoCrop = lazy(() => import('./PhotoCrop').then(({ PhotoCrop }) => ({ default: PhotoCrop })))

type PhotoProps = {
  onPhoto: (photo: Photo) => void
  onError: (text: string) => void
  albumRef?: RefObject<HTMLInputElement | null>
}
export function PhotoButtons({ onPhoto, onError, albumRef }: PhotoProps) {
  const camera = useRef<HTMLInputElement>(null)
  const fallback = useRef<HTMLInputElement>(null)
  const album = albumRef ?? fallback
  const [reading, setReading] = useState(false)
  async function load(input: HTMLInputElement) {
    const file = input.files?.[0]
    if (!file) return
    input.value = ''
    setReading(true)
    onError('')
    try {
      onPhoto(await preparePhoto(file, true))
    } catch (error) {
      onError(
        error instanceof Error && !(error instanceof DOMException)
          ? error.message
          : '无法读取照片，请换一张清晰的单品照。',
      )
    } finally {
      setReading(false)
    }
  }
  return (
    <>
      <input
        ref={camera}
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        capture="environment"
        aria-label="拍摄单品"
        onChange={(event) => void load(event.currentTarget)}
      />
      <input
        ref={album}
        hidden
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="选择单品照片"
        onChange={(event) => void load(event.currentTarget)}
      />
      <button type="button" disabled={reading} onClick={() => camera.current?.click()}>
        <Camera />
        拍照
      </button>
      <button type="button" disabled={reading} onClick={() => album.current?.click()}>
        <Album />
        相册
      </button>
    </>
  )
}

type InputProps = {
  value?: InputPiece
  change: (next: InputPiece | undefined) => void
  submit: (input: InputPiece) => void
  error: string
  onError: (message: string) => void
  mode: LookMode | false | undefined
  book?: LookPhoto[]
  matchBook: (piece: MainPiece) => void
  personalLooks?: boolean
}
export function LookInput({ value, change, submit, error, onError, mode, personalLooks, book, matchBook }: InputProps) {
  const { data, go, start } = useStore()
  const own = data.items.filter((i) => !isSample(i) && i.status === '可穿')
  const item = value && 'item' in value ? value.item : undefined
  const photo = value && 'photo' in value ? value.photo : undefined
  const link = value && 'link' in value ? value.link : undefined
  const screenshot = link !== undefined && screenshotFirst(link)
  const active = !!value && !screenshot && (link === undefined || !!link.trim())
  const online = mode && mode !== 'local' ? providerName(mode) : ''
  const input = useRef<HTMLInputElement>(null)
  const screenFile = useRef<HTMLInputElement>(null)
  const [cropping, crop] = useState<Photo>()
  const [label, select] = useState('')
  const pieces = new Map(book?.flatMap((p) => p.pieces).map((p) => [pieceLabel(p), p]))
  const picked = pieces.get(label)
  const choose = (next: InputPiece | undefined) => {
    onError('')
    select('')
    change(value?.reference && next && !('link' in next) ? { ...next, reference: value.reference } : next)
  }
  async function showScreenshot(file?: File) {
    if (!file) return
    try {
      const photo = await preparePhoto(file, true)
      choose({ photo, screenshot: true })
    } catch {
      onError('请使用 12 MB 以内的 JPG、PNG 或 WebP 截图。')
    }
  }
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const image = event.clipboardData?.files[0]
      if (!image?.type.startsWith('image/')) return
      event.preventDefault()
      void showScreenshot(image)
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  })
  if (cropping)
    return (
      <div className="look-input">
        <Suspense fallback={<small>正在准备裁剪…</small>}>
          <PhotoCrop
            src={cropping.image}
            finish={(photo) => {
              choose({ photo, screenshot: !!(value && 'photo' in value && value.screenshot) })
              crop(undefined)
            }}
            cancel={() => crop(undefined)}
          />
        </Suspense>
      </div>
    )
  return (
    <div className="look-input">
      {book && <h3 className="look-library-title">本机样板 · {book.length} 套</h3>}
      <div className="look-take">
        {(book || link !== undefined) && (
          <input
            ref={screenFile}
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="选择商品截图"
            onChange={(event) => {
              void showScreenshot(event.currentTarget.files?.[0])
              event.currentTarget.value = ''
            }}
          />
        )}
        {link !== undefined ? (
          <div className="look-link">
            <Link2 />
            <Text
              label="商品链接"
              placeholder="粘贴链接或分享文字"
              value={link}
              limit={2048}
              onChange={(text) => choose({ link: text })}
            />
            <small>
              {value?.reference
                ? '对照所选照片，也可选自己的相似款'
                : screenshot
                  ? '链接无法读取。请截图保留整件衣服，裁掉地址和订单。'
                  : '淘宝、天猫可直接粘贴截图'}
            </small>
            <button
              type="button"
              className={screenshot ? 'btn primary' : 'btn'}
              onClick={() => screenFile.current?.click()}
            >
              <Album />
              上传商品截图
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="look-focus"
            aria-label="从相册选择单品"
            onClick={() => input.current?.click()}
          >
            {photo ? (
              <img src={photo.image} alt="选中的单品" />
            ) : item ? (
              <Garment item={item} />
            ) : (
              <>
                <ScanLine strokeWidth={1} />
                <strong>今天想穿哪件？</strong>
              </>
            )}
          </button>
        )}
        <div className="look-methods">
          <PhotoButtons
            albumRef={input}
            onPhoto={(photo) => choose({ photo, screenshot: link !== undefined })}
            onError={onError}
          />
          {book ? (
            <button type="button" onClick={() => screenFile.current?.click()}>
              <ScanLine />
              商品截图
            </button>
          ) : (
            <button
              type="button"
              aria-pressed={link !== undefined}
              onClick={() => choose(link === undefined ? { link: '' } : undefined)}
            >
              <Link2 />
              商品链接
            </button>
          )}
        </div>
      </div>
      {book ? (
        <div className="look-book">
          {photo && (
            <div className="look-photo-tools">
              <small>手动选择相似单品，照片留在本机</small>
              <button type="button" className="link" onClick={() => crop(photo)}>裁剪</button>
            </div>
          )}
          {!item && (
            <Choice
              label={photo ? '确认图中单品' : '按单品试搭'}
              optional="选择相似款式和颜色"
              options={[...pieces.keys()]}
              value={label}
              onChange={select}
            />
          )}
          {error && <p role="alert">{error}</p>}
          {(item || picked) && (
            <button
              type="button"
              className="btn primary full look-submit"
              onClick={() => {
                if (item && value) submit(value)
                else if (picked) matchBook(manualPiece(picked, photo, !!(value && 'photo' in value && value.screenshot)))
              }}
            >
              用这件找穿搭
            </button>
          )}
          {photo && value && mode === 'local' && (
            <button type="button" className="btn full" onClick={() => submit(value)}>本机识别并找穿搭</button>
          )}
          {(photo || item) && (
            <button type="button" className="link" onClick={() => choose(undefined)}>重新选单品</button>
          )}
        </div>
      ) : mode === false ? (
        <div className="look-fallback">
          <p>{personalLooks ? '在线识别未连接，请到「我的」查看 AI 设置。' : '未启用本机视觉找图'}</p>
          <button type="button" className="btn" onClick={() => start(item)}>
            使用本机搭配
          </button>
        </div>
      ) : (
        <>
          {photo && (
            <div className="look-photo-tools">
              <small>
                {online
                  ? `将此图和候选图发给 ${online} 识别`
                  : mode
                    ? '仅在本机识别，不自动入橱'
                    : '核对服务中…'}
              </small>
              <button type="button" className="link" onClick={() => crop(photo)}>
                裁剪
              </button>
            </div>
          )}
          {active && online && !photo && (
            <small className="look-privacy">
              {item ? `${online} 筛选造型图，不上传衣橱照片` : `商品图和造型图将发给 ${online} 识别`}
            </small>
          )}
          {value?.reference && link === undefined && <small className="look-privacy">仅对照所选照片</small>}
          {error && <p role="alert">{error}</p>}
          {active && value && (
            <button
              type="button"
              className="btn primary full look-submit"
              disabled={!mode}
              onClick={() => submit(value)}
            >
              {online ? '同意并找穿搭' : '用这件找穿搭'}
            </button>
          )}
          {value?.reference && (
            <button
              type="button"
              className="link"
              onClick={() => change({ ...value, reference: undefined })}
            >
              找其他穿法
            </button>
          )}
        </>
      )}
      <div className="look-closet">
        {own.length ? (
          <>
            <h3>从衣橱选</h3>
            <div className="look-grid">
              {own.map((i) => (
                <button
                  type="button"
                  key={i.id}
                  aria-pressed={item?.id === i.id}
                  aria-label={i.name}
                  onClick={() => choose({ item: i })}
                >
                  <span>
                    <Garment item={i} />
                  </span>
                  <small>{i.name}</small>
                </button>
              ))}
            </div>
          </>
        ) : (
          <button type="button" className="look-empty" onClick={() => go('衣橱')}>
            <Plus />
            去衣橱添加
          </button>
        )}
      </div>
    </div>
  )
}
