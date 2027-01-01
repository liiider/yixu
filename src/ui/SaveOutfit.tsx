import { Check, ChevronDown, ImagePlus, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import {
  draftSchema, lookStyles, seasons, type OfficialLook, type OutfitDraft, type SavedLook,
} from '../domain/lookbook'
import { appearance, categoryFor, kinds, pieceLabel, shades, type Features } from '../domain/looks'
import { scenes } from '../domain/schema'
import { providerName, type LookMode } from '../services/looks'
import { prepareOutfit, recognizeOutfit } from '../services/outfit-upload'
import { saveLook } from '../services/persistence'
import { Choice, Segment, Tags, Text } from './controls'

type Form = Omit<OutfitDraft, 'pieces'> & { pieces: (Features & { key: string })[] }
type Upload = Awaited<ReturnType<typeof prepareOutfit>>
type Props = {
  owner?: string
  saved: SavedLook[]
  official: OfficialLook[]
  mode?: LookMode | false
  finish: (entry: SavedLook) => void
}

const blank = (kind: Features['kind']): Form['pieces'][number] =>
  ({ key: crypto.randomUUID(), kind, color: '', length: '', shape: '' })
function manual(): Form {
  return {
    frame: '全身', quality: '清楚', scenes: [], scope: '整套', wear: '无外套',
    pieces: [blank('T恤'), blank('长裤'), blank('运动鞋')], tip: '',
  }
}

function PieceEditor({ piece, index, edit, remove }: {
  piece: Features
  index: number
  edit: (p: Features) => void
  remove: () => void
}) {
  const label = `第 ${index + 1} 件`
  return (
    <details className="outfit-piece" open={!piece.color}>
      <summary>
        <span>{label}</span>
        <strong>{pieceLabel(piece)}</strong>
        <ChevronDown size={16} />
      </summary>
      <div className="outfit-fields">
        <Choice label="品类" options={kinds} value={piece.kind}
          onChange={(kind) => edit({ ...blank(kind), color: piece.color })} />
        <Choice label="主色" options={shades.filter(Boolean)} optional="选择主色"
          value={piece.color} onChange={(color) => edit({ ...piece, color })} />
        {(categoryFor[piece.kind] !== '鞋履' || piece.kind === '靴子') && (
          <Choice label="长度" optional="不确定" options={['短', '常规', '九分', '长'] as const}
            value={piece.length} onChange={(length) => edit({ ...piece, length })} />
        )}
        {categoryFor[piece.kind] !== '鞋履' && (
          <Choice label="版型" optional="不确定" options={['修身', '常规', '宽松', '直筒', '喇叭'] as const}
            value={piece.shape} onChange={(shape) => edit({ ...piece, shape })} />
        )}
      </div>
      <button type="button" className="link" onClick={remove} aria-label={`移除${label}`}>
        <X size={14} /> 移除这件
      </button>
    </details>
  )
}

function OutfitEditor({ value, change }: { value: Form; change: (v: Form) => void }) {
  const { pieces } = value
  return (
    <>
      <div>
        <h3>核对单品 · {pieces.length} 件</h3>
        <small>点开可修改。内搭看不清时选「外层」，不需要猜测。</small>
      </div>
      <Segment label="参考范围" options={['整套', '外层']} value={value.scope}
        onChange={(scope) => change({ ...value, scope })} />
      <div>
        {pieces.map((piece, i) => (
          <PieceEditor key={piece.key} index={i} piece={piece}
            edit={(next) => change({ ...value, pieces: pieces.map((p, j) => j === i ? { ...next, key: p.key } : p) })}
            remove={() => change({ ...value, pieces: pieces.filter((_, j) => j !== i) })} />
        ))}
        {pieces.length < 5 && (
          <button type="button" className="link" onClick={() => change({ ...value, pieces: [...pieces, blank('夹克')] })}>
            <Plus size={15} /> 补一件
          </button>
        )}
      </div>
      <Choice label="外套穿法" options={['无外套', '敞开', '半开', '合上']} value={value.wear}
        onChange={(wear) => change({ ...value, wear })} />
      <Tags label="适用场景" options={scenes} values={value.scenes}
        onChange={(scenes) => change({ ...value, scenes })} />
      <Text label="穿法提示" placeholder="例如敞开外套，把白 T 塞进裤腰" limit={64} value={value.tip}
        onChange={(tip) => change({ ...value, tip })} />
      <details className="outfit-extra">
        <summary>季节和风格（选填）</summary>
        <Tags label="季节" options={seasons} values={value.seasons ?? []}
          onChange={(seasons) => change({ ...value, seasons })} />
        <Tags label="风格" options={lookStyles} values={value.styles ?? []}
          onChange={(styles) => change({ ...value, styles })} />
      </details>
    </>
  )
}

export function SaveOutfit({ owner, saved, official, mode, finish }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const controller = useRef<AbortController>(undefined)
  const [image, setImage] = useState<Upload>()
  const [draft, setDraft] = useState<Form>()
  const [title, name] = useState('')
  const [busy, wait] = useState('')
  const [error, fail] = useState('')
  const known = image && official.find((entry) => entry.sha256 === image.sha256)
  useEffect(() => () => controller.current?.abort(), [])

  async function load(file?: File) {
    if (!file || busy) return
    fail('')
    wait('正在读取截图…')
    try {
      const result = await prepareOutfit(file)
      if (saved.some((entry) => entry.sha256 === result.sha256))
        return fail('已收藏过这张图，请在「我的收藏」查看。')
      setImage(result)
      setDraft(undefined)
      name('')
    } catch (e) {
      fail(e instanceof Error && !(e instanceof DOMException) ? e.message : '无法读取这张图，请换一张。')
    } finally {
      wait('')
    }
  }
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const file = event.clipboardData?.files[0]
      if (image || !file?.type.startsWith('image/')) return
      event.preventDefault()
      void load(file)
    }
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  })
  function review(value: OutfitDraft, label?: string) {
    const { frame, quality, wear, tip, scope, scenes, pieces, seasons, styles } = value
    setDraft({ frame, quality, wear, tip, scope, scenes, seasons, styles,
      pieces: pieces.map((p) => ({ ...appearance(p), key: crypto.randomUUID() })),
    })
    name(label ?? pieces.slice(0, 2).map(pieceLabel).join(' + '))
    fail('')
  }
  async function recognize() {
    if (!image || !mode || busy) return
    const task = new AbortController()
    controller.current = task
    wait('正在识别整套穿搭…')
    fail('')
    try {
      const result = await recognizeOutfit(image.photo, mode, task.signal)
      if (!task.signal.aborted) review(result)
    } catch (e) {
      if (!task.signal.aborted) fail(e instanceof Error ? e.message : '识别失败，请手动填写。')
    } finally {
      wait('')
    }
  }
  async function confirm() {
    if (!image || !draft || busy) return
    if (!draft.pieces.length || draft.pieces.some((p) => !p.color)) return fail('请为每件单品选好品类和主色。')
    if (!draft.scenes.length) return fail('请至少选一个适用场景。')
    if (draft.tip.trim().length < 6) return fail('请写一句至少 6 个字的穿法提示。')
    const checked = draftSchema.safeParse({ ...draft, pieces: draft.pieces.map(appearance) })
    if (!checked.success) return fail('请核对上下装、鞋履和外套穿法。穿法提示需提及衣物或穿着动作。')
    wait('正在收藏…')
    fail('')
    try {
      const entry = await saveLook(owner, {
        ...checked.data, ...image, title: title.trim() || draft.pieces.slice(0, 2).map(pieceLabel).join(' + '),
        id: crypto.randomUUID(), checked: new Date().toISOString(), origin: 'personal',
      })
      finish(entry)
    } catch (e) {
      fail(e instanceof Error && !(e instanceof DOMException) ? e.message : '收藏失败，请检查浏览器存储空间。')
    } finally {
      wait('')
    }
  }
  return (
    <div className="outfit-save">
      <input hidden ref={input} type="file" aria-label="选择穿搭截图" accept="image/jpeg,image/png,image/webp"
        disabled={!!busy} onChange={(event) => {
          void load(event.currentTarget.files?.[0])
          event.currentTarget.value = ''
        }} />
      {image ? (
        <>
          <div className="outfit-preview">
            <img src={image.photo} alt="待收藏的穿搭截图" />
            <button type="button" className="btn" disabled={!!busy} onClick={() => input.current?.click()}>换图</button>
          </div>
          {draft ? (
            <>
              <Text label="穿搭名称" value={title} onChange={name} limit={100} />
              <OutfitEditor value={draft} change={setDraft} />
            </>
          ) : (
            <>
              {known && (
                <button type="button" className="btn primary" disabled={!!busy} onClick={() => review(known, known.title)}>
                  采用同图的官方标注
                </button>
              )}
              {mode && (
                <>
                  <small>{mode === 'local' ? '仅用本机模型识别。' : `同意后只将这张图发给 ${providerName(mode)} 识别。`}</small>
                  <button type="button" className="btn primary" disabled={!!busy} onClick={() => void recognize()}>
                    {mode === 'local' ? '本机识别整套' : '同意并识别整套'}
                  </button>
                </>
              )}
              <button type="button" className="btn" disabled={!!busy}
                onClick={() => { setDraft(manual()); fail('') }}>手动标注</button>
            </>
          )}
        </>
      ) : (
        <button type="button" className="outfit-upload" disabled={!!busy} onClick={() => input.current?.click()}>
          <ImagePlus size={34} strokeWidth={1.4} />
          <strong>上传穿搭截图</strong>
          <small>也可粘贴一张能看清鞋履的全身照</small>
        </button>
      )}
      <small>收藏仅保存在当前浏览器。图中单品不会自动加入衣橱。</small>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">{busy}</p>}
      {draft && (
        <button type="button" className="btn primary full" disabled={!!busy} onClick={() => void confirm()}>
          <Check size={17} /> 确认收藏
        </button>
      )}
    </div>
  )
}
