import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { categories, type Category, type Item } from '../domain/schema'
import { swatch } from './art'
import type { ItemProps } from './Fields'

const palette = [
  '黑色',
  '炭灰',
  '灰色',
  '浅灰',
  '白色',
  '米白',
  '驼色',
  '棕色',
  '深咖',
  '藏青',
  '靛蓝',
  '蓝色',
  '浅蓝',
  '橄榄绿',
  '绿色',
  '红色',
  '粉色',
  '黄色',
  '紫色',
]
const sizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL']
const names: Record<Category, string[]> = {
  外套: ['短外套', '西装', '风衣', '大衣', '夹克', '羽绒服'],
  上装: ['衬衫', 'T 恤', '毛衣', '针织衫', '卫衣', '背心'],
  下装: ['牛仔裤', '西装裤', '阔腿裤', '短裤', '半身裙'],
  鞋履: ['运动鞋', '乐福鞋', '皮鞋', '短靴', '凉鞋'],
  连体装: ['连衣裙', '连体裤'],
}

export function garmentCategory(item: Item, category: Category, name?: string): Item {
  const changed = item.category !== category
  if (!changed) return { ...item, name: name || item.name || category, art: name ? undefined : item.art }
  return {
    ...item,
    category,
    name: name || category,
    art: undefined,
    fit: { method: '未知', shoulderType: '未知' },
    source: {
      ...item.source,
      fitKind: undefined,
      fitQuote: undefined,
      fitAt: undefined,
      modelUrl: undefined,
    },
  }
}

export function GarmentAdjust({ item, setItem, expanded = false }: { expanded?: boolean } & ItemProps) {
  const [panel, show] = useState<'款式' | '颜色' | '标码'>()
  const list = expanded || panel === '颜色'
  const locked = !!item.source.imported || item.source.kind === '品牌图册'
  const measured = Object.keys(item.fit).some((k) => !['method', 'shoulderType'].includes(k))
  return (
    <div className="stack tight corrections">
      {!expanded && (
        <div className="row">
          {(['款式', '颜色', '标码'] as const).map((field) => (
            <button
              key={field}
              type="button"
              aria-label={`调整${field}`}
              aria-expanded={panel === field}
              onClick={() => show(field === panel ? undefined : field)}
            >
              {field === '颜色' && item.color && <span style={{ background: swatch(item.color) }} />}
              {field === '颜色'
                ? item.color || '选颜色'
                : field === '标码'
                  ? item.size || '标码'
                  : item.category}
              <ChevronDown size={13} />
            </button>
          ))}
        </div>
      )}
      {(panel === '款式' || expanded) && (
        <>
          <div className="chips">
            {categories.map((c) => (
              <button
                type="button"
                key={c}
                aria-pressed={c === item.category}
                onClick={() => setItem(garmentCategory(item, c))}
              >
                {c}
              </button>
            ))}
          </div>
          <div className="chips">
            {names[item.category].map((n) => (
              <button
                type="button"
                key={n}
                aria-pressed={n === item.name}
                onClick={() => {
                  setItem(garmentCategory(item, item.category, n))
                  show(undefined)
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </>
      )}
      {list && (
        <div className="color-choices">
          {palette.map((c) => (
            <button
              type="button"
              key={c}
              title={c}
              aria-label={c}
              aria-pressed={item.color === c}
              onClick={() => {
                setItem({ ...item, color: c, art: undefined })
                show(undefined)
              }}
            >
              <span style={{ background: swatch(c) }} />
            </button>
          ))}
        </div>
      )}
      {panel === '标码' && !measured && (
        <div className="chips">
          {sizes.map((size) => (
            <button
              type="button"
              key={size}
              aria-pressed={item.size === size}
              onClick={() => {
                setItem({ ...item, size: item.size === size ? '' : size })
                show(undefined)
              }}
            >
              {size}
            </button>
          ))}
        </div>
      )}
      {panel === '标码' && measured && <small>这件已有实测数据，改标码前请到单品资料里核对尺寸。</small>}
      {locked && panel && <small>想换另一款的话，可以从官网链接里重新选款。</small>}
    </div>
  )
}
