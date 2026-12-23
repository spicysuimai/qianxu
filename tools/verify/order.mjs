/** Standalone order3 implementation for the offline reader. No application imports. */
import { createHash } from 'node:crypto'

const H = (input) => createHash('sha256').update(JSON.stringify(input)).digest('hex')
const requireThat = (pass, message) => {
  if (!pass) throw new Error(message)
}
const gcd = (a, b) => (b === 0n ? a : gcd(b, a % b))
const scores = { E: 0, N: 0, L1: 0, L2: 2, L3: 5, L4: 12, L5: 24, L6: 36, P: 0, R: 0, M: 0, S: 0 }
const source = (tier) => ['R', 'M', 'S'].includes(tier)
const limit = 1n << 256n

function fractions(tickets, seats, mode) {
  const n = BigInt(tickets.length),
    k = BigInt(Math.min(tickets.length, seats))
  if (!n) return { k: 0, D: 1n, parts: [] }
  const r = BigInt(tickets.filter((x) => source(x.tier)).length)
  let W = 0n
  const ids = new Set()
  for (const { ticketId, tier } of tickets) {
    requireThat(
      typeof ticketId === 'string' &&
        /^QX-\d{3}$/.test(ticketId) &&
        ticketId > 'QX-000' &&
        ticketId <= 'QX-300' &&
        !ids.has(ticketId),
      '非法或重复票号'
    )
    ids.add(ticketId)
    requireThat(
      typeof tier === 'string' &&
        Object.hasOwn(scores, tier) &&
        (mode === 'equal' ? tier === 'E' : tier !== 'E' && (10n * k <= n || !['M', 'S', 'P'].includes(tier))),
      '档位不适用于本场'
    )
    W += BigInt(scores[tier])
  }
  const A = 6n * k < 3n * (n - k) ? 6n * k : 3n * (n - k)
  const h = 8n * r < W ? 8n * r : W
  let D = 1n
  const parts = tickets.map(({ ticketId, tier }) => {
    let a = k,
      b = n
    if (h && A && source(tier)) {
      a = 200n * k * r - A * h
      b = 200n * n * r
    } else if (h && A && scores[tier]) {
      a = 200n * k * W + A * h * BigInt(scores[tier])
      b = 200n * n * W
    }
    requireThat(a > 0n && a <= b && 100n * n * a >= 76n * k * b, '概率超出约束')
    const g = gcd(a, b)
    a /= g
    b /= g
    D = (D / gcd(D, b)) * b
    return { ticketId, tier, a, b }
  })
  requireThat(parts.reduce((sum, x) => sum + x.a * (D / x.b), 0n) === k * D, '席位之和不守恒')
  return { k: Number(k), D, parts }
}

export function exactRates(tickets, seats, mode) {
  const { parts } = fractions(tickets, seats, mode)
  return parts.map(({ ticketId, tier, a, b }) => ({
    ticketId,
    tier,
    fraction: String(a) + '/' + String(b),
    rate: Number(a) / Number(b),
  }))
}
export function allocate({ tickets, seats, mode, key }) {
  requireThat(
    Array.isArray(tickets) &&
      tickets.length <= 300 &&
      ['equal', 'care'].includes(mode) &&
      Number.isInteger(seats) &&
      seats >= 1 &&
      seats <= 300 &&
      typeof key === 'string' &&
      /^[0-9a-f]{64}$/.test(key),
    '抽取输入无效'
  )
  const { parts, D, k } = fractions(
    [...tickets].sort((a, b) => (a.ticketId < b.ticketId ? -1 : 1)),
    seats,
    mode
  )
  const rejects = { pool: 0, offset: 0, win: 0, wait: 0 }
  const swaps = { pool: [], win: [], wait: [] }
  function integer(purpose, step, m) {
    requireThat(m > 0n && m <= limit, '抽取上界无效')
    if (m === 1n) return 0n
    const stop = limit - (limit % m)
    for (let attempt = 0; attempt < 4096; attempt++) {
      const bits = BigInt('0x' + H(['qx/rng/3', key, purpose, step, attempt]))
      if (bits < stop) return bits % m
      rejects[purpose]++
    }
    throw new Error('拒绝次数超过核验预算')
  }
  function mix(items, domain) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Number(integer(domain, items.length - 1 - i, BigInt(i + 1)))
      swaps[domain].push({ i, j })
      ;[items[i], items[j]] = [items[j], items[i]]
    }
  }
  mix(parts, 'pool')
  const U = integer('offset', 0, D)
  const points = Array.from({ length: k }, (_, i) => U + BigInt(i) * D)
  const win = [],
    wait = []
  let cursor = 0n
  const intervals = parts.map(({ ticketId, tier, a, b }) => {
    const width = a * (D / b),
      left = cursor,
      right = (cursor += width)
    const point = points[win.length]
    const hit = point != null && point >= left && point < right
    ;(hit ? win : wait).push(ticketId)
    return {
      ticketId,
      tier,
      fraction: String(a) + '/' + String(b),
      width: String(width),
      left: String(left),
      right: String(right),
      point: hit ? String(point) : null,
    }
  })
  requireThat(win.length === k, '命中数量异常')
  mix(win, 'win')
  mix(wait, 'wait')
  return {
    order: win.concat(wait),
    D: String(D),
    U: String(U),
    pool: parts.map((p) => p.ticketId),
    intervals,
    points: points.map(String),
    swaps,
    rejects,
  }
}
