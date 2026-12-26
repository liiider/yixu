import { useState } from 'react'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { localDate, newItem, newPurchase, photoDate, preferences } from '../domain/defaults'
import { choose } from '../domain/outfit'
import { scenes, styles, type Scene } from '../domain/schema'
import { useLibrary } from '../services/api'
import { fromBrand, type BrandLook } from '../services/contracts'
import { useStore } from '../state'
import { LookPhoto, ItemLine } from './art'
import { Choice, Segment, Sheet } from './controls'

export function StylePicker() {
  const { data, ctx, go, update, close } = useStore()
  const [scene, change] = useState<Scene>(ctx.scene)
  const [round, set] = useState(0)
  const [left, right] = [
    [0, 1],
    [1, 2],
    [0, 2],
  ][round]
  function select(ids: number[]) {
    const pref = preferences(data, scene, true)
    const choice = styles.filter((_, i) => ids.includes(i))
    const next = {
      ...data,
      profile: {
        ...data.profile,
        personalized: true,
        preferences: { ...data.profile.preferences, [scene]: { ...pref, styles: choice } },
      },
    }
    const context = { ...ctx, scene }
    update(
      { data: next, ctx: context, look: choose(next, context) },
      choice.length ? '已更新本场景的风格偏好' : '已清除本场景的风格偏好',
      true,
    )
    go('今日')
  }
  return (
    <Sheet title="更喜欢哪套？" wide>
      <div className="stack">
        <Choice label="用于哪个场合" options={scenes} value={scene} onChange={change} />
        <div className="pair style-pair">
          {[left, right].map((n, i) => (
            <button key={n} type="button" onClick={() => select([n])}>
              <span>
                <LookPhoto index={n} />
              </span>
              {i ? '右边' : '左边'} · {styles[n]}
            </button>
          ))}
        </div>
        <div className="pair">
          <button className="btn" type="button" onClick={() => select([left, right])}>
            都喜欢
          </button>
          <button className="btn" type="button" onClick={() => select([])}>
            都不喜欢
          </button>
        </div>
        <div className="split">
          <button type="button" className="link" onClick={() => set((round + 1) % 3)}>
            换一组
          </button>
          <button type="button" className="link" onClick={close}>
            跳过
          </button>
        </div>
        <small>
          选中后会启用个性化，并用现有衣橱重新搭配。可随时在「我的」修改。图为衣序原创 AI 示意 · {photoDate}
          。
        </small>
      </div>
    </Sheet>
  )
}

function CaptionImage({ url, title }: { url: string; title: string }) {
  const [error, fail] = useState(false)
  return error ? (
    <div className="unavailable">
      图片暂不可用
      <br />
      请查看来源
    </div>
  ) : (
    <img src={url} alt={title} loading="lazy" referrerPolicy="no-referrer" onError={() => fail(true)} />
  )
}
function BrandEntry({ entry }: { entry: BrandLook }) {
  const { data, ctx, open, update, go, purchase } = useStore()
  function compare(index: number) {
    const select = () => {
      const item = fromBrand(entry, index)
      update({ purchase: { ...newPurchase(), item, use: entry.scene } })
      go('买不买')
    }
    if (purchase.item.name || purchase.item.photo || purchase.item.source.url || purchase.proofs.length) {
      open({
        type: 'confirm',
        title: '更换比较商品',
        body: '将替换当前正在比较的商品资料，衣橱和待收货单品保持不变。',
        action: '更换商品',
        confirm: select,
      })
    } else select()
  }
  const matching = entry.pieces.flatMap((piece) =>
    data.items.filter(
      (i) =>
        i.source.url === piece.url &&
        i.source.sku === piece.sku &&
        i.color === piece.color &&
        i.category === piece.category &&
        i.status === '可穿',
    ),
  )
  function apply() {
    const next = { ...ctx, scene: entry.scene }
    update({ ctx: next, look: choose(data, next, { keep: matching }) }, '已优先使用衣橱中的同款')
    go('今日')
  }
  return (
    <article className="stack tight">
      <CaptionImage url={entry.image} title={entry.title} />
      <h3>{entry.title}</h3>
      <small>
        <a href={entry.url} rel="noreferrer" target="_blank">
          {entry.author} ↗
        </a>{' '}
        · {entry.license} · 更新 {entry.updated} · 授权至 {entry.expires}
      </small>
      {entry.pieces.map((p, i) => {
        const match = matching.find((m) => m.category === p.category)
        return (
          <div key={p.category} className="lookbook-piece">
            <ItemLine
              item={match ?? fromBrand(entry, i)}
              note={match ? '同款已入橱' : `核对款号 ${p.sku} 并添加`}
              onClick={() =>
                open(
                  match
                    ? { type: 'item', item: match, detail: true }
                    : { type: 'edit', item: fromBrand(entry, i), target: 'brand' },
                )
              }
            />
            {!match && (
              <button
                className="btn"
                type="button"
                aria-label={`比较 ${p.name}`}
                onClick={() => compare(i)}
              >
                买不买
              </button>
            )}
          </div>
        )
      })}
      <button className="btn primary" type="button" disabled={!matching.length} onClick={apply}>
        用已有同款搭配
      </button>
    </article>
  )
}
export function Inspiration({ brand = false }: { brand?: boolean }) {
  const { library, error, loading, refresh } = useLibrary()
  const { ctx, update, go, open, data } = useStore()
  const [tab, set] = useState<'街拍' | '品牌' | '时尚报道'>(brand ? '品牌' : '街拍')
  const available = library?.brand.filter((m) => m.updated <= localDate() && m.expires >= localDate()) ?? []
  function apply(scene: Scene) {
    const next = { ...ctx, scene }
    update({ ctx: next, look: choose(data, next) }, `已按${scene}重搭，仅使用衣橱和待确认基础款`)
    go('今日')
  }
  return (
    <Sheet title="时尚图册" wide>
      <div className="stack">
        <div className="split">
          <Segment label="图册来源" options={['街拍', '品牌', '时尚报道']} value={tab} onChange={set} />
          <button className="icon" type="button" disabled={loading} onClick={refresh} aria-label="更新图册">
            <RefreshCw />
          </button>
        </div>
        <small>
          联网时每 6 小时检查来源。
          {library &&
            (library.stale ? '上次成功更新 ' : '检查于 ') +
              new Date(library.checked).toLocaleString('zh-CN')}
        </small>
        {loading && <p role="status">正在核对最新图册…</p>}
        {error && <p className="note">{error}</p>}
        {!!library?.notices.length && <p className="note">{library.notices.join(' · ')}</p>}
        {tab === '街拍' && (
          <>
            <p className="muted">
              Openverse
              开放授权的街拍参考。标注日期为收录日。外部图片由来源站提供，只有整套款号与颜色一致的品牌图才会用于今日模特展示。
            </p>
            <div className="street-grid">
              {library?.open.map((p) => (
                <article key={p.image}>
                  <a href={p.url} target="_blank" rel="noreferrer">
                    <CaptionImage url={p.image} title={p.title} />
                    {p.title} <ArrowUpRight size={12} />
                  </a>
                  <small>
                    {p.author} ·{' '}
                    <a href={p.licenseUrl} rel="noreferrer" target="_blank">
                      {p.license}
                    </a>
                    <br />
                    {p.date}
                  </small>
                </article>
              ))}
            </div>
            {!loading && !library?.open.length && <small>当前没有可用的授权街拍。</small>}
            <div className="stack tight">
              <h3>用衣橱搭配一个场合</h3>
              <div className="chips">
                {scenes.slice(0, 3).map((s) => (
                  <button type="button" key={s} onClick={() => apply(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        {tab === '品牌' && (
          <>
            <p className="muted">
              从品牌商品页选出你拥有的同款，可分别指定单品图和官网上身参考。保存后会在查看模特时复核原图。
            </p>
            <button
              className="btn primary"
              type="button"
              onClick={() => open({ type: 'edit', item: newItem(), official: true, target: 'brand' })}
            >
              从品牌官网选款
            </button>
            {available.map((m) => (
              <BrandEntry key={m.id} entry={m} />
            ))}
            {!loading && !available.length && <small>暂无可用的授权整套图。仍可导入自己的官网同款。</small>}
          </>
        )}
        {tab === '时尚报道' && (
          <>
            <small>Vogue · 点击前往原文，图片版权归原发布方。</small>
            {library?.articles.map((a) => (
              <a className="feed-row" key={a.url} href={a.url} target="_blank" rel="noreferrer">
                <small>{a.date}</small>
                <span>
                  {a.title} <ArrowUpRight size={14} />
                </span>
              </a>
            ))}
            {!loading && !library?.articles.length && <small>暂时没有可用报道。</small>}
          </>
        )}
        <button className="btn" type="button" onClick={() => open({ type: 'style' })}>
          从本地模特图选择风格
        </button>
      </div>
    </Sheet>
  )
}
