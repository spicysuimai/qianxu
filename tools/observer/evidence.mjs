/** Optional participant checks in the local viewer. Never exported, never
 * interpreted as an independent proof of a person's identity. */
import { createHash } from 'node:crypto'
import { validateSignature } from '../verify/verify.mjs'
import { exactRates } from '../verify/order.mjs'
import { expectedTier } from '../common/history.mjs'
const H = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y)
const hex = (x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)
const seq = (x) => Number.isSafeInteger(x) && x >= 0
function must(ok, m) {
  if (!ok) throw Error(m)
}
function shape(o, expected) {
  must(
    o && typeof o === 'object' && !Array.isArray(o) && eq(Object.keys(o).sort(), expected.split(' ').sort()),
    '格式或字段不符'
  )
}
function registry(t, row) {
  must(Array.isArray(row) && row.length === 2 && Array.isArray(row[0]), '缺登记签名')
  validateSignature(t.keys, 'registry', ...row)
  return row[0]
}
export function checkArchive({ trust: t, receipt: r }, { journal, reviews }) {
  const { A, R, M } = r
  must(
    Array.isArray(journal) &&
      Array.isArray(reviews) &&
      journal.length === A[4] &&
      H(['qx/journal/2', journal]) === A[5] &&
      H(['qx/resolved/2', reviews]) === A[7],
    '受理末序、日志或异议留档与封存不符'
  )
  const seen = new Map(),
    refs = new Set()
  let last = R[10]
  for (const [i, row] of journal.entries()) {
    const [n, id, act, at, ref] = row
    must(
      eq(row, [i + 1, id, act, at, ref]) && seq(at) && at >= last && at < R[11] && hex(ref) && !refs.has(ref),
      '匿名日志缺页、重放或超出受理时间'
    )
    must(
      ['join', 'withdraw'].includes(act) &&
        (seen.has(id)
          ? seen.get(id) !== act
          : act === 'join' && id === 'QX-' + String(seen.size + 1).padStart(3, '0') && seen.size < 300),
      '匿名票发号或状态异常'
    )
    seen.set(id, act)
    refs.add(ref)
    last = at
  }
  for (const [i, row] of reviews.entries()) {
    const [, id, act, at, digest] = row
    must(
      eq(row, [i + 1, id, act, at, digest]) &&
        seen.has(id) &&
        ['confirmed', 'corrected'].includes(act) &&
        seq(at) &&
        at >= R[11] &&
        at <= r.posted[0][3] &&
        hex(digest),
      '异议没有在封存前解决'
    )
  }
  const alive = [...seen].filter(([, v]) => v === 'join').map(([id]) => id)
  must(
    eq(
      M.map(([id]) => id),
      alive
    ),
    '截止状态与封存名单不符'
  )
  return journal.length + ' 笔受理、' + reviews.length + ' 笔异议与封存一致'
}
export function checkSupplement({ trust: t, receipt: r }, records) {
  const keys = Object.keys(records)
  must(
    records &&
      typeof records === 'object' &&
      !Array.isArray(records) &&
      keys.length + r.witnesses.length <= 4,
    '见证人数异常'
  )
  for (const who of keys) {
    const row = records[who]
    const [signature, [msg, attestation]] = row
    const at = msg[4]
    must(
      eq(row, [signature, [msg, attestation]]) &&
        /^w[1-4]$/.test(who) &&
        !r.witnesses.some(([v]) => v === who) &&
        seq(at) &&
        at >= r.posted[0][3] &&
        at <= r.R[13] &&
        eq(msg, ['qx/supplement/2', t.rid, r.C, who, at, H(signature)]),
      '追加签认与首次签收或时段不符'
    )
    validateSignature(t.keys, who, ['qx/witness/2', t.rid, r.C], signature)
    validateSignature(t.keys, 'board', msg, attestation)
  }
  return keys.length ? '追加签认 ' + keys.join('、') + ' 与首次封存同稿' : '未附额外签认'
}
export function checkOwn({ trust: t, receipt: r, changes }, own, projection) {
  shape(own, 'version scope rid ticket hist basis T records reviews confirmations')
  const { rid, ticket: id, basis: b, hist, records, confirmations, reviews } = own
  const { R, M } = r
  must(
    own.version === 2 &&
      own.scope === 'private' &&
      t.rid === rid &&
      own.T === H(t) &&
      typeof id === 'string' &&
      /^QX-\d{3}$/.test(id) &&
      id > 'QX-000' &&
      id <= 'QX-300' &&
      hist === R[9] &&
      Array.isArray(records) &&
      records.length > 0 &&
      Array.isArray(confirmations) &&
      Array.isArray(reviews),
    '私人回执与本场配置、历史版本或票号不符'
  )
  shape(b, 'member hist history regular scarce')
  must(
    b.hist === hist &&
      hex(b.member) &&
      b.regular === expectedTier(b.history, R[6], false) &&
      b.scarce === expectedTier(b.history, R[6], true),
    '本人的历史或候选档位不符'
  )
  const basis = H([
    'qx/basis/2',
    rid,
    id,
    b.member,
    hist,
    b.history.map((row) => [row.n, row.seats, row.won ? 1 : 0]),
    b.regular,
    b.scarce,
    1,
  ])
  const permits = new Map(),
    nonces = new Set()
  for (const a of confirmations) {
    shape(a, 'message ack')
    const m = a.message,
      ack = registry(t, a.ack)
    const action = m[3]
    const end = action === 'dispute' ? R[12] : ['leave', 'release'].includes(action) ? R[15] : R[11]
    must(
      m.length === 12 &&
        m[0] === 'qx/intent/2' &&
        m[1] === rid &&
        [id, ''].includes(m[2]) &&
        ['join', 'withdraw', 'dispute', 'leave', 'release'].includes(action) &&
        hex(m[4]) &&
        seq(m[5]) &&
        seq(m[6]) &&
        hex(m[8]) &&
        !nonces.has(m[8]) &&
        seq(m[9]) &&
        seq(m[10]) &&
        m[9] >= R[10] &&
        m[10] <= end &&
        m[10] <= m[9] + 90000 &&
        hex(m[11]) &&
        eq(ack, ['qx/consent/2', rid, H(m), ack[3], ack[4]]) &&
        hex(ack[3]) &&
        !permits.has(ack[3]) &&
        seq(ack[4]) &&
        ack[4] >= m[9] &&
        ack[4] < m[10],
      '本人确认摘要、期限或签名不符'
    )
    permits.set(ack[3], { at: ack[4], m })
    nonces.add(m[8])
  }
  function consent(at, ref, action) {
    const item = permits.get(ref)
    must(item && item.at === at && item.m[3] === action, '本人确认与受理记录不符')
    permits.delete(ref)
    return item.m
  }
  let previous = 0,
    active = false,
    time = R[10]
  const entries = records.map((rec) => {
    const e = registry(t, rec)
    const [, , n, , act, at, ref] = e
    must(
      eq(e, ['qx/entry/2', rid, n, id, act, at, ref, basis]) &&
        seq(n) &&
        n > previous &&
        n <= r.A[4] &&
        seq(at) &&
        at >= time &&
        at < R[11] &&
        act === (active ? 'withdraw' : 'join'),
      '本人发号、档位依据或受理顺序有冲突'
    )
    const m = consent(at, ref, act)
    must(
      m[2] === (previous ? id : '') &&
        m[4] === '0'.repeat(64) &&
        m[5] === 0 &&
        m[6] === previous &&
        m[7] === (active ? 'joined' : previous ? 'withdrawn' : 'none'),
      '本人确认与受理前状态不符'
    )
    active = act === 'join'
    previous = n
    time = at
    return [n, id, act, at, ref]
  })
  const submitted = new Set()
  for (const row of reviews) {
    const { at, index, note, authRef } = row
    const m = consent(at, authRef, 'dispute')
    const why = createHash('sha256').update(note).digest('hex')
    must(
      m[2] === id &&
        m[11] === why &&
        !submitted.has(index) &&
        row.ticket === id &&
        eq(registry(t, row.submitted), ['qx/dispute/2', rid, index, id, at, why, authRef]),
      '本人异议记录有冲突'
    )
    submitted.add(index)
    if (row.resolution === 'pending') continue
    must(
      ['confirmed', 'corrected'].includes(row.resolution) &&
        seq(row.resolvedAt) &&
        row.resolvedAt >= R[11] &&
        row.resolvedAt <= R[13] &&
        eq(registry(t, row.answer), [
          'qx/resolved/2',
          rid,
          index,
          id,
          row.resolution,
          row.resolvedAt,
          H(row.submitted),
          H(records),
        ]),
      '异议结论未与受理依据绑定'
    )
    if (projection)
      must(
        eq(projection.reviews[index - 1], [index, id, row.resolution, row.resolvedAt, H(row.answer)]),
        '公开异议序号或结论冲突'
      )
  }
  let pending = false
  for (const [ref, { at, m }] of permits) {
    must(['release', 'leave'].includes(m[3]) && m[2] === id, '发现未对应的本人确认')
    const event = changes?.events?.find(([x]) => x[9] === ref)?.[0]
    if (!event && !changes?.head?.[0]?.[6]) {
      pending = true
      continue
    }
    must(
      event &&
        event[2] === m[4] &&
        event[3] === m[5] + 1 &&
        event[5] === at &&
        event[6] === m[3] &&
        event[7] === id,
      '权益变更未对应本人的确认'
    )
  }
  if (projection) {
    const journal = projection.journal.filter((x) => x[1] === id)
    must(eq(journal.slice(0, entries.length), entries), '本人受理记录与已封存的公开日志不符')
    if (journal.length > entries.length)
      return { incomplete: true, text: '本人回执之后还有同票受理，请从登记处取得较新的回执再核对。' }
  }
  const tier = 10 * R[5] <= M.length ? b.scarce : b.regular
  const joined = M.find((x) => x[0] === id)
  must(active === !!joined, '回执的最终报名状态与名单不符，请核对后来有无重新报名或撤回')
  must(!joined || joined[1] === tier, '公开档位与本人已签回执不符')
  const rate =
    joined &&
    exactRates(
      M.map(([ticketId, tier]) => ({ ticketId, tier })),
      R[5],
      R[6]
    ).find((x) => x.ticketId === id)
  return {
    incomplete: pending,
    text:
      (rate ? '本人在池，' + tier + ' 档，首轮机会 ' + rate.fraction : '本人已撤回，名单未入池') +
      (projection ? '。受理日志逐笔相符。' : '。尚未比对站外匿名记录。') +
      (pending ? '仍有本人操作需要更新的权益进度。' : ''),
  }
}
