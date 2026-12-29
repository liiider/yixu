import { useState } from 'react'
import {
  type Item,
  categories,
  cuts,
  methods,
  measures,
  measureLabels,
  scenes,
  shoulders,
} from '../domain/schema'
import { Check, Choice, NumberField, Tags, Text } from './controls'

export type ItemProps = { item: Item; setItem: (i: Item) => void }
export function MethodQuestion({ item, setItem }: ItemProps) {
  const [dismissed, skip] = useState(false)
  if (
    dismissed ||
    item.fit.method !== '未知' ||
    !measures[item.category].some((key) => item.fit[key] !== undefined)
  )
    return null
  return (
    <div className="stack tight inset">
      <strong>这张尺码表用的是哪种量法？</strong>
      <small>围度是量一整圈，平铺宽度只量一面。没写清的话，可以先跳过。</small>
      <div className="row">
        {(['成衣围度', '平铺宽度'] as const).map((method) => (
          <button
            type="button"
            className="btn"
            key={method}
            onClick={() => setItem({ ...item, fit: { ...item.fit, method } })}
          >
            {method}
          </button>
        ))}
        <button type="button" className="link" onClick={() => skip(true)}>
          先跳过
        </button>
      </div>
    </div>
  )
}
export function FitFields({ item, setItem }: ItemProps) {
  const { fit } = item
  const patch = (delta: Partial<Item['fit']>) =>
    setItem({
      ...item,
      fit: { ...fit, ...delta },
      source: { ...item.source, fitQuote: undefined, fitKind: undefined, fitAt: undefined },
    })
  return (
    <div className="stack">
      <div className="pair">
        <Choice
          label="成衣量法"
          value={fit.method}
          options={methods}
          onChange={(method) => patch({ method })}
        />
        {measures[item.category].includes('shoulder') && (
          <Choice
            label="肩型"
            value={fit.shoulderType}
            options={shoulders}
            onChange={(shoulderType) => patch({ shoulderType })}
          />
        )}
        {measures[item.category].map((k) => (
          <NumberField
            key={k}
            label={`${fit.method === '平铺宽度' ? measureLabels[k].replace('围', '宽') : measureLabels[k]} cm`}
            value={fit[k]}
            onChange={(v) => patch({ [k]: v })}
            min={0.1}
            max={400}
          />
        ))}
      </div>
      <Choice
        label="尺寸及标签依据"
        options={['未填写', '本人实测', '商家标注', '图像推测'] as const}
        value={item.evidence}
        onChange={(evidence) => setItem({ ...item, evidence })}
      />
      <small>
        使用厘米。平铺宽度为单面宽，成衣围度为一圈。只有同品类、同量法和可比肩型才计算相应差值。
      </small>
    </div>
  )
}
export function ItemFields({
  item,
  setItem,
  shopping = false,
  measuring = false,
}: ItemProps & { shopping?: boolean; measuring?: boolean }) {
  const set = (patch: Partial<Item>) => setItem({ ...item, ...patch })
  return (
    <>
      <div className="pair">
        <Text
          label={shopping ? '商品名称' : '单品名称'}
          value={item.name}
          onChange={(name) => set({ name })}
          placeholder="例如 牛津纺衬衫"
        />
        <Choice
          label="类别"
          options={categories}
          value={item.category}
          onChange={(category) =>
            set({
              category,
              art: undefined,
              fit: { method: '未知', shoulderType: '未知' },
              source: { ...item.source, fitQuote: undefined, fitKind: undefined, fitAt: undefined },
            })
          }
        />
        <Text
          label="颜色"
          value={item.color}
          onChange={(color) => set({ color })}
          placeholder="例如 浅蓝"
        />
        <Text label="标码" value={item.size} onChange={(size) => set({ size })} placeholder="如 M、38" />
        <Text label="品牌" value={item.brand} onChange={(brand) => set({ brand })} />
        <NumberField
          label={shopping ? '价格 ¥' : '购入价 ¥'}
          id={shopping ? 'purchase-price' : undefined}
          value={item.price}
          onChange={(price) => set({ price })}
        />
      </div>
      <div className="row">
        <Check label="适合久走" checked={item.walk} onChange={(walk) => set({ walk })} />
        <Check label="已确认防雨" checked={item.rain} onChange={(rain) => set({ rain })} />
      </div>
      <details>
        <summary>版型、成分与洗护{item.material || item.care ? ' · 已填写' : ''}</summary>
        <div className="stack">
          <div className="pair">
            <Choice label="版型" value={item.cut} options={cuts} onChange={(cut) => set({ cut })} />
            <Choice
              label="厚度"
              value={item.warmth}
              options={['轻薄', '适中', '保暖', '很厚']}
              onChange={(warmth) => set({ warmth })}
            />
          </div>
          <Text
            label="标签成分"
            value={item.material}
            onChange={(material) => set({ material })}
            placeholder="以水洗标或实物为准"
          />
          <Text
            label="护理要求"
            value={item.care}
            onChange={(care) => set({ care })}
            placeholder="如 可机洗、仅干洗"
          />
          <Tags
            label="适用场合 · 可多选"
            values={item.scenes}
            options={scenes}
            onChange={(scenes) => set({ scenes })}
          />
        </div>
      </details>
      <details open={measuring || undefined}>
        <summary>成衣实测与尺码表{item.fit.method !== '未知' ? ` · ${item.fit.method}` : ''}</summary>
        <FitFields item={item} setItem={setItem} />
      </details>
      {!shopping && (
        <Check
          label={`设为${item.category}的合身参照`}
          checked={item.reference}
          onChange={(reference) => set({ reference })}
        />
      )}
    </>
  )
}
