/** Independent bulletin. No registry, participant, application or witness secret here.
 * An installation will only accept policies provisioned outside the HTTP service. */
import {
  check,
  checkSignature,
  isHash,
  hash,
  shape,
  same,
  targetAt,
  body,
  move,
  isTime,
} from '../server/proof-core.mjs'
import { verify, verifyRegistration, verifyList } from '../server/proof-verify.mjs'
import { witnesses } from './chain.mjs'
import { enrollment, ruleArray } from './policy.mjs'
import { authenticate, obtain } from './network.mjs'
import { sameKey } from './vault.mjs'

export const openingKeys = ['version', 'description', 'R', 'P', 'registry', 'opened']
export const readyKeys = [...openingKeys, 'A', 'C', 'M', 'accepted']
export const publicOptions = (trust) => ({ requireQuicknet: true, rid: trust.rid, fingerprint: hash(trust) })
export const publicSeal = (r) => Object.fromEntries(openingKeys.map((k) => [k, r[k]]))
export const singleton = (key, v) => [v, key.attest(v)]
const values = (s) =>
  Object.keys(s)
    .sort()
    .map((k) => s[k])
const waiting = '未取得受信的签收材料'
export function validateLock(t, r, lock) {
  const [m, s] = lock
  check(
    Array.isArray(lock) &&
      lock.length === 2 &&
      isTime(m[4]) &&
      m[4] >= r.R[12] &&
      m[4] <= r.R[13] &&
      same(m, ['qx/lock/2', t.rid, hash(t), r.C, m[4], hash([r.A, r.accepted])]),
    '公告簿单稿锁与事前凭证不符'
  )
  checkSignature(t, 'board', m, s)
}
function acceptedPublic(t, r, projection) {
  shape(projection, ['journal', 'reviews'], '匿名留档')
  const { journal, reviews } = projection
  check(
    Array.isArray(journal) &&
      Array.isArray(reviews) &&
      journal.length === r.A[4] &&
      hash(['qx/journal/2', journal]) === r.A[5] &&
      hash(['qx/resolved/2', reviews]) === r.A[7],
    '申请记录或复核文件与受理声明不符'
  )
  const tickets = new Map(),
    refs = new Set()
  let at = r.R[10]
  for (const [i, row] of journal.entries()) {
    check(Array.isArray(row) && row.length === 5, '匿名受理项格式无效')
    const [seq, ticket, action, time, ref] = row
    check(
      seq === i + 1 && isTime(time) && time >= at && time < r.R[11] && isHash(ref) && !refs.has(ref),
      '受理顺序、截止或授权引用有误'
    )
    check(
      ['join', 'withdraw'].includes(action) &&
        (tickets.has(ticket)
          ? tickets.get(ticket) !== action
          : action === 'join' &&
            tickets.size < 300 &&
            ticket === 'QX-' + String(tickets.size + 1).padStart(3, '0')),
      '受理操作次序不符'
    )
    tickets.set(ticket, action)
    refs.add(ref)
    at = time
  }
  for (const [i, row] of reviews.entries()) {
    check(
      Array.isArray(row) &&
        row.length === 5 &&
        row[0] === i + 1 &&
        tickets.has(row[1]) &&
        ['confirmed', 'corrected'].includes(row[2]) &&
        isTime(row[3]) &&
        row[3] >= r.R[10] &&
        row[3] <= r.R[13] &&
        isHash(row[4]),
      '存在未解决或无效的异议'
    )
  }
  const expected = [...tickets].filter(([, act]) => act === 'join').map(([ticket]) => ticket)
  check(
    same(
      expected,
      r.M.map((row) => row[0])
    ),
    '匿名记录与截止名单存在漏票或额外票'
  )
}

export class Board {
  constructor(db, key, clock = Date.now) {
    check(key.card.role === 'board', '公告簿必须单独持钥')
    this.db = db
    this.key = key
    this.clock = clock
    this.attempts = new Map()
  }
  policy(rid) {
    const policy = enrollment(this.db, rid)
    check(sameKey(policy.trust, this.key.card), '公告簿密钥与预置配置不符')
    return policy
  }
  get(rid) {
    const state = this.db.get('entry/' + rid)
    check(state, '公告簿暂未收录该活动', 2)
    check(same(state.bundle.trust, this.policy(rid).trust), '公告簿记录与独立预置不符')
    return state
  }
  save(state) {
    const rid = state.bundle.trust.rid
    this.db.set('entry/' + rid, state)
  }
  sign(m) {
    return singleton(this.key, m)
  }
  mutate(rid, fn) {
    return this.db.write(this.clock, (at) => {
      const state = this.get(rid)
      const result = fn(state, at, state.bundle.trust, state.bundle.receipt)
      this.save(state)
      return result
    })
  }
  register(rid, r) {
    const p = this.policy(rid),
      t = p.trust
    shape(
      r,
      openingKeys.filter((k) => k !== 'opened'),
      '首次登记'
    )
    check(r.version === 2 && same(r.R, ruleArray(p, r.R[9])), '发布参数与预先核准资源不符')
    verifyRegistration(t, r, { opening: true })
    return this.db.write(this.clock, (at) => {
      if (this.db.has('entry/' + rid)) {
        const other = this.get(rid).bundle.receipt
        check(same(r.P, other.P) && same(r.registry, other.registry), '实体已经登记，禁止二次登记或改稿')
        return other.opened
      }
      check(at >= t.validFrom && at < r.R[10], '报名已开放，禁止事后登记')
      const opened = this.sign(['qx/open/2', rid, 1, at, hash([r.P, r.registry])])
      this.db.add('entry/' + rid, {
        bundle: { trust: t, receipt: { ...r, opened } },
        signatures: {},
        supplements: {},
      })
      return opened
    })
  }
  reserve(rid, { receipt, projection }) {
    shape(receipt, readyKeys, '截止封存稿')
    const t = this.policy(rid).trust
    verifyRegistration(t, receipt)
    verifyList(t, receipt)
    acceptedPublic(t, receipt, projection)
    return this.mutate(rid, (s, at, t, r) => {
      check(!r.stop && !s.deadline && same(publicSeal(r), publicSeal(receipt)), '初次登记版本不符或已终止')
      if (s.lock) {
        check(
          same(s.draft, receipt) && same(s.projection, projection),
          '公告簿已锁定另一份名单或公示输入，拒绝换稿'
        )
        return s.lock
      }
      check(
        at >= r.R[12] && at <= r.R[13] && projection.reviews.every((row) => row[3] <= at),
        '未到签认期、时间异常或已超过见证截止'
      )
      s.projection = projection
      s.draft = receipt
      s.lock = this.sign(['qx/lock/2', rid, hash(t), receipt.C, at, hash([receipt.A, receipt.accepted])])
      return s.lock
    })
  }
  statusNonce(rid, { role, nonce, C }) {
    check(witnesses.includes(role) && isHash(nonce), '见证角色或挑战无效')
    return this.mutate(rid, (s, at, t, r) => {
      check(
        !r.stop && !s.deadline && s.draft?.C === C && at >= r.R[12] && at <= r.R[13],
        '公告簿无有效锁、锁定异稿或窗口已过'
      )
      validateLock(t, s.draft, s.lock)
      return this.sign(['qx/nonce/2', rid, hash(t), C, role, nonce, at, hash(s.lock)])
    })
  }
  witness(rid, { C, signature }) {
    const id = signature?.[0]
    check(witnesses.includes(id), '未知见证人')
    const staged = this.mutate(rid, (s, at, t, r) => {
      check(s.lock && s.draft.C === C && !r.stop && !s.deadline, '公告簿没有这份封存稿')
      validateLock(t, s.draft, s.lock)
      checkSignature(t, id, ['qx/witness/2', rid, C], signature)
      if (s.signatures[id] || s.supplements[id]) {
        const old = s.signatures[id] || s.supplements[id][0]
        check(same(old, signature), '重复提交了异签')
        return Boolean(this.db.has('pre/' + rid))
      }
      check(at >= s.lock[0][4] && at <= r.R[13], '见证窗口已结束')
      if (this.db.has('pre/' + rid)) {
        s.supplements[id] = [signature, this.sign(['qx/supplement/2', rid, C, id, at, hash(signature)])]
        return true
      }
      s.signatures[id] = signature
      if (Object.keys(s.signatures).length < 3) return false
      const prepared = { ...s.draft, witnesses: values(s.signatures) }
      // Commit the exact, publicly retrievable B before timestamping the first complete publication.
      this.db.add('pre/' + rid, body(prepared))
      return true
    })
    if (staged) this.post(rid)
    return this.summary(rid)
  }
  post(rid) {
    return this.mutate(rid, (s, at, t, r) => {
      if (r.posted) return r.posted
      check(!s.deadline && !r.stop && at >= r.R[12] && at <= r.R[13], '完整材料未按时签收，禁止补签')
      const B = this.db.get('pre/' + rid)
      const frozen = { ...s.draft, witnesses: values(s.signatures) }
      check(B && same(B, body(frozen)), '持久留档不完整')
      const posted = this.sign(['qx/posted/2', rid, 2, at, hash(B)])
      s.bundle.receipt = { ...frozen, posted }
      const checkResult = verify(s.bundle, publicOptions(t))
      check(checkResult.code === 6, checkResult.summary)
      this.db.add('sealed/' + rid, s.bundle)
      return posted
    })
  }
  deadline(rid) {
    return this.mutate(rid, (s, at, t, r) => {
      check(at > r.R[13] && !r.posted && !r.stop, '尚未超时或已完成签收')
      s.deadline ??= this.sign(['qx/deadline/2', rid, hash(r.P), at, Object.keys(s.signatures).length])
      return s.deadline
    })
  }
  stop(rid, { message, proof }) {
    return this.mutate(rid, (s, at, t, r) => {
      const [tag, id, p, reason, requestedAt, reasonHash] = message
      check(
        message.length === 6 &&
          tag === 'qx/stop/2' &&
          id === rid &&
          p === hash(r.P) &&
          isHash(reasonHash) &&
          !r.C,
        '终止请求不符'
      )
      checkSignature(t, 'registry', message, proof)
      if (r.stop) {
        check(same(r.stop[0], message), '终止声明冲突')
        return r.stop
      }
      check(
        isTime(requestedAt) &&
          requestedAt <= at &&
          ((reason === 'cancelled' && requestedAt >= r.R[10] && at < r.R[11]) ||
            (reason === 'failed' && s.deadline && requestedAt > r.R[13])),
        '截止后不得取消，未查明超时不得终止'
      )
      const signed = this.sign(['qx/stopped/2', rid, 2, at, hash([message, proof])])
      return (r.stop = [message, proof, signed])
    })
  }
  async acceptBeacon(rid, input, origin = '独立文件') {
    const first = this.get(rid).bundle
    const { R, C } = first.receipt
    check(C && this.clock() >= targetAt(R[14]), '未成立或预定信标时刻未到')
    const beacon = await authenticate(R[18], input)
    const ready = verify({ ...first, beacon }, publicOptions(first.trust))
    check(ready.replay.J && ![3, 4, 5].includes(ready.code), '封存或原轮信标与重算结果冲突')
    return this.mutate(rid, (s, at, t, r) => {
      check(r.C === C && at >= targetAt(r.R[14]), '封存版本变化或信标尚未到达')
      if (s.bundle.beacon) {
        check(same(s.bundle.beacon, beacon), '同轮证据冲突')
        return s.bundle.beacon
      }
      const { J } = ready.replay
      s.bundle.beacon = beacon
      s.source = { origin, at }
      s.bundle.changes = { version: 2, events: [], head: this.sign(['qx/head/2', rid, J, 0, J, at, 0]) }
      this.db.add('head/' + rid + '/0', s.bundle.changes.head)
      return beacon
    })
  }
  async poll(rid) {
    const s = this.get(rid),
      r = s.bundle.receipt,
      at = this.clock()
    if (r.stop || s.bundle.beacon) return
    if (!r.C) {
      if (at > r.R[13] && !s.deadline) this.deadline(rid)
      else if (!s.deadline && this.db.has('pre/' + rid)) this.post(rid)
      return
    }
    if (at < targetAt(r.R[14]) || at < (this.attempts.get(rid) || 0)) return
    this.attempts.set(rid, at + 10000)
    const source = await obtain(r.R[18])
    await this.acceptBeacon(rid, source.proof, source.origin)
  }
  disclose(rid, { reveal, draw }) {
    return this.mutate(rid, (s, at, t, r) => {
      check(s.bundle.beacon && at >= targetAt(r.R[14]), '未核实原轮，暂不允许公开')
      const { seed, C } = reveal
      shape(reveal, ['version', 'rid', 'C', 'seed'], '种子原文')
      check(
        reveal.version === 2 &&
          reveal.rid === rid &&
          C === r.C &&
          isHash(seed) &&
          hash(['qx/seed/2', rid, seed]) === r.P[3],
        '原文或资源与登记不符'
      )
      if (draw) {
        const report = verify({ ...s.bundle, reveal, draw }, publicOptions(t))
        check(
          report.replay.J && report.steps.every((row) => row.status === 'pass'),
          '公开顺序声明与应有原序不一致'
        )
        check(!s.bundle.draw || same(s.bundle.draw, draw), '已公布原始顺序不可替换')
        s.bundle.draw = draw
      }
      s.bundle.reveal = reveal
      return reveal
    })
  }
  progress(rid, { events, message, signature }) {
    const before = this.get(rid).bundle
    const report = verify(before, publicOptions(before.trust))
    check(report.replay.J && report.changes.status === 'pass', '未取得可核对的原始排名和记录')
    return this.mutate(rid, (s, at, t, r) => {
      const old = s.bundle.changes
      const J = report.replay.J
      const [, , , n, tail, requested, final] = message
      check(
        same(message, ['qx/progress/2', rid, J, n, tail, requested, final]) &&
          Array.isArray(events) &&
          n === events.length &&
          isHash(tail) &&
          [0, 1].includes(final) &&
          isTime(requested) &&
          requested <= at,
        '进度请求无效'
      )
      checkSignature(t, 'registry', message, signature)
      check(
        events.length <= r.M.length && same(events.slice(0, old.events.length), old.events),
        '拒绝缩短或替换已公示的变更'
      )
      check(tail === (n ? hash(events.at(-1)[0]) : J), '进度尾部摘要不符')
      if (same(old.events, events) && old.head[0][6] === final) return old
      check(
        !old.head[0][6] && at >= old.head[0][5] && (!final || requested >= r.R[15]),
        '终态已固定、时间回退或递补尚未截止'
      )
      // The registrar may receive another action while the prior progress request
      // is in flight. The registrar's signed snapshot is the inclusive lower
      // bound for the next event, not the later board response time.
      const fence = s.progressAt ?? targetAt(r.R[14])
      check(
        requested >= fence &&
          events.every(([m], i) => m[5] <= requested && (i < old.events.length || m[5] >= fence)),
        '拒绝回填或未来事件'
      )
      const head = this.sign(['qx/head/2', rid, J, n, tail, at, final])
      const next = { version: 2, events, head }
      const verified = verify({ ...s.bundle, changes: next }, publicOptions(t))
      check(verified.changes.status === 'pass', verified.changes.summary)
      this.db.add('head/' + rid + '/' + n + (final ? '-final' : ''), head)
      s.progressAt = requested
      s.bundle.changes = next
      return next
    })
  }
  summary(rid) {
    const s = this.get(rid),
      { trust, receipt: r, beacon, changes, draw, reveal } = s.bundle
    const { R } = r
    const at = this.clock()
    const status = r.stop
      ? r.stop[0][3]
      : s.deadline
        ? 'failed'
        : beacon
          ? changes?.head?.[0]?.[6]
            ? 'closed'
            : 'drawn'
          : r.C
            ? at < targetAt(R[14])
              ? 'sealed'
              : 'waiting'
            : at > R[13]
              ? 'pending'
              : s.lock
                ? 'signing'
                : at >= R[11]
                  ? 'review'
                  : at < R[10]
                    ? 'scheduled'
                    : 'open'
    return {
      rid,
      env: trust.env,
      status,
      now: at,
      T: hash(trust),
      C: r.C || s.draft?.C || null,
      description: r.description,
      R,
      round: R[18],
      targetAt: targetAt(R[14]),
      S: r.P[3],
      postedAt: r.posted?.[0]?.[3] ?? null,
      count: r.M?.length ?? s.draft?.M?.length ?? null,
      signers: Object.keys(s.signatures).sort(),
      extra: Object.keys(s.supplements).sort(),
      origins: trust.origins,
      received: s.source ?? null,
      disclosed: !!reveal,
      announced: !!draw,
      seq: changes?.events.length ?? 0,
      deadline: s.deadline ?? null,
      lock: s.lock ?? null,
    }
  }
  archive(rid, part) {
    const s = this.get(rid)
    if (part === 'summary') return this.summary(rid)
    if (part === 'bundle') return s.bundle
    if (part === 'sealed') return this.db.get('sealed/' + rid)
    if (part === 'body') return this.db.get('pre/' + rid)
    if (part === 'projection') return s.projection || null
    if (part === 'draft') return s.draft || null
    if (part === 'supplements') return s.supplements
    if (part === 'heads')
      return this.db.all('head/' + rid + '/').sort((a, b) => a[0][3] - b[0][3] || a[0][6] - b[0][6])
    check(['trust', 'receipt', 'beacon', 'reveal', 'draw', 'changes'].includes(part), '未知留档类型')
    return s.bundle[part] ?? null
  }
}
