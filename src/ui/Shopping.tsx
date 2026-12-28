import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, Plus, RotateCcw } from 'lucide-react'
import { newItem, newPurchase, preferences } from '../domain/defaults'
import {
  categories,
  itemSchema,
  measureLabels,
  scenes,
  type Category,
  type Measure,
  type Scene,
} from '../domain/schema'
import { analyze, cost, gap } from '../domain/shopping'
import { saveItem } from '../domain/wardrobe'
import { useStore } from '../state'
import { Garment, ItemLine } from './art'
import { Check, Choice, Field, NumberField, PageHead, Sheet } from './controls'
import { ItemFields, MethodQuestion } from './Fields'
import { InputSources } from './InputSources'

export function Shopping() {
  const { purchase: draft, ctx, data, patchPurchase, open, update } = useStore()
  const purchase = { ...draft, use: draft.use || ctx.scene }
  const { item } = purchase
  const refs = data.items.filter(
    (i) => i.category === item.category && !['已退货', '待收货'].includes(i.status),
  )
  const orders = data.items.filter((i) => i.status === '待收货')
  const [error, fail] = useState('')
  const result = analyze(data, purchase)
  const ready = !!item.name.trim()
  const target = { ...item, color: item.color.trim() || '颜色待确认' }
  const reveal = useRef(false)
  useLayoutEffect(() => {
    if (!reveal.current || !item.name.trim()) return
    reveal.current = false
    const section = document.getElementById('decision')
    if (section && section.getBoundingClientRect().top > window.innerHeight * 0.4) {
      section.scrollIntoView({ block: 'start', behavior: 'instant' })
      section.focus({ preventScroll: true })
    }
  }, [item])
  function clear() {
    update({ purchase: newPurchase() })
    fail('')
  }
  function order() {
    const parsed = itemSchema.safeParse({
      ...target,
      status: '待收货',
      reference: false,
      source: {
        ...item.source,
        verified: true,
        proofs: [...new Set([...(item.source.proofs ?? []), ...purchase.proofs.map((p) => p.kind)])].filter(
          (k) => k !== item.source.kind,
        ),
      },
    })
    if (data.items.length >= 1000) {
      fail('本机衣橱已满，请先合并重复单品。')
      return
    }
    if (!parsed.success) {
      fail('还有一处商品资料没看清，展开资料就能改。')
      return
    }
    update(
      { data: saveItem(data, parsed.data), purchase: newPurchase() },
      '已记录待收货，确认留下前不参与搭配',
      true,
    )
    fail('')
  }
  const ref = result.ref
  return (
    <main className="page">
      <PageHead title="买不买" kicker="02 / Consider">
        <button type="button" className="btn" onClick={() => open({ type: 'gap' })}>
          我缺什么
        </button>
      </PageHead>
      <div className="columns">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            if (!itemSchema.safeParse(target).success) {
              fail(ready ? '商品资料好像有一处不太对，展开看看。' : '先让我看看你喜欢的那件。')
              return
            }
            fail('')
            patchPurchase({ compared: true, use: purchase.use })
            document.getElementById('decision')?.scrollIntoView({ block: 'start', behavior: 'instant' })
          }}
        >
          <div className="split">
            <h3>{ready ? '再看一眼细节' : '看上哪件了？'}</h3>
            {(ready || draft.use || item.photo || item.source.url) && (
              <button type="button" className="link" onClick={clear}>
                <RotateCcw />
                换件商品
              </button>
            )}
          </div>
          <InputSources
            key={item.id}
            shopping
            item={item}
            onConditions={(conditions) => patchPurchase(conditions)}
            setItem={(value) => {
              reveal.current =
                !!value.name.trim() && (!item.name || item.name !== value.name || item.fit !== value.fit)
              fail('')
              patchPurchase({
                item: value,
                compared: !!value.name.trim(),
                use: draft.use || ctx.scene,
                tested: false,
                referenceId: value.category === item.category ? purchase.referenceId : undefined,
              })
            }}
            onProof={(kind, detail) =>
              patchPurchase((old) => ({
                proofs: [...old.proofs.filter((i) => i.kind !== kind), { kind, detail }],
              }))
            }
          />
          <details>
            <summary>{ready ? '修改商品资料' : '手动填写商品资料'}</summary>
            <div className="stack">
              <ItemFields
                shopping
                item={item}
                setItem={(value) =>
                  patchPurchase({
                    item: value,
                    referenceId: value.category === item.category ? purchase.referenceId : undefined,
                    tested: false,
                  })
                }
              />
            </div>
          </details>
          <details>
            <summary>
              想穿去{purchase.use}
              {purchase.budget !== undefined ? ` · 预算 ¥${purchase.budget}` : ' · 调整场合和预算'}
            </summary>
            <div className="stack">
              <div className="pair">
                <Choice
                  label="预期用途"
                  options={scenes}
                  value={purchase.use}
                  onChange={(use) => patchPurchase({ use })}
                />
                <NumberField
                  label="本次预算 ¥"
                  value={purchase.budget}
                  placeholder={String(preferences(data, purchase.use || '通勤').budget ?? '选填')}
                  onChange={(budget) => patchPurchase({ budget })}
                />
                <Choice
                  label="购买目的"
                  options={['新增用途', '更新旧衣', '单纯喜欢']}
                  value={purchase.motive}
                  onChange={(motive) => patchPurchase({ motive })}
                />
                <Field label="同类合身参照">
                  <select
                    value={ref?.id ?? ''}
                    onChange={(e) => patchPurchase({ referenceId: e.target.value || undefined })}
                  >
                    <option value="">自动匹配</option>
                    {refs.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} {i.size}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="row">
                <Check
                  label="需要久走"
                  checked={purchase.walk}
                  onChange={(walk) => patchPurchase({ walk })}
                />
                <Check
                  label="需要防雨"
                  checked={purchase.rain}
                  onChange={(rain) => patchPurchase({ rain })}
                />
              </div>
              <Check
                label="已试穿目标尺码，确认合身和活动空间"
                checked={purchase.tested}
                onChange={(tested) => patchPurchase({ tested })}
              />
            </div>
          </details>
          {ready && (
            <button className="btn primary full" type="submit">
              对比这件商品 <ArrowRight />
            </button>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </form>
        <section className="decision" id="decision" aria-label="买前判断" tabIndex={-1}>
          {item.name || item.photo || item.source.imageUrl ? (
            <div className="decision-product">
              <div>
                <Garment item={item} />
              </div>
              <div>
                <span className="overline">{item.brand || item.category}</span>
                <h3>{item.name || '款式待确认'}</h3>
                <small>
                  {[item.color, item.size, item.price === undefined ? undefined : `¥${item.price}`]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
            </div>
          ) : (
            <div className="decision-empty">
              <div>
                <Garment item={{ ...item, art: 4 }} />
              </div>
            </div>
          )}
          {!ready ? (
            <div className="stack tight">
              <h3>明天就想穿它出门吗？</h3>
              <p>发一张商品截图，或粘贴官网链接。我帮你看看，家里哪几件能和它一起穿。</p>
            </div>
          ) : (
            <div className="stack">
              <div aria-live="polite">
                <div className="overline">{purchase.use} · 买前判断</div>
                <h2>{result.verdict}</h2>
              </div>
              <div className="stack tight">
                {result.notes.map((s) => (
                  <p key={s}>{s}</p>
                ))}
              </div>
              <div className="fitting-note">
                <h3>{purchase.tested ? '试穿合身' : '试穿时，感受一下'}</h3>
                <p>{purchase.tested ? '最重要的一点，你自己穿着觉得自在。' : result.feeling}</p>
                <button
                  type="button"
                  className="link"
                  aria-pressed={purchase.tested}
                  onClick={() => patchPurchase({ tested: !purchase.tested })}
                >
                  {purchase.tested ? '还要再试' : '试过了，穿着舒服'}
                </button>
              </div>
              <MethodQuestion
                key={item.id}
                item={item}
                setItem={(next) => patchPurchase({ item: next, compared: true })}
              />
              {result.alternative && purchase.use && (
                <div>
                  <h3>已有替代</h3>
                  <ItemLine
                    item={result.alternative}
                    onClick={() =>
                      open({
                        type: 'item',
                        item: result.alternative as NonNullable<typeof result.alternative>,
                        detail: true,
                      })
                    }
                  />
                </div>
              )}
              {!!result.paired.length && (
                <div>
                  <h3>可以一起穿</h3>
                  {result.paired.map((i) => (
                    <ItemLine
                      key={i.id}
                      item={i}
                      onClick={() => open({ type: 'item', item: i, detail: true })}
                    />
                  ))}
                </div>
              )}
              <details>
                <summary>查看尺寸依据</summary>
                <section className="stack tight">
                  <div className="split">
                    <h3>合身对照</h3>
                    <button
                      type="button"
                      className="link"
                      onClick={() =>
                        open({
                          type: 'edit',
                          item: { ...newItem(item.category), reference: true },
                          reference: true,
                          target: 'purchase',
                        })
                      }
                    >
                      <Plus />
                      补充旧衣
                    </button>
                  </div>
                  {ref && (
                    <small>
                      与 {ref.name} 比较 · {ref.fit.method} · {ref.evidence}
                    </small>
                  )}
                  {item.source.fitQuote && (
                    <small>
                      {item.source.fitKind} · 识别摘录　{item.source.fitQuote}
                    </small>
                  )}
                  {!!Object.keys(result.fit.diff).length && (
                    <dl className="spec">
                      {Object.entries(result.fit.diff).map(([k, value]) => (
                        <div key={k}>
                          <dt>
                            {item.fit.method === '平铺宽度'
                              ? measureLabels[k as Measure].replace('围', '宽')
                              : measureLabels[k as Measure]}
                          </dt>
                          <dd>
                            {value === 0 ? '相同' : `${(value > 0 ? '多 ' : '少 ') + Math.abs(value)} cm`}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  )}
                  {!!result.fit.missing.length && (
                    <p className="muted">待确认 · {result.fit.missing.join('、')}</p>
                  )}
                  {result.allowance.length > 0 && <p>按本人净尺寸估算 · {result.allowance.join('，')}</p>}
                  {data.profile.personalized && (
                    <small>
                      {[
                        data.profile.shoulderEase,
                        data.profile.waistEase,
                        data.profile.space,
                        data.profile.length,
                        data.profile.sleeve,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  )}
                </section>
              </details>
              <details>
                <summary>成分、护理与来源</summary>
                <div className="stack">
                  <div>
                    <h3>成分与护理</h3>
                    <p>
                      {item.material || '标签成分未知'} · {item.care || '洗护要求未知'}
                    </p>
                    <small>检查内侧缝线，试穿时留意摩擦感。照片不足以判断起球和耐穿程度。</small>
                  </div>
                  <div className="stack tight">
                    <h3>信息来源</h3>
                    <small>
                      {item.evidence} · {item.source.kind}
                    </small>
                    {purchase.proofs.map((p) => (
                      <small key={p.kind}>
                        {p.kind} · {p.detail}
                      </small>
                    ))}
                  </div>
                </div>
              </details>
              {item.price !== undefined && (
                <details>
                  <summary>购前每次成本估算</summary>
                  <div className="stack tight">
                    {[10, 30, 60].map((n) => (
                      <p className="split" key={n}>
                        <span>假设使用 {n} 次</span>
                        <strong>¥{cost(item.price, n)} / 次</strong>
                      </p>
                    ))}
                    <small>仅按购买价除以假设使用次数，未计入洗护、维修等费用。</small>
                  </div>
                </details>
              )}
              {purchase.compared && item.name && purchase.use && (
                <button type="button" className="btn full" onClick={order}>
                  已下单，加入待收货
                </button>
              )}
            </div>
          )}
        </section>
      </div>
      {!!orders.length && (
        <section className="block">
          <h3>待收货</h3>
          {orders.map((i) => (
            <ItemLine item={i} key={i.id} onClick={() => open({ type: 'item', item: i, detail: true })} />
          ))}
        </section>
      )}
    </main>
  )
}

export function GapSheet() {
  const { data, ctx, patchPurchase, purchase, open, close } = useStore()
  const [category, kind] = useState<Category>(purchase.item.category)
  const [scene, change] = useState<Scene>(purchase.use || ctx.scene)
  const [walk, setWalk] = useState(purchase.walk)
  const [rain, setRain] = useState(purchase.rain)
  const [budget, setBudget] = useState(purchase.budget)
  const [complete, ack] = useState(false)
  return (
    <Sheet
      title="衣橱还缺什么"
      footer={
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            patchPurchase({
              use: scene,
              budget,
              walk,
              rain,
              item: purchase.item.name ? purchase.item : newItem(category),
            })
            close()
          }}
        >
          用这些条件比较商品
        </button>
      }
    >
      <div className="stack">
        <div className="pair">
          <Choice label="想补的品类" options={categories} value={category} onChange={kind} />
          <Choice label="具体用途" options={scenes} value={scene} onChange={change} />
        </div>
        <NumberField label="预算上限 ¥" value={budget} onChange={setBudget} />
        <div className="row">
          <Check label="走路多" checked={walk} onChange={setWalk} />
          <Check label="需要防雨" checked={rain} onChange={setRain} />
        </div>
        <Check label="已核对这个品类，没有遗漏的旧衣" checked={complete} onChange={ack} />
        <p className="note">{gap(data, category, { ...ctx, scene, walk, rain }, complete, budget)}</p>
        <button
          type="button"
          className="btn"
          onClick={() => open({ type: 'edit', item: newItem(category) })}
        >
          补录已有单品
        </button>
      </div>
    </Sheet>
  )
}
