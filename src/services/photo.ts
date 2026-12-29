import { photoSchema } from '../domain/schema'
import type { VisionItem } from './vision'

import { closestColor } from './colors'
import { extractForeground } from './foreground'
export { closestColor } from './colors'
export interface Photo {
  image: string
  color: string
  dominant?: boolean
  cutout?: string
}
function isolate(ctx: CanvasRenderingContext2D, width: number, height: number, input: ImageData) {
  const result = extractForeground(input.data, width, height)
  if (!result) return
  const { x, y, w, h } = result.bounds
  const work = document.createElement('canvas')
  work.width = width
  work.height = height
  const buffer = work.getContext('2d')
  if (!buffer) return
  const transparent = ctx.createImageData(width, height)
  transparent.data.set(result.pixels)
  buffer.putImageData(transparent, 0, 0)
  const size = Math.min(900, Math.ceil(Math.max(w, h) * 1.1))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const final = canvas.getContext('2d')
  if (!final) return
  const scale = (size * 0.91) / Math.max(w, h)
  final.imageSmoothingQuality = 'high'
  final.drawImage(work, x, y, w, h, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale)
  const cutout = photoSchema.safeParse(canvas.toDataURL('image/webp', 0.94)).data
  return cutout ? { color: result.color, dominant: result.dominant, cutout } : undefined
}

export async function cropPreview(
  src: string,
  rect: NonNullable<VisionItem['crop']>,
): Promise<Photo | undefined> {
  if (
    !photoSchema.safeParse(src).success ||
    rect.x < 0 ||
    rect.y < 0 ||
    rect.w < 0.06 ||
    rect.h < 0.06 ||
    rect.x + rect.w > 1 ||
    rect.y + rect.h > 1 ||
    rect.w * rect.h > 0.9
  )
    return
  const image = new Image()
  image.src = src
  try {
    await image.decode()
  } catch {
    return
  }
  const width = image.naturalWidth * rect.w
  const height = image.naturalHeight * rect.h
  if (Math.min(width, height) < 48) return
  const scale = Math.min(1, 840 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.drawImage(
    image,
    image.naturalWidth * rect.x,
    image.naturalHeight * rect.y,
    width,
    height,
    0,
    0,
    canvas.width,
    canvas.height,
  )
  const photo = photoSchema.safeParse(canvas.toDataURL('image/jpeg', 0.89)).data
  if (!photo) return
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return {
    image: photo,
    color: sampleColor(data.data, canvas.width, canvas.height),
    ...isolate(ctx, canvas.width, canvas.height, data),
  }
}
export async function cropGarment(src: string, rect: NonNullable<VisionItem['crop']>) {
  const result = await cropPreview(src, rect)
  return result?.cutout ?? result?.image
}

// Large photographic areas in a listing usually occupy many consecutive rows,
// unlike price labels, captions or buttons. The result is always opt-in.
export function imageRows(data: Uint8ClampedArray, w: number, h: number) {
  if (w < 100 || h < 160 || data.length !== w * h * 4) return
  const bands: { start: number; end: number }[] = []
  for (let y = 0; y < h; y++) {
    let dark = 0
    const tones = new Set<number>()
    for (let x = Math.floor(0.045 * w); x < w * 0.955; x += 2) {
      const at = 4 * (y * w + x)
      const brightness = Math.floor((data[at] + data[at + 1] * 2 + data[at + 2]) / 4)
      if (brightness < 229) {
        dark++
        tones.add(Math.floor(brightness / 8))
      }
    }
    if (dark < w * 0.068 || tones.size < 5) continue
    const band = bands.at(-1)
    if (band && y - band.end <= Math.max(3, h * 0.008)) band.end = y
    else bands.push({ start: y, end: y })
  }
  const [main] = bands.sort((a, b) => b.end - b.start - (a.end - a.start))
  if (!main || main.end - main.start < Math.max(80, Math.min(0.27 * w, h * 0.21))) return
  const margin = Math.round((main.end - main.start) * 0.09)
  const top = Math.max(0, main.start - margin)
  const bottom = Math.min(h, main.end + margin)
  if (bottom - top > h * 0.88) return
  return { x: 0, y: top / h, w: 1, h: (bottom - top) / h }
}

export async function listingImage(photo: string) {
  if (!photoSchema.safeParse(photo).success) return
  const image = new Image()
  if (typeof image.decode !== 'function') return
  image.src = photo
  try {
    await image.decode()
  } catch {
    return
  }
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 640 / image.naturalWidth)
  const width = Math.round(image.naturalWidth * scale)
  const height = Math.round(image.naturalHeight * scale)
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx || !width || !height) return
  ctx.drawImage(image, 0, 0, width, height)
  const rect = imageRows(ctx.getImageData(0, 0, width, height).data, width, height)
  if (rect) return cropGarment(photo, rect)
}
function sampleColor(pixels: Uint8ClampedArray, w: number, h: number) {
  const counts = new Map<string, number>()
  for (let y = Math.floor(h * 0.22); y < h * 0.79; y += Math.max(1, Math.floor(h / 40))) {
    for (let x = Math.floor(w * 0.22); x < w * 0.79; x += Math.max(1, Math.floor(w / 40))) {
      const at = 4 * (y * w + x)
      const color = closestColor(pixels[at], pixels[at + 1], pixels[at + 2])
      counts.set(color, (counts.get(color) ?? 0) + 1)
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
}
export async function preparePhoto(file: File, cutout = false): Promise<Photo> {
  if (
    !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
    !file.size ||
    file.size > 12 * 1024 * 1024
  )
    throw new Error('请选择 12 MB 以内的 JPG、PNG 或 WebP 照片。')
  const bitmap = await createImageBitmap(file)
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 50000000)
      throw new Error('图片过大，请选择较小的照片。')
    const scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    const w = Math.max(1, Math.round(bitmap.width * scale))
    const h = Math.max(1, Math.round(bitmap.height * scale))
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('浏览器无法处理图片，请使用文字录入。')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bitmap, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h)
    let image = canvas.toDataURL('image/jpeg', 0.86)
    if (image.length > 2_500_000) image = canvas.toDataURL('image/jpeg', 0.64)
    if (image.length > 2_500_000) throw new Error('请裁剪图片后再试。')
    return { image, color: sampleColor(data.data, w, h), ...(cutout && isolate(ctx, w, h, data)) }
  } finally {
    bitmap.close()
  }
}
