/**
 * Local ceremony emulator. All roles are controlled by this process. A matching
 * transcript never certifies operational independence or a live drand beacon.
 * Persist keys and seed privately. Publish only the returned bundle.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { allocate } from './allocation.mjs'
import { verify } from './proof-verify.mjs'
import {
  VERSION,
  keysList,
  isHash,
  isId,
  isTime,
  digest,
  hash,
  signed,
  network,
  body,
  check,
  roundFor,
  targetAt,
  checkTimes,
  checkTickets,
  move,
  same,
} from './proof-core.mjs'
export { verify, verify as verifyProof, targetAt, roundFor }

export { parseProofJSON } from './parser.mjs'
export const newSeed = () => randomBytes(32).toString('hex')
export const createDemoKeys = () =>
  Object.fromEntries(
    keysList.map((id) => {
      const pair = generateKeyPairSync('ed25519')
      return [id, pair.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')]
    })
  )

function signer({ keys }) {
  const secret = {},
    pub = {}
  for (const id of keysList) {
    const key = createPrivateKey({ key: Buffer.from(keys[id], 'base64'), format: 'der', type: 'pkcs8' })
    check(key.asymmetricKeyType === 'ed25519', '密钥类型无效')
    secret[id] = key
    pub[id] = Buffer.from(createPublicKey(key).export({ format: 'jwk' }).x, 'base64url').toString('hex')
  }
  check(new Set(Object.values(pub)).size === keysList.length, '角色密钥重复')
  const attest = (id, value) => [id, sign(null, signed(id, value), secret[id]).toString('hex')]
  return { pub, attest, post: (value) => [value, attest('board', value)] }
}

export function publish(event) {
  const { pub, attest, post } = signer(event)
  const {
    series,
    seats,
    mode,
    open,
    close,
    review,
    bind,
    plan,
    settle,
    start,
    seed,
    hist = '0'.repeat(64),
  } = event
  const rid = event.id.toLowerCase(),
    round = roundFor(plan)
  check(isId(rid) && isId(series) && isHash(seed) && isHash(hist), '资源、系列、种子或历史版本无效')
  check(
    ['equal', 'care'].includes(mode) && Number.isInteger(seats) && seats >= 1 && seats <= 300,
    '模式或名额无效'
  )
  const chain = network(pub.beacon)
  const trust = { version: 2, env: 'demo', rid, keys: pub, scheme: 'demo-ed25519', chainHash: chain }
  const description = JSON.stringify([event.title ?? '', event.location ?? '', event.description ?? ''])
  check(Buffer.byteLength(description) <= 65536, '活动公示过长')
  const R = [
    rid,
    'demo',
    series,
    digest(description),
    hash(trust),
    seats,
    mode,
    VERSION,
    'order3',
    hist,
    open,
    close,
    review,
    bind,
    plan,
    settle,
    start,
    chain,
    round,
  ]
  checkTimes(R)
  const S = hash(['qx/seed/2', rid, seed]),
    P = ['qx/register/2', rid, hash(['qx/rules/2', R]), S]
  const registry = attest('registry', P)
  check(open > 0, '登记时间无效')
  const opened = post(['qx/open/2', rid, 1, open - 1, hash([P, registry])])
  return {
    trust,
    receipt: { version: 2, description, R, P, registry, opened },
    commitment: S,
    sealHash: null,
    round,
    witnesses: 0,
    order: [],
  }
}

function checkFrozen(event, bundle) {
  const original = publish(event)
  check(same(original.trust, bundle.trust), '模拟受信配置已改变')
  for (const [k, v] of Object.entries(original.receipt))
    check(same(v, bundle.receipt[k]), '场次锁定后不可变更 · ' + k)
}

function recordStop(event, bundle, kind, at, reason) {
  checkFrozen(event, bundle)
  const { R, P } = bundle.receipt,
    { attest, post } = signer(event)
  check(!bundle.receipt.stop && !bundle.receipt.C && isTime(at), '仅可终止未封存的活动')
  check(kind === 'cancelled' ? at >= R[10] && at < R[11] : at > R[13], '终止时间不合规')
  const msg = ['qx/stop/2', R[0], hash(P), kind, at, digest(reason)]
  const proof = attest('registry', msg)
  const board = post(['qx/stopped/2', R[0], 2, at, hash([msg, proof])])
  return { ...bundle, receipt: { ...bundle.receipt, stop: [msg, proof, board] } }
}
export const recordFailure = (event, bundle, { at }) => recordStop(event, bundle, 'failed', at, '')
export const recordCancellation = (event, bundle, { at, reason }) =>
  recordStop(event, bundle, 'cancelled', at, reason)

export function seal(event, bundle, tickets, options = {}) {
  checkFrozen(event, bundle)
  check(!bundle.receipt.stop && !bundle.receipt.C && !bundle.beacon, '已终止或封存，不能改稿')
  const { attest, post } = signer(event),
    receipt = structuredClone(bundle.receipt)
  const { P, R } = receipt,
    [, rid, G, S] = P
  const M = tickets
    .map(({ ticketId, tier }) => [ticketId, tier])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  checkTickets(R[6], R[5], M)
  const {
    lastEntrySeq = M.length,
    journalDigest = hash(['qx/demo-journal/2', rid, M]),
    resolvedDigest = hash(['qx/demo-resolved/2', rid, G]),
    postedAt = R[12],
    witnesses = 3,
  } = options
  check(
    isHash(journalDigest) &&
      isHash(resolvedDigest) &&
      Number.isSafeInteger(lastEntrySeq) &&
      lastEntrySeq >= M.length,
    '受理或异议记录无效'
  )
  check(isTime(postedAt) && postedAt >= R[12] && postedAt <= R[13], '公告签收不在见证窗口')
  check(witnesses === 3 || witnesses === 4, '需要至少三位不同见证人')
  const A = [
    'qx/accepted/2',
    rid,
    G,
    S,
    lastEntrySeq,
    journalDigest,
    R[9],
    resolvedDigest,
    hash(['qx/roster/2', M]),
    M.length,
  ]
  const C = hash(['qx/seal/2', P, A])
  Object.assign(receipt, {
    A,
    C,
    M,
    accepted: attest('registry', A),
    witnesses: Array.from({ length: witnesses }, (_, i) => attest('w' + (i + 1), ['qx/witness/2', rid, C])),
  })
  receipt.posted = post(['qx/posted/2', rid, 2, postedAt, hash(body(receipt))])
  return { ...bundle, receipt, sealHash: C, witnesses }
}

export function draw(event, bundle, { at = targetAt(event.plan) } = {}) {
  checkFrozen(event, bundle)
  const { C, R, M } = bundle.receipt,
    rid = R[0]
  const preliminary = verify(bundle)
  check(
    preliminary.code === 6 && !bundle.beacon && !bundle.draw && !bundle.changes,
    '须先校验封存记录且仅开奖一次 · ' + preliminary.summary
  )
  check(isTime(at) && at >= targetAt(R[14]), '预定轮次尚未到达')
  const { attest, post } = signer(event)
  const signature = attest('beacon', ['qx/demo-beacon/2', R[17], R[18]])[1]
  const beacon = { version: 2, scheme: 'demo-ed25519', chainHash: R[17], round: R[18], signature }
  const reveal = { version: 2, rid, C, seed: event.seed }
  const key = hash(['qx/draw/2', C, R[17], R[18], digest(Buffer.from(signature, 'hex'))])
  const { order } = allocate({
    tickets: M.map(([ticketId, tier]) => ({ ticketId, tier })),
    seats: R[5],
    mode: R[6],
    key,
  })
  const J = hash(['qx/order/2', rid, C, key, R[5], order])
  const claim = {
    version: 2,
    env: 'demo',
    rid,
    C,
    J,
    seats: R[5],
    rule: R[7],
    algorithm: R[8],
    round: R[18],
    roster: structuredClone(M),
    seed: event.seed,
    order,
  }
  const changes = { version: 2, events: [], head: post(['qx/head/2', rid, J, 0, J, at, 0]) }
  return { ...bundle, beacon, reveal, draw: claim, changes, order: [...order] }
}

function current(event, bundle, at) {
  checkFrozen(event, bundle)
  const report = verify(bundle)
  check(
    report.ok && report.changes.status === 'pass' && !report.changes.final,
    '原始顺序或递补记录无效，或已终结'
  )
  check(isTime(at) && at >= report.changes.asOf, '变更时间不得倒退')
  return report
}

export function appendChange(event, bundle, { at, action, ticketId, authRef = newSeed() }) {
  const { changes: state } = current(event, bundle, at)
  const { rid, J } = bundle.draw
  const { events, head } = bundle.changes
  check(
    at < event.settle && isHash(authRef) && !events.some(([e]) => e[9] === authRef),
    '授权过期、重复或引用无效'
  )
  const promoted = move(state, action, ticketId)
  const msg = ['qx/change/2', rid, J, events.length + 1, head[0][4], at, action, ticketId, promoted, authRef]
  const { attest, post } = signer(event)
  return {
    ...bundle,
    changes: {
      version: 2,
      events: [...events, [msg, attest('registry', msg)]],
      head: post(['qx/head/2', rid, J, events.length + 1, hash(msg), at, 0]),
    },
  }
}

export function finalize(event, bundle, { at = event.settle } = {}) {
  current(event, bundle, at)
  check(at >= event.settle, '递补期未结束')
  const head = bundle.changes.head[0]
  return { ...bundle, changes: { ...bundle.changes, head: signer(event).post([...head.slice(0, 5), at, 1]) } }
}

// Only edit a local copy. A platform claim can disagree with authentic public
// inputs without preventing the verifier from reconstructing the right answer.
export function tamperProof(bundle, kind) {
  const changed = structuredClone(bundle),
    { draw, receipt, beacon, changes } = changed
  check(draw, '仅可在开奖后对副本做实验')
  const flip = (x) => (x[0] === '0' ? '1' : '0') + x.slice(1)
  switch (kind) {
    case 'ticket':
      if (draw.roster.length) draw.roster[0][0] = draw.roster[1]?.[0] ?? 'QX-000'
      else draw.roster.push(['QX-001', 'E'])
      break
    case 'tier':
      if (draw.roster.length) draw.roster[0][1] = draw.roster[0][1] === 'R' ? 'L6' : 'R'
      else draw.roster.push(['QX-001', 'R'])
      break
    case 'seed':
      changed.reveal.seed = flip(changed.reveal.seed)
      break
    case 'seats':
      draw.seats = draw.seats === 300 ? 299 : draw.seats + 1
      break
    case 'order': {
      const a = draw.order
      if (a.length >= 2) [a[a.length - 2], a[a.length - 1]] = [a[a.length - 1], a[a.length - 2]]
      else if (a.length) a.pop()
      else a.push('QX-001')
      break
    }
    case 'beacon':
      beacon.signature = flip(beacon.signature)
      break
    case 'witness':
      receipt.witnesses.pop()
      break
    case 'time':
      receipt.posted[0][3] = receipt.R[13] + 1
      break
    case 'changes':
      changes.head[0][3]++
      break
    default:
      throw new Error('未知的副本实验')
  }
  return changed
}
