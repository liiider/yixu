import { useState, type CSSProperties } from 'react'
import { ImageOff, LockKeyhole } from 'lucide-react'
import { isSample, localDate } from '../domain/defaults'
import { kindOf } from '../domain/garment-features'
import type { Item } from '../domain/schema'
import { variantConflict } from '../domain/identity'
import { Silhouette } from './Silhouette'

export function swatch(color: string) {
  const shades: Record<string, string> = {
    白: '#faf9f4',
    炭灰: '#3b414a',
    黑: '#21242b',
    灰: '#acb0b4',
    靛蓝: '#273249',
    藏青: '#253547',
    蓝: '#839fbf',
    绿: '#69735a',
    棕: '#805b42',
    咖: '#574031',
    红: '#963c33',
    粉: '#e4a7b3',
    驼: '#b48d69',
    黄: '#dfbd65',
    米: '#efe4d0',
    沙: '#d2c1a4',
    紫: '#88789a',
    橙: '#d0875d',
  }
  const named = color.toLowerCase()
  const matches = Object.entries({
    ...shades,
    灰白: '#e0e0dc',
    深灰: '#474b51',
    卡其: '#b5a485',
    米色: '#e6dcc4',
    橄榄绿: '#626949',
    象牙白: '#f7f2e8',
    浅蓝: '#b6d1e3',
    米白: '#ebe4d7',
    深蓝: '#233354',
    浅灰: '#c8cbd0',
    black: '#24262c',
    grey: '#868b93',
    gray: '#868b93',
    white: '#f8f6f3',
    indigo: '#2b3950',
    navy: '#233354',
    blue: '#6b91b5',
    olive: '#747e5d',
    green: '#456751',
    beige: '#cfc1af',
    red: '#a33f3c',
    brown: '#74594c',
  })
  return (
    matches.sort(([a], [b]) => b.length - a.length).find(([name]) => named.includes(name))?.[1] ?? '#9ca4a7'
  )
}
export function Garment({ item }: { item: Item }) {
  const [bad, setBad] = useState('')
  const expired =
    item.source.kind === '品牌图册' && (!item.source.expires || item.source.expires < localDate())
  const url = item.photo || (expired || variantConflict(item) ? undefined : item.source.imageUrl)
  if (url && bad !== url)
    return (
      <img
        className="garment-photo"
        src={url}
        referrerPolicy="no-referrer"
        alt={item.name}
        onError={() => setBad(url)}
      />
    )
  if (item.art !== undefined && !item.source.url) {
    const sheet = ['core', 'date', 'relaxed', 'essentials'][Math.floor(item.art / 4)]
    return (
      <span
        role="img"
        aria-label={item.name}
        className={`sprite art-${item.art} part-${item.art % 4}`}
        style={{ backgroundImage: `url(/looks/${sheet}.webp)` }}
      />
    )
  }
  return (
    <span className="fabric" style={{ '--swatch': swatch(item.color) } as CSSProperties}>
      <Silhouette category={item.category} kind={kindOf(item.name, item.category)} />
      {url && bad === url && <ImageOff aria-label="图片不可用" />}
      <span>
        {item.name || item.category} · {item.color}
      </span>
    </span>
  )
}
export function Mini({ item }: { item: Item }) {
  return (
    <span className="mini">
      <Garment item={item} />
    </span>
  )
}
export function ItemLine({
  item,
  onClick,
  note,
  locked,
}: {
  item: Item
  onClick?: () => void
  note?: string
  locked?: boolean
}) {
  const body = (
    <>
      <Mini item={item} />
      <span className="line-body">
        <strong>{item.name}</strong>
        <small>
          {note ??
            [item.color, item.size, isSample(item) ? '待确认' : item.status].filter(Boolean).join(' · ')}
        </small>
      </span>
      {locked && <LockKeyhole size={15} />}
    </>
  )
  return onClick ? (
    <button type="button" className="item-line" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="item-line">{body}</div>
  )
}
export function LookPhoto({ index }: { index: number }) {
  return (
    <span
      role="img"
      aria-label={`${['冷调简约', '暖调复古', '轻户外'][index]}模特`}
      className="model-photo"
      style={{ backgroundPositionX: `${index * 50}%` }}
    />
  )
}
