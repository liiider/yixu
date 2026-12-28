import { ArrowUp, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { productShare, splitGarments } from '../domain/listing'
import type { Purchase } from '../domain/schema'
import { request } from '../services/api'
import { visionSchema, type VisionItem } from '../services/vision'
import { Field } from './controls'

export function QuickEntry({
  provider,
  disabled,
  apply,
  link,
  shopping,
}: {
  provider?: string
  disabled: boolean
  apply: (entries: VisionItem[], conditions: Partial<Purchase>) => void
  link: (address: string, reading?: VisionItem) => void
  shopping: boolean
}) {
  const [text, set] = useState('')
  const [message, explain] = useState('')
  const [working, wait] = useState(false)
  const latest = useRef<AbortController | null>(null)
  useEffect(() => () => latest.current?.abort(), [])
  const url = /https?:\/\//i.test(text)
  const description = text.trim()
  function done(items: VisionItem[]) {
    const candidates = items.filter(
      (i) =>
        i.name || i.category || i.fit || i.material || i.care || i.size || i.color || i.price !== undefined,
    )
    if (!candidates.length) {
      explain('我还没看清是哪件。试试说「米白衬衫」，或者发一张照片。')
      return
    }
    const amount = description.match(
      /预算(?:是|为|在|上限|不超过)?\s*[¥￥]?\s*(\d{1,7}(?:\.\d{1,2})?)(?!\d)/,
    )
    const scene = candidates[0].scenes?.[0]
    apply(
      candidates,
      shopping
        ? {
            ...(scene ? { use: scene } : {}),
            ...(amount ? { budget: Number(amount[1]) } : {}),
            ...(/久走|走路多|走一整天/.test(description) ? { walk: true } : {}),
            ...(/要防雨|下雨天|雨天/.test(description) ? { rain: true } : {}),
          }
        : {},
    )
    set('')
    explain('')
  }
  function local() {
    if (!description || disabled || working) return
    if (url) {
      const share = productShare(description)
      if (!share?.address) {
        if (share?.reading) done([share.reading])
        else explain('请换成公开商品页或截图，订单和登录链接不适合在这里打开。')
        return
      }
      link(share.address, share.reading)
      return
    }
    const items = splitGarments(description)
    if (items.length > 12) {
      explain('一次最多整理 12 件，分两次试试。')
      return
    }
    done(items)
  }
  async function online() {
    if (!description || url || working || disabled || description.length > 500) return
    const pending = new AbortController()
    latest.current = pending
    wait(true)
    explain('')
    try {
      const result = await request(
        'recognize',
        visionSchema,
        { description },
        AbortSignal.any([pending.signal, AbortSignal.timeout(60000)]),
      )
      if (!pending.signal.aborted) done(result.items)
    } catch {
      if (!pending.signal.aborted) explain('暂时连不上 AI。描述还在，可以点箭头在本机整理。')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack tight">
      <div className="quick-entry">
        <Field label="描述这件衣服">
          <input
            value={text}
            disabled={disabled || working}
            type="text"
            maxLength={2048}
            enterKeyHint="go"
            placeholder={shopping ? '比如「通勤穿，米白衬衫 399 元」' : '贴链接，或说「白衬衫、牛仔裤」'}
            onChange={(e) => {
              set(e.target.value)
              explain('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                local()
              }
            }}
          />
        </Field>
        <button
          className="icon"
          type="button"
          aria-label={url ? '读取商品链接' : '本机整理'}
          title={url ? '读取商品链接' : '本机整理'}
          disabled={disabled || working || !description}
          onClick={local}
        >
          <ArrowUp />
        </button>
      </div>
      {description && provider && !url && description.length <= 500 && (
        <div className="split disclosure">
          <small>只将这句话发送至 {provider}</small>
          <button className="link" type="button" disabled={disabled || working} onClick={online}>
            <Sparkles size={14} />
            {working ? '正在整理…' : '发给 AI 整理'}
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="muted">
          {message}
        </p>
      )}
    </div>
  )
}
