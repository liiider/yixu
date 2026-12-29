import { scenes, type Purchase } from './schema'

export function yuanBudget(raw: string) {
  const text = raw.normalize('NFKC').replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1')
  if ((text.match(/预算/g) ?? []).length !== 1) return
  const found = text.match(
    /预算(?:是|为|在|上限|不超过|最多)?\s*(?:¥|人民币|CNY|RMB)?\s*(\d{1,8}(?:\.\d{1,2})?)(?![.\d])/i,
  )
  if (!found) return
  const tail = text.slice((found.index ?? 0) + found[0].length)
  if (
    /^\s*(?:美元|美金|日元|港元|港币|台币|欧元|韩元|JPY|USD|HKD|EUR|\$|€|万|千|百|[.,]\d|元?\s*(?:到|至|或|[-~–—])\s*[¥\d])/i.test(
      tail,
    )
  )
    return
  const amount = Number(found[1])
  return amount <= 10_000_000 ? amount : undefined
}
// Purchase intent describes the outing, never proof a product is suitable for it.
export function shoppingConditions(text: string): Partial<Purchase> {
  const budget = yuanBudget(text)
  const ctx = text.replace(
    /(?:不需要|不用|无需|不想|不打算|不必|别|并非|不是)(?:去|考虑)?(?:防雨|久走|走路多|替换旧衣|更新旧衣|换掉旧衣|走一整天|见客户|上班|通勤|约会|见客|聚餐|休闲|步行)/g,
    '',
  )
  const use = scenes.filter(
    (s) =>
      ctx.includes(s) ||
      (s === '通勤' && /上班/.test(ctx)) ||
      (s === '见客' && /见客户|开会/.test(ctx)) ||
      (s === '休闲' && /周末/.test(ctx)),
  )
  const replace = /换掉旧衣|更新旧衣|替换旧衣|替换旧的|替换原来|换掉旧的|换掉原来/.test(ctx)
  const like = /单纯喜欢|就是喜欢|纯粹喜欢/.test(ctx)
  return {
    ...(use.length === 1 ? { use: use[0] } : {}),
    ...(budget !== undefined ? { budget } : {}),
    ...(/久走|走路多|走一整天|要走很多路/.test(ctx) ? { walk: true } : {}),
    ...(/要防雨|下雨天|雨天|有雨/.test(ctx) ? { rain: true } : {}),
    ...(replace !== like ? { motive: replace ? ('更新旧衣' as const) : ('单纯喜欢' as const) } : {}),
  }
}
