import { Camera, Link2, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { secureUrl, type SourceKind, type Item } from '../domain/schema'
import { newItem } from '../domain/defaults'
import { request, readProduct, useCapabilities } from '../services/api'
import {
  cleanProductUrl,
  findMatch,
  guessCategory,
  toProduct,
  photosFor,
  renewProduct,
  type Product,
} from '../services/contracts'
import { preparePhoto } from '../services/photo'
import { visionSchema, type VisionItem } from '../services/vision'
import { Check, Choice, Field, Text } from './controls'
import type { ItemProps } from './Fields'
import { SourceLine } from './Items'

type Props = ItemProps & {
  shopping?: boolean
  official?: boolean
  onProof?: (kind: SourceKind, note: string) => void
  onBatch?: (items: Item[]) => void
}
export function InputSources({
  item,
  setItem,
  shopping = false,
  official = false,
  onProof,
  onBatch,
}: Props) {
  const [mode, setMode] = useState<'官网' | '照片' | undefined>(official ? '官网' : undefined)
  const [url, setUrl] = useState(item.source.url ?? '')
  const [product, setProduct] = useState<Product>()
  const [variant, select] = useState(0)
  const pictures = product ? photosFor(product, variant) : []
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [note, explain] = useState('')
  const [kind, choose] = useState<SourceKind>(shopping ? '商品截图' : '单品照')
  const [photo, preview] = useState('')
  const [candidates, show] = useState<VisionItem[]>([])
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const caps = useCapabilities()
  const current = useRef<Item | undefined>(item)
  useEffect(() => {
    current.current = item
    return () => {
      current.current = undefined
    }
  }, [item])
  function stillCurrent() {
    if (current.current === item) return true
    if (current.current) fail('单品资料已修改，请重新读取。')
    return false
  }
  const updating =
    item.source.kind === '官网' &&
    item.source.imported &&
    url.trim() === item.source.url &&
    item.source.verified
  function applyProduct(p: Product, n: number, picture = -1) {
    const value = toProduct(p, n, picture)
    select(n)
    setItem({
      ...value,
      id: item.id,
      status: item.status,
      reference: item.reference,
      photo: item.photo,
      source: { ...value.source, photoKind: item.source.photoKind, photoAt: item.source.photoAt },
    })
  }
  async function read() {
    const checked = secureUrl.safeParse(url.trim())
    if (!checked.success) {
      fail('请输入以 https:// 开头的商品详情页网址。')
      return
    }
    wait(true)
    fail('')
    explain('')
    setProduct(undefined)
    try {
      const result = await readProduct(checked.data)
      if (!stillCurrent()) return
      setProduct(result)
      setUrl(result.url)
      if (updating) {
        const next = renewProduct(item, result)
        if (!next) {
          setProduct(undefined)
          fail('原款已无法匹配，已保留本机资料。可移除旧图或另选官网链接。')
          return
        }
        select(findMatch(result, item))
        setItem(next)
        explain(
          '已复核原款，保留了你的实测尺寸、买入价和照片。' +
            (item.source.modelUrl && !next.source.modelUrl
              ? '旧上身图已失效，请重新选择。'
              : '请核对图片后保存。'),
        )
      } else {
        applyProduct(result, 0)
        explain('来自官网的候选信息。请核对款号、颜色、尺码和所选图片。')
      }
      onProof?.('官网', result.name)
    } catch (e) {
      fail(e instanceof Error ? e.message : '官网暂不可用。')
    } finally {
      wait(false)
    }
  }
  function saveLink() {
    const parsed = secureUrl.safeParse(url.trim())
    if (!parsed.success) {
      fail('请输入 HTTPS 链接')
      return
    }
    const clean = cleanProductUrl(parsed.data)
    setUrl(clean)
    setProduct(undefined)
    setItem({
      ...item,
      art: undefined,
      source: {
        kind: '官网',
        at: new Date().toISOString(),
        url: clean,
        provider: new URL(clean).hostname,
        photoKind: item.source.photoKind,
        photoAt: item.source.photoAt,
      },
    })
    fail('')
    explain('已附上来源，可继续填写或上传自己的单品照。')
  }
  async function upload(file?: File) {
    if (!file) return
    wait(true)
    fail('')
    explain('')
    show([])
    preview('')
    try {
      const { image, color } = await preparePhoto(file)
      if (!stillCurrent()) return
      preview(image)
      const single = kind === '单品照'
      const isProof = ['水洗标', '吊牌', '尺码表'].includes(kind)
      const now = new Date().toISOString()
      const source = item.source.url ? item.source : { ...item.source, kind, at: now }
      if (!isProof)
        setItem({
          ...item,
          source: single ? { ...source, photoKind: kind, photoAt: now } : source,
          photo: single ? image : item.photo,
          art: undefined,
          color: single && !item.color ? color : item.color,
          category:
            single && !item.name && item.category === '上装' ? guessCategory(file.name) : item.category,
          evidence: item.evidence === '未填写' ? '图像推测' : item.evidence,
        })
      explain(
        single ? '已按画面中央估计主色，类别和颜色请核对。' : '图片仅供本次对照，可手填看得清的字段。',
      )
      onProof?.(kind, '已提供图片，内容待本人核对')
    } catch (e) {
      fail(e instanceof Error && e.name !== 'InvalidStateError' ? e.message : '图片无法读取，请更换文件。')
    } finally {
      wait(false)
    }
  }
  function applyVision(result: VisionItem) {
    const { fit, source: _, ...fields } = result
    const proof = ['水洗标', '吊牌', '尺码表'].includes(kind)
    const base: Item = { ...item, ...fields, fit: { ...item.fit, ...fit }, evidence: '图像推测' }
    if (proof) {
      base.name = item.name || base.name
      base.category = item.name ? item.category : base.category
    }
    setItem(base)
  }
  function reviewBatch() {
    const drafts = candidates.map(({ fit, source: _, ...fields }) => {
      const base = newItem()
      return {
        ...base,
        ...fields,
        fit: { ...base.fit, ...fit },
        source: { kind, at: new Date().toISOString() },
        evidence: '图像推测' as const,
      }
    })
    onBatch?.(drafts)
  }
  async function recognize() {
    wait(true)
    fail('')
    try {
      const result = await request(
        'recognize',
        visionSchema,
        { photo, kind, size: item.size },
        AbortSignal.timeout(60000),
      )
      if (!stillCurrent()) return
      show(result.items)
      if (result.items.length === 1) applyVision(result.items[0])
      explain(result.note || '请核对识别结果后保存。')
      onProof?.(kind, result.note || '图像推测，需核对')
    } catch (e) {
      fail(e instanceof Error ? e.message : '无法识别，请手动填写。')
    } finally {
      wait(false)
    }
  }
  function changeMode(next: '照片' | '官网') {
    setMode(next === mode ? undefined : next)
    fail('')
    explain('')
  }
  return (
    <div className="stack tight">
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={busy}
          aria-expanded={mode === '官网'}
          onClick={() => changeMode('官网')}
        >
          <Link2 />
          官网链接
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          aria-expanded={mode === '照片'}
          onClick={() => changeMode('照片')}
        >
          <Camera />
          照片或截图
        </button>
      </div>
      {mode === '官网' && (
        <div className="inset stack tight">
          <Text
            label="品牌官网商品页"
            type="url"
            value={url}
            limit={2048}
            placeholder="https://"
            disabled={busy}
            onChange={(v) => {
              setUrl(v)
              setProduct(undefined)
              fail('')
              explain('')
            }}
          />
          <small>
            只读取公开商品资料。请勿粘贴含登录或订单凭证的链接。图片从品牌站点加载，保留原网址。
          </small>
          <div className="row">
            <button type="button" className="btn primary" disabled={busy || !url.trim()} onClick={read}>
              {busy ? '读取中…' : updating ? '更新官网图集' : '读取商品'}
            </button>
            <button type="button" className="link" disabled={busy || !url.trim()} onClick={saveLink}>
              仅保留链接
            </button>
          </div>
          {product && (
            <>
              {product.variants.length > 1 && !updating && (
                <Field label="选择目标款">
                  <select value={variant} onChange={(e) => applyProduct(product, Number(e.target.value))}>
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
                  <strong>单品图</strong>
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
                          alt={`商品视图 ${i + 1}`}
                        />
                      </button>
                    ))}
                  </div>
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
                </>
              )}
              {item.source.priceLabel && item.price === undefined && (
                <small>原价 {item.source.priceLabel}，请核对人民币价格后再比较预算。</small>
              )}
            </>
          )}
        </div>
      )}
      {mode === '照片' && (
        <div className="inset stack tight">
          <Choice
            label="图片用途"
            options={['单品照', '穿搭照', '商品截图', '吊牌', '水洗标', '尺码表'] as const}
            value={kind}
            onChange={(v) => {
              choose(v)
              preview('')
              show([])
              explain('')
              fail('')
            }}
          />
          <small>
            选图后仅在本机压缩和预览，保存时默认只保留确认的单品照。人像不用于量体。JPG、PNG、WebP，最大 12
            MB。
          </small>
          <input
            hidden
            ref={gallery}
            type="file"
            accept="image/jpeg,image/webp,image/png"
            aria-label="选择相册图片"
            onChange={(e) => {
              upload(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <input
            hidden
            ref={camera}
            type="file"
            accept="image/jpeg,image/webp,image/png"
            capture="environment"
            aria-label="拍摄图片"
            onChange={(e) => {
              upload(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <div className="row">
            <button type="button" className="btn" disabled={busy} onClick={() => gallery.current?.click()}>
              <Upload />
              相册或文件
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => camera.current?.click()}>
              <Camera />
              拍照
            </button>
          </div>
          {photo && (
            <>
              <div className="evidence-preview">
                <img src={photo} alt="本次上传预览" />
              </div>
              {kind !== '单品照' && (
                <Check
                  label="同意将这张图片随单品保存在本机（可能含人像）"
                  checked={item.photo === photo}
                  onChange={(save) =>
                    setItem({
                      ...item,
                      photo: save ? photo : undefined,
                      source: {
                        ...item.source,
                        photoAt: save ? new Date().toISOString() : undefined,
                        photoKind: save ? kind : undefined,
                      },
                    })
                  }
                />
              )}
              {caps?.assistant ? (
                <>
                  <small>
                    在线识别将压缩图片和目标尺码转交给 {caps.provider}
                    ，由服务商按其规则处理。衣序服务端不保留原图。
                  </small>
                  <button type="button" className="btn" disabled={busy} onClick={recognize}>
                    {busy ? '识别中…' : '同意并在线识别'}
                  </button>
                </>
              ) : (
                <small>本机模式 · 可对照图片填写。在线识别未启用。</small>
              )}
              {candidates.length > 1 && (
                <div className="chips">
                  {candidates.map((v, i) => (
                    <button key={[v.name, i].join('-')} type="button" onClick={() => applyVision(v)}>
                      {v.name || v.category || `款式 ${i + 1}`} {v.size}
                    </button>
                  ))}
                </div>
              )}
              {onBatch && kind === '穿搭照' && candidates.length > 1 && (
                <>
                  <button type="button" className="btn" onClick={reviewBatch}>
                    逐件核对 {candidates.length} 件衣物
                  </button>
                  <small>将从第一件重新填写，不会附上人像。只有逐件确认的衣物才会入橱。</small>
                </>
              )}
            </>
          )}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {note && (
        <p className="muted" role="status">
          {note}
        </p>
      )}
      {item.source.kind !== '手动' && <SourceLine item={item} />}
      {item.photo && (
        <button
          type="button"
          className="link"
          onClick={() => {
            preview('')
            setItem({
              ...item,
              photo: undefined,
              source: { ...item.source, photoKind: undefined, photoAt: undefined },
            })
          }}
        >
          移除本机照片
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
    </div>
  )
}
