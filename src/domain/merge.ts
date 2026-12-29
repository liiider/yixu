import type { Entry } from './cloud'

// Both the on-device records and the wire records follow a fixed schema.
// Avoid serializing image strings for unchanged records or each field comparison.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const x = a as Record<string, unknown>,
    y = b as Record<string, unknown>
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((key) => same(x[key], y[key]))
}
function combine<T extends Entry>(base: T | undefined, local: T, remote: T) {
  if (!base) return
  const result = { ...remote }
  for (const key of new Set([...Object.keys(base), ...Object.keys(remote), ...Object.keys(local)]) as Set<
    keyof T
  >) {
    if (same(local[key], base[key]) || same(local[key], remote[key])) continue
    if (!same(remote[key], base[key])) return
    result[key] = local[key]
  }
  return result
}

// Three-way merge by stable garment ID. Missing means deletion only for an ID
// actually present at the last successful sync. An edit survives a deletion.
export function mergeClosets<T extends Entry>(base: T[], local: T[], remote: T[]) {
  const before = new Map(base.map((row) => [row.id, row]))
  const here = new Map(local.map((row) => [row.id, row]))
  const there = new Set(remote.map((row) => row.id))
  const items = local.filter((item) => !there.has(item.id) && !same(item, before.get(item.id)))
  let conflicts = 0
  for (const other of remote) {
    const prior = before.get(other.id)
    const current = here.get(other.id)
    if (same(current, prior) || same(current, other)) {
      items.push(other)
      continue
    }
    if (same(other, prior)) {
      if (current) items.push(current)
      continue
    }
    if (!current) {
      items.push(other)
      continue
    }
    const merged = combine(prior, current, other)
    if (merged) {
      items.push(merged)
      continue
    }
    items.push(other)
    // An interrupted response might already have committed this conflict copy.
    if (!remote.some((row) => row.id !== current.id && same({ ...current, id: row.id }, row))) {
      items.push({ ...current, id: crypto.randomUUID() })
      conflicts++
    }
  }
  if (items.length > 1000) throw new Error('两边合起来超过 1000 件。请先整理重复单品，两边的原件都还在。')
  return { items, conflicts }
}
export function sameItems(a: Entry[], b: Entry[]) {
  return same(a, b)
}
