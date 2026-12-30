import {
  createContext,
  useCallback,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { initialContext, initialData, localDate, newPurchase, newTrip } from './domain/defaults'
import { choose, reconcile } from './domain/outfit'
import type { Context, Data, Item, Look, Page, Purchase, Trip } from './domain/schema'
import { onTrip, tripContext } from './domain/travel'
import { ClosetDevice } from './services/device'
import { StaleDevice } from './services/persistence'
import { startDraft, clearDraft, readDraft } from './services/draft'
import { getWeather } from './services/weather'

export type Panel =
  | { type: 'find'; item?: Item }
  | { type: 'item'; item: Item; detail?: boolean }
  | {
      type: 'edit'
      item: Item
      target?: 'travel' | 'purchase' | 'brand'
      reference?: boolean
      official?: boolean
      remaining?: Item[]
    }
  | { type: 'inspiration'; brand?: boolean }
  | { type: 'account'; cloud?: boolean }
  | { type: 'weather' | 'chat' | 'style' | 'gap' | 'basics' | 'reset' | 'overview' }
  | { type: 'confirm'; title: string; body: string; action: string; confirm: () => void }
export interface Session {
  data: Data
  ctx: Context
  look: Look
  purchase: Purchase
  trip: Trip
}
interface View {
  current: Session
  previous?: Session
}
export function createSession(data = initialData(), date = localDate()): Session {
  const trip = data.trip ?? newTrip(date)
  const index = trip.days.findIndex((_, i) => tripContext(trip, i).date === date)
  const ctx = onTrip(data.trip, date) && index >= 0 ? tripContext(trip, index) : initialContext(data)
  return { data, ctx, look: choose(data, ctx), purchase: newPurchase(), trip }
}
export function transition(s: Session, delta: Partial<Session>): Session {
  let data = delta.data ?? s.data
  const trip = delta.trip ?? delta.data?.trip ?? s.trip
  if (delta.trip) data = { ...data, trip }
  let ctx = delta.ctx ?? s.ctx
  const crossing = Boolean(delta.trip) && onTrip(trip, ctx.date) !== Boolean(ctx.restricted)
  if ((crossing || ctx.restricted) && delta.trip && !delta.ctx) {
    const i = trip.days.findIndex((_, i) => tripContext(trip, i).date === ctx.date)
    ctx = onTrip(data.trip, ctx.date) && i >= 0 ? tripContext(trip, i) : initialContext(data)
  }
  const look =
    delta.look ??
    (ctx !== s.ctx ? choose(data, ctx) : data !== s.data ? reconcile(data, ctx, s.look) : s.look)
  return { data, ctx, trip, look, purchase: delta.purchase ?? s.purchase }
}

export function useController() {
  const [view, setView] = useState<View>(() => ({ current: createSession() }))
  const [draft, setDraft] = useState(() => readDraft())
  const pendingEntry = useRef<Item | undefined>(undefined)
  const [page, setPage] = useState<Page>(draft ? '衣橱' : '今日')
  const [panel, setPanel] = useState<Panel | undefined>(() =>
    typeof window !== 'undefined' && !draft && new URLSearchParams(window.location.search).has('looks')
      ? { type: 'find' }
      : undefined,
  )
  const [ready, setReady] = useState(false)
  const [persistent, setPersistent] = useState(false)
  const [saving, setSaving] = useState(false)
  const [warning, setWarning] = useState('')
  const [toast, setToast] = useState<{ text: string; undo: boolean }>()
  const [messages, setMessages] = useState<{ id: number; user: string; answer: string }[]>([])
  const [model, setModel] = useState(false)
  const [revision, setRevision] = useState(0)
  const lastDay = useRef(localDate())
  const saved = useRef<Data | undefined>(undefined)
  const initial = useRef(view.current.data)
  const [loadAttempt, retryLoad] = useState(0)
  const [device] = useState(
    () =>
      new ClosetDevice((data, reason) => {
        saved.current = data
        setSaving(false)
        if (reason === 'switch') {
          pendingEntry.current = undefined
          clearDraft()
          setDraft(undefined)
          setView({ current: createSession(data) })
          setMessages([])
          setRevision((n) => n + 1)
          setPage('今日')
          setPanel(undefined)
          setWarning('')
          setPersistent(true)
        } else {
          setView((old) => ({ current: transition(old.current, { data }) }))
          setPanel((old) => {
            if (old?.type !== 'item') return old
            const item = data.items.find((entry) => entry.id === old.item.id)
            return item ? { ...old, item } : undefined
          })
        }
        setToast(undefined)
        setModel(false)
      }),
  )
  const [cloud, setCloud] = useState(device.status)
  useEffect(() => {
    if (!ready || !persistent) return
    return device.start(() => setCloud(device.status))
  }, [ready, persistent, device])
  const { current: s } = view
  const weather = s.data.weather
  useEffect(() => {
    if (
      !ready ||
      !weather.auto ||
      weather.city === '当前位置' ||
      s.ctx.restricted ||
      s.ctx.date !== localDate()
    )
      return
    let active = true
    let lastRequest = 0
    async function refresh() {
      const now = Date.now()
      const today = localDate()
      const current =
        weather.date === today && weather.updated && now - Date.parse(weather.updated) < 3 * 3600000
      if (current || document.hidden || now - lastRequest < 60000 || weather.date > today) return
      lastRequest = now
      try {
        const forecast = (await getWeather(weather.city)).find((w) => w.date === today)
        if (!forecast) throw new Error('预报暂缺')
        if (!active) return
        setView((old) => {
          const { current: session } = old
          if (session.data.weather !== weather || session.ctx.restricted || session.ctx.date !== today)
            return old
          const data = { ...session.data, weather: { ...forecast, auto: true } }
          const ctx = { ...session.ctx, ...data.weather }
          const locks = session.look.locks
          const look = choose(data, ctx, {
            keep: session.look.pieces.filter((i) => locks.includes(i.id)),
            locks,
          })
          return { current: { ...session, data, ctx, look } }
        })
      } catch {
        if (active)
          setView((old) => ({
            ...old,
            current: { ...old.current, ctx: { ...old.current.ctx, source: '待更新' } },
          }))
      }
    }
    void refresh()
    const timer = setInterval(refresh, 15 * 60000)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [ready, weather, s.ctx.restricted, s.ctx.date])
  useEffect(() => {
    let active = true
    device
      .load(initial.current)
      .then((data) => {
        if (!active) return
        if (data) {
          saved.current = data
          setView({ current: createSession(data) })
          if (loadAttempt > 0) {
            setModel(false)
            setMessages([])
            setToast(undefined)
          }
          const entry = readDraft()
          if (entry && data.items.some((i) => i.id === entry.id)) {
            clearDraft()
            setDraft(undefined)
          }
        }
        setWarning('')
        setPersistent(true)
      })
      .catch(() => {
        if (active) setWarning('无法读取本机资料，当前为临时模式。原有存档未被覆盖。')
      })
      .finally(() => {
        if (active) setReady(true)
      })
    return () => {
      active = false
    }
  }, [loadAttempt, device])
  const persist = useCallback(
    (data: Data) => {
      saved.current = data
      setSaving(true)
      device
        .save(data)
        .then(() => {
          if (pendingEntry.current && data.items.includes(pendingEntry.current)) {
            pendingEntry.current = undefined
            clearDraft()
            setDraft(undefined)
          }
          if (saved.current === data) setWarning('')
        })
        .catch((error: unknown) => {
          if (saved.current === data)
            setWarning(
              error instanceof StaleDevice ? error.message : '本次修改还没存好，请检查浏览器存储空间。',
            )
        })
        .finally(() => {
          if (saved.current === data) setSaving(false)
        })
    },
    [device],
  )
  useLayoutEffect(() => {
    if (!ready || !persistent || saved.current === s.data) return
    persist(s.data)
  }, [ready, persistent, s.data, persist])
  function retryStorage() {
    if (saving || !ready) return
    if (persistent) return persist(s.data)
    const retry = () => {
      setReady(false)
      retryLoad((n) => n + 1)
    }
    if (s.data === initial.current) return retry()
    setPanel({
      type: 'confirm',
      title: '重新读取本机资料',
      body: '如果找回了原存档，将用它替换本次临时修改。取消可以继续保留当前画面。',
      action: '重新读取',
      confirm: retry,
    })
  }
  function forgetDraft() {
    pendingEntry.current = undefined
    const ok = clearDraft()
    setDraft(undefined)
    if (!ok) notify('浏览器限制了暂存操作，关闭标签页可清除。')
  }
  function keepDraft(item: Item) {
    const value = startDraft(item)
    if (!value) return false
    pendingEntry.current = undefined
    setDraft(value)
    setPanel(undefined)
    setPage('衣橱')
    notify('已暂存单品文字，今天可在本标签页继续')
    return true
  }
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(undefined), toast.undo ? 5500 : 3500)
    return () => clearTimeout(id)
  }, [toast])
  useEffect(() => {
    function rollOver() {
      const today = localDate()
      if (today === lastDay.current) return
      lastDay.current = today
      clearDraft()
      setDraft(undefined)
      setMessages([])
      setView((old) => ({
        current: { ...createSession(old.current.data, today), purchase: old.current.purchase },
      }))
      setModel(false)
      setPanel(undefined)
    }
    const timer = setInterval(rollOver, 60_000)
    document.addEventListener('visibilitychange', rollOver)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', rollOver)
    }
  }, [])
  function notify(text: string, undo = false) {
    setToast({ text, undo })
  }
  function update(delta: Partial<Session>, text?: string, undo = false) {
    setView((old) => ({
      current: transition(old.current, delta),
      previous: undo ? old.current : undefined,
    }))
    if (text) notify(text, undo)
    else setToast(undefined)
    if (delta.look || delta.ctx) setModel(false)
  }
  function undo() {
    if (!view.previous) {
      notify('没有可撤销的操作')
      return
    }
    setView({ current: view.previous })
    setModel(false)
    notify('已撤销')
  }
  function patchPurchase(delta: Partial<Purchase> | ((old: Purchase) => Partial<Purchase>)) {
    setView((old) => {
      const prior = old.current.purchase
      const patch = typeof delta === 'function' ? delta(prior) : delta
      return {
        current: {
          ...old.current,
          purchase: {
            ...prior,
            ...(patch.item
              ? { compared: false, acceptedPrice: undefined, concern: undefined, tested: false }
              : {}),
            ...((patch.use && prior.use !== patch.use) || 'budget' in patch
              ? { acceptedPrice: undefined }
              : {}),
            ...patch,
          },
        },
      }
    })
    setToast(undefined)
  }
  function go(to: Page) {
    setPage(to)
    setPanel(undefined)
    setToast((pending) => (pending === toast ? undefined : pending))
    window.scrollTo({ top: 0 })
  }
  function start(item?: Item, context = s.ctx) {
    const ctx = { ...context, wish: undefined }
    const next = choose(s.data, ctx, { keep: item ? [item] : [], locks: item ? [item.id] : [] })
    if (item && !next.pieces.some((i) => i.id === item.id)) {
      notify('这件暂不在可穿范围内')
      return
    }
    update({ ctx, look: next })
    go('今日')
  }
  function replace(data: Data) {
    forgetDraft()
    setView({ current: createSession(data) })
    setMessages([])
    setRevision((n) => n + 1)
    setModel(false)
    setPersistent(true)
    setWarning('')
    go('今日')
  }
  return {
    ...s,
    cloud,
    device,
    page,
    panel,
    ready,
    saving,
    persistent,
    retryStorage,
    draft: pendingEntry.current && s.data.items.includes(pendingEntry.current) ? undefined : draft,
    confirmDraft: (entry: Item | undefined) => {
      pendingEntry.current = entry
    },
    keepDraft,
    forgetDraft,
    warning,
    toast,
    notify,
    update,
    undo,
    patchPurchase,
    canUndo: Boolean(view.previous),
    go,
    start,
    open: setPanel,
    close: () => setPanel(undefined),
    messages,
    setMessages,
    model,
    setModel,
    replace,
    revision,
  }
}
type Controller = ReturnType<typeof useController>
const Store = createContext<Controller | null>(null)
export function Provider({ children, value }: { children: ReactNode; value: Controller }) {
  return <Store.Provider value={value}>{children}</Store.Provider>
}
export function useStore() {
  const current = useContext(Store)
  if (!current) throw new Error('衣序应用尚未初始化')
  return current
}
