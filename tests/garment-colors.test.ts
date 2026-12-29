// @vitest-environment jsdom
import { expect, test, vi } from 'vitest'
import { closestColor } from '../src/services/colors'
import { extractForeground } from '../src/services/foreground'
import { scanPhoto } from '../src/services/photo-reading'

function fabric(shade: number[], edge = [234, 232, 232], stripe = false) {
  const pixels = new Uint8ClampedArray(128 * 128 * 4)
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const inside = x > 18 && x < 110 && y > 10 && y < 118
      const color = inside ? (stripe && x < 64 ? [110, 96, 97] : shade) : edge
      pixels.set([...color, 255], 4 * (x + 128 * y))
    }
  return extractForeground(pixels, 128, 128)
}
test('低亮度和低饱和度的色阶不吞掉中性灰、棕和黑', () => {
  expect(closestColor(24, 29, 38)).toBe('深藏青')
  expect(closestColor(18, 22, 31)).toBe('深藏青')
  expect(closestColor(16, 18, 21)).toBe('黑色')
  expect(closestColor(32, 32, 37)).toBe('黑色')
  expect(closestColor(60, 82, 113)).toContain('蓝')
  expect(closestColor(203, 204, 212)).toBe('浅灰')
  expect(closestColor(193, 179, 156)).toBe('米色')
  expect(closestColor(81, 75, 56)).toContain('橄榄')
  expect(closestColor(60, 45, 38)).toBe('深咖')
})
test('只有在中性背景中占明显多数的衣物颜色可以辅助判断', () => {
  expect(fabric([24, 29, 38])?.dominant).toBe(true)
  expect(fabric([24, 29, 38], [180, 202, 234])?.dominant).toBe(false)
  expect(fabric([24, 29, 38], undefined, true)?.dominant).toBe(false)
})

test('同一面料的明暗褶皱应被归在同一个暗蓝色系', () => {
  const data = new Uint8ClampedArray(128 * 128 * 4)
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const cloth = x > 20 && x < 108 && y > 12 && y < 116
      const rgb = x % 11 < 5 ? [18, 22, 31] : [25, 31, 40]
      data.set(cloth ? [...rgb, 255] : [232, 230, 229, 255], (128 * y + x) * 4)
    }
  const garment = extractForeground(data, 128, 128)
  expect(garment?.color).toBe('深藏青')
  expect(garment?.dominant).toBe(true)
})
test('仅校对单件照片中容易混淆的暗色，商品页、花色和多件结果仍按原文', async () => {
  const row = { name: '黑色长外套', color: '黑色', category: '外套' }
  const request = async (kind: string, dominant = true, items = [row]) => {
    vi.stubGlobal('fetch', async () => Response.json({ items, kind }))
    const result = await scanPhoto(
      { image: 'data:image/jpeg;base64,AAAA', color: '深藏青', dominant },
      '自动判断',
      '',
      false,
      new AbortController().signal,
    )
    return result.candidates[0].reading
  }
  try {
    expect(await request('单品照')).toMatchObject({ color: '深藏青', name: '长外套' })
    expect(await request('单品照', false)).toEqual(row)
    expect(await request('商品截图')).toEqual(row)
    expect(await request('穿搭照')).toEqual(row)
    expect(await request('单品照', true, [row, row])).toEqual(row)
    expect((await request('单品照', true, [{ ...row, color: '黑白条纹' }])).color).toBe('黑白条纹')
  } finally {
    vi.unstubAllGlobals()
  }
})
