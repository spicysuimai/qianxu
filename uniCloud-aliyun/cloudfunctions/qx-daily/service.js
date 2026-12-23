'use strict'
const { randomBytes } = require('node:crypto')
const { get } = require('node:https')
const {
  hash,
  allocate,
  probabilities,
  tierFor,
  quick,
  verifyBeaconFile,
  roundFor,
  targetAt,
  parseProofJSON,
} = require('./engine.cjs')
const DAY = 86400000
const NEVER = 8640000000000000
const bad = (code, message) => {
  throw Object.assign(new Error(message), { kind: code })
}
function ensure(ok, message = '请核对活动编号和填写内容。', code = 'INVALID') {
  if (!ok) bad(code, message)
}
function fields(o, allowed) {
  ensure(
    o && Object.getPrototypeOf(o) === Object.prototype && Object.keys(o).every((k) => allowed.includes(k))
  )
}
function text(v, max, min = 0) {
  ensure(
    typeof v === 'string' &&
      v.trim().length >= min &&
      v.length <= max &&
      !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(v)
  )
  return v.trim()
}
function roomID(id) {
  ensure(typeof id === 'string' && /^D[A-F0-9]{16}$/.test(id), '请核对日常抽签的 17 位编号。')
  return id
}
function actor(session) {
  ensure(
    typeof session?.uid === 'string' &&
      session.uid.length >= 1 &&
      session.uid.length <= 160 &&
      !session.errCode,
    '请先用微信登录。',
    'AUTH_REQUIRED'
  )
  return hash(['daily/actor/1', session.uid])
}
const compact = (n) => randomBytes(n).toString('hex').toUpperCase()
const key = (db, t) => db.collection('qx-daily-' + t)
async function one(db, t, id) {
  const v = (await key(db, t).doc(id).get()).data
  return Array.isArray(v) ? v[0] : v
}
const add = (db, t, row) => key(db, t).add(row)
const change = (db, t, id, values) => key(db, t).doc(id).update(values)
async function atomic(db, work) {
  for (let attempt = 0; ; attempt++) {
    const tx = await db.startTransaction()
    try {
      const result = await work(tx)
      await tx.commit()
      return result
    } catch (e) {
      try {
        await tx.rollback()
      } catch {}
      if (
        e.kind ||
        attempt >= 3 ||
        !(
          /conflict|duplicate key|transaction aborted|writeconflict|事务冲突|重复键/i.test(e.message || '') ||
          [112, 11000].includes(e.code)
        )
      )
        throw e
      await new Promise((r) => setTimeout(r, 15 * 2 ** attempt + (randomBytes(1)[0] % 30)))
    }
  }
}
const payload = (e) => ({ due: e.due, data: JSON.stringify(e) })
async function load(db, id) {
  const row = await one(db, 'rooms', roomID(id))
  ensure(row, '未找到活动，请核对分享卡或编号。', 'NOT_FOUND')
  const e = JSON.parse(row.data)
  ensure(
    e.id === id && ['daily-v1', 'daily-v2'].includes(e.protocol),
    '活动存档异常，已停止办理。',
    'CONFLICT'
  )
  ensure(
    e.rules === digestRules(e) &&
      e.updated >= e.open &&
      e.updated < e.close &&
      (!modern(e) || validCommitment(e)) &&
      e.seal === sealOf(e) &&
      JSON.stringify(e.roster) === JSON.stringify(roster(e)),
    '名单或规则冲突，已停止办理。请保留之前的凭证。',
    'CONFLICT'
  )
  return e
}
const store = (tx, e) => change(tx, 'rooms', e.id, payload(e))
const active = (e) => e.tickets.filter((t) => t.active)
const full = (e) => ['closed', 'drawn'].includes(e.phase)
const ticketOf = (e, a) => (a ? e.tickets.find((t) => t.actor === a) : undefined)
const toActor = (e, a) => (e.owner === a ? 'host' : ticketOf(e, a) ? 'player' : 'visitor')
const entered = (e, a) => e.owner === a || !!ticketOf(e, a)
const modern = (e) => e.protocol === 'daily-v2'
const seedDigest = (e) => hash(['qx/daily/seed/2', e.id, e.seed])
const rosterDigest = (e) => hash(['qx/daily/list/2', e.id, e.updated, e.roster])
const sealOf = (e) =>
  modern(e)
    ? hash(['qx/daily/seal/2', e.rules, e.seedCommit, e.rosterHash])
    : hash(['qx/daily/list/1', e.rules, e.updated, e.roster])
// Neither the time a request wakes the room nor the timing of a retry
// contributes any entropy. They are recorded separately for audit.
const resultDigest = (e) =>
  hash(['qx/daily/order/2', e.seal, e.beacon.signature, e.order, e.sealedAt, e.drawnAt, e.settle])
function validCommitment(e) {
  if (
    typeof e.seed !== 'string' ||
    !/^[a-f0-9]{64}$/.test(e.seed) ||
    e.seedCommit !== seedDigest(e) ||
    e.rosterHash !== rosterDigest(e) ||
    !Number.isInteger(e.gate) ||
    e.gate < 0 ||
    e.gate > 300 ||
    (e.gate && (e.gate < e.seats || e.tickets.length > e.gate)) ||
    !Number.isSafeInteger(e.plannedSettle) ||
    ![5, 30, 60, 1440, 4320].includes((e.plannedSettle - e.target) / 60000) ||
    e.target !== targetAt(e.close + 120000) ||
    e.round !== roundFor(e.target)
  )
    return false
  if (e.phase === 'sealed' || full(e)) {
    if (!Number.isSafeInteger(e.sealedAt) || e.sealedAt < e.close) return false
  } else if (e.sealedAt) return false
  if (!full(e)) return !e.drawnAt && !e.beacon && e.settle === e.plannedSettle
  return Boolean(
    e.beacon &&
      e.beacon.round === e.round &&
      Number.isSafeInteger(e.drawnAt) &&
      e.drawnAt >= Math.max(e.sealedAt, e.target) &&
      Number.isSafeInteger(e.settle) &&
      e.settle === e.drawnAt + (e.plannedSettle - e.target) &&
      e.orderHash === resultDigest(e)
  )
}
const digestRules = (e) =>
  hash([
    modern(e) ? 'qx/daily/rules/2' : 'qx/daily/rules/1',
    e.id,
    e.series,
    e.prev,
    e.title,
    e.location,
    e.note,
    e.cover,
    e.seats,
    e.mode,
    'focus8-v3',
    'order3',
    e.open,
    e.close,
    e.target,
    modern(e) ? e.plannedSettle : e.settle,
    quick.chainHash,
    e.round,
    ...(modern(e) ? [e.gate, e.seedCommit] : []),
  ])
// The snapshot changes on every accepted entry. It cannot be edited by the host.
// Publication and clock custody remain subject to the platform in this mode.
function roster(e) {
  const list = active(e)
  return list.map((t) => [t.id, list.length >= 10 * e.seats ? t.rare : t.normal])
}
function checkpoint(e, at) {
  e.updated = at
  e.roster = roster(e)
  if (modern(e)) e.rosterHash = rosterDigest(e)
  e.seal = sealOf(e)
}
const inputs = (e) => ({
  mode: e.mode,
  seats: e.seats,
  tickets: e.roster.map(([ticketId, tier]) => ({ ticketId, tier })),
})
const setPhase = (e, name, at) => {
  e.phase = name
  e.due = at
  e.version++
}
function progress(e, now) {
  if (e.phase === 'open' && now >= e.close) {
    if (modern(e)) e.sealedAt = now
    setPhase(e, 'sealed', e.target)
  }
  if (e.phase === 'drawn' && now >= e.settle) setPhase(e, 'closed', NEVER)
}
function confirmBeacon(e, value) {
  const z = verifyBeaconFile(value, e.round)
  const key = modern(e)
    ? hash(['qx/daily/key/2', e.rules, e.seal, e.seed, z])
    : hash(['qx/daily/key/1', e.rules, e.seal, z])
  const { order } = allocate({ ...inputs(e), key })
  return { key, order }
}
function complete(e, beacon, at, draw) {
  ensure(e.phase === 'sealed' && at >= e.target && beacon.round === e.round)
  e.beacon = beacon
  e.order = draw.order
  e.drawnAt = at
  if (modern(e)) {
    ensure(at >= e.sealedAt, '服务时间异常，请稍后重试。', 'RETRYABLE')
    e.settle = at + (e.plannedSettle - e.target)
    e.orderHash = resultDigest(e)
  } else e.orderHash = hash(['qx/daily/order/1', e.seal, draw.key, e.order])
  e.holders = e.order.slice(0, e.seats)
  e.waiting = e.order.slice(e.seats)
  for (const t of active(e)) {
    t.won = e.holders.includes(t.id)
    t.status = t.won ? 'won' : 'waiting'
    t.revision++
  }
  setPhase(e, 'drawn', e.settle)
  progress(e, at)
}
const trusted = [
  'https://api.drand.sh',
  'https://drand.cloudflare.com',
  'https://api2.drand.sh',
  'https://api3.drand.sh',
]
async function receive(url) {
  return new Promise((resolve, reject) => {
    const req = get(url, { headers: { accept: 'application/json' } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume()
        reject(Error('relay'))
        return
      }
      const parts = []
      let size = 0
      res.on('data', (chunk) => {
        size += chunk.length
        if (size > 4096) req.destroy(Error('size'))
        else parts.push(chunk)
      })
      res.on('error', reject)
      res.on('end', () => {
        try {
          resolve(parseProofJSON(Buffer.concat(parts)))
        } catch (e) {
          reject(e)
        }
      })
    })
    const timer = setTimeout(() => req.destroy(Error('timeout')), 3700)
    req.once('close', () => clearTimeout(timer))
    req.once('error', reject)
  })
}
async function fetchRound(round) {
  const jobs = trusted.map(async (base) => {
    const raw = await receive(base + '/' + quick.chainHash + '/public/' + round)
    const file = {
      version: 2,
      chainHash: quick.chainHash,
      scheme: quick.scheme,
      round: raw.round,
      signature: raw.signature,
    }
    const value = verifyBeaconFile(file, round)
    ensure(!('randomness' in raw) || value === raw.randomness)
    return file
  })
  return Promise.any(jobs)
}
async function advance(db, id, clock = Date.now, fetch = fetchRound) {
  let current = await load(db, id)
  if (current.due > clock()) return current
  // Commit the cutoff before making any remote request. Transaction retries
  // never pick another round, including when nobody visits the detail page.
  if (current.phase !== 'sealed')
    current = await atomic(db, async (tx) => {
      const e = await load(tx, id),
        v = e.version
      progress(e, clock())
      if (e.version !== v) await store(tx, e)
      return e
    })
  if (current.phase !== 'sealed' || current.due > clock()) return current
  let beacon, draw
  try {
    beacon = await fetch(current.round)
    draw = confirmBeacon(current, beacon)
  } catch {
    draw = null
  }
  return atomic(db, async (tx) => {
    const e = await load(tx, id),
      now = clock()
    if (e.phase !== 'sealed' || now < e.target) return e
    ensure(
      e.seal === current.seal &&
        e.rules === current.rules &&
        e.rules === digestRules(e) &&
        e.seal === sealOf(e) &&
        (!modern(e) || e.sealedAt === current.sealedAt),
      '已固定的抽签条件发生冲突。',
      'CONFLICT'
    )
    if (draw) complete(e, beacon, now, draw)
    else e.due = now + 15000
    await store(tx, e)
    return e
  })
}
async function due(db, clock = Date.now, fetch = fetchRound) {
  const stats = { checked: 0, drawn: 0, pending: 0, failed: 0 }
  const start = clock(),
    seen = new Set(),
    rounds = new Map()
  let skipped = 0
  function pull(round) {
    if (!rounds.has(round))
      rounds.set(
        round,
        Promise.resolve().then(() => fetch(round))
      )
    return rounds.get(round)
  }
  for (let i = 0; i < 8 && clock() - start < 40000; i++) {
    // Skip rows still due after an earlier failure, so a damaged record
    // cannot permanently block the rest of the queue.
    const { data } = await key(db, 'rooms')
      .where({ due: db.command.lte(clock()) })
      .orderBy('due', 'asc')
      .skip(skipped)
      .limit(6)
      .get()
    const batch = data.filter((r) => !seen.has(r._id))
    if (!data.length) break
    skipped += data.length - batch.length
    await Promise.all(
      batch.map(async (row) => {
        const id = row._id
        seen.add(id)
        stats.checked++
        try {
          const e = await advance(db, id, clock, pull)
          if (e.phase === 'sealed' && e.target <= clock()) stats.pending++
          else if (full(e)) stats.drawn++
        } catch {
          skipped++
          stats.failed++
        }
      })
    )
  }
  return stats
}

async function follow(tx, e, a, at) {
  const sort = String(NEVER - at).padStart(16, '0') + hash([a, e.id]).slice(0, 32)
  await add(tx, 'mine', { _id: sort, actor: a, room: e.id })
}
// Previous outcomes are brought forward only on the next actual appearance.
// A withdrawn ticket never creates a win or a loss, but a promotion counts.
async function basis(tx, e, a) {
  if (e.mode === 'equal') return { normal: 'E', rare: 'E', misses: 0 }
  const k = hash(['daily/series/1', e.series, a])
  const prev = await one(tx, 'trails', k)
  const history = prev ? JSON.parse(prev.history) : []
  let misses = prev?.misses || 0
  if (prev) {
    const old = await load(tx, prev.room),
      t = ticketOf(old, a)
    ensure(
      old.series === e.series && t && old.phase === 'closed',
      '系列上一场尚未结算，暂时无法读取历史。',
      'CONFLICT'
    )
    if (t.active) {
      history.push({ seats: old.seats, n: old.roster.length, won: t.won })
      misses = t.won ? 0 : misses + 1
    }
  }
  const record = { room: e.id, misses, history: JSON.stringify(history.slice(-100)) }
  if (prev) await change(tx, 'trails', k, record)
  else await add(tx, 'trails', { _id: k, ...record })
  const tier = (n) => tierFor({ history, mode: e.mode, n, seats: e.seats })
  return { normal: tier(e.seats), rare: tier(Math.min(e.seats * 10, 300)), misses }
}
async function operation(db, session, action, data, fn, clock) {
  const a = actor(session),
    rk = data?.requestId
  ensure(typeof rk === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(rk), '请重新提交操作。')
  const k = hash([a, rk]),
    fingerprint = hash([
      action,
      Object.keys(data)
        .sort()
        .map((x) => [x, data[x]]),
    ])
  const r = await atomic(db, async (tx) => {
    const prior = await one(tx, 'ops', k)
    if (prior) {
      ensure(prior.fingerprint === fingerprint, '该请求已用于其他操作。', 'CONFLICT')
      return { e: await load(tx, prior.room), at: prior.at, replayed: true }
    }
    const { e, at } = await fn(tx, a)
    await add(tx, 'ops', { _id: k, room: e.id, fingerprint, at })
    return { e, at, replayed: false }
  })
  return { value: view(r.e, a, clock()), at: r.at, replayed: r.replayed }
}
async function create(db, session, p, clock = Date.now) {
  fields(p, [
    'title',
    'location',
    'note',
    'cover',
    'seats',
    'mode',
    'close',
    'period',
    'prev',
    'gate',
    'requestId',
  ])
  const title = text(p.title, 48, 1),
    location = text(p.location || '', 70),
    note = text(p.note || '', 180)
  const { cover, seats, mode, close, period } = p
  ensure(['sea', 'fern', 'print'].includes(cover) && ['equal', 'care'].includes(mode))
  ensure(Number.isInteger(seats) && seats >= 1 && seats <= 300, '名额须为 1 至 300 之间的整数。')
  ensure([5, 30, 60, 1440, 4320].includes(period), '请选择递补时长。')
  const requestedGate = p.gate === undefined ? 0 : p.gate
  ensure(
    Number.isInteger(requestedGate) && requestedGate >= 0 && requestedGate <= 300,
    '资格码份数须为 0 到 300 的整数。'
  )
  const prev = p.prev ? roomID(p.prev) : ''
  return operation(
    db,
    session,
    'create',
    p,
    async (tx, a) => {
      const id = 'D' + compact(8)
      let series = id
      let gate = requestedGate
      if (prev) {
        const last = await load(tx, prev)
        ensure(last.owner === a, '仅原发起人可以接续本系列。', 'FORBIDDEN')
        progress(last, clock())
        ensure(
          last.phase === 'closed' && !last.next && last.mode === mode,
          '上一场尚未结束、已有续场或分配方式不同。',
          'CONFLICT'
        )
        series = last.series
        gate = last.gate || 0
        ensure(p.gate === undefined || requestedGate === gate, '接续场须沿用原系列的资格设置。', 'CONFLICT')
        last.next = id
        last.version++
        await store(tx, last)
      }
      ensure(!gate || session?.web === true, '本端尚未启用资格码。', 'FORBIDDEN')
      ensure(!gate || gate >= seats, '资格码份数不能少于中签名额。')
      const at = clock()
      ensure(
        Number.isSafeInteger(close) && close - at >= 30000 && close - at <= DAY * 90,
        '请将报名截止设在 30 秒到 90 天之间。'
      )
      const target = targetAt(close + 120000)
      const e = {
        protocol: 'daily-v2',
        gate,
        seed: compact(32).toLowerCase(),
        id,
        series,
        prev,
        next: '',
        open: at,
        owner: a,
        title,
        location,
        note,
        cover,
        seats,
        mode,
        close,
        target,
        round: roundFor(target),
        plannedSettle: target + period * 60000,
        settle: target + period * 60000,
        phase: 'open',
        due: close,
        version: 1,
        tickets: [],
        order: [],
        holders: [],
        waiting: [],
        changes: [],
        reason: '',
      }
      e.seedCommit = seedDigest(e)
      e.rules = digestRules(e)
      checkpoint(e, at)
      await add(tx, 'rooms', { _id: id, ...payload(e) })
      await follow(tx, e, a, at)
      return { e, at }
    },
    clock
  )
}
async function act(db, session, p, clock = Date.now) {
  fields(p, ['id', 'action', 'revision', 'requestId', 'reason', 'code'])
  const id = roomID(p.id)
  const { action, revision } = p
  ensure(['join', 'withdraw', 'release', 'leave', 'cancel', 'redeem'].includes(action))
  ensure(Number.isSafeInteger(revision) && revision >= 0)
  return operation(
    db,
    session,
    action,
    p,
    async (tx, a) => {
      const e = await load(tx, id)
      let t = ticketOf(e, a)
      if (action === 'join' && !t) {
        ensure(e.owner !== a, '发起人不能参与自己的抽签。', 'FORBIDDEN')
        ensure(e.phase === 'open' && clock() < e.close, '报名已截止。', 'CLOSED')
        ensure(!e.gate || (session?.web === true && e.tickets.length < e.gate), '资格份数已用完。', 'FULL')
        ensure(e.tickets.length < 300, '本场 300 个票号已经发完。', 'FULL')
        ensure(revision === 0, '请刷新后重新确认。', 'STALE')
        const b = await basis(tx, e, a)
        t = {
          id: 'QX-' + String(e.tickets.length + 1).padStart(3, '0'),
          actor: a,
          ...b,
          revision: 0,
          active: false,
          pass: compact(6),
          won: false,
          receipt: '',
          used: 0,
        }
        e.tickets.push(t)
        await follow(tx, e, a, clock())
      }
      const at = clock()
      progress(e, at)
      if (action === 'cancel' || action === 'redeem') {
        ensure(a === e.owner, '仅发起人可以办理。', 'FORBIDDEN')
        if (action === 'cancel') {
          ensure(e.phase === 'open' && at < e.close, '截止后不可取消。', 'CLOSED')
          e.reason = text(p.reason, 100, 1)
          e.cancelled = at
          setPhase(e, 'cancelled', NEVER)
        } else {
          ensure(full(e), '请等待开奖。', 'CLOSED')
          ensure(typeof p.code === 'string' && /^[0-9A-F]{12}$/.test(p.code), '请输入 12 位核销码。')
          const target = e.tickets.find((row) => row.pass === p.code)
          ensure(target && e.holders.includes(target.id), '此码无效或已不再持席。', 'INVALID_CODE')
          ensure(!target.used, '该名额已经核销，请勿重复办理。', 'USED')
          target.used = at
          target.revision++
          e.version++
        }
      } else {
        ensure(t && a !== e.owner, '请先用本人的微信号报名。', 'FORBIDDEN')
        ensure(t.revision === revision, '这张票的状态已更新，请核对后重新操作。', 'STALE')
        if (action === 'join' || action === 'withdraw') {
          ensure(e.phase === 'open' && at < e.close, '报名已截止。', 'CLOSED')
          ensure(t.active !== (action === 'join'), '请刷新后查看票根。', 'STALE')
          t.active = action === 'join'
          t.status = t.active ? 'joined' : 'withdrawn'
          t.at = at
          t.receipt = hash(['qx/daily/receipt/1', e.rules, t.id, action, t.revision + 1, at, compact(16)])
          checkpoint(e, at)
        } else {
          ensure(e.phase === 'drawn' && at >= e.drawnAt && at < e.settle, '尚未开奖或递补已截止。', 'CLOSED')
          ensure(
            !e.changes.length || at >= e.changes[e.changes.length - 1].at,
            '服务时间异常，请稍后重试。',
            'RETRYABLE'
          )
          ensure(!t.used, '已核销的名额不能放弃。', 'USED')
          const pool = action === 'release' ? e.holders : e.waiting
          const i = pool.indexOf(t.id)
          ensure(i !== -1, '当前权益已变化，请重新确认。', 'STALE')
          pool.splice(i, 1)
          t.status = action === 'release' ? 'released' : 'left'
          let promoted = null
          if (action === 'release' && e.waiting.length) {
            promoted = e.waiting.shift()
            e.holders.push(promoted)
            const next = e.tickets.find((x) => x.id === promoted)
            next.status = 'promoted'
            next.won = true
            next.revision++
          }
          e.changes.push({ at, ticketId: t.id, action, promoted })
        }
        e.version++
        t.revision++
      }
      await store(tx, e)
      return { e, at }
    },
    clock
  )
}

function view(e, a, now, summary = false) {
  const t = ticketOf(e, a)
  const role = toActor(e, a)
  const frozen = ['sealed', 'drawn', 'closed'].includes(e.phase)
  const rates = frozen && !summary ? probabilities(inputs(e)) : {}
  const tier = e.roster.find(([id]) => id === t?.id)?.[1]
  const my = t
    ? {
        ticket: t.id,
        status: t.status,
        revision: t.revision,
        at: t.at,
        used: t.used,
        rank: e.order.indexOf(t.id) + 1,
        wait: e.waiting.indexOf(t.id) + 1,
        ...(summary
          ? {}
          : {
              receipt: t.receipt,
              misses: t.misses,
              rate: rates[t.id] ?? null,
              tier: frozen ? tier || '' : '',
              pass: e.holders.includes(t.id) && !t.used ? t.pass : '',
            }),
      }
    : null
  const basic = {
    id: e.id,
    kind: 'daily',
    protocol: e.protocol,
    gate: e.gate || 0,
    plannedSettle: modern(e) ? e.plannedSettle : e.settle,
    certified: false,
    title: e.title,
    cover: e.cover,
    phase: e.phase,
    role,
    seats: e.seats,
    count: e.roster.length,
    mode: e.mode,
    close: e.close,
    target: e.target,
    settle: e.settle,
    now,
    my,
  }
  if (summary) return basic
  return {
    ...basic,
    series: e.series,
    prev: e.prev,
    next: role === 'host' ? e.next : '',
    location: e.location,
    note: e.note,
    open: e.open,
    round: e.round,
    reason: e.reason,
    version: e.version,
    issued: e.tickets.length,
    checked:
      role === 'host'
        ? e.tickets
            .filter((t) => t.used)
            .map((t) => ({ ticket: t.id, at: t.used }))
            .sort((u, v) => v.at - u.at)
        : [],
    rules: e.rules,
    seedCommit: modern(e) ? e.seedCommit : '',
    rosterHash: modern(e) && frozen ? e.rosterHash : '',
    sealedAt: modern(e) && frozen ? e.sealedAt : 0,
    ...(modern(e) && full(e) ? { seed: e.seed } : {}),
    seal: frozen ? e.seal : '',
    updated: e.updated,
    drawnAt: e.drawnAt || 0,
    orderHash: e.orderHash || '',
    roster: frozen ? e.roster.map(([id, tier]) => ({ id, tier, probability: rates[id] })) : [],
    order: e.order,
    holders: e.holders,
    waiting: e.waiting,
    changes: e.changes,
    beacon: e.beacon || null,
  }
}
function publicBundle(e) {
  ensure(['sealed', 'drawn', 'closed'].includes(e.phase), '名单尚未固定。', 'CLOSED')
  const keys = [
    'protocol',
    'id',
    'series',
    'prev',
    'title',
    'location',
    'note',
    'cover',
    'seats',
    'mode',
    'open',
    'close',
    'target',
    'settle',
    'round',
    'rules',
    'updated',
    'roster',
    'seal',
  ]
  const proof = {
    kind: 'daily',
    certified: false,
    chain: quick.chainHash,
    ...Object.fromEntries(keys.map((k) => [k, e[k]])),
  }
  if (modern(e)) {
    Object.assign(proof, {
      gate: e.gate,
      plannedSettle: e.plannedSettle,
      seedCommit: e.seedCommit,
      rosterHash: e.rosterHash,
      sealedAt: e.sealedAt,
    })
    if (full(e)) Object.assign(proof, { seed: e.seed, drawnAt: e.drawnAt })
  }
  if (full(e))
    Object.assign(proof, {
      beacon: e.beacon,
      order: e.order,
      orderHash: e.orderHash,
      changes: e.changes,
      holders: e.holders,
      waiting: e.waiting,
    })
  return proof
}
async function getRoom(db, session, id, clock = Date.now, fetch = fetchRound) {
  const a = session ? actor(session) : ''
  const e = await advance(db, roomID(id), clock, fetch)
  return { value: view(e, a, clock()) }
}
async function getProof(db, id, clock = Date.now, fetch = fetchRound) {
  const e = await advance(db, roomID(id), clock, fetch)
  return { text: JSON.stringify(publicBundle(e)) }
}
async function mine(db, session, q = {}, clock = Date.now) {
  fields(q, ['after', 'limit'])
  const a = actor(session),
    { after = '', limit = 10 } = q
  ensure(
    typeof after === 'string' &&
      (!after || /^\d{16}[a-f0-9]{32}$/.test(after)) &&
      Number.isInteger(limit) &&
      limit >= 1 &&
      limit <= 20
  )
  const { data } = await key(db, 'mine')
    .where(after ? { actor: a, _id: db.command.gt(after) } : { actor: a })
    .orderBy('_id', 'asc')
    .limit(limit + 1)
    .get()
  const values = await Promise.all(
    data.slice(0, limit).map(async (row) => {
      ensure(row.actor === a, '记录与本人不符。', 'FORBIDDEN')
      const e = await load(db, row.room)
      ensure(entered(e, a), '该记录不属于本账号。', 'FORBIDDEN')
      progress(e, clock())
      return view(e, a, clock(), true)
    })
  )
  return { rows: values, next: data.length > limit ? data[limit - 1]._id : null }
}
async function reply(work) {
  try {
    return { errCode: 0, ...(await work()) }
  } catch (e) {
    return e?.kind
      ? { errCode: e.kind, errMsg: e.message }
      : { errCode: 'RETRYABLE', errMsg: '暂时未取得确认。请用原请求重试，勿重复创建。' }
  }
}
function account(session) {
  return { scope: hash(['daily/queue/1', actor(session)]).slice(0, 24) }
}
module.exports = { account, getRoom, getProof, mine, act, create, reply, advance, due, fetchRound }
