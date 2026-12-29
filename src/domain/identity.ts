import type { Item } from './schema'

export const normalized = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '')

const colors: Record<string, string> = {
  black: '黑',
  white: '白',
  gray: '灰',
  grey: '灰',
  blue: '蓝',
  navy: '藏青',
  navyblue: '藏青',
  lightblue: '浅蓝',
  darkblue: '深蓝',
  brown: '棕',
  green: '绿',
  red: '红',
  pink: '粉',
  yellow: '黄',
  purple: '紫',
  olive: '橄榄绿',
  ivory: '象牙白',
  indigo: '靛蓝',
  khaki: '卡其',
  khakigreen: '卡其绿',
  darknavy: '深藏青',
  beige: '米',
  charcoal: '炭灰',
  lightgrey: '浅灰',
  lightgray: '浅灰',
  darkgrey: '深灰',
  darkgray: '深灰',
}
export function colorKey(text: string) {
  if (text === '颜色待确认') return ''
  const key = normalized(text)
    .replace(/^([a-z]+)(?:\/\1)+$/, '$1')
    .replace(/色$/, '')
  return Object.hasOwn(colors, key) ? colors[key] : key
}
export function brandKey(text: string) {
  const key = normalized(text)
  return key === '优衣库' ? 'uniqlo' : key
}
export function different(a: string | undefined, b: string | undefined, key = normalized) {
  return !!(a && b && key(a) && key(b) && key(a) !== key(b))
}

// Preserve the source as a reference, but do not reuse its gallery for another variant.
export function variantConflict(item: Item) {
  const source = item.source
  return (
    different(item.color, source.productColor, colorKey) ||
    different(item.size, source.productSize) ||
    different(item.brand, source.productBrand, brandKey) ||
    different(item.category, source.productCategory)
  )
}

export function nameKey(text: string, color: string) {
  const value = normalized(text)
  const shade = colorKey(color)
  const core = shade && value.startsWith(shade) ? value.slice(shade.length).replace(/^色/, '') : value
  return core.replace(/衬衣$/, '衬衫').replace(/^t恤衫$/, 't恤')
}
