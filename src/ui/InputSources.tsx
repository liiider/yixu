import { Camera, Link2, Upload } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { categories, secureUrl, type SourceKind, type Item, type Purchase } from '../domain/schema'
import { itemFromReading, matchVariant, readDescription } from '../domain/intake'
import { newItem } from '../domain/defaults'
import { request, readProduct, useCapabilities } from '../services/api'
import {
  cleanProductUrl,
  findMatch,
  guessCategory,
  toProduct,
  renewProduct,
  type Product,
} from '../services/contracts'
import { preparePhoto, cropGarment } from '../services/photo'
import { photoInputs, visionSchema, type VisionItem } from '../services/vision'
import { QuickEntry } from './QuickEntry'
import { Check, Choice, Text } from './controls'
import type { ItemProps } from './Fields'
import { ProductGallery } from './ProductGallery'
import { SourceDetails } from './SourceDetails'

type Props = ItemProps & {
  shopping?: boolean
  official?: boolean
  onProof?: (kind: SourceKind, note: string) => void
  onBatch?: (items: Item[]) => void
  onConditions?: (conditions: Partial<Purchase>) => void
}
export function InputSources({
  item,
  setItem,
  shopping = false,
  official = false,
  onProof,
  onBatch,
  onConditions,
}: Props) {
  const [mode, setMode] = useState<'官网' | '照片' | undefined>(official ? '官网' : undefined)
  const [url, setUrl] = useState(item.source.url ?? '')
  const [product, setProduct] = useState<Product>()
  const [variant, select] = useState(0)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [note, explain] = useState('')
  const [kind, choose] = useState<(typeof photoInputs)[number]>('自动判断')
  const [photo, preview] = useState('')
  const [swatch, setSwatch] = useState('')
  const [region, setRegion] = useState('')
  const [candidates, show] = useState<VisionItem[]>([])
  const [candidateKind, setCandidateKind] = useState<SourceKind>('手动')
  const [unclassified, classify] = useState<VisionItem>()
  const camera = useRef<HTMLInputElement>(null)
  const gallery = useRef<HTMLInputElement>(null)
  const caps = useCapabilities()
  const current = useRef<Item | undefined>(item)
  const selection = useRef<{ base: Item; applied?: Item } | undefined>(undefined)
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
    const same =
      !!item.source.sku && matchVariant(p.variants, item) === n && item.category === value.category
    select(n)
    setItem({
      ...value,
      ...(same
        ? {
            fit: item.fit,
            evidence: item.evidence,
            price: item.price ?? value.price,
            care: item.care,
            material: item.material || value.material,
            walk: item.walk,
            rain: item.rain,
            cut: item.cut,
            warmth: item.warmth,
            scenes: item.scenes,
          }
        : {}),
      id: item.id,
      status: item.status,
      reference: item.reference,
      photo: item.photo,
      source: {
        ...value.source,
        photoKind: item.source.photoKind,
        photoAt: item.source.photoAt,
        ...(same
          ? {
              fitQuote: item.source.fitQuote,
              fitAt: item.source.fitAt,
              fitKind: item.source.fitKind,
              proofs: [...new Set([...(item.source.proofs ?? []), item.source.kind])],
            }
          : {}),
      },
    })
  }
  function resetCandidates() {
    selection.current = undefined
    classify(undefined)
    show([])
    setRegion('')
  }
  async function read(address = url) {
    const checked = secureUrl.safeParse(address.trim())
    if (!checked.success) {
      fail('请输入以 https:// 开头的商品详情页网址。')
      return
    }
    wait(true)
    fail('')
    explain('')
    setProduct(undefined)
    resetCandidates()
    try {
      const result = await readProduct(checked.data)
      if (!stillCurrent()) return
      setProduct(result)
      setUrl(result.url)
      if (updating && address.trim() === item.source.url) {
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
        const match = matchVariant(result.variants, item)
        const needChoice =
          (result.variants.length > 1 || !!item.source.sku) && match < 0 && result.variants.length > 0
        if (needChoice) {
          select(-1)
          explain(
            item.source.sku
              ? '没能对上原款号。确定要换成这里的款式吗？'
              : '这件有几种选择，你看中的是哪一款？',
          )
        } else {
          applyProduct(result, Math.max(0, match))
          explain('已从官网带回这件的资料。')
        }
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
    resetCandidates()
    preview('')
    setSwatch('')
    try {
      const { image, color } = await preparePhoto(file)
      if (!stillCurrent()) return
      preview(image)
      setSwatch(color)
      if (kind === '自动判断') {
        explain('')
        return
      }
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
  function applyVision(result: VisionItem, origin = candidateKind, selected = false) {
    if (!item.name && !result.category) {
      const category = readDescription(result.name ?? '')?.category
      if (!category) {
        classify(result)
        explain('')
        return
      }
      result = { ...result, category }
    }
    classify(undefined)
    const changeSize =
      selected &&
      result.size &&
      result.size !== item.size &&
      !item.source.verified &&
      !item.source.url &&
      item.evidence === '图像推测'
    const original =
      selected && origin !== '尺码表' && selection.current?.applied === item ? selection.current.base : item
    const base: Item =
      changeSize && original === item
        ? {
            ...item,
            size: result.size || '',
            fit: { method: '未知', shoulderType: '未知' },
            source: { ...item.source, fitKind: undefined, fitAt: undefined, fitQuote: undefined },
          }
        : original
    const next = itemFromReading(base, result, origin, !base.name && !base.source.verified)
    const attached = !!photo && origin === '单品照' && !next.photo && !result.crop
    if (attached && kind === '单品照') {
      next.photo = photo
      next.source = { ...next.source, photoKind: origin, photoAt: new Date().toISOString() }
    }
    if (selection.current) selection.current.applied = next
    setItem(next)
    if (result.size && base.size && base.size !== result.size && result.fit) {
      explain('这行的尺码和你选的不一样，先保留原来的尺寸。')
    } else if (item.evidence === '本人实测' && result.fit) explain('已保留你亲手量的尺寸。')
  }
  function offer(items: VisionItem[], origin: SourceKind) {
    selection.current = items.length > 1 ? { base: item } : undefined
    classify(undefined)
    setCandidateKind(origin)
    show(items)
    const bySize = item.size ? items.filter((i) => i.size?.toLowerCase() === item.size.toLowerCase()) : []
    if (items.length === 1) applyVision(items[0], origin)
    else if (origin === '尺码表' && bySize.length === 1) applyVision(bySize[0], origin)
    else if (onBatch && (origin === '穿搭照' || origin === '手动' || origin === '单品照')) {
      onBatch(items.map((v) => itemFromReading(newItem(), v, origin)))
    }
  }
  function attach(image: string, origin: SourceKind) {
    const now = new Date().toISOString()
    setItem({
      ...item,
      photo: image,
      source: {
        ...item.source,
        ...(!item.source.url && item.source.kind === '手动' ? { kind: origin, at: now } : {}),
        photoAt: now,
        photoKind: origin,
      },
    })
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
      const origin = kind === '自动判断' ? (result.kind ?? (shopping ? '商品截图' : '穿搭照')) : kind
      const items = result.items.filter(
        (row) =>
          row.name ||
          row.category ||
          row.fit ||
          row.size ||
          row.brand ||
          row.material ||
          row.care ||
          row.sku ||
          row.price !== undefined,
      )
      if (!items.length) {
        explain('这张图里没看清衣物。试试拍近一点，或用一句话描述。')
        return
      }
      const area = items.length === 1 ? items[0].crop : undefined
      const crop = area ? await cropGarment(photo, area) : undefined
      if (!stillCurrent()) return
      setRegion(crop ?? '')
      explain(items.length > 1 ? '看看哪些是你想要的。' : '资料已整理好，有不对的地方可以改。')
      offer(items, origin)
      onProof?.(origin, result.note || '已从图片读取，待核对')
    } catch (e) {
      fail(e instanceof Error ? e.message : '无法识别，请手动填写。')
    } finally {
      wait(false)
    }
  }
  function changeMode(next: '照片' | '官网') {
    setMode(next === mode ? undefined : next)
    resetCandidates()
    fail('')
    explain('')
  }
  return (
    <div className="stack tight">
      <div className="row entry-actions">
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
      {!mode && (
        <QuickEntry
          provider={caps?.assistant ? caps.provider : undefined}
          disabled={busy}
          shopping={shopping}
          link={(address) => {
            setUrl(address)
            setMode('官网')
            void read(address)
          }}
          apply={(items, conditions) => {
            if (!stillCurrent()) return
            fail('')
            explain('')
            offer(items, '手动')
            onConditions?.(conditions)
          }}
        />
      )}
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
            <button
              type="button"
              className="btn primary"
              disabled={busy || !url.trim()}
              onClick={() => read()}
            >
              {busy ? '读取中…' : updating ? '更新官网图集' : '读取商品'}
            </button>
            <button type="button" className="link" disabled={busy || !url.trim()} onClick={saveLink}>
              仅保留链接
            </button>
          </div>
          {product && (
            <ProductGallery
              item={item}
              setItem={setItem}
              product={product}
              variant={variant}
              updating={!!updating}
              selectVariant={(index) => applyProduct(product, index)}
            />
          )}
        </div>
      )}
      {mode === '照片' && (
        <div className="inset stack tight">
          <Choice
            label="图片用途"
            options={photoInputs}
            value={kind}
            onChange={(v) => {
              choose(v)
              preview('')
              resetCandidates()
              explain('')
              fail('')
            }}
          />
          <small>
            {kind === '单品照' ? '确认入橱后保留单品照。' : '先在本机预览，不用人像量体。'}支持
            JPG、PNG、WebP，最大 12 MB。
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
              {region && (
                <div className="row crop-preview">
                  <img src={region} alt="单品裁剪预览" />
                  <button
                    type="button"
                    className="btn"
                    disabled={busy || item.photo === region}
                    onClick={() => attach(region, '单品照')}
                  >
                    {item.photo === region ? '已选用裁剪图' : '只保留这张裁剪图'}
                  </button>
                </div>
              )}
              {kind !== '单品照' && !region && (
                <Check
                  label="同意将这张图片随单品保存在本机（可能含人像）"
                  checked={item.photo === photo}
                  onChange={(save) =>
                    save
                      ? attach(
                          photo,
                          kind === '自动判断'
                            ? candidateKind === '手动'
                              ? '穿搭照'
                              : candidateKind
                            : kind,
                        )
                      : setItem({
                          ...item,
                          photo: undefined,
                          source: {
                            ...item.source,
                            photoAt: undefined,
                            photoKind: undefined,
                          },
                        })
                  }
                />
              )}
              {caps?.assistant ? (
                <>
                  <small>
                    同意后把当前压缩图、用途和目标尺码交给 {caps.provider} 识别，衣序服务端不留图。
                  </small>
                  <button type="button" className="btn primary" disabled={busy} onClick={recognize}>
                    {busy ? '识别中…' : '同意并在线识别'}
                  </button>
                </>
              ) : (
                <small>本机模式 · 图片不会发送到模型服务。</small>
              )}
              {(!item.name || !item.color) &&
                !candidates.length &&
                (kind === '自动判断' || kind === '单品照') && (
                  <div className="stack tight">
                    <small>在本机选品类并保留照片，主色暂按{swatch}。请确认不含隐私信息。</small>
                    <div className="chips">
                      {categories.map((category) => (
                        <button
                          type="button"
                          key={category}
                          disabled={busy}
                          onClick={() => {
                            const now = new Date().toISOString()
                            const next = itemFromReading(
                              item,
                              { category, name: category, color: swatch },
                              '单品照',
                            )
                            setItem({
                              ...next,
                              photo,
                              source: { ...next.source, photoKind: '单品照', photoAt: now },
                            })
                            explain('主色来自照片中央，如有偏差可以改。')
                          }}
                        >
                          {category}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
            </>
          )}
        </div>
      )}
      {candidates.length > 1 && (
        <div className="chips">
          {candidates.map((v, i) => (
            <button
              key={[v.name, i].join('-')}
              type="button"
              onClick={() => applyVision(v, candidateKind, true)}
            >
              {[v.name || v.category || `款式 ${i + 1}`, v.size, v.color].filter(Boolean).join(' ')}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {unclassified && (
        <div className="stack tight inset">
          <strong>这是哪类衣物的资料？</strong>
          <div className="chips">
            {categories.map((category) => (
              <button
                type="button"
                key={category}
                onClick={() => applyVision({ ...unclassified, category })}
              >
                {category}
              </button>
            ))}
          </div>
        </div>
      )}
      {note && (
        <p className="muted" role="status">
          {note}
        </p>
      )}
      <SourceDetails
        item={item}
        setItem={setItem}
        brand={!!caps?.brand}
        explain={explain}
        onRemovePhoto={() => {
          preview('')
          resetCandidates()
        }}
      />
    </div>
  )
}
