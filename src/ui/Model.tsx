import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { localDate, isSample } from '../domain/defaults'
import { modelIndex, signature } from '../domain/outfit'
import { request, useCapabilities, useLibrary } from '../services/api'
import { currentCatalog, exactLook } from '../services/contracts'
import { useOfficial } from '../services/useOfficial'
import { renderedSchema } from '../services/vision'
import { useStore } from '../state'
import { LookPhoto, Mini } from './art'
import { Sketch } from './OutfitSketch'
export { Sketch } from './OutfitSketch'

export function ModelView() {
  const { look, ctx, open } = useStore()
  const entry = modelIndex(look)
  const caps = useCapabilities()
  const { library, loading, refresh } = useLibrary()
  const official = useOfficial(look)
  const [focus, select] = useState('')
  const reference = official.refs.find((ref) => ref.id === focus && ref.image)
  const match = exactLook(currentCatalog(library, localDate()), look.pieces, localDate())
  const [bad, broken] = useState<string[]>([])
  const [compare, show] = useState(false)
  const stale =
    library &&
    (library.brandStale ?? library.stale) &&
    look.pieces.some((i) => i.source.kind === '品牌图册')
  useEffect(() => {
    if (focus && !reference && !official.busy) select('')
  }, [focus, reference, official.busy])
  const [image, setImage] = useState<{ key: string; url: string }>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const generation = useRef<AbortController | null>(null)
  const key = signature(look)
  useEffect(() => () => generation.current?.abort(), [])
  async function render() {
    const controller = new AbortController()
    generation.current = controller
    wait(true)
    fail('')
    try {
      const result = await request(
        'render',
        renderedSchema,
        {
          scene: ctx.scene,
          pieces: look.pieces.map(({ name, color, category, cut, material }) => ({
            name,
            color,
            category,
            cut,
            material,
          })),
        },
        AbortSignal.any([controller.signal, AbortSignal.timeout(120000)]),
      )
      if (!controller.signal.aborted) setImage({ key, url: result.image })
    } catch (err) {
      if (!controller.signal.aborted) fail(err instanceof Error ? err.message : '生成失败，仍可查看单品。')
    } finally {
      if (!controller.signal.aborted) wait(false)
    }
  }
  const current = image?.key === key ? image.url : undefined
  const brand = match && !bad.includes(match.image) && !current ? match : undefined
  return (
    <div className="model-view">
      {reference && !bad.includes(reference.image) ? (
        <img
          referrerPolicy="no-referrer"
          src={reference.image}
          alt={`${reference.name} 官网单件上身参考`}
          onError={() => {
            broken((old) => [...old, reference.image])
            select('')
            fail('官网图片已失效，请重新核对。')
          }}
        />
      ) : current ? (
        <img
          src={current}
          alt="本套搭配的 AI 模特示意"
          onError={() => {
            setImage(undefined)
            fail('示意图无法显示，请重新生成。')
          }}
        />
      ) : brand ? (
        <img
          src={brand.image}
          referrerPolicy="no-referrer"
          alt={brand.title}
          onError={() => {
            broken((old) => [...old, brand.image])
            fail('品牌实拍暂时打不开。可以刷新再试。')
          }}
        />
      ) : entry >= 0 ? (
        <LookPhoto index={entry} />
      ) : (
        <Sketch look={look} />
      )}
      {compare && (
        <fieldset className="model-pieces" aria-label="对照本套单品">
          {look.pieces.map((item) => (
            <button
              type="button"
              key={item.id}
              onClick={() => open({ type: 'item', item })}
              aria-label={`${item.name} · ${item.color}${isSample(item) ? ' · 待确认' : ''}`}
              className={reference?.id === item.id ? 'focused' : undefined}
            >
              <Mini item={item} />
            </button>
          ))}
        </fieldset>
      )}
      <div className="model-info">
        {reference ? (
          <a href={reference.url} target="_blank" rel="noreferrer">
            官网 · 仅供「{reference.name}」单件参考 · 核对于 {reference.checked.slice(0, 10)}{' '}
            <ArrowUpRight size={13} />
          </a>
        ) : brand ? (
          <a href={brand.url} rel="noreferrer" target="_blank">
            {brand.author} · 整套实拍 · {brand.updated} · {brand.license} · 授权至 {brand.expires}{' '}
            <ArrowUpRight size={13} />
          </a>
        ) : current || entry >= 0 ? (
          <span>AI 模特示意，实际版型与合身程度以实物为准</span>
        ) : (
          <span>配色线稿 · 暂无整套同款图</span>
        )}
        <div className="row">
          {look.pieces.some((i) => !isSample(i)) && (
            <button type="button" aria-pressed={compare} onClick={() => show(!compare)}>
              {compare ? '收起对照' : '对照单品'}
            </button>
          )}
          {reference && (
            <button type="button" onClick={() => select('')}>
              返回整套
            </button>
          )}
          {official.refs
            .filter((p) => p.id !== focus && !bad.includes(p.image))
            .map((p) => (
              <button type="button" key={p.id} onClick={() => select(p.id)}>
                {p.name} · 官网实拍
              </button>
            ))}
          <button type="button" onClick={() => open({ type: 'inspiration' })}>
            时尚图册
          </button>
          {!brand && !reference && caps?.render && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                open({
                  type: 'confirm',
                  title: '生成模特示意',
                  body:
                    '将本套的单品名称、颜色、版型与材质发送给 ' +
                    caps.provider +
                    ' 生成示意，服务商按其政策处理。无需上传人像、照片和身体数据。结果仅在本次预览保留。',
                  action: '同意并生成',
                  confirm: render,
                })
              }
            >
              {busy ? '生成中…' : current ? '重新生成' : '生成示意'}
            </button>
          )}
          <button
            type="button"
            aria-label="刷新图册匹配"
            disabled={loading || official.busy}
            onClick={() => {
              broken([])
              fail('')
              refresh()
              official.refresh()
            }}
          >
            <RefreshCw size={13} />
          </button>
        </div>
        {official.busy && <small>正在核对官网款号…</small>}
        {stale && <small role="status">暂时无法复核品牌图，先看看本套配色。</small>}
        {official.failed.map((item) => (
          <small key={item.id}>
            官网图未能复核，已隐藏。
            <button
              className="link"
              type="button"
              onClick={() => open({ type: 'edit', item, official: true })}
            >
              重新核对 {item.name}
            </button>
          </small>
        ))}
        {error && <small role="alert">{error}</small>}
      </div>
    </div>
  )
}
