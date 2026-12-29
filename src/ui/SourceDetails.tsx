import { localDate } from '../domain/defaults'
import { useLibrary } from '../services/api'
import { currentCatalog, matchCatalogPiece } from '../services/contracts'
import type { ItemProps } from './Fields'
import { SourceLine } from './Items'
import { useStore } from '../state'

export function SourceDetails({
  item,
  setItem,
  brand,
  explain,
  onRemovePhoto,
}: ItemProps & {
  brand: boolean
  explain: (message: string) => void
  onRemovePhoto: () => void
}) {
  const { cloud } = useStore()
  const checkBrand = !!(
    brand &&
    item.source.sku &&
    !item.source.imported &&
    item.source.kind !== '品牌图册' &&
    item.color &&
    item.brand
  )
  const { library } = useLibrary(checkBrand)
  const catalog =
    checkBrand && library
      ? matchCatalogPiece(currentCatalog(library, localDate()), item, localDate())
      : undefined
  return (
    <>
      {catalog && (
        <div className="inset stack tight">
          <strong>找到了同款的品牌图</strong>
          <small>
            {item.brand} · {catalog.sku} · {item.color}，请看一眼是不是同一件。
          </small>
          <div className="row crop-preview">
            <img src={catalog.imageUrl} referrerPolicy="no-referrer" alt="品牌图册候选" />
            <button
              className="btn"
              type="button"
              onClick={() => {
                setItem({
                  ...item,
                  source: {
                    ...item.source,
                    ...catalog,
                    sharedUrl: item.source.url,
                    proofs: [...new Set([...(item.source.proofs ?? []), item.source.kind])],
                  },
                })
                explain('已关联品牌来源，原来的照片和尺寸仍然保留。')
              }}
            >
              关联同款来源
            </button>
          </div>
        </div>
      )}
      {item.source.kind !== '手动' && <SourceLine item={item} />}
      {item.photo && (
        <button
          type="button"
          className="link"
          onClick={() => {
            onRemovePhoto()
            setItem({
              ...item,
              photo: undefined,
              source: { ...item.source, photoKind: undefined, photoAt: undefined },
            })
          }}
        >
          {cloud.owner ? '移除照片并同步' : '移除本机照片'}
        </button>
      )}
      {item.source.imageUrl && (
        <button
          type="button"
          className="link"
          onClick={() => setItem({ ...item, source: { ...item.source, imageUrl: undefined } })}
        >
          移除来源单品图
        </button>
      )}
      {item.source.modelUrl && (
        <button
          type="button"
          className="link"
          onClick={() =>
            setItem({
              ...item,
              source: {
                ...item.source,
                modelUrl: undefined,
                modelChecked: undefined,
                modelColor: undefined,
                modelCategory: undefined,
                modelSku: undefined,
              },
            })
          }
        >
          移除官网上身参考
        </button>
      )}
    </>
  )
}
