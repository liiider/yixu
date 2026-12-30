import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check as CheckIcon, Plus, RefreshCw, X } from 'lucide-react'
import { addDays, dayLabel, localDate, newItem, newTrip } from '../domain/defaults'
import { scenes, type Item, type Trip } from '../domain/schema'
import { plan, removeFromPacking, onTrip, tripContext } from '../domain/travel'
import { getWeather } from '../services/weather'
import { useStore } from '../state'
import { Garment, Mini } from './art'
import { Check, Choice, NumberField, PageHead, Segment, Text } from './controls'
import { TripBrief } from './TripBrief'

function dayWeather(day: Trip['days'][number], future: boolean) {
  if (day.temp === undefined) return day.rain ? '雨雪 · 气温待确认' : '天气待确认'
  const prefix = day.source === '预报' && future ? '最高 ' : ''
  return [`${prefix}${day.temp} °C`, day.rain ? '雨雪' : '无雨雪', day.source].join(' · ')
}

export function Travel() {
  const { data, trip, update, open, go } = useStore()
  const [loading, busy] = useState(false)
  const [feedback, show] = useState('')
  const latest = useRef<Trip | undefined>(trip)
  useEffect(() => {
    latest.current = trip
    return () => {
      latest.current = undefined
    }
  }, [trip])
  const result = plan(data, trip)
  const sharedIssues =
    result.days.length > 1
      ? result.days[0].issues.filter((issue) => result.days.every((day) => day.issues.includes(issue)))
      : []
  const dayNotes = result.days.map(({ issues }) =>
    issues.filter((issue) => !sharedIssues.includes(issue)).join(' · '),
  )
  const outstanding = result.list.filter((i) => !trip.packed.includes(i.id))
  const today = localDate()
  const last = addDays(trip.start, trip.days.length - 1)
  const ended = today > last
  const active = Boolean(onTrip(trip, today))
  function set(delta: Partial<Trip>, message?: string) {
    update({ trip: { ...trip, ...delta } }, message, Boolean(message))
  }
  function day(index: number, fields: Partial<Trip['days'][number]>) {
    set({ days: trip.days.map((d, i) => (i === index ? { ...d, ...fields } : d)) })
  }
  function resetForecast(days: Trip['days']) {
    return days.map((d) =>
      d.source === '预报'
        ? { ...d, temp: undefined, updated: undefined, rain: false, source: '待确认' as const }
        : d,
    )
  }
  function length(n: number) {
    const days = Array.from({ length: n }, (_, i) => trip.days[i] ?? newTrip().days[i])
    set({ days, changes: n })
  }
  async function fetchForecast() {
    if (!trip.city.trim()) {
      show('请先填目的地')
      return
    }
    busy(true)
    show('')
    try {
      const list = await getWeather(trip.city.trim())
      const current = latest.current
      if (!current || current.city !== trip.city || current.start !== trip.start) return
      let matched = 0
      const days = current.days.map((d, i) => {
        const original = trip.days[i]
        if (
          !original ||
          d.source !== original.source ||
          d.temp !== original.temp ||
          d.rain !== original.rain
        )
          return d
        const w = list.find((f) => f.date === addDays(trip.start, i))
        if (!w) return d
        matched++
        return { ...d, source: '预报' as const, updated: w.updated, temp: w.temp, rain: w.rain }
      })
      const revised = { ...current, days }
      const before = plan(data, current).list
      const added = matched
        ? plan(data, revised).list.filter(
            (i) => !current.packed.includes(i.id) && !before.some((old) => old.id === i.id),
          )
        : []
      if (matched) update({ trip: revised }, '已按新预报重排衣物', true)
      show(
        matched
          ? [
              `已更新 ${matched} 天。`,
              added.length ? `需补带${added.map((i) => i.name).join('、')}。` : '',
              matched < days.length ? '其余日期可手填。' : '',
            ].join('')
          : current.days.some((_, i) => list.some((w) => w.date === addDays(current.start, i)))
            ? '已保留手填天气。'
            : '超出预报范围，可手填天气。',
      )
    } catch {
      show('预报更新失败，已保留原安排。')
    } finally {
      busy(false)
    }
  }
  function packed(id: string, yes: boolean) {
    set({
      packed: yes ? [...new Set([...trip.packed, id])] : trip.packed.filter((p) => p !== id),
      omitted: yes ? trip.omitted.filter((i) => i !== id) : trip.omitted,
    })
  }
  function remove(item: Item) {
    const { next, affected } = removeFromPacking(trip, result, item.id)
    const revised = plan(data, next)
    const substitutes = revised.days
      .filter((d) => affected.includes(d.ctx.date))
      .flatMap((d) => d.look.pieces.filter((i) => i.category === item.category).map((i) => i.name))
    const text =
      affected.map(dayLabel).join('、') +
      ' 受影响。' +
      (substitutes.length ? `可换为${[...new Set(substitutes)].join('、')}` : '暂无合适替代，请调整要求。')
    set(next, text)
    show(text)
  }
  function group(title: string, items: Item[]) {
    if (!items.length) return null
    return (
      <section className="stack tight">
        <h4>
          {title} · {items.length}
        </h4>
        {items.map((item) => (
          <div key={item.id} className="pack-row">
            <Check
              label={item.name}
              checked={trip.packed.includes(item.id)}
              onChange={(v) => packed(item.id, v)}
            />
            <Mini item={item} />
            <button
              type="button"
              aria-label={`移出行李 ${item.name}`}
              className="icon"
              onClick={() => remove(item)}
            >
              <X />
            </button>
          </div>
        ))}
      </section>
    )
  }
  function leave() {
    const index = result.days.findIndex((d) => d.ctx.date === today)
    if (
      index < 0 ||
      !trip.city.trim() ||
      !data.items.some(
        (i) =>
          trip.packed.includes(i.id) &&
          i.status === '可穿' &&
          !data.profile.excluded.includes(i.category) &&
          !trip.omitted.includes(i.id),
      )
    ) {
      show('请在行程日期内确认目的地和已带衣物。')
      return
    }
    const next = { ...trip, departed: true }
    update({ trip: next, ctx: tripContext(next, index) }, '途中只使用确认带上的衣物')
    go('今日')
  }
  function finish() {
    update({ trip: { ...trip, departed: false } }, '已恢复日常衣橱范围')
  }
  return (
    <main className="page">
      <PageHead title="旅行" kicker="03 / Travel">
        <button
          type="button"
          className="btn"
          onClick={() =>
            open({
              type: 'confirm',
              title: '开始新行程',
              body: '新计划会替换当前行程和打包清单，衣橱里的单品会保留。',
              action: '开始新行程',
              confirm: () => {
                update({ trip: newTrip() })
                show('')
              },
            })
          }
        >
          <Plus />
          新行程
        </button>
      </PageHead>
      <div className="journey">
        <section className="stack">
          {!active && (
            <TripBrief
              trip={trip}
              use={(draft) => {
                update({ trip: draft }, '行程已排好', true)
                show('')
              }}
            />
          )}
          <details>
            <summary>目的地、日期和天数</summary>
            <div className="stack">
              <div className="split">
                <h3>停留天数</h3>
                <Segment
                  label="行程天数"
                  value={`${trip.days.length} 天`}
                  options={['1 天', '2 天', '3 天']}
                  onChange={(v) => length(Number(v[0]))}
                />
              </div>
              <div className="pair">
                <Text
                  label="目的地"
                  value={trip.city}
                  onChange={(city) => set({ city, days: resetForecast(trip.days) })}
                  placeholder="例如 杭州"
                  disabled={loading || active}
                />
                <Text
                  label="出发日期"
                  type="date"
                  value={trip.start}
                  onChange={(start) => {
                    if (start) set({ start, days: resetForecast(trip.days) })
                  }}
                  disabled={loading || active}
                />
              </div>
            </div>
          </details>
          <h3>
            {active
              ? '旅途中'
              : ended
                ? '行程已结束'
                : trip.city
                  ? trip.city +
                    ' · ' +
                    dayLabel(trip.start) +
                    (trip.days.length > 1 ? ` – ${dayLabel(last)}` : '')
                  : '行程示例'}
          </h3>
          <div className="split">
            <Check label="只带一双鞋" checked={trip.oneShoe} onChange={(oneShoe) => set({ oneShoe })} />
            <button
              type="button"
              className="btn"
              disabled={loading || !trip.city.trim()}
              onClick={fetchForecast}
            >
              <RefreshCw />
              {loading ? '查询中…' : '更新预报'}
            </button>
          </div>
          {trip.city.trim() && (
            <small>
              仅向{' '}
              <a href="https://open-meteo.com/" rel="noreferrer" target="_blank">
                Open-Meteo
              </a>{' '}
              发送目的地
            </small>
          )}
          {feedback && (
            <p role="status" className="note">
              {feedback}
            </p>
          )}
          {sharedIssues.length > 0 && <p className="muted">全程{sharedIssues.join(' · ')}</p>}
          {result.days.map(({ ctx, look }, i) => (
            <div key={ctx.date} className="trip-day stack">
              <details>
                <summary>
                  <h3>
                    {dayLabel(ctx.date)}　{ctx.scene}
                    {ctx.walk && ctx.scene !== '步行' && ' · 走路多'}
                    <small>{dayWeather(trip.days[i], ctx.date > today)}</small>
                    <span className="sr">调整活动和天气</span>
                  </h3>
                </summary>
                <div className="row trip-fields">
                  <Choice
                    label="主要活动"
                    options={scenes}
                    value={ctx.scene}
                    onChange={(scene) => day(i, { scene, walk: scene === '步行' })}
                  />
                  <NumberField
                    label="温度 °C"
                    value={trip.days[i].temp}
                    min={-75}
                    max={60}
                    placeholder="待确认"
                    onChange={(temp) => {
                      if (temp === undefined || (temp >= -75 && temp <= 60))
                        day(i, { temp, source: temp === undefined ? '待确认' : '手动' })
                    }}
                  />
                  <Check
                    label="走路多"
                    checked={ctx.walk}
                    onChange={(walk) =>
                      day(i, { walk, scene: !walk && ctx.scene === '步行' ? '休闲' : ctx.scene })
                    }
                  />
                  <Check
                    label="雨雪"
                    checked={ctx.rain}
                    onChange={(rain) =>
                      day(i, { rain, source: trip.days[i].temp === undefined ? '待确认' : '手动' })
                    }
                  />
                </div>
              </details>
              {!!look.pieces.length && (
                <div className="day-look">
                  {look.pieces.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => open({ type: 'item', item, detail: true })}
                    >
                      <div>
                        <Garment item={item} />
                      </div>
                      <span>{item.name}</span>
                    </button>
                  ))}
                </div>
              )}
              {dayNotes[i] && <p className="muted">{dayNotes[i]}</p>}
            </div>
          ))}
        </section>
        <aside className="packing stack">
          <div className="split">
            <h3>打包清单</h3>
            <small>
              已带 {trip.packed.filter((id) => result.list.some((i) => i.id === id)).length} /{' '}
              {result.list.length}
            </small>
          </div>
          {group('出发当天穿', result.worn)}
          {group('装进行李箱', result.luggage)}
          {!!outstanding.length && !active && !ended && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                set(
                  { packed: [...new Set([...trip.packed, ...outstanding.map((i) => i.id)])] },
                  '清单上的衣物已全部确认',
                )
              }}
            >
              确认带齐 {result.list.length} 件
            </button>
          )}
          <div className="pair">
            <NumberField
              label="贴身换洗（套）"
              value={trip.changes}
              min={0}
              max={14}
              step={1}
              onChange={(v) => {
                if (v !== undefined && Number.isInteger(v) && v >= 0 && v <= 14) set({ changes: v })
              }}
            />
            <Check
              label="已备换洗"
              checked={trip.extraPacked}
              onChange={(extraPacked) => set({ extraPacked })}
            />
          </div>
          <details>
            <summary>额外衣物</summary>
            <div className="stack tight">
              {data.items
                .filter((i) => i.status === '可穿' && !result.list.some((x) => x.id === i.id))
                .map((i) => (
                  <Check
                    key={i.id}
                    label={i.name + (trip.omitted.includes(i.id) ? ' · 已移出' : '')}
                    checked={trip.packed.includes(i.id)}
                    onChange={(v) => packed(i.id, v)}
                  />
                ))}
              <button
                className="btn"
                type="button"
                onClick={() => open({ type: 'edit', item: newItem(), target: 'travel' })}
              >
                <Plus />
                拍照或添加已带衣物
              </button>
            </div>
          </details>
          {!!trip.omitted.length && (
            <button
              type="button"
              className="link"
              onClick={() => {
                set({ omitted: [] })
                show('')
              }}
            >
              恢复可选的 {trip.omitted.length} 件单品
            </button>
          )}
          {trip.oneShoe && result.days.some((d) => d.issues.some((s) => s.includes('一双鞋'))) && (
            <button className="btn" type="button" onClick={() => set({ oneShoe: false })}>
              放宽为多双鞋
            </button>
          )}
          {!ended &&
            (active ? (
              <button className="btn primary" type="button" onClick={finish}>
                <CheckIcon />
                结束行程
              </button>
            ) : (
              <button className="btn primary" type="button" onClick={leave}>
                已出发，只用已带衣物 <ArrowRight />
              </button>
            ))}
          <small>{ended ? '已恢复日常衣橱' : '行程结束后自动恢复日常衣橱'}</small>
        </aside>
      </div>
    </main>
  )
}
