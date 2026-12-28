import { photosFor, type Product } from '../services/contracts'
import { variantConflict } from '../domain/identity'
import { Field } from './controls'
import type { ItemProps } from './Fields'

export function ProductGallery({
  item,
  setItem,
  product,
  variant,
  updating,
  selectVariant,
  unavailable,
}: ItemProps & {
  product: Product
  variant: number
  updating: boolean
  selectVariant: (index: number) => void
  unavailable: () => void
}) {
  const changed = variantConflict(item)
  const pictures = changed ? [] : photosFor(product, variant)
  return (
    <>
      {(product.variants.length > 1 || variant === -1) && !updating && (
        <Field label="选择目标款">
          <select value={variant} onChange={(e) => selectVariant(Number(e.target.value))}>
            <option value={-1} disabled>
              选你看中的颜色或尺码
            </option>
            {product.variants.map((v, i) => (
              <option key={[i, v.sku].join('-')} value={i}>
                {[v.sku, v.color, v.size].filter(Boolean).join(' · ') || `款式 ${i + 1}`}
              </option>
            ))}
          </select>
        </Field>
      )}
      {!!pictures.length && (
        <>
          <strong>{product.basis === 'preview' ? '网页预览图 · 核对同款后再点选' : '单品图'}</strong>
          <div className="thumbs">
            {pictures.map((src, i) => (
              <button
                key={src}
                type="button"
                onClick={() => setItem({ ...item, source: { ...item.source, imageUrl: src } })}
                aria-pressed={item.source.imageUrl === src}
              >
                <img
                  src={src}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={unavailable}
                  alt={`商品视图 ${i + 1}`}
                />
              </button>
            ))}
          </div>
          {product.basis !== 'preview' && (
            <details>
              <summary>指定官网上身图（可选）</summary>
              <div className="stack tight">
                <small>
                  选一张你已核对同色同款的模特照。查看模特时联网复核来源，只作为这件单品的穿着参考。
                </small>
                <div className="thumbs">
                  {pictures.map((src, i) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() =>
                        setItem({
                          ...item,
                          source: {
                            ...item.source,
                            modelUrl: src === item.source.modelUrl ? undefined : src,
                            modelChecked: product.checked,
                            modelColor: undefined,
                          },
                        })
                      }
                      aria-pressed={item.source.modelUrl === src}
                    >
                      <img
                        src={src}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        alt={`官网上身参考 ${i + 1}`}
                      />
                    </button>
                  ))}
                </div>
              </div>
            </details>
          )}
        </>
      )}
      {!changed && item.source.priceLabel && item.price === undefined && (
        <small>原价 {item.source.priceLabel}，请核对人民币价格后再比较预算。</small>
      )}
    </>
  )
}
