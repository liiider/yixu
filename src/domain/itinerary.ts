import { addDays, localDate } from './defaults'
import { tripSchema, type Trip, type Scene } from './schema'
import { itinerarySchema, type Itinerary } from '../services/vision'

const week = '一二三四五六日'
const numberOf = (value: string) =>
  Number(value) || '一二三四五六七八九十'.indexOf(value.replace('两', '二')) + 1
function startDate(text: string, today: string) {
  const exact = text.match(/(?:(\d{4})[年/-])?(\d{1,2})[月/-](\d{1,2})(?:日|号)?/)
  if (exact) {
    const monthDay = `${exact[2].padStart(2, '0')}-${exact[3].padStart(2, '0')}`
    const year = exact[1] ?? String(+today.slice(0, 4) + (monthDay < today.slice(5) ? 1 : 0))
    return `${year}-${monthDay}`
  }
  const relative = text.match(/今天|明天|大后天|后天/)
  if (relative) return addDays(today, ['今天', '明天', '后天', '大后天'].indexOf(relative[0]))
  const weekday = text.match(/(下|这|本)?(?:周|星期)([一二三四五六日天])/)
  if (!weekday) return
  const now = (new Date(`${today}T12:00:00`).getDay() + 6) % 7
  const offset = week.indexOf(weekday[2].replace('天', '日')) - now
  return addDays(today, offset + (weekday[1] === '下' || (!weekday[1] && offset < 0) ? 7 : 0))
}

function activities(text: string) {
  let scene: Scene | undefined
  const walk = /走路多|步行|徒步|逛|暴走|久走|爬山|走很多|走一整天/.test(text)
  if (/见客|客户|开会|商务|会议|拜访|出差/.test(text)) scene = '见客'
  else if (/约会/.test(text)) scene = '约会'
  else if (/聚餐|晚宴|吃饭/.test(text)) scene = '聚餐'
  else if (/上班|通勤/.test(text)) scene = '通勤'
  else if (walk) scene = '步行'
  else if (/休闲|随意|放松|度假/.test(text)) scene = '休闲'
  const rain = /没雨|无雨|不下雨|不会下雨/.test(text)
    ? false
    : /下雨|有雨|雨天|下雪/.test(text)
      ? true
      : undefined
  return { scene, walk: walk || undefined, rain }
}

export function readItinerary(raw: string, today = localDate()): Itinerary | undefined {
  const text = raw.normalize('NFKC').replace(/\s/g, '')
  const start = startDate(text, today)
  const city =
    text.match(
      /(?:前往|飞往|去|到达|到(?!周)|抵达)([\u4e00-\u9fff]{2,9}?)(?=市?(?:出差|旅行|度假|玩|待|住|一|两|二|三|四|五|六|七|八|九|十|\d|[,。;]|见|开会|$))/,
    )?.[1] ?? text.match(/^([\u4e00-\u9fff]{2,6}?)(?:出差|旅行|之行)/)?.[1]
  const count = text.match(/(?<!第|最后)(\d+|[一二两三四五六七八九十])天/)
  const period = text.match(/周([一二三四五六日天])(?:到|至|-)(?:周)?([一二三四五六日天])/)
  const duration = period
    ? ((week.indexOf(period[2].replace('天', '日')) - week.indexOf(period[1].replace('天', '日')) + 7) %
        7) +
      1
    : undefined
  const n = count ? numberOf(count[1]) : duration
  if (n !== undefined && (n < 1 || n > 3)) return
  const markers = [...text.matchAll(/第([一二三四五六七八九十1-9])天|首日|最后一天/g)]
  if (markers.some((m) => m[1] && numberOf(m[1]) > (n ?? 3))) return
  const oneShoe = /(?:只带|就带|只穿|仅带)[一1]双鞋/.test(text) || undefined
  if (!city && !start && !n) return
  const shared = activities(text.slice(0, markers[0]?.index ?? text.length))
  const days = n ? Array.from({ length: n }, () => ({ ...shared })) : undefined
  if (days)
    for (const [i, mark] of markers.entries()) {
      const index = mark[0] === '最后一天' ? days.length - 1 : mark[1] ? numberOf(mark[1]) - 1 : 0
      const at = activities(text.slice(mark.index, markers[i + 1]?.index ?? text.length))
      days[index] = {
        scene: at.scene ?? shared.scene,
        walk: at.walk ?? shared.walk,
        rain: at.rain ?? shared.rain,
      }
    }
  return itinerarySchema.safeParse({ city, start, oneShoe, days }).data
}

// Only return recognized itinerary fields. Never put raw OCR, names, order numbers or addresses in a draft.
export function readTripScreenshot(raw: string, today = localDate()): Itinerary | undefined {
  const lines = raw
    .slice(0, 4000)
    .normalize('NFKC')
    .split(/[\r\n]+/)
    .map((s) => s.replace(/\s/g, ''))
    .filter(
      (s) =>
        s &&
        !/乘客|旅客|乘机人|姓名|联系人|电话|手机|证件|身份证|护照|订单|取票|座位|地址|房号|预订人|发票|付款|下单|邮箱|@|\d{7,}/.test(
          s,
        ),
    )
  const text = lines.join(',').replace(/day([1-9])/gi, '第$1天')
  if (!text) return
  const places = new Set<string>()
  for (const line of lines) {
    const picked = line.match(
      /(?:目的地|到达城市|抵达城市|入住城市|→|->|前往|飞往)[:：]?([\u4e00-\u9fff]{2,8}?)(?:市|站|机场|出差|旅行|之行|[，,|·\d]|$)/,
    )?.[1]
    if (picked) places.add(picked)
  }
  const interval = text.match(
    /(?<!\d)((?:\d{4}[年./-])?\d{1,2}[月./-]\d{1,2}[日号]?)(?:至|到|~|—|–|-)((?:\d{4}[年./-])?(?:\d{1,2}[月./-])?\d{1,2}[日号]?)(?!\d)/,
  )
  let duration: number | undefined
  if (interval) {
    const date = startDate(interval[1].replace(/\./g, '-'), today)
    if (!date) return
    const last = interval[2].replace(/\./g, '-')
    const end = /^\d{1,2}[日号]?$/.test(last)
      ? date.slice(0, 8) + last.replace(/[日号]/g, '').padStart(2, '0')
      : startDate(last, date)
    if (
      !end ||
      !itinerarySchema.safeParse({ start: date }).success ||
      !itinerarySchema.safeParse({ start: end }).success
    )
      return
    duration = [1, 2, 3].find((n) => addDays(date, n - 1) === end)
    if (!duration) return
  }
  const days = [...text.matchAll(/第([一二三四五六七八九十1-9])天/g)].map((m) => numberOf(m[1]))
  const explicit = text.match(/(?<!第|最后)(\d+|[一二两三四五六七八九十])天/)?.[1]
  if (explicit && duration && numberOf(explicit) !== duration) return
  if (!duration && days.length > 1 && days.includes(1)) duration = Math.max(...days)
  const body = text.replace(/(\d)\.(?=\d)/g, '$1-')
  const parsed = readItinerary(duration && !explicit ? `${String(duration)}天,${body}` : body, today)
  const city = places.size === 1 ? [...places][0] : places.size > 1 ? undefined : parsed?.city
  if (!parsed && (!city || interval || days.length || explicit || /\d+[月/-]\d/.test(text))) return
  if (!city && !parsed?.start && !parsed?.days) return
  return itinerarySchema.safeParse({ ...parsed, city }).data
}
export function planDraft(info: Itinerary, trip: Trip): Trip {
  const city = info.city ?? trip.city
  const start = info.start ?? trip.start
  const changed = city !== trip.city || start !== trip.start
  const days = (info.days ?? trip.days.map(() => ({}) as NonNullable<Itinerary['days']>[number])).map(
    (day, i) => {
      const old = changed ? undefined : trip.days[i]
      const scene = day.scene ?? old?.scene ?? '休闲'
      return {
        scene,
        walk: day.walk ?? (scene === '步行' || (!day.scene && !!old?.walk)),
        rain: day.rain ?? old?.rain ?? false,
        source: day.rain !== undefined ? '手动' : (old?.source ?? '待确认'),
        temp: old?.temp,
        updated: day.rain === undefined ? old?.updated : undefined,
      }
    },
  )
  return tripSchema.parse({
    ...trip,
    city,
    start,
    days,
    oneShoe: info.oneShoe ?? trip.oneShoe,
    changes: days.length === trip.days.length ? trip.changes : days.length,
    departed: false,
  })
}
