/** Authoritative registrar. Running on a separate origin, this office is the only
 * holder of the invitation roster, identity equivalences and settlement journal. */
import {
  check,
  isId,
  isHash,
  isTime,
  digest,
  hash,
  same,
  shape,
  checkSignature,
  targetAt,
  move,
} from '../server/proof-core.mjs'
import { verifyRegistration, verify, verifyList } from '../server/proof-verify.mjs'
import { tierFor, ownChance } from '../domain/allocation.mjs'
import { enrollment, descriptionOf, ruleArray } from './policy.mjs'
import { publicOptions, publicSeal, singleton, validateLock } from './board.mjs'
import { random, protect, sameKey } from './vault.mjs'
import { zero, witnesses } from './chain.mjs'

export const codeHash = (code) => digest('qx/credential/2/' + code)
export const issueCode = () => random()
const blank = () => ({ ledger: [], people: {}, active: null })
const personKey = (subject) => hash(['qx/principal/2', subject])
const phase = (s, at) => {
  const { R } = s.receipt
  if (s.stopped) return s.stopped
  if (s.final) return 'closed'
  if (s.J) return 'drawn'
  if (s.posted) return at >= targetAt(R[14]) ? 'waiting' : 'sealed'
  if (at > R[13]) return 'pending'
  if (at >= R[12]) return 'signing'
  if (at >= R[11]) return 'review'
  if (at >= R[10] && s.receipt.opened) return 'open'
  return 'scheduled'
}
const optionsFor = (m, history) => ({
  regular: tierFor({ history, n: 1, seats: 1, mode: m.mode }),
  scarce: tierFor({ history, n: 10, seats: 1, mode: m.mode }),
})
const basisDigest = (rid, ticket, b) =>
  hash([
    'qx/basis/2',
    rid,
    ticket,
    b.member,
    b.hist,
    b.history.map((i) => [i.n, i.seats, i.won ? 1 : 0]),
    b.regular,
    b.scarce,
    1,
  ])
const tally = (s) =>
  Object.entries(s.tickets)
    .filter(([, entry]) => entry.active)
    .map(([id]) => id)
    .sort()
function fixedList(s) {
  const ids = tally(s),
    R = s.receipt.R
  return ids.map((ticket) => [
    ticket,
    tierFor({ history: s.tickets[ticket].basis.history, n: ids.length, seats: R[5], mode: R[6] }),
  ])
}
const userFor = (s, code) => {
  check(isHash(code), '请从资格登记方领取个人凭据')
  const user = s.credentials[codeHash(code)]
  check(!!user, '该凭据不属于本场资格名册')
  return user
}
const stateVersion = (s, user) => {
  const ticket = s.holders[user.principal] || ''
  const entry = s.tickets[ticket]
  return [ticket, entry?.serial || 0, s.J || '', s.events.length, entry?.state || 'none']
}
const roomKey = (rid) => 'room/' + rid
const seriesKey = (series) => 'series/' + series
const participantSerial = (rid, token) => 'action/' + rid + '/' + token
function official(s, policy) {
  check(
    s.rid === policy.trust.rid &&
      same(s.receipt.R, ruleArray(policy, s.hist)) &&
      s.receipt.P[3] === hash(['qx/seed/2', s.rid, s.seed]),
    '预置活动或承诺已变更'
  )
  verifyRegistration(policy.trust, s.receipt, { opening: !s.receipt.opened })
}
const recordSummary = (m, user, entry, action, nonce, at) => [
  'qx/intent/2',
  m.rid,
  entry?.id || '',
  action,
  m.J || zero,
  m.events.length,
  entry?.serial || 0,
  entry?.state || 'none',
  nonce,
  at,
]
export function buildPublication(rid, r, replay, seed, key) {
  const { C, R, M } = r
  const reveal = { version: 2, rid, C, seed }
  const claim = {
    version: 2,
    env: R[1],
    rid,
    C,
    J: replay.J,
    seats: R[5],
    rule: R[7],
    algorithm: R[8],
    round: R[18],
    roster: M,
    seed,
    order: replay.order,
  }
  const draw = { ...claim, attestation: key.attest(['qx/publication/2', rid, hash(claim)]) }
  return { reveal, draw }
}
export class Registrar {
  constructor(db, key, clock = Date.now) {
    check(key.card.role === 'registry', '仅登记方可管理报名')
    this.db = db
    this.key = key
    this.clock = clock
  }
  policy(rid) {
    const p = enrollment(this.db, rid)
    check(sameKey(p.trust, this.key.card), '登记公钥变更')
    return p
  }
  get(rid) {
    const s = this.db.get(roomKey(rid))
    check(!!s, '登记方尚未开设该资源', 2)
    official(s, this.policy(rid))
    return s
  }
  update(rid, fn) {
    return this.db.write(this.clock, (at) => {
      const s = this.get(rid)
      const out = fn(s, at, this.policy(rid))
      this.db.set(roomKey(rid), s)
      return out
    })
  }
  provision(rid, accounts) {
    const p = this.policy(rid),
      { mandate: m, trust: t } = p
    check(Array.isArray(accounts) && accounts.length >= 1 && accounts.length <= 10000, '资格名册数量无效')
    const credentials = {},
      people = new Map()
    for (const row of accounts) {
      shape(row, ['subject', 'role', 'credential'], '资格记录')
      const { role, subject, credential } = row
      check(
        ['student', 'host'].includes(role) &&
          isId(subject) &&
          isHash(credential) &&
          credential !== zero &&
          !credentials[credential],
        '资格、凭据格式无效或重复'
      )
      const principal = personKey(subject)
      check(
        !people.has(principal) || people.get(principal) === role,
        '同一实名主体不能同时作为活动主办方和报名者'
      )
      people.set(principal, role)
      credentials[credential] = { role, principal }
    }
    check([...people.values()].filter((x) => x === 'host').length === 1, '每场只允许一个主办主体')
    return this.db.write(this.clock, (at) => {
      const k = seriesKey(m.series)
      const store = this.db.get(k) ?? blank()
      if (this.db.has(roomKey(rid))) {
        const s = this.get(rid)
        check(same(s.credentials, credentials), '实体已经登记，不可更换名册')
        // A retry sends exactly the originally signed request, without its later acknowledgement.
        const { opened, ...initial } = publicSeal(s.receipt)
        return initial
      }
      check(!store.active || m.mode === 'equal', '同一补偿系列上一场尚未完成结算')
      check(at >= t.validFrom && at < m.open, '须在开放前完成独立登记')
      if (m.mode === 'care') {
        store.active = rid
        this.db.set(k, store)
      }
      const hist = m.mode === 'equal' ? zero : hash(['qx/history/2', m.series, store.ledger])
      const seed = random(),
        R = ruleArray(p, hist),
        S = hash(['qx/seed/2', rid, seed])
      const P = ['qx/register/2', rid, hash(['qx/rules/2', R]), S]
      const receipt = { version: 2, description: descriptionOf(m), R, P, registry: this.key.attest(P) }
      verifyRegistration(t, receipt, { opening: true })
      const inventory = [
        'qx/inventory/2',
        rid,
        hash(t),
        hash(['qx/roll/2', accounts.map((row) => [personKey(row.subject), row.role, row.credential])]),
        people.size,
        at,
      ]
      this.db.add(roomKey(rid), {
        rid,
        seed,
        credentials,
        hist,
        receipt,
        inventory: singleton(this.key, inventory),
        tickets: {},
        holders: {},
        entries: [],
        reviews: [],
        events: [],
        notices: [],
        delivery: {},
      })
      return receipt
    })
  }
  opened(rid, opened) {
    return this.update(rid, (s, at, p) => {
      if (s.receipt.opened) check(same(s.receipt.opened, opened), '首次登记回执冲突')
      verifyRegistration(p.trust, { ...s.receipt, opened })
      check(opened[0][3] <= at + 2000, '登记与公告簿时钟异常')
      s.receipt.opened = opened
      return opened
    })
  }
  identity(s, code) {
    return userFor(s, code)
  }
  history(s, p, principal) {
    if (p.mandate.mode === 'equal') return []
    const state = this.db.get(seriesKey(p.mandate.series))
    check(
      state?.active === s.rid && s.hist === hash(['qx/history/2', p.mandate.series, state.ledger]),
      '历史版本缺失、冲突或未结算'
    )
    const rows = state.people[principal] || []
    const expected = state.ledger.filter((row) => this.db.has('participated/' + row[0] + '/' + principal))
    check(
      rows.length === expected.length &&
        rows.every(
          ([rid, item], i) =>
            rid === expected[i][0] &&
            this.db.get('participated/' + rid + '/' + principal) ===
              hash([rid, item.n, item.seats, item.won ? 1 : 0])
        ),
      '参场记录缺页或冲突，拒绝按新人处理'
    )
    return rows.map(([, item]) => item)
  }
  actions(s, user, at) {
    const state = phase(s, at),
      ticket = s.tickets[s.holders[user.principal]]
    if (user.role === 'host') return state === 'open' && !s.cancellation ? ['cancel'] : []
    const items = []
    if (state === 'open') {
      if (ticket?.active) items.push('withdraw')
      else if (ticket || Object.keys(s.tickets).length < 300) items.push('join')
    }
    if (ticket && ['open', 'review'].includes(state)) items.push('dispute')
    if (state === 'drawn' && at < s.receipt.R[15]) {
      if (s.seated.includes(ticket?.id)) items.push('release')
      if (s.waiting.includes(ticket?.id)) items.push('leave')
    }
    return items
  }
  view(rid, code) {
    const s = this.get(rid),
      { mandate: m, trust } = this.policy(rid),
      at = this.clock(),
      state = phase(s, at)
    const roster = at >= m.close && !s.stopped ? s.draft?.M || fixedList(s) : null
    const result = {
      rid,
      now: at,
      status: state,
      env: trust.env,
      T: hash(trust),
      title: m.title,
      site: m.site,
      eligibility: m.eligibility,
      R: s.receipt.R,
      count: tally(s).length,
      issued: Object.keys(s.tickets).length,
      roster,
      posted: !!s.posted,
      found: !!s.J,
      reportUrl: trust.origins.board + '/b/' + rid,
      pending: s.events.length - (s.ack || 0),
      cancelPending: !!s.cancellation && !s.cancelChecked && !s.stopped,
    }
    if (!code) return result
    const user = userFor(s, code),
      entry = s.tickets[s.holders[user.principal]]
    result.role = user.role
    result.actions = this.actions(s, user, at)
    if (entry) {
      const rank = s.order?.indexOf(entry.id) ?? -1
      const wait = s.waiting?.indexOf(entry.id) ?? -1
      const gates = s.posted && roster && entry.active
      const rows = gates ? roster.map(([ticketId, tier]) => ({ ticketId, tier })) : []
      const chance = gates
        ? ownChance({ mode: m.mode, seats: m.seats, tickets: rows }, entry.id, entry.basis.history)
        : null
      // A holder may carry this narrow, read-only statement to another device.
      // It cannot authorize any change or reveal a reusable credential or history.
      const last = s.entries[entry.serial - 1]?.[0]
      check(
        last && last[3] === entry.id && last[4] === (entry.active ? 'join' : 'withdraw'),
        '本人回执顺序冲突'
      )
      const statement = ['qx/slip/2', rid, result.T, entry.id, entry.serial, last[5], last[4]]
      result.personal = {
        slip:
          trust.env === 'live'
            ? 'QXS2.' + JSON.stringify([statement, this.key.attest(statement)])
            : undefined,
        id: entry.id,
        active: entry.active,
        status: entry.state,
        version: stateVersion(s, user),
        history: entry.basis.history,
        regular: entry.basis.regular,
        scarce: entry.basis.scarce,
        rank: rank < 0 ? null : rank + 1,
        wait: wait < 0 ? null : wait + 1,
        tier: roster?.find(([id]) => id === entry.id)?.[1] ?? null,
        probability: chance?.probability ?? null,
        chance,
        appeals: s.reviews
          .filter((x) => x.ticket === entry.id)
          .map(({ at, resolution, index }) => ({ at, resolution, index })),
        notices: s.notices.filter((x) => x.id === entry.id),
      }
    }
    return result
  }
  receipt(rid, code) {
    const s = this.get(rid),
      person = userFor(s, code),
      entry = s.tickets[s.holders[person.principal]]
    check(!!entry, '本场尚无本人回执')
    return {
      version: 2,
      scope: 'private',
      rid,
      ticket: entry.id,
      hist: s.hist,
      basis: entry.basis,
      T: s.receipt.R[4],
      records: s.entries.filter(([row]) => row[3] === entry.id),
      reviews: s.reviews.filter((x) => x.ticket === entry.id),
      confirmations: entry.confirmations,
    }
  }
  challenge(rid, code, action, note = '') {
    return this.update(rid, (s, at, p) => {
      const user = userFor(s, code),
        ticket = s.tickets[s.holders[user.principal]]
      check(this.actions(s, user, at).includes(action), '动作不可用，请核对当前身份、时限或候补进度')
      check(
        typeof note === 'string' &&
          note.length <= 200 &&
          (!['cancel', 'dispute'].includes(action) || note.trim()),
        '原因不能为空且不能超过 200 字'
      )
      const expires = Math.min(
        at + 90000,
        s.receipt.R[action === 'dispute' ? 12 : ['release', 'leave'].includes(action) ? 15 : 11]
      )
      const nonce = random(),
        version = stateVersion(s, user)
      const message = [...recordSummary(s, user, ticket, action, nonce, at), expires, digest(note)]
      this.db.set('challenge/' + rid + '/' + user.principal, {
        action,
        nonce,
        expires,
        version,
        note,
        message,
      })
      return { nonce, expires, version, action, summary: message, proof: this.key.attest(message) }
    })
  }
  confirm(rid, code, nonce) {
    check(isHash(nonce), '无效的一次性请求')
    return this.update(rid, (s, at, p) => {
      const user = userFor(s, code),
        old = this.db.get(participantSerial(rid, nonce))
      if (old) {
        check(old.principal === user.principal, '请求属于其他本人')
        return old.result
      }
      const k = 'challenge/' + rid + '/' + user.principal,
        ch = this.db.get(k)
      check(ch && ch.nonce === nonce && ch.expires > at, '确认码已失效，请重新查看')
      check(
        same(ch.version, stateVersion(s, user)) && this.actions(s, user, at).includes(ch.action),
        '票号、身份、场次或权益已变化，请重新确认'
      )
      this.db.drop(k)
      const { action, note } = ch
      const authRef = random()
      const ack = singleton(this.key, ['qx/consent/2', rid, hash(ch.message), authRef, at])
      let ticket = s.tickets[s.holders[user.principal]]
      if (action === 'join' || action === 'withdraw') {
        check(s.entries.length < 5000, '受理日志已达单页上限，暂停受理并人工核查')
        if (!ticket) {
          check(
            action === 'join' && Object.keys(s.tickets).length < 300,
            '本人没有可撤回的票或本场票号已发完'
          )
          const id = 'QX-' + String(Object.keys(s.tickets).length + 1).padStart(3, '0')
          const history = this.history(s, p, user.principal)
          const basis = { hist: s.hist, member: random(), history, ...optionsFor(p.mandate, history) }
          s.holders[user.principal] = id
          ticket = s.tickets[id] = { id, basis, principal: user.principal, serial: 0, confirmations: [] }
        }
        ticket.active = action === 'join'
        ticket.state = ticket.active ? 'joined' : 'withdrawn'
        const entry = [
          'qx/entry/2',
          rid,
          s.entries.length + 1,
          ticket.id,
          action,
          at,
          authRef,
          basisDigest(rid, ticket.id, ticket.basis),
        ]
        ticket.serial = entry[2]
        s.entries.push(singleton(this.key, entry))
      } else if (action === 'dispute') {
        check(s.reviews.length < 600, '异议较多，停止自动签认并联系登记方')
        const index = s.reviews.length + 1
        const item = { at, index, ticket: ticket.id, resolution: 'pending', note, authRef }
        item.submitted = singleton(this.key, [
          'qx/dispute/2',
          rid,
          index,
          ticket.id,
          at,
          digest(note),
          authRef,
        ])
        s.reviews.push(item)
      } else if (action === 'cancel') {
        check(!s.draft, '已经封存，禁止取消')
        const message = ['qx/stop/2', rid, hash(s.receipt.P), 'cancelled', at, digest(note)]
        s.cancellation = { message, proof: this.key.attest(message) }
        s.cancelReason = note
      } else {
        const next = move(s, action, ticket.id)
        const previous = s.events.at(-1)?.[0]
        const event = [
          'qx/change/2',
          rid,
          s.J,
          s.events.length + 1,
          previous ? hash(previous) : s.J,
          at,
          action,
          ticket.id,
          next,
          authRef,
        ]
        s.events.push(singleton(this.key, event))
        ticket.state = action === 'release' ? 'released' : 'left'
        s.notices.push({ id: ticket.id, at, state: ticket.state })
        if (next) {
          s.tickets[next].state = 'promoted'
          s.tickets[next].ever = true
          s.notices.push({ id: next, at, state: 'promoted' })
        }
      }
      if (ticket) ticket.confirmations.push({ message: ch.message, ack })
      const result = {
        action,
        at,
        ack,
        ticket: ticket?.id || '',
        pending: ['release', 'leave', 'cancel'].includes(action),
      }
      this.db.add(participantSerial(rid, nonce), { principal: user.principal, result })
      return result
    })
  }
  resolveAppeal(rid, index) {
    return this.update(rid, (s, at, p) => {
      const row = s.reviews[index - 1]
      check(
        row && row.resolution === 'pending' && !s.draft && at >= p.mandate.close && at <= p.mandate.bind,
        '请在报名截止后、锁稿前处理尚未解决的异议'
      )
      const item = s.tickets[row.ticket]
      const evidence = s.entries.filter(([entry]) => entry[3] === item.id)
      check(evidence.length > 0, '缺少事前受理证据，不得事后补票')
      for (const [entry, sig] of evidence) {
        checkSignature(p.trust, 'registry', entry, sig)
        check(
          entry[5] < p.mandate.close && entry[7] === basisDigest(rid, item.id, item.basis),
          '受理证据有冲突，停止签认'
        )
      }
      check(same(item.basis.history, this.history(s, p, item.principal)), '历史证据冲突')
      const actual = evidence.at(-1)[0][4] === 'join'
      row.resolution = item.active === actual ? 'confirmed' : 'corrected'
      item.active = actual
      item.state = actual ? 'joined' : 'withdrawn'
      row.resolvedAt = at
      row.answer = singleton(this.key, [
        'qx/resolved/2',
        rid,
        index,
        item.id,
        row.resolution,
        at,
        hash(row.submitted),
        hash(evidence),
      ])
      return row.resolution
    })
  }
  draft(rid) {
    return this.update(rid, (s, at, p) => {
      if (s.draft) return { receipt: s.draft, projection: s.projection }
      check(
        at >= p.mandate.review && at <= p.mandate.bind && !s.stopped && s.receipt.opened,
        '尚未结束异议期、已终止或已错过签认窗口'
      )
      check(
        s.reviews.every((x) => x.answer && x.resolution !== 'pending'),
        '有未决异议，禁止签认'
      )
      const expected = new Map()
      const journal = s.entries.map(([entry, sig], i) => {
        const [, id, n, ticket, action, time, ref, basis] = entry
        checkSignature(p.trust, 'registry', entry, sig)
        check(
          id === rid &&
            i + 1 === n &&
            time < p.mandate.close &&
            basis === basisDigest(rid, ticket, s.tickets[ticket].basis),
          '受理日志缺页或冲突'
        )
        expected.set(ticket, action === 'join')
        return [n, ticket, action, time, ref]
      })
      check(expected.size === Object.keys(s.tickets).length, '申请与发票记录不齐全')
      for (const [id, ticket] of Object.entries(s.tickets)) {
        check(
          ticket.active === expected.get(id) &&
            s.holders[ticket.principal] === id &&
            same(ticket.basis.history, this.history(s, p, ticket.principal)),
          '身份、最终受理状态或历史不一致'
        )
      }
      const reviews = s.reviews.map((x) => [x.index, x.ticket, x.resolution, x.resolvedAt, hash(x.answer)])
      const { P } = s.receipt,
        M = fixedList(s)
      const A = [
        'qx/accepted/2',
        rid,
        P[2],
        P[3],
        journal.length,
        hash(['qx/journal/2', journal]),
        s.hist,
        hash(['qx/resolved/2', reviews]),
        hash(['qx/roster/2', M]),
        M.length,
      ]
      const C = hash(['qx/seal/2', P, A])
      s.draft = { ...s.receipt, M, A, C, accepted: this.key.attest(A) }
      verifyList(p.trust, s.draft)
      s.projection = { journal, reviews }
      return { receipt: s.draft, projection: s.projection }
    })
  }
  reserved(rid, lock) {
    return this.update(rid, (s, at, p) => {
      validateLock(p.trust, s.draft, lock)
      check(!s.lock || same(s.lock, lock), '公告簿的预留稿发生变化')
      s.lock = lock
      return true
    })
  }
  async packet(rid, role) {
    const s = this.get(rid),
      { trust: t } = this.policy(rid)
    check(
      witnesses.includes(role) && s.lock && !s.stopped && this.clock() <= s.receipt.R[13],
      '尚未锁定唯一稿或签认窗口已结束'
    )
    validateLock(t, s.draft, s.lock)
    const scope = [rid, hash(t), s.draft.C, role]
    const audit = {
      scope,
      seed: s.seed,
      inventory: s.inventory,
      entries: s.entries,
      bases: Object.values(s.tickets).map((ticket) => [ticket.id, ticket.basis, ticket.confirmations]),
      reviews: s.reviews.map((x) => [x.submitted, x.answer]),
    }
    const encrypted = await protect(t.escrow[role], scope, audit)
    return { trust: t, role, receipt: s.draft, lock: s.lock, encrypted }
  }
  stopRequest(rid, deadline) {
    const s = this.get(rid),
      t = this.policy(rid).trust
    if (!deadline) {
      check(s.cancellation && this.clock() < s.receipt.R[11], '取消申请已迟到或不存在')
      return s.cancellation
    }
    checkSignature(t, 'board', ...deadline)
    const [tag, id, p, at] = deadline[0]
    check(
      tag === 'qx/deadline/2' && id === rid && p === hash(s.receipt.P) && at > s.receipt.R[13] && !s.posted,
      '缺公告簿逾期证明'
    )
    const message = ['qx/stop/2', rid, p, 'failed', this.clock(), hash(deadline)]
    return { message, proof: this.key.attest(message) }
  }
  sync(rid, bundle) {
    const p = this.policy(rid)
    check(same(p.trust, bundle.trust), '站外预置信任根与公告簿不符')
    const vr = verify(bundle, publicOptions(p.trust))
    check([2, 6, 7, 8].includes(vr.code) && vr.replay.G, vr.summary)
    return this.update(rid, (s, at, p) => {
      const r = bundle.receipt,
        m = p.mandate
      check(same(publicSeal(r), s.receipt), '错场或初始登记冲突')
      if (r.stop) {
        check(vr.code === 7 && !s.posted, '无效的停止记录')
        if (s.stopped) check(s.stopped === r.stop[0][3], '终止记录冲突')
        s.stopped = r.stop[0][3]
        if (m.mode === 'care') {
          const series = this.db.get(seriesKey(m.series))
          if (series.active === rid) {
            series.active = null
            this.db.set(seriesKey(m.series), series)
          }
        }
        return s.stopped
      }
      check(!s.stopped && (!s.posted || r.C), '收到过期或冲突的公开档案')
      if (!r.C) return phase(s, at)
      check(
        s.lock && r.C === s.draft?.C && same(s.draft.M, r.M) && (!s.posted || same(s.posted, r.posted)),
        '登记清单与外部封存原件不一致'
      )
      s.posted = r.posted
      if (!bundle.beacon) {
        check(!s.J, '拒绝以旧凭证覆盖已知原序')
        return 'sealed'
      }
      check(
        at >= vr.replay.targetAt &&
          vr.replay.J &&
          vr.changes.status === 'pass' &&
          vr.changes.asOf <= at + 2000,
        '无有效原始排名、时钟或完整进度'
      )
      if (!s.J) {
        s.J = vr.replay.J
        s.order = vr.order
        s.seated = s.order.slice(0, m.seats)
        s.waiting = s.order.slice(m.seats)
        for (const id of s.order) {
          const e = s.tickets[id]
          e.ever = s.seated.includes(id)
          e.state = e.ever ? 'won' : 'waiting'
          s.notices.push({ id, state: e.state, at })
        }
      }
      const remote = bundle.changes.events
      check(
        s.J === vr.replay.J &&
          same(s.order, vr.order) &&
          vr.changes.seq >= (s.ack || 0) &&
          same(s.events.slice(0, remote.length), remote) &&
          (!s.final || vr.changes.final),
        '排序、递补前缀或进度与登记方不一致'
      )
      const head = bundle.changes.head
      if (s.head) check(s.head[0][5] <= head[0][5], '拒绝时间倒退的进度')
      s.ack = remote.length
      s.head = head
      if (vr.changes.final) {
        check(
          at >= m.settle &&
            s.ack === s.events.length &&
            same(s.seated, vr.changes.seated) &&
            same(s.waiting, vr.changes.waiting),
          '最终权益与登记记录不一致'
        )
        if (!s.final) {
          const key = seriesKey(m.series)
          if (m.mode === 'care') {
            const series = this.db.get(key)
            check(
              series.active === rid && hash(['qx/history/2', m.series, series.ledger]) === s.hist,
              '系列冲突，停止结算'
            )
            for (const id of s.order) {
              const { principal, ever } = s.tickets[id]
              const item = { n: s.order.length, seats: m.seats, won: !!ever }
              this.db.add(
                'participated/' + rid + '/' + principal,
                hash([rid, item.n, item.seats, item.won ? 1 : 0])
              )
              ;(series.people[principal] ??= []).push([rid, item])
            }
            series.ledger.push([rid, s.J, hash(head)])
            series.active = null
            this.db.set(key, series)
          }
          this.db.add('settlement/' + rid, { J: s.J, head, at })
          s.final = true
        }
      }
      return phase(s, at)
    })
  }
  publication(rid) {
    const s = this.get(rid)
    check(s.J && this.clock() >= targetAt(s.receipt.R[14]), '尚未独立核对指定轮')
    return buildPublication(rid, s.draft, { J: s.J, order: s.order }, s.seed, this.key)
  }
  progress(rid) {
    const s = this.get(rid),
      at = this.clock()
    check(s.J && !s.final, '未取得原序或已经结算')
    const tail = s.events.length ? hash(s.events.at(-1)[0]) : s.J
    const message = ['qx/progress/2', rid, s.J, s.events.length, tail, at, at >= s.receipt.R[15] ? 1 : 0]
    return { events: s.events, message, signature: this.key.attest(message) }
  }
  redeem(rid, subject, ticket, proof) {
    const t = this.policy(rid).trust
    const report = verify(proof, publicOptions(t))
    return this.update(rid, (s, at) => {
      check(
        same(t, proof.trust) &&
          report.steps.every((row) => row.status === 'pass') &&
          report.changes.status === 'pass' &&
          report.replay.J === s.J &&
          report.changes.final &&
          s.final &&
          same(proof.changes.head, s.head) &&
          this.db.has('settlement/' + rid),
        '待复核，未取得完整终态或最新权益'
      )
      check(
        s.holders[personKey(subject)] === ticket && report.changes.seated.includes(ticket),
        '凭据与本人资格或最终持席不符'
      )
      check(!Object.hasOwn(s.delivery, ticket), '本票已发放，禁止重复领取')
      const record = ['qx/claim/2', rid, s.J, ticket, hash(s.head), at, random()]
      s.delivery[ticket] = singleton(this.key, record)
      return s.delivery[ticket]
    })
  }
  // This call uses no platform resources. An outage retries exactly the same materials.
  async reconcile(rid, board) {
    const s = this.get(rid),
      now = this.clock(),
      { R } = s.receipt
    if (s.stopped || s.final) return
    if (!s.receipt.opened) {
      const opened = await board.register(rid, s.receipt)
      this.opened(rid, opened)
      return
    }
    if (s.cancellation && !s.cancelChecked) {
      if (now < R[11]) await board.stop(rid, this.stopRequest(rid))
      const archive = await board.archive(rid, 'bundle')
      this.sync(rid, archive)
      if (archive.receipt.stop || now < R[11]) return
      this.update(rid, (state) => {
        state.cancelChecked = true
      })
    }
    if (now < R[12]) return
    if (!s.lock && now <= R[13]) {
      const proposal = this.draft(rid)
      const lock = await board.reserve(rid, proposal)
      this.reserved(rid, lock)
    }
    const bundle = await board.archive(rid, 'bundle')
    // A reservation may have committed even if its response was lost.
    if (bundle.receipt.C && !s.lock && s.draft && now > R[13]) {
      const { lock } = await board.archive(rid, 'summary')
      this.reserved(rid, lock)
    }
    this.sync(rid, bundle)
    if (bundle.receipt.stop) return
    if (!bundle.receipt.C && now > R[13]) {
      const { deadline } = await board.archive(rid, 'summary')
      if (deadline) {
        await board.stop(rid, this.stopRequest(rid, deadline))
        this.sync(rid, await board.archive(rid, 'bundle'))
      }
      return
    }
    if (bundle.beacon) {
      if (!bundle.draw) await board.disclose(rid, this.publication(rid))
      const latest = this.get(rid)
      if (!latest.final && (latest.ack < latest.events.length || this.clock() >= R[15])) {
        const progress = this.progress(rid)
        await board.progress(rid, progress)
        this.sync(rid, await board.archive(rid, 'bundle'))
      }
    }
  }
}
