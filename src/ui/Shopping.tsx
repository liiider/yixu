import { useState } from 'react'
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
import { analyze, checks, cost, gap } from '../domain/shopping'
import { saveItem } from '../domain/wardrobe'
import { useStore } from '../state'
import { Garment, ItemLine } from './art'
import { Check, Choice, Field, NumberField, PageHead, Sheet } from './controls'
import { ItemFields } from './Fields'
import { InputSources } from './InputSources'

export function Shopping() {
  const { purchase, data, patchPurchase, open, update } = useStore()
  const { item } = purchase
  const refs = data.items.filter(
    (i) => i.category === item.category && !['已退货', '待收货'].includes(i.status),
  )
  const orders = data.items.filter((i) => i.status === '待收货')
  const [error, fail] = useState('')
  const result = analyze(data, purchase)
  function clear() {
    update({ purchase: newPurchase() })
    fail('')
  }
  function order() {
    const parsed = itemSchema.safeParse({
      ...item,
      status: '待收货',
      reference: false,
      source: {
        ...item.source,
        verified: true,
        proofs: purchase.proofs.map((p) => p.kind).filter((k) => k !== item.source.kind),
      },
    })
    if (data.items.length >= 1000) {
      fail('本机衣橱已满，请先合并重复单品。')
      return
    }
    if (!parsed.success || !purchase.use) {
      fail('请先确认商品名称、目标颜色和用途。')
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
            if (!itemSchema.safeParse(item).success || !purchase.use) {
              fail('请先确认名称、目标颜色和用途。')
              return
            }
            fail('')
            patchPurchase({ compared: true })
            document.getElementById('decision')?.scrollIntoView({ block: 'start', behavior: 'instant' })
          }}
        >
          <div className="split">
            <h3>目标商品</h3>
            <button type="button" className="link" onClick={clear}>
              <RotateCcw />
              换件商品
            </button>
          </div>
          <InputSources
            key={item.id}
            shopping
            item={item}
            setItem={(value) =>
              patchPurchase({
                item: value,
                tested: false,
                referenceId: value.category === item.category ? purchase.referenceId : undefined,
              })
            }
            onProof={(kind, detail) =>
              patchPurchase((old) => ({
                proofs: [...old.proofs.filter((i) => i.kind !== kind), { kind, detail }],
              }))
            }
          />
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
          <div className="pair">
            <Choice
              label="预期用途"
              options={scenes}
              optional="选择场合"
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
            <Check label="需要久走" checked={purchase.walk} onChange={(walk) => patchPurchase({ walk })} />
            <Check label="需要防雨" checked={purchase.rain} onChange={(rain) => patchPurchase({ rain })} />
          </div>
          <Check
            label="已试穿目标尺码，确认合身和活动空间"
            checked={purchase.tested}
            onChange={(tested) => patchPurchase({ tested })}
          />
          <button className="btn primary full" type="submit">
            对比这件商品 <ArrowRight />
          </button>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </form>
        <section className="decision" id="decision">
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
          <div className="stack">
            <div>
              <div className="overline">买前判断</div>
              <h2>{result.verdict}</h2>
            </div>
            <div className="stack tight">
              {result.notes.map((s) => (
                <p key={s}>{s}</p>
              ))}
            </div>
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
            {item.name && purchase.use && (
              <div>
                <h3>可以一起穿</h3>
                {result.paired.map((i) => (
                  <ItemLine
                    key={i.id}
                    item={i}
                    onClick={() => open({ type: 'item', item: i, detail: true })}
                  />
                ))}
                {!result.paired.length && <p className="muted">还没有足够的同场景单品。</p>}
              </div>
            )}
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
              <p className="note">{checks[item.category]}</p>
            </section>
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
