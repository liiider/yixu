import { useEffect, useRef, useState } from 'react'
import type { Look } from '../domain/schema'
import { findMatch, photosFor, verifiedModel } from './contracts'
import { readProduct } from './api'

export interface Reference {
  id: string
  name: string
  url: string
  image: string
  checked: string
}
const period = 6 * 3600 * 1000
export function useOfficial(look: Look) {
  const [refs, set] = useState<Reference[]>([])
  const [failed, notify] = useState<Look['pieces']>([])
  const [busy, wait] = useState(false)
  const reload = useRef<(() => void) | undefined>(undefined)
  useEffect(() => {
    let active = true
    const selected = look.pieces.filter((i) => verifiedModel(i) && i.source.url)
    const changed = look.pieces.filter((i) => i.source.modelUrl && !verifiedModel(i))
    if (!selected.length) {
      set([])
      notify(changed)
      wait(false)
      return
    }
    let checked = 0
    let loading = false
    let generation = 0
    async function verify() {
      if (loading || Date.now() - checked < period) return
      const started = Date.now()
      const currentCheck = ++generation
      loading = true
      wait(true)
      const result = await Promise.allSettled(
        selected.map(async (item) => {
          const image = verifiedModel(item),
            url = item.source.url
          if (!image || !url) throw new Error('无来源')
          const current = await readProduct(url)
          const index = findMatch(current, item)
          if (index < 0 || !photosFor(current, index).includes(image)) throw new Error('款号或图片已变化')
          return { id: item.id, name: item.name, image, url, checked: current.checked }
        }),
      )
      if (active && currentCheck === generation) {
        set(result.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])))
        notify([...changed, ...result.flatMap((r, i) => (r.status === 'rejected' ? [selected[i]] : []))])
        checked = result.every((r) => r.status === 'fulfilled') ? started : 0
        loading = false
        wait(false)
      }
    }
    function onVisible() {
      if (!document.hidden) void verify()
    }
    function onOnline() {
      checked = 0
      onVisible()
    }
    function onOffline() {
      generation++
      loading = false
      checked = 0
      wait(false)
      set([])
      notify([...changed, ...selected])
    }
    reload.current = onOnline
    void verify()
    const interval = setInterval(onVisible, period)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      reload.current = undefined
      clearInterval(interval)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [look])
  return { refs, failed, busy, refresh: () => reload.current?.() }
}
