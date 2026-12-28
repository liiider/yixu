const palette: [string, number, number, number][] = [
  ['黑色', 25, 25, 28],
  ['炭灰', 65, 67, 72],
  ['灰色', 133, 134, 138],
  ['浅灰', 186, 188, 190],
  ['白色', 245, 245, 245],
  ['米白', 230, 220, 196],
  ['驼色', 184, 148, 102],
  ['棕色', 115, 74, 44],
  ['深咖', 68, 49, 38],
  ['粉色', 230, 160, 179],
  ['红色', 190, 54, 48],
  ['橙色', 225, 133, 51],
  ['黄色', 230, 203, 78],
  ['藏青', 40, 55, 88],
  ['靛蓝', 29, 39, 59],
  ['蓝色', 72, 111, 169],
  ['浅蓝', 148, 186, 222],
  ['绿色', 57, 116, 74],
  ['橄榄绿', 89, 99, 67],
  ['紫色', 137, 91, 150],
]
export function closestColor(r: number, g: number, b: number) {
  const delta = (p: (typeof palette)[number]) => (p[1] - r) ** 2 + (p[2] - g) ** 2 + (p[3] - b) ** 2
  let match = palette[0]
  let best = Number.POSITIVE_INFINITY
  for (const sample of palette) {
    if (sample[0] === '深咖' && (r - b < 14 || r - g < 8)) continue
    if (sample[0] === '靛蓝' && (b - r < 14 || b - g < 7)) continue
    const distance = delta(sample)
    if (distance < best) {
      match = sample
      best = distance
    }
  }
  return match[0]
}
