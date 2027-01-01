import { Bookmark, ImagePlus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { bookSchema, combineBooks, type OfficialLook, type SavedLook } from '../domain/lookbook'
import type { LookPhoto } from '../domain/looks'
import { request } from '../services/api'
import { readSavedLooks } from '../services/persistence'

export function useBooks(owner: string | undefined, enabled: boolean) {
  const [official, setOfficial] = useState<OfficialLook[]>()
  const [saved, setSaved] = useState<SavedLook[]>()
  const [warning, warn] = useState('')
  useEffect(() => {
    let active = true
    readSavedLooks(owner).then((items) => {
      if (active) setSaved(items)
    }).catch(() => {
      if (active) {
        setSaved([])
        warn('暂时无法读取个人收藏，请刷新后再试。')
      }
    })
    return () => { active = false }
  }, [owner])
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    request('lookbook', bookSchema, undefined, controller.signal).then((rows) => {
      if (!controller.signal.aborted) setOfficial(rows)
    }).catch(() => {
      if (!controller.signal.aborted) {
        setOfficial([])
        warn('官方样板读取失败，仍可使用个人收藏。')
      }
    })
    return () => controller.abort()
  }, [enabled])
  const photos = useMemo(() => combineBooks(official ?? [], saved ?? []), [official, saved])
  return {
    ready: !!saved && (!enabled || !!official),
    official: official ?? [],
    saved: saved ?? [],
    warning,
    photos,
    add: (entry: SavedLook) => setSaved((old) => [entry, ...(old ?? [])]),
  }
}

export function BookActions({ count, upload, gallery }: {
  count: number
  upload: () => void
  gallery: () => void
}) {
  return (
    <div className="book-actions">
      <button type="button" onClick={upload}><ImagePlus />收藏穿搭</button>
      <button type="button" onClick={gallery}><Bookmark />我的收藏 · {count}</button>
    </div>
  )
}

export function PersonalLooks({ photos, open, upload }: {
  photos: LookPhoto[]
  open: (photo: LookPhoto) => void
  upload: () => void
}) {
  const saved = photos.filter((photo) => photo.local?.origin === 'personal')
  return (
    <div className="saved-looks">
      <button type="button" className="btn full" onClick={upload}><ImagePlus />收藏穿搭</button>
      <p role="status">{saved.length
        ? `已收藏 ${saved.length} 套 · 点图片查看衣橱匹配`
        : '还没有收藏。上传喜欢的穿搭截图，确认后就能用自己的衣服找回它。'}</p>
      <div className="saved-grid">
        {saved.map((photo) => (
          <button key={photo.image} type="button" onClick={() => open(photo)}>
            <img src={photo.preview} alt="" />
            <strong>{photo.title}</strong>
            <small>{photo.local?.scenes.join(' · ')} · {photo.local?.scope === '外层' ? '仅作外层参考' : `${photo.pieces.length} 件`}</small>
            {!!(photo.local?.seasons?.length || photo.local?.styles?.length) && (
              <small>{[...(photo.local?.seasons ?? []), ...(photo.local?.styles ?? [])].join(' · ')}</small>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}
