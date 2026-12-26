const palette: [string, number, number, number][] = [
  ['黑色', 25, 25, 28],
  ['炭灰', 65, 67, 72],
  ['灰色', 133, 134, 138],
  ['浅灰', 186, 188, 190],
  ['白色', 245, 245, 245],
  ['米白', 230, 220, 196],
  ['驼色', 184, 148, 102],
  ['棕色', 115, 74, 44],
  ['粉色', 230, 160, 179],
  ['红色', 190, 54, 48],
  ['橙色', 225, 133, 51],
  ['黄色', 230, 203, 78],
  ['藏青', 40, 55, 88],
  ['蓝色', 72, 111, 169],
  ['浅蓝', 148, 186, 222],
  ['绿色', 57, 116, 74],
  ['橄榄绿', 89, 99, 67],
  ['紫色', 137, 91, 150],
]
export function closestColor(r: number, g: number, b: number) {
  const delta = (p: (typeof palette)[number]) => (p[1] - r) ** 2 + (p[2] - g) ** 2 + (p[3] - b) ** 2
  return [...palette].sort((a, b) => delta(a) - delta(b))[0][0]
}
export async function preparePhoto(file: File) {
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
    const counts = new Map<string, number>()
    const pixels = ctx.getImageData(0, 0, w, h).data
    for (let y = Math.floor(h * 0.22); y < h * 0.79; y += Math.max(1, Math.floor(h / 40))) {
      for (let x = Math.floor(w * 0.22); x < w * 0.79; x += Math.max(1, Math.floor(w / 40))) {
        const at = 4 * (y * w + x)
        const color = closestColor(pixels[at], pixels[at + 1], pixels[at + 2])
        counts.set(color, (counts.get(color) ?? 0) + 1)
      }
    }
    let image = canvas.toDataURL('image/jpeg', 0.86)
    if (image.length > 2_500_000) image = canvas.toDataURL('image/jpeg', 0.64)
    if (image.length > 2_500_000) throw new Error('请裁剪图片后再试。')
    return { image, color: [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '' }
  } finally {
    bitmap.close()
  }
}
