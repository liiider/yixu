import { z } from 'zod'
import { localDate } from '../domain/defaults'
import type { Weather } from '../domain/schema'

export interface Coordinates {
  latitude: number
  longitude: number
}
const locations = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
        country: z.string().optional(),
        admin1: z.string().optional(),
      }),
    )
    .optional(),
})
const forecast = z.object({
  daily: z.object({
    time: z.array(z.iso.date()),
    temperature_2m_max: z.array(z.number().nullable()),
    weather_code: z.array(z.number().nullable()),
  }),
  current: z.object({ temperature_2m: z.number(), weather_code: z.number() }).optional(),
})
async function weatherFetch(url: URL) {
  const res = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(10000),
  })
  if (!res.ok) throw new Error('暂时无法获取天气')
  return res.json() as Promise<unknown>
}
export async function findCity(name: string) {
  const city = name.trim().replace(/市$/, '')
  if (city.length < 2) throw new Error('请填写完整城市名')
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.search = new URLSearchParams({ name: city, count: '5', language: 'zh', format: 'json' }).toString()
  const result = locations.parse(await weatherFetch(url))
  if (!result.results?.length) throw new Error('未找到城市，请检查地名或改为手填')
  return result.results.find((r) => r.name.replace(/市$/, '') === city) ?? result.results[0]
}
export function locateOnce() {
  return new Promise<Coordinates>((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('当前浏览器不支持定位'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({ latitude: +p.coords.latitude.toFixed(2), longitude: +p.coords.longitude.toFixed(2) }),
      () => reject(new Error('定位未开启，可手动输入城市')),
      { timeout: 9000, enableHighAccuracy: false, maximumAge: 0 },
    )
  })
}
export function wet(code: number) {
  return code >= 51
}
export async function getWeather(city: string, point?: Coordinates): Promise<Weather[]> {
  const pos = point ?? (await findCity(city))
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.search = new URLSearchParams({
    latitude: String(pos.latitude),
    longitude: String(pos.longitude),
    timezone: 'auto',
    daily: 'weather_code,temperature_2m_max',
    current: 'temperature_2m,weather_code',
    forecast_days: '16',
  }).toString()
  const { daily, current } = forecast.parse(await weatherFetch(url))
  return daily.time.flatMap((date, i) => {
    const temp = date === localDate() && current ? current.temperature_2m : daily.temperature_2m_max[i]
    const code = daily.weather_code[i]
    if (temp == null || code == null || temp < -75 || temp > 60) return []
    return [
      {
        date,
        city,
        temp: Math.round(temp),
        rain: wet(code),
        updated: new Date().toISOString(),
        source: '预报' as const,
      },
    ]
  })
}
