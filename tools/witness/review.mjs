// A witness independently rebuilds each ticket from signed acceptance records.
// It never calls the platform allocator or asks the platform for a verdict.
import { createHash } from 'node:crypto'
import { reviewDraft, validateSignature } from '../verify/verify.mjs'
import { exactRates } from '../verify/order.mjs'
const H = (a) => createHash('sha256').update(JSON.stringify(a)).digest('hex')
const ok = (flag, reason) => {
  if (!flag) throw Error(reason)
}
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const hex = (s) => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const safe = (n) => Number.isSafeInteger(n) && n >= 0
const zero = '0'.repeat(64)
const fields = (o, keys) =>
  ok(
    o && typeof o === 'object' && !Array.isArray(o) && equal(Object.keys(o).sort(), keys.split(' ').sort()),
    '材料字段不完整或存在多余字段'
  )
const signed = (t, row, role = 'registry') => {
  ok(Array.isArray(row) && row.length === 2 && Array.isArray(row[0]), '签认记录格式错误')
  validateSignature(t.keys, role, ...row)
  return row[0]
}
import { expectedTier } from '../common/history.mjs'
export { expectedTier }
export async function examine(packet, key, anchors) {
  fields(packet, 'trust role receipt lock encrypted')
  const { trust: t, role, receipt: r, lock, encrypted } = packet
  const { rid } = t
  ok(rid === anchors.rid && H(t) === anchors.fingerprint, '站外取得的活动编号或配置指纹不匹配')
  const { T, C, F, G, S, targetAt } = reviewDraft(t, r, anchors)
  const when = signed(t, lock, 'board')
  ok(
    equal(when, ['qx/lock/2', rid, T, C, when[4], H([r.A, r.accepted])]) &&
      safe(when[4]) &&
      when[4] >= r.R[12] &&
      when[4] <= r.R[13],
    '独立公告簿单稿证明无效'
  )
  const { R, A, M } = r,
    mode = R[6],
    card = key.card
  ok(
    card.role === role &&
      /^w[1-4]$/.test(role) &&
      t.keys[role] === card.key &&
      t.holders[role] === card.holder &&
      card.env === t.env &&
      t.escrow[role] === card.box,
    '见证人角色、保管人或密钥不符'
  )
  const scope = [rid, T, C, role],
    privatePart = await key.open(encrypted, scope)
  fields(privatePart, 'scope seed inventory entries bases reviews')
  const { seed, inventory, entries, bases, reviews } = privatePart
  ok(
    equal(scope, privatePart.scope) && hex(seed) && H(['qx/seed/2', rid, seed]) === S,
    '托管原文与首次登记承诺不符'
  )
  const roll = signed(t, inventory)
  ok(
    equal(roll, ['qx/inventory/2', rid, T, roll[3], roll[4], roll[5]]) &&
      hex(roll[3]) &&
      safe(roll[4]) &&
      roll[4] > bases.length &&
      safe(roll[5]) &&
      roll[5] >= t.validFrom &&
      roll[5] < R[10],
    '身份名册缺少事前资格审查'
  )
  ok(
    Array.isArray(bases) &&
      bases.length <= 300 &&
      Array.isArray(entries) &&
      entries.length === A[4] &&
      Array.isArray(reviews),
    '受理序号不连续或资格档案缺页'
  )
  const people = new Set(),
    tickets = new Map(),
    receipts = new Map(),
    members = new Map()
  const challenges = new Set()
  for (const row of bases) {
    ok(Array.isArray(row) && row.length === 3, '私下分档依据格式错误')
    const [id, b, confirmations] = row
    fields(b, 'member hist history regular scarce')
    ok(
      /^QX-\d{3}$/.test(id) && !tickets.has(id) && hex(b.member) && !people.has(b.member) && b.hist === R[9],
      '匿名主体重复、凭据缺失或系列版本不符'
    )
    people.add(b.member)
    ok(
      b.regular === expectedTier(b.history, mode, false) && b.scarce === expectedTier(b.history, mode, true),
      '回执的候选档位错误 · ' + id
    )
    const digest = H([
      'qx/basis/2',
      rid,
      id,
      b.member,
      b.hist,
      b.history.map((x) => [x.n, x.seats, x.won ? 1 : 0]),
      b.regular,
      b.scarce,
      1,
    ])
    tickets.set(id, { digest, active: false, last: 0, tier: 10 * R[5] <= M.length ? b.scarce : b.regular })
    for (const entry of confirmations) {
      fields(entry, 'message ack')
      const { message: m, ack } = entry
      const a = signed(t, ack)
      ok(
        m.length === 12 &&
          m[0] === 'qx/intent/2' &&
          m[1] === rid &&
          (m[2] === id || m[2] === '') &&
          ['join', 'withdraw', 'dispute'].includes(m[3]) &&
          m[4] === zero &&
          m[5] === 0 &&
          safe(m[6]) &&
          hex(m[8]) &&
          safe(m[9]) &&
          safe(m[10]) &&
          hex(m[11]) &&
          !challenges.has(m[8]) &&
          m[9] >= R[10] &&
          m[10] <= m[9] + 90000 &&
          equal(a, ['qx/consent/2', rid, H(m), a[3], a[4]]) &&
          hex(a[3]) &&
          !receipts.has(a[3]) &&
          safe(a[4]) &&
          a[4] >= m[9] &&
          a[4] < m[10],
        '本人授权过期、重复或绑定错误 · ' + id
      )
      challenges.add(m[8])
      receipts.set(a[3], { message: m, id, at: a[4] })
    }
  }
  const use = (ref, ticket, action, at) => {
    const proof = receipts.get(ref)
    ok(
      proof?.id === ticket && proof.message[3] === action && proof.at === at,
      '缺少对应的本人确认 · ' + ticket
    )
    receipts.delete(ref)
    return proof.message
  }
  let at = R[10]
  const journal = entries.map((row, i) => {
    const entry = signed(t, row)
    const [tag, id, seq, ticket, action, time, ref, digest] = entry,
      item = tickets.get(ticket)
    ok(
      entry.length === 8 &&
        tag === 'qx/entry/2' &&
        id === rid &&
        seq === i + 1 &&
        item?.digest === digest &&
        ['join', 'withdraw'].includes(action) &&
        safe(time) &&
        time >= at &&
        time < R[11],
      '报名或撤回日志缺失、错序或越界 · ' + (i + 1)
    )
    const m = use(ref, ticket, action, time)
    ok(
      (action === 'join') !== item.active &&
        m[2] === (item.last ? ticket : '') &&
        m[6] === item.last &&
        m[7] === (item.active ? 'joined' : item.last ? 'withdrawn' : 'none'),
      '本人确认与历史状态不一致 · ' + ticket
    )
    if (!item.last) {
      ok(ticket === 'QX-' + String(members.size + 1).padStart(3, '0'), '发号记录缺失')
      members.set(ticket, item)
    }
    item.active = action === 'join'
    item.last = seq
    at = time
    return [seq, ticket, action, time, ref]
  })
  ok(members.size === tickets.size && H(['qx/journal/2', journal]) === A[5], '缺少签名受理记录或有额外记录')
  const resolved = reviews.map(([a, b], i) => {
    const e = signed(t, a),
      f = signed(t, b)
    ok(
      equal(e, ['qx/dispute/2', rid, i + 1, e[3], e[4], e[5], e[6]]) &&
        tickets.has(e[3]) &&
        e[4] < R[12] &&
        use(e[6], e[3], 'dispute', e[4])[11] === e[5] &&
        ['confirmed', 'corrected'].includes(f[4]) &&
        safe(f[5]) &&
        f[5] >= e[4] &&
        f[5] <= when[4] &&
        equal(f, [
          'qx/resolved/2',
          rid,
          i + 1,
          e[3],
          f[4],
          f[5],
          H(a),
          H(entries.filter((row) => row[0][3] === e[3] && row[0][5] <= f[5])),
        ]),
      '异议未决或核对依据缺失'
    )
    return [i + 1, e[3], f[4], f[5], H(b)]
  })
  ok(!receipts.size && H(['qx/resolved/2', resolved]) === A[7], '异议处理或授权记录缺失')
  const rebuilt = [...members].filter(([, item]) => item.active).map(([id, item]) => [id, item.tier])
  const mismatches = []
  for (let i = 0; i < Math.max(M.length, rebuilt.length); i++)
    if (!equal(M[i], rebuilt[i]))
      mismatches.push(
        '第 ' + (i + 1) + ' 项应为 ' + (rebuilt[i]?.join('/') || '空') + '，收到 ' + (M[i]?.join('/') || '空')
      )
  ok(!mismatches.length, '截止名单或档位冲突 · ' + mismatches.slice(0, 8).join(' · '))
  const rates = exactRates(
    M.map(([ticketId, tier]) => ({ ticketId, tier })),
    R[5],
    mode
  )
  const [title, site, unit, purpose, eligibility, slot] = JSON.parse(r.description)
  return {
    rid,
    role,
    env: t.env,
    title,
    site,
    unit,
    purpose,
    eligibility,
    slot,
    T,
    C,
    S,
    F,
    G,
    mode,
    round: R[18],
    open: R[10],
    close: R[11],
    review: R[12],
    bind: R[13],
    targetAt,
    registeredAt: r.opened[0][3],
    lockedAt: when[4],
    issued: members.size,
    actions: journal.length,
    disputes: reviews.length,
    seats: R[5],
    rates,
    headcount: M.length,
    board: t.origins.board,
    registry: t.origins.registry,
  }
}
