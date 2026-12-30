import { useRef, useState, type PointerEvent } from 'react'
import { cropPreview, type Photo } from '../services/photo'

type Edge = 'left' | 'right' | 'top' | 'bottom'
const corners = [
  ['left', 'top', '左上'],
  ['right', 'top', '右上'],
  ['left', 'bottom', '左下'],
  ['right', 'bottom', '右下'],
] as const
const initial = { left: 0.1, top: 0.08, right: 0.9, bottom: 0.85 }
const clamp = (p: number, min: number, max: number) => Math.max(min, Math.min(max, p))

export function PhotoCrop({
  src,
  finish,
  cancel,
}: {
  src: string
  finish: (photo: Photo) => void
  cancel: () => void
}) {
  const [area, set] = useState(initial)
  const [error, fail] = useState('')
  const [working, busy] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  function shift(side: Edge, point: number) {
    set((old) => {
      const edge =
        side === 'left'
          ? clamp(point, 0, old.right - 0.1)
          : side === 'right'
            ? clamp(point, old.left + 0.1, 1)
            : side === 'top'
              ? clamp(point, 0, old.bottom - 0.1)
              : clamp(point, old.top + 0.1, 1)
      return { ...old, [side]: edge }
    })
  }
  function move(e: PointerEvent<HTMLButtonElement>, h: Edge, v: Edge) {
    const box = stage.current?.getBoundingClientRect()
    if (!box || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    shift(h, (e.clientX - box.left) / box.width)
    shift(v, (e.clientY - box.top) / box.height)
  }
  async function cut() {
    busy(true)
    fail('')
    try {
      const result = await cropPreview(src, {
        x: area.left,
        y: area.top,
        w: area.right - area.left,
        h: area.bottom - area.top,
      })
      if (!result) return fail('选区太小或接近整张图，移动一下四角再试。')
      finish(result)
    } catch {
      fail('这张图没能裁好，试试换张近照。')
    } finally {
      busy(false)
    }
  }
  return (
    <div className="stack">
      <small>
        拖动四角，避开人脸、地址和订单。<span className="sr">可用方向键微调。</span>
      </small>
      <div ref={stage} className="photo-crop">
        <img src={src} alt="裁剪原图" draggable={false} />
        <span
          style={{
            left: `${area.left * 100}%`,
            right: `${(1 - area.right) * 100}%`,
            top: `${area.top * 100}%`,
            bottom: `${(1 - area.bottom) * 100}%`,
          }}
        />
        {corners.map(([h, v, name]) => (
          <button
            key={name}
            type="button"
            aria-label={`调整${name}角`}
            disabled={working}
            style={{ left: `${area[h] * 100}%`, top: `${area[v] * 100}%` }}
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
            onPointerMove={(e) => move(e, h, v)}
            onKeyDown={(e) => {
              if (!e.key.startsWith('Arrow')) return
              e.preventDefault()
              const delta = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 0.02 : -0.02
              const side = e.key === 'ArrowRight' || e.key === 'ArrowLeft' ? h : v
              shift(side, area[side] + delta)
            }}
          />
        ))}
      </div>
      <div className="row">
        <button type="button" className="btn primary" disabled={working} onClick={cut}>
          用这个区域
        </button>
        <button type="button" className="link" disabled={working} onClick={cancel}>
          取消裁剪
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
