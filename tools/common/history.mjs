// Offline tier calculation. No application or registry imports.
const ok = (flag, reason) => {
  if (!flag) throw Error(reason)
}
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const natural = (n) => Number.isInteger(n) && n > 0 && n <= 300
const fields = (o, keys) =>
  ok(
    o && typeof o === 'object' && !Array.isArray(o) && equal(Object.keys(o).sort(), keys.split(' ').sort()),
    '材料字段不完整或存在多余字段'
  )
export function expectedTier(history, mode, rare) {
  ok(Array.isArray(history) && history.length <= 100000, '缺参场历史或超出审查预算')
  for (const item of history) {
    fields(item, 'n seats won')
    ok(
      natural(item.n) &&
        natural(item.seats) &&
        typeof item.won === 'boolean' &&
        (item.won || item.n > item.seats),
      '历史缺失或全中场出现未中记录'
    )
  }
  if (mode === 'equal') return 'E'
  if (!history.length) return 'N'
  const past = history.slice().reverse()
  if (past[0].won) return 'R'
  const first = past.findIndex((x) => x.won)
  let level = Math.min(6, first < 0 ? past.length : first)
  if (rare) {
    let top = 0n,
      bottom = 1n,
      wins = 0,
      near = false
    for (const item of past.slice(0, 100)) {
      if (item.seats * 10 > item.n) break
      const next = top * BigInt(item.n) + bottom * BigInt(item.seats)
      if (next > bottom * BigInt(item.n)) break
      top = next
      bottom *= BigInt(item.n)
      if (item.won) {
        wins++
        if (top * 2n <= bottom) near = true
      }
    }
    if (wins >= 2) return 'M'
    if (wins === 1) return near ? 'S' : 'P'
    level = Math.min(level, top * 4n < bottom ? 3 : top * 2n < bottom ? 4 : 6)
  }
  return 'L' + level
}
