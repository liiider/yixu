import { MapPin, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { addDays, localDate } from '../domain/defaults'
import { choose } from '../domain/outfit'
import { scenes, weatherSchema, type Context } from '../domain/schema'
import { onTrip, tripContext } from '../domain/travel'
import { getWeather, locateOnce } from '../services/weather'
import { useStore } from '../state'
import { Check, Choice, Field, Segment, Sheet, Text } from './controls'

export function WeatherSheet() {
  const { ctx, data, trip, look, update, close, go } = useStore()
  const [draft, set] = useState(ctx)
  const [raw, temp] = useState(String(ctx.temp))
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const today = localDate()
  function patch(delta: Partial<Context>) {
    set((v) => ({ ...v, ...delta }))
  }
  function manual(delta: Partial<Context>) {
    patch({ ...delta, source: '手动', updated: undefined, auto: false })
  }
  async function fetchForecast(locate = false) {
    wait(true)
    fail('')
    try {
      const point = locate ? await locateOnce() : undefined
      const city = locate ? '当前位置' : draft.city.trim()
      const result = (await getWeather(city, point)).find((w) => w.date === draft.date)
      if (!result) throw new Error('无预报')
      patch({ ...result, auto: locate ? false : draft.auto })
      temp(String(result.temp))
    } catch {
      fail('未能获取天气。可以在下方手填城市、温度与降雨。')
    } finally {
      wait(false)
    }
  }
  const sameDayLocks = ctx.date === draft.date && look.locks.length > 0
  function apply(keepLocks: boolean) {
    const weather = weatherSchema.safeParse({
      ...draft,
      temp: Number(raw),
      auto: Boolean(draft.auto && draft.city !== '当前位置' && !ctx.restricted),
    })
    if (!weather.success || !raw.trim()) {
      fail('请检查城市和温度（−75 至 60 °C）。')
      return
    }
    const next = {
      ...draft,
      ...weather.data,
      wish: sameDayLocks && keepLocks && ctx.scene === draft.scene ? draft.wish : undefined,
    }
    const locked =
      sameDayLocks && keepLocks
        ? { keep: look.pieces.filter((i) => look.locks.includes(i.id)), locks: look.locks }
        : {}
    if (onTrip(trip, next.date)) {
      const days = trip.days.map((day, i) =>
        tripContext(trip, i).date === next.date
          ? {
              ...day,
              scene: next.scene,
              temp: next.temp,
              rain: next.rain,
              walk: next.walk,
              source: next.source === '预报' ? ('预报' as const) : ('手动' as const),
              updated: next.updated,
            }
          : day,
      )
      const route = { ...trip, days }
      const actual = tripContext(
        route,
        days.findIndex((_, i) => tripContext(route, i).date === next.date),
      )
      update(
        { ctx: actual, trip: route, look: choose({ ...data, trip: route }, actual, locked) },
        '已更新当日搭配',
        true,
      )
    } else {
      const daily = { ...next, travel: false, restricted: false }
      update(
        { data: { ...data, weather: weather.data }, ctx: daily, look: choose(data, daily, locked) },
        '已更新当日搭配',
        true,
      )
    }
    go('今日')
    close()
  }
  return (
    <Sheet
      title="天气与场合"
      footer={
        <>
          <button
            className={sameDayLocks ? 'btn' : 'btn primary'}
            type="button"
            disabled={busy}
            onClick={() => apply(false)}
          >
            开始新搭配
          </button>
          {sameDayLocks && (
            <button className="btn primary" type="button" disabled={busy} onClick={() => apply(true)}>
              保留锁定并更新
            </button>
          )}
        </>
      }
    >
      <div className="stack">
        <Segment
          options={['今天', '明天']}
          value={draft.date === today ? '今天' : '明天'}
          label="日期"
          onChange={(day) => {
            if (!busy) manual({ date: day === '今天' ? today : addDays(today, 1) })
          }}
        />
        <Text
          label="城市"
          value={draft.city}
          onChange={(city) => manual({ city })}
          limit={40}
          disabled={busy || Boolean(ctx.restricted)}
        />
        <p className="muted">
          查询时仅向 Open-Meteo
          提交城市名或约到两位小数的坐标。定位仅本次使用，不保存坐标。今天显示当前气温，其他日期为最高温。
        </p>
        <div className="row">
          <button
            className="btn"
            type="button"
            disabled={busy || !draft.city.trim() || draft.city === '当前位置'}
            onClick={() => fetchForecast()}
          >
            <RefreshCw />
            {busy ? '查询中…' : '更新天气'}
          </button>
          {!ctx.restricted && (
            <button className="btn" type="button" disabled={busy} onClick={() => fetchForecast(true)}>
              <MapPin />
              定位一次
            </button>
          )}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {!ctx.restricted && draft.city !== '当前位置' && draft.source === '预报' && (
          <Check
            label="打开应用时按城市更新天气（间隔 3 小时，不再定位）"
            checked={Boolean(draft.auto)}
            onChange={(auto) => patch({ auto })}
          />
        )}
        <div className="pair">
          <Field label="温度 °C">
            <input
              type="number"
              min={-75}
              max={60}
              value={raw}
              onChange={(e) => {
                temp(e.target.value)
                manual({})
              }}
            />
          </Field>
          <Choice
            label="天气"
            options={['无雨雪', '有雨雪']}
            value={draft.rain ? '有雨雪' : '无雨雪'}
            onChange={(v) => manual({ rain: v === '有雨雪' })}
          />
        </div>
        <small>
          {draft.date} · {draft.source}
          {draft.updated
            ? ` · 更新于 ${new Date(draft.updated).toLocaleString('zh-CN', { hour12: false })}`
            : ' · 请核对温度'}{' '}
          ·{' '}
          <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
            Open-Meteo
          </a>
        </small>
        <Choice label="场合" options={scenes} value={draft.scene} onChange={(scene) => patch({ scene })} />
        <div className="row">
          <Check label="走路多" checked={draft.walk} onChange={(walk) => patch({ walk })} />
          <Check label="室内冷" checked={draft.cold} onChange={(cold) => patch({ cold })} />
        </div>
        {look.locks.length > 0 && <small>开始新的搭配会解除本轮锁定。</small>}
      </div>
    </Sheet>
  )
}
