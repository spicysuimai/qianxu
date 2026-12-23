/**
 * Signed rule focus8-v3 and order3, for trusted, already settled records.
 * Private participation history stops at tierFor. Public draws depend only
 * on the sealed ticket list, seats, mode and the verified 32-byte key.
 */
import crypto from 'node:crypto'

const MAX = 300
const SPACE = 1n << 256n
const CLAIMS = [0, 2, 5, 12, 24, 36]
const CARE = new Set(['N','R','L1','L2','L3','L4','L5','L6'])
const RARE = new Set(['M','S','P'])
const DONORS = new Set(['R','M','S'])

function requireValue(ok, message) {
  if (!ok) throw new TypeError(message)
}

function count(value) {
  return Number.isInteger(value) && value >= 1 && value <= MAX
}

function record(value, names) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).length === names.length
    && names.every(name => Object.hasOwn(value, name))
}

function checkRule(mode, seats) {
  requireValue(mode === 'equal' || mode === 'care', '无效分配模式')
  requireValue(count(seats), '名额须为 1 至 300 的整数')
}

function gcd(a, b) {
  while (b !== 0n) [a, b] = [b, a % b]
  return a
}

function reduce(a, b) {
  const g = gcd(a, b)
  return [a / g, b / g]
}

// Only this branch consults the opportunity window. Do not skip a historical
// barrier, even if an earlier record could fit the remaining budget.
function opportunity(history) {
  let sum = 0n, den = 1n, wins = 0, inHalf = false, length = 0, half = 0
  const first = Math.max(0, history.length - 100)
  for (let i = history.length - 1; i >= first; --i) {
    const { seats, n, won } = history[i]
    if (10 * seats > n) break
    const next = sum * BigInt(n) + den * BigInt(seats)
    const divisor = den * BigInt(n)
    if (next > divisor) break
    ;[sum, den] = reduce(next, divisor)
    length++
    if(sum*2n<=den)half++
    if(won){wins++;inHalf ||= sum*2n<=den}
  }
  return {sum,den,wins,inHalf,length,half}
}
function rareTier(history,points){
  const {sum,den,wins,inHalf}=opportunity(history)
  if(wins>=2)return 'M'
  if (wins) return inHalf ? 'S' : 'P'
  const cap = sum * 4n < den ? 5 : sum * 2n < den ? 12 : 36
  return 'L' + (1 + CLAIMS.indexOf(Math.min(points, cap)))
}

export function tierFor({ history, mode, n, seats }) {
  checkRule(mode, seats)
  requireValue(count(n), '分档所需的有效人数无效')
  requireValue(Array.isArray(history), '缺少已结算参场历史')
  // Validate the whole record before any E/N/R shortcut, even beyond the window.
  for (const item of history) {
    requireValue(record(item, ['seats','n','won']) && count(item.seats) && count(item.n)
      && typeof item.won === 'boolean' && (item.seats < item.n || item.won),
    '参场历史缺失、字段不合法或全中场记录冲突')
  }
  if (mode === 'equal') return 'E'
  if (!history.length) return 'N'
  if (history.at(-1).won) return 'R'

  let misses = 1
  while (misses < CLAIMS.length && misses < history.length && !history.at(-1 - misses).won) misses++
  if (10 * seats > n) return 'L' + misses
  return rareTier(history, CLAIMS[misses - 1])
}

function pointsFor(tier) {
  return tier.startsWith('L') ? CLAIMS[Number(tier[1]) - 1] : 0
}

// Compute one reduced rational per tier. D includes only denominators of
// present tiers. The Number projection is never fed back into order3.
function plan({ tickets, seats, mode }) {
  checkRule(mode, seats)
  requireValue(Array.isArray(tickets) && tickets.length <= MAX, '票池必须为至多 300 张的数组')
  const n = tickets.length, k = Math.min(n, seats)
  const tiers = new Map()
  let donors = 0, total = 0
  for (const ticket of tickets) {
    requireValue(record(ticket, ['ticketId','tier']), '每张票仅允许票号和档位')
    const { ticketId, tier } = ticket
    requireValue(typeof ticketId === 'string' && /^QX-[0-9]{3}$/.test(ticketId)
      && ticketId > 'QX-000' && ticketId <= 'QX-300', '无效匿名票号')
    requireValue(!tiers.has(ticketId), '匿名票号重复')
    requireValue(mode === 'equal' ? tier === 'E'
      : CARE.has(tier) || (10 * k <= n && RARE.has(tier)), '分配模式、名额比例与档位不匹配')
    tiers.set(ticketId, tier)
    if (DONORS.has(tier)) donors++
    total += pointsFor(tier)
  }

  const A = BigInt(Math.min(6 * k, 3 * (n - k)))
  const H = BigInt(Math.min(8 * donors, total))
  const N = BigInt(n), K = BigInt(k)
  let D = 1n
  const fractions = new Map()
  for (const tier of new Set(tiers.values())) {
    const source = DONORS.has(tier)
    const score = pointsFor(tier)
    let num = K, den = N
    if (H && (source || score)) {
      // π = k/n + A·H·(-1/r or s/W)/(200n)
      const scale = 200n * BigInt(source ? donors : total)
      num = K * scale + A * H * BigInt(source ? -1 : score)
      den = N * scale
    }
    requireValue(num <= den && 100n * num * N >= 76n * K * den, '单票概率越界')
    if (!source && !score) requireValue(num * N === K * den, '等权机会不守恒')
    const fraction = reduce(num, den)
    fractions.set(tier, fraction)
    D = D / gcd(D, fraction[1]) * fraction[1]
  }
  const byId = new Map()
  let sum = 0n
  for (const [ticketId, tier] of tiers) {
    const [num, den] = fractions.get(tier)
    const width = num * (D / den)
    sum += width
    byId.set(ticketId, { tier, num, den, width })
  }
  requireValue(sum === K * D && D <= SPACE, '票池总宽与名额不一致')
  return { k, byId, D }
}

/** Private, read-only explanations. Only released to the authenticated
 * participant after full publication. None of these values seed the draw. */
export function ownChance(input,id,history){
  const row=plan(input).byId.get(id),n=input.tickets.length
  requireValue(row&&tierFor({history,n,mode:input.mode,seats:input.seats})===row.tier,'本票历史与封存档位不符')
  const {num,den}=row,base=reduce(BigInt(Math.min(n,input.seats)),BigInt(n))
  const fraction=(a,b)=>b===1n?String(a):a+'/'+b
  const miss=history.findLastIndex(item=>item.won)
  const value={fraction:fraction(num,den),equal:fraction(...base),deltaPp:
    Number((100n*(num*base[1]-den*base[0])))/Number(den*base[1]),
    probability:String(Number(num)/Number(den)),misses:input.mode==='care'?history.length-1-miss:null,
    window:null}
  if(input.mode==='care'&&10*input.seats<=n){
    const w=opportunity(history)
    value.window={length:w.length,half:w.half,won:w.wins,opportunity:fraction(w.sum,w.den)}
  }
  return value
}

export function probabilities(input) {
  const { byId } = plan(input)
  return Object.fromEntries(Array.from(byId, ([id, { num, den }]) => [id, Number(num) / Number(den)]))
}

function drawInteger(key, purpose, step, m, rejects) {
  if (m === 1n) return 0n
  const limit = SPACE - SPACE % m
  for (let attempt = 0; Number.isSafeInteger(attempt); attempt++) {
    const message = JSON.stringify(['qx/rng/3', key, purpose, step, attempt])
    const x = BigInt('0x' + crypto.createHash('sha256').update(message, 'utf8').digest('hex'))
    if (x < limit) return x % m
    requireValue(Number.isSafeInteger(++rejects[purpose]), '拒绝计数超出安全范围')
  }
  throw new RangeError('随机取样重试次数溢出')
}

export function allocate(input) {
  const { key } = input
  requireValue(typeof key === 'string' && /^[0-9a-f]{64}$/.test(key), '抽取键须为 64 位小写十六进制字符串')
  const { k, byId, D } = plan(input)
  const swaps = { pool: [], win: [], wait: [] }
  const rejects = { pool: 0, offset: 0, win: 0, wait: 0 }
  function shuffle(ids, purpose) {
    for (let i = ids.length - 1; i > 0; --i) {
      const step = ids.length - 1 - i
      const j = Number(drawInteger(key, purpose, step, BigInt(i + 1), rejects))
      swaps[purpose].push({ i, j })
      ;[ids[i], ids[j]] = [ids[j], ids[i]]
    }
  }

  const pool = Array.from(byId.keys()).sort()
  shuffle(pool, 'pool')
  const U = drawInteger(key, 'offset', 0, D, rejects)
  const win = [], wait = [], points = []
  let cursor = 0n, next = U
  const intervals = pool.map(ticketId => {
    const { tier, num, den, width } = byId.get(ticketId)
    const left = cursor
    cursor += width
    let point = null
    if (next < cursor) {
      requireValue(next >= left, '落点遗漏')
      point = String(next)
      points.push(point)
      win.push(ticketId)
      next += D
    } else {
      wait.push(ticketId)
    }
    return {
      ticketId, tier, fraction: num + '/' + den, width: String(width),
      left: String(left), right: String(cursor), point
    }
  })
  requireValue(win.length === k && cursor === BigInt(k) * D, '抽取未覆盖全部名额')
  shuffle(win, 'win')
  shuffle(wait, 'wait')
  return {
    order: [...win, ...wait], D: String(D), U: String(U), pool,
    intervals, points, swaps, rejects
  }
}
