import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { localDate } from '../domain/defaults'
import { modelIndex, signature } from '../domain/outfit'
import type { Look } from '../domain/schema'
import { request, useCapabilities, useLibrary } from '../services/api'
import { exactLook } from '../services/contracts'
import { useOfficial } from '../services/useOfficial'
import { renderedSchema } from '../services/vision'
import { useStore } from '../state'
import { LookPhoto, swatch } from './art'

// When no matching photo is available, render only the actual layers and colors.
export function Sketch({ look }: { look: Look }) {
  const get = (c: string) => look.pieces.find((i) => i.category === c)
  const color = (c: string) => swatch(get(c)?.color ?? '')
  return (
    <svg
      viewBox="0 0 280 620"
      className="sketch"
      role="img"
      aria-label="根据本套颜色和品类绘制的搭配线稿"
      stroke="#232934"
      strokeWidth="1.3"
      strokeLinejoin="round"
    >
      <ellipse cx="140" cy="592" rx="85" ry="5" fill="#20242b" stroke="none" opacity=".12" />
      <g fill="#f3e5d9">
        <path d="M120 83L121 118 95 126 140 195 185 126 159 118 160 83" />
        <path d="M108 51Q106 17 140 17T172 51L166 83 152 102 130 102 114 84Z" />
        <path fill="#323238" d="M108 64Q88 9 134 10Q188 5 173 69L159 39 148 47 151 35 125 47 118 44Z" />
        <path d="M54 317L58 350 68 361 73 323M202 317L207 356 219 352 223 322" />
        <path d="M98 291L91 565H116L140 368 164 565H190L183 291Z" />
      </g>
      {get('鞋履') && (
        <path
          fill={color('鞋履')}
          d="M91 552H118L119 583Q98 595 62 586V575L89 562ZM162 552H189L191 562 218 575V586Q182 595 161 583Z"
        />
      )}
      {get('下装') && (
        <>
          <path
            fill={color('下装')}
            d="M95 274H185L191 323 198 562 155 565 140 341 125 565 82 562 89 323Z"
          />
          <path d="M93 302H187M140 303V341M110 330L103 547M169 330L176 547" fill="none" opacity=".42" />
        </>
      )}
      {(get('连体装') || get('上装')) && (
        <path
          fill={color(get('连体装') ? '连体装' : '上装')}
          d={
            'M117 116Q140 146 163 116L203 131 227 325 201 330 184 182 180 280 ' +
            (get('连体装') ? '211 495Q140 516 69 495' : '186 297H94') +
            ' 100 280 96 182 79 330 53 325 77 131Z'
          }
        />
      )}
      {get('外套') && (
        <g fill={color('外套')}>
          <path d="M114 108L70 129Q58 136 47 320L80 325 92 212 81 331 123 334Z" />
          <path d="M166 108L210 129Q222 136 233 320L200 325 188 212 199 331 157 334Z" />
          <path d="M114 108L89 135 103 138 93 152 120 231ZM166 108L191 135 177 138 187 152 160 231Z" />
          <path d="M91 268L113 262M167 262L189 268M47 309L80 315M233 309L200 315" fill="none" />
        </g>
      )}
    </svg>
  )
}
export function ModelView() {
  const { look, ctx, open } = useStore()
  const entry = modelIndex(look)
  const caps = useCapabilities()
  const { library, loading, refresh } = useLibrary()
  const official = useOfficial(look)
  const [focus, select] = useState('')
  const reference = official.refs.find((ref) => ref.id === focus && ref.image)
  const match = exactLook(library?.brand ?? [], look.pieces, localDate())
  const [bad, broken] = useState('')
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
  const brand = match && match.image !== bad && !current ? match : undefined
  return (
    <div className="model-view">
      {reference && bad !== reference.image ? (
        <img
          referrerPolicy="no-referrer"
          src={reference.image}
          alt={`${reference.name} 官网单件上身参考`}
          onError={() => {
            broken(reference.image)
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
          onError={() => broken(brand.image)}
        />
      ) : entry >= 0 ? (
        <LookPhoto index={entry} />
      ) : (
        <Sketch look={look} />
      )}
      <div className="model-info">
        {reference ? (
          <a href={reference.url} target="_blank" rel="noreferrer">
            官网 · 仅供「{reference.name}」单件参考 · 核对于 {reference.checked.slice(0, 10)}{' '}
            <ArrowUpRight size={13} />
          </a>
        ) : brand ? (
          <a href={brand.url} rel="noreferrer" target="_blank">
            {brand.author} · {brand.updated} · {brand.license} <ArrowUpRight size={13} />
          </a>
        ) : current || entry >= 0 ? (
          <span>AI 模特示意，实际版型与合身程度以实物为准</span>
        ) : (
          <span>配色线稿 · 暂无整套同款图</span>
        )}
        <div className="row">
          {reference && (
            <button type="button" onClick={() => select('')}>
              返回整套
            </button>
          )}
          {official.refs
            .filter((p) => p.id !== focus && p.image !== bad)
            .map((p) => (
              <button type="button" key={p.id} onClick={() => select(p.id)}>
                {p.name} · 官网实拍
              </button>
            ))}
          <button type="button" onClick={() => open({ type: 'inspiration' })}>
            时尚图册
          </button>
          {!brand && caps?.render && (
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
              broken('')
              fail('')
              refresh()
              official.refresh()
            }}
          >
            <RefreshCw size={13} />
          </button>
        </div>
        {official.busy && <small>正在核对官网款号…</small>}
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
