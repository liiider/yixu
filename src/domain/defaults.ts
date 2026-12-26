import type {
  Category,
  Context,
  Data,
  Item,
  Preferences,
  Purchase,
  Scene,
  Trip,
  Weather,
} from './schema.ts'

export function localDate(date = new Date()) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
export function addDays(date: string, delta: number) {
  const day = new Date(`${date}T12:00:00`)
  day.setDate(day.getDate() + delta)
  return localDate(day)
}
export const dayLabel = (day: string) => day.slice(5).replace('-', '.')
export function newItem(category: Category = '上装'): Item {
  return {
    id: crypto.randomUUID(),
    name: '',
    color: '',
    category,
    status: '可穿',
    source: { kind: '手动', at: new Date().toISOString() },
    brand: '',
    size: '',
    material: '',
    care: '',
    scenes: [],
    cut: '未指定',
    walk: false,
    rain: false,
    warmth: '适中',
    fit: { method: '未知', shoulderType: '未知' },
    reference: false,
    evidence: '未填写',
  }
}
export function newPurchase(): Purchase {
  return {
    item: newItem(),
    use: '',
    rain: false,
    walk: false,
    motive: '新增用途',
    tested: false,
    proofs: [],
  }
}
export function newTrip(start = localDate()): Trip {
  return {
    city: '',
    start,
    oneShoe: false,
    packed: [],
    omitted: [],
    departed: false,
    changes: 3,
    extraPacked: false,
    days: (['见客', '步行', '休闲'] as const).map((scene) => ({
      scene,
      walk: scene === '步行',
      rain: false,
      source: '待确认',
    })),
  }
}
export const photoDate = '2026-12-26'
function sample(
  art: number,
  category: Category,
  name: string,
  color: string,
  scenes: Scene[],
  props: Partial<Item> = {},
): Item {
  return {
    ...newItem(category),
    name,
    color,
    art,
    scenes,
    id: `basic-${art}`,
    source: { kind: '基础款', at: `${photoDate}T00:00:00.000Z` },
    ...props,
  }
}
// Suggestions are not owned. Only an explicit confirmation creates an item id in the closet.
export const catalog = [
  sample(0, '外套', '短外套', '炭灰', ['通勤', '见客'], { warmth: '保暖' }),
  sample(1, '上装', '灰针织', '浅灰', ['通勤', '聚餐'], { warmth: '保暖' }),
  sample(2, '下装', '牛仔裤', '靛蓝', ['通勤', '休闲']),
  sample(3, '鞋履', '德训鞋', '灰白', ['通勤', '休闲', '步行'], { walk: true }),
  sample(4, '外套', '长风衣', '驼色', ['约会', '见客', '聚餐']),
  sample(5, '上装', '高领衫', '象牙白', ['约会', '见客', '聚餐'], { warmth: '保暖' }),
  sample(6, '下装', '西装裤', '深咖', ['约会', '见客', '聚餐']),
  sample(7, '鞋履', '乐福鞋', '黑色', ['约会', '见客', '聚餐']),
  sample(8, '外套', '防雨夹克', '橄榄绿', ['休闲', '步行'], { rain: true }),
  sample(9, '上装', '条纹衫', '米白藏青', ['休闲', '步行']),
  sample(10, '下装', '休闲裤', '沙色', ['休闲', '步行'], { cut: '宽松' }),
  sample(11, '鞋履', '跑鞋', '银灰', ['休闲', '步行'], { walk: true }),
  sample(12, '外套', '羽绒服', '藏青', ['通勤', '步行', '休闲'], { warmth: '很厚' }),
  sample(13, '上装', '白衬衫', '白色', ['通勤', '见客'], { warmth: '轻薄' }),
  sample(14, '上装', '深色 T 恤', '黑色', ['休闲', '步行'], { warmth: '轻薄' }),
  sample(15, '连体装', '连衣裙', '浅蓝', ['约会', '休闲'], { warmth: '轻薄' }),
]
export const isSample = (item: Item) => item.id.startsWith('basic-')
export function confirmBasic(item: Item, id: string = crypto.randomUUID()): Item {
  return { ...item, id, source: { ...item.source, at: new Date().toISOString(), verified: true } }
}
export function initialData(): Data {
  return {
    version: 1,
    items: [],
    profile: {
      name: '',
      body: {},
      consent: false,
      personalized: true,
      excluded: [],
      thermal: '正常',
      length: '',
      space: '',
      sleeve: '',
      shoulderEase: '',
      waistEase: '',
      preferences: {},
    },
    weather: { city: '上海', date: localDate(), temp: 13, rain: false, source: '示例' },
  }
}
export function preferences(data: Data, scene: Scene | '旅行', force = false): Preferences {
  return (
    (data.profile.personalized || force ? data.profile.preferences[scene] : undefined) ?? {
      styles: [],
      colors: '',
      cut: '未指定',
      walk: false,
      layering: false,
      sensitivity: '',
      easyCare: false,
    }
  )
}
export function initialContext(data: Data, weather: Weather = data.weather): Context {
  const date = localDate()
  const fresh = weather.date === date
  return {
    ...weather,
    date,
    source: fresh || weather.source === '示例' ? weather.source : '待更新',
    scene: '通勤',
    walk: false,
    cold: false,
  }
}
