import { closestColor } from './colors'

interface Bounds {
  x: number
  y: number
  w: number
  h: number
}
export interface Foreground {
  pixels: Uint8ClampedArray
  bounds: Bounds
  color: string
  dominant: boolean
}

function around(i: number, w: number, length: number, visit: (n: number) => void) {
  if (i % w) visit(i - 1)
  if (i % w < w - 1) visit(i + 1)
  if (i >= w) visit(i - w)
  if (i < length - w) visit(i + w)
}

function border(w: number, h: number) {
  const edge: number[] = []
  for (let x = 0; x < w; x++) edge.push(x, x + w * (h - 1))
  for (let y = 1; y < h - 1; y++) edge.push(y * w, (y + 1) * w - 1)
  return edge
}

function percentile(values: number[], rank: number) {
  return values.sort((a, b) => a - b)[Math.floor(values.length * rank)]
}

// A flood from the frame protects light decoration inside a darker garment.
// Reject uneven backgrounds and fragmented sheets instead of cutting through them.
export function extractForeground(input: Uint8ClampedArray, w: number, h: number): Foreground | undefined {
  const length = w * h
  if (Math.min(w, h) < 48 || length > 1440 * 1440 || input.length !== length * 4) return
  const edge = border(w, h)
  const [red, green, blue] = [0, 1, 2].map((k) =>
    percentile(
      edge.map((i) => input[i * 4 + k]),
      0.5,
    ),
  )
  function distance(i: number) {
    const a = i * 4
    return Math.max(Math.abs(input[a] - red), Math.abs(input[a + 1] - green), Math.abs(input[a + 2] - blue))
  }
  const distances = edge.map(distance)
  let noise = percentile(distances, 0.9)
  if (noise > 28) {
    // A sleeve or hem may cover one edge of an otherwise plain backdrop.
    // Require three corners and a solid majority of the perimeter to agree.
    const corners = [0, w - 1, length - w, length - 1]
    const consistent = corners.filter((i) => distance(i) <= 16).length
    noise = percentile(distances, 0.67)
    if (consistent < 3 || noise > 12) return
  }
  const tolerance = Math.max(13, Math.min(40, noise * 1.6 + 8))
  const queue = new Int32Array(length)
  const state = new Uint8Array(length)
  let head = 0,
    tail = 0
  function background(i: number) {
    if (!state[i] && distance(i) <= tolerance) {
      state[i] = 1
      queue[tail++] = i
    }
  }
  for (const i of edge) background(i)
  while (head < tail) around(queue[head++], w, length, background)
  if (tail < length * 0.08 || tail > length * 0.96) return
  const area = length - tail
  let largest = 0,
    parts = 0,
    left = w,
    top = h,
    right = 0,
    bottom = 0
  const pixels = new Uint8ClampedArray(input)
  const shades = new Map<string, number>()
  function piece(i: number) {
    if (state[i] === 0) {
      state[i] = 2
      queue[tail++] = i
    }
  }
  const stride = Math.max(1, Math.floor(length / 3600))
  let samples = 0,
    contrast = 0
  for (let i = 0; i < length; i++) {
    if (state[i] === 1) pixels[i * 4 + 3] = 0
    if (state[i]) continue
    head = 0
    tail = 0
    piece(i)
    while (head < tail) around(queue[head++], w, length, piece)
    if (
      tail < area * 0.015 ||
      (tail < area * 0.05 && (i < w || i % w === 0 || i % w === w - 1 || i >= length - w))
    ) {
      for (let j = 0; j < tail; j++) pixels[queue[j] * 4 + 3] = 0
      continue
    }
    parts++
    if (parts > 4) return
    largest = Math.max(largest, tail)
    for (let j = 0; j < tail; j++) {
      const point = queue[j]
      const x = point % w,
        y = Math.floor(point / w)
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
      const delta = distance(point)
      const p = point * 4
      if (delta > tolerance && delta < tolerance + 9) {
        let edgePixel = false
        around(point, w, length, (i) => {
          if (state[i] === 1) edgePixel = true
        })
        if (edgePixel) pixels[p + 3] = Math.round((input[p + 3] * (delta - tolerance)) / 9)
      }
      if (j % stride === 0) {
        samples++
        contrast += delta
        const color = closestColor(input[p], input[p + 1], input[p + 2])
        shades.set(color, (shades.get(color) ?? 0) + 1)
      }
    }
  }
  const bounds = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 }
  if (
    !parts ||
    largest < area * (parts === 2 ? 0.45 : 0.56) ||
    area / (bounds.w * bounds.h) < 0.17 ||
    Math.min(bounds.w, bounds.h) < 36 ||
    contrast / samples < tolerance + 14
  )
    return
  const [color, count] = [...shades].sort((a, b) => b[1] - a[1])[0]
  const neutral = Math.max(red, green, blue) - Math.min(red, green, blue) <= 12
  const dominant =
    neutral && noise <= 12 && largest >= area * 0.85 && samples >= 48 && count / samples >= 0.65
  return { pixels, bounds, color, dominant }
}
