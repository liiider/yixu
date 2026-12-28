import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { ScanText } from 'lucide-react'
import type { Item } from '../domain/schema'
import type { VisionItem } from '../services/vision'
import { brandKey, colorKey, different } from '../domain/identity'
import { itemFromReading, matchVariant } from '../domain/intake'
import { productShare, safeProductLink } from '../domain/listing'
import { readProduct } from '../services/api'
import { findMatch, photosFor, renewProduct, toProduct, type Product } from '../services/contracts'
import { Text } from './controls'
import type { ItemProps } from './Fields'
import { ProductGallery } from './ProductGallery'

export type ProductActions = { read: (address: string, hint?: VisionItem) => void }
type Props = ItemProps & {
  active: boolean
  ref: Ref<ProductActions>
  busy: boolean
  wait: (flag: boolean) => void
  onFallback: (kind: '照片' | '标题') => void
  onProof?: (name: string) => void
}

function linkedItem(item: Item, url: string, hint?: VisionItem): Item {
  const source =
    item.source.url || item.source.imported
      ? item.source
      : {
          ...item.source,
          kind: '商品链接' as const,
          at: new Date().toISOString(),
          url,
          provider: new URL(url).hostname,
          imported: false,
          proofs:
            item.source.kind === '手动'
              ? item.source.proofs
              : [...new Set([...(item.source.proofs ?? []), item.source.kind])],
        }
  const linked = { ...item, source }
  return hint ? itemFromReading(linked, hint, '商品链接') : linked
}

function productDraft(previous: Item, p: Product, n: number, original: Item) {
  const fresh = toProduct(p, n, -1)
  const old = previous.source
  const conflict =
    !!previous.name &&
    (previous.category !== fresh.category ||
      different(previous.brand, fresh.brand, brandKey) ||
      different(old.sku, fresh.source.sku) ||
      different(previous.color, fresh.color, colorKey) ||
      different(previous.size, fresh.size))
  const same = !!previous.name && !conflict
  if (same)
    return {
      ...previous,
      brand: previous.brand || fresh.brand,
      size: previous.size || fresh.size,
      color: colorKey(previous.color) ? previous.color : fresh.color,
      price: previous.price ?? fresh.price,
      material: previous.material || fresh.material,
      source: {
        ...fresh.source,
        sku: fresh.source.sku || old.sku,
        sharedUrl: old.sharedUrl ?? (old.url !== fresh.source.url && !old.imported ? old.url : undefined),
        proofs: [...new Set([...(old.proofs ?? []), old.kind])].filter(
          (kind) => kind !== '手动' && kind !== fresh.source.kind,
        ),
        fitQuote: old.fitQuote,
        fitAt: old.fitAt,
        fitKind: old.fitKind,
        photoAt: old.photoAt,
        photoKind: old.photoKind,
      },
    }
  return {
    ...fresh,
    id: original.id,
    status: original.status,
    reference: original.reference && !conflict,
    photo: !conflict ? previous.photo : undefined,
    source: {
      ...fresh.source,
      photoKind: !conflict ? old.photoKind : undefined,
      photoAt: !conflict ? old.photoAt : undefined,
    },
  }
}

export function ProductEntry({ item, setItem, ref, active, busy, wait, onFallback, onProof }: Props) {
  const [url, setUrl] = useState(item.source.url ?? '')
  const [product, show] = useState<Product>()
  const [variant, select] = useState(0)
  const [error, fail] = useState('')
  const [message, explain] = useState('')
  const [fallback, showFallback] = useState(false)
  const [hint, setHint] = useState<VisionItem>()
  const latest = useRef<Item | undefined>(item)
  const original = useRef(item)
  useEffect(() => {
    latest.current = item
    return () => {
      latest.current = undefined
    }
  }, [item])
  const updating =
    item.source.kind === '官网' &&
    item.source.imported &&
    url.trim() === item.source.url &&
    item.source.verified

  function apply(p: Product, n: number) {
    select(n)
    setItem(productDraft(original.current, p, n, item))
    const v = p.variants[n]
    const partial = p.basis === 'preview' || !v?.color || !photosFor(p, n).length
    showFallback(partial)
    explain(
      p.basis === 'preview'
        ? '网站只给了预览。截下你选中的款色，就能接着补全。'
        : partial
          ? '有些细节没在商品页里找到，你可以先收下，或再给我一张图。'
          : '已从官网带回这件的资料。',
    )
  }

  async function read(address = url, description?: VisionItem) {
    if (busy) return
    const share = productShare(address)
    const clean = share?.address ?? safeProductLink(address)
    if (!clean) {
      fail('请使用以 https:// 开头的公开商品链接，订单页或登录页请改用截图。')
      showFallback(true)
      return
    }
    const text = description ?? share?.reading
    setHint(text)
    setUrl(clean)
    wait(true)
    show(undefined)
    showFallback(false)
    fail('')
    explain('')
    try {
      const p = await readProduct(clean)
      if (latest.current !== item) {
        if (latest.current) fail('你刚刚改过资料，已保留你的改动。')
        return
      }
      show(p)
      setUrl(p.url)
      if (item.source.verified && item.source.imported && item.source.url === clean) {
        const next = renewProduct(item, p)
        if (!next || p.basis === 'preview') {
          show(undefined)
          showFallback(true)
          fail('原款已无法匹配，已保留本机资料。可以用截图补充。')
          return
        }
        select(findMatch(p, item))
        setItem(next)
        explain(
          `已复核原款，保留了你的实测尺寸、买入价和照片。${item.source.modelUrl && !next.source.modelUrl ? '原来的上身图已失效。' : ''}`,
        )
      } else {
        const previous = text ? itemFromReading(item, text, '商品链接') : item
        original.current = previous
        const match = matchVariant(p.variants, previous)
        const candidate = p.selected ?? 0
        const fallbackVariant = p.variants[candidate]
        const collision =
          !!previous.name &&
          (different(previous.brand, p.brand, brandKey) ||
            previous.category !== toProduct(p, candidate, -1).category ||
            different(previous.color, fallbackVariant?.color, colorKey) ||
            different(previous.size, fallbackVariant?.size))
        const needChoice =
          (p.variants.length > 1 && p.selected === undefined && match < 0) ||
          (!!previous.source.sku && match < 0 && !!fallbackVariant?.sku) ||
          (match < 0 && collision) ||
          different(previous.brand, p.brand, brandKey)
        if (needChoice) {
          select(-1)
          showFallback(true)
          explain(
            collision || previous.source.sku
              ? '资料和原来那件有出入。换款会重填商品资料，请先选款。'
              : '你选的是哪一款？也可以截下已选的颜色和尺码。',
          )
        } else apply(p, match < 0 ? candidate : match)
      }
      onProof?.(p.name)
    } catch (e) {
      if (latest.current !== item) return
      fail(e instanceof Error ? e.message : '这个网页暂时读不了。')
      showFallback(true)
      if (text) setItem(linkedItem(item, clean, text))
    } finally {
      wait(false)
    }
  }
  useImperativeHandle(ref, () => ({ read }))

  function attach(kind?: '照片' | '标题') {
    const clean = safeProductLink(url)
    if (clean && item.source.url !== clean) {
      if (!item.source.url) setItem(linkedItem(item, clean, hint))
      else if (!kind) {
        fail('已保留原来的商品来源，读取新款后再选择。')
        return
      }
    } else if (!clean && !kind) {
      fail('请粘贴公开的 HTTPS 商品网址。')
      return
    }
    if (kind) onFallback(kind)
    else {
      if (clean) setUrl(clean)
      fail('')
      showFallback(true)
      explain('已附上来源。再给我一张商品图，或粘贴标题就好。')
    }
  }
  if (!active) return null
  return (
    <div className="inset stack tight">
      <Text
        label="品牌官网商品页"
        value={url}
        limit={2048}
        placeholder="https://"
        disabled={busy}
        onChange={(value) => {
          setUrl(value)
          show(undefined)
          setHint(undefined)
          showFallback(false)
          fail('')
          explain('')
        }}
      />
      <small>只读取公开商品页，图片从品牌站点加载。请避开订单和登录链接。</small>
      <div className="row">
        <button
          type="button"
          className="btn primary"
          disabled={busy || !url.trim()}
          onClick={() => void read()}
        >
          {busy ? '读取中…' : updating ? '更新官网图集' : '读取商品'}
        </button>
        {!item.source.imported && (
          <button type="button" className="link" disabled={busy || !url.trim()} onClick={() => attach()}>
            仅保留链接
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className={fallback ? 'muted' : 'error'}>
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="muted">
          {message}
        </p>
      )}
      {fallback && (
        <div className="row source-rescue">
          <button type="button" disabled={busy} className="btn" onClick={() => attach('照片')}>
            <ScanText size={16} />
            改用商品截图
          </button>
          <button type="button" disabled={busy} className="link" onClick={() => attach('标题')}>
            粘贴商品标题
          </button>
        </div>
      )}
      {product && (
        <ProductGallery
          item={item}
          setItem={setItem}
          product={product}
          variant={variant}
          updating={!!updating}
          selectVariant={(index) => apply(product, index)}
          unavailable={() => showFallback(true)}
        />
      )}
    </div>
  )
}
