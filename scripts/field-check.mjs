/** Online integration drill. Real wall clock and real Quicknet, no role
 * independence claim. Never pass a real person's name, key, or registration. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { strict as assert } from 'node:assert'
import { field } from '../tests/support/field.mjs'
import { inspect } from '../tools/verify/verify.mjs'
import { verify } from '../server/proof-verify.mjs'
import { hash, targetAt } from '../server/proof-core.mjs'
import { relays, fromRelay } from '../ceremony/network.mjs'

const now = Date.now()
const f = field({
  realTime: true,
  people: 30,
  base: now,
  mandate: {
    title: '蓝晒工作坊 · 原轮实测',
    seats: 10,
    mode: 'equal',
    slot: 'wall-' + now,
    open: now + 5000,
    close: now + 16000,
    review: now + 19000,
    bind: now + 38000,
    plan: now + 69000,
    settle: now + 100000,
    start: now + 500000,
  },
})
const {
  rid,
  nodes: { board, registry },
  m,
  users,
  anchors,
} = f
const dir = resolve('.local/runs/' + rid)
mkdirSync(dir, { recursive: true })
console.log('public files', dir)
const save = (name, v) =>
  writeFileSync(join(dir, name + '.json'), JSON.stringify(v), { flag: 'wx', flush: true })
const log = []
function mark(step, detail = {}) {
  const item = { at: Date.now(), step, ...detail }
  log.push(item)
  console.log(new Date(item.at).toISOString(), step, JSON.stringify(detail))
}
const until = (t) => delay(Math.max(0, t - Date.now() + 25))
try {
  f.register()
  const reg = board.archive(rid, 'bundle')
  const target = targetAt(m.plan),
    round = reg.receipt.R[18]
  save('trust', reg.trust)
  save('opening', reg.receipt)
  mark('registered', { rid, T: anchors.fingerprint, round, target })
  await until(m.open)
  for (const code of users) f.act(code)
  f.act(users[1], 'withdraw')
  f.act(users[1], 'join')
  f.act(users[3], 'dispute', '核对回执')
  mark('registered-30', { issued: registry.view(rid).issued })
  await until(m.close)
  registry.resolveAppeal(rid, 1)
  await until(m.review)
  f.lock()
  for (const role of ['w1', 'w3', 'w4']) await f.endorse(role)
  const sealed = board.archive(rid, 'sealed')
  save('receipt', sealed.receipt)
  assert.equal(inspect(sealed, anchors).code, 6)
  assert.ok(Date.now() < target)
  mark('sealed', {
    C: sealed.receipt.C,
    signers: sealed.receipt.witnesses.map((x) => x[0]),
    posted: sealed.receipt.posted[0][3],
  })
  const before = hash(sealed)
  await f.endorse('w2')
  assert.equal(hash(board.archive(rid, 'sealed')), before)
  save('supplements', board.archive(rid, 'supplements'))
  save('projection', board.archive(rid, 'projection'))
  mark('fourth-supplement')
  await until(target + 450)
  let beacon
  while (!beacon && Date.now() < m.settle - 4500) {
    const proofs = await Promise.allSettled(
      relays.map((origin) => fromRelay(round, origin, AbortSignal.timeout(4100)))
    )
    const sources = proofs.map((p, i) => (p.status === 'fulfilled' ? relays[i] : null)).filter(Boolean)
    const valid = proofs.filter((p) => p.status === 'fulfilled').map((p) => p.value)
    if (!valid.length) {
      await delay(1300)
      continue
    }
    assert.ok(valid.every((v) => hash(v) === hash(valid[0])))
    beacon = valid[0]
    mark('public-round', { round, sources })
  }
  assert.ok(beacon, 'no valid proof before end of exercise; no substitute permitted')
  save('beacon', beacon)
  const bare = inspect({ ...sealed, beacon }, { ...anchors, trace: 'QX-017' })
  assert.equal(bare.code, 2)
  assert.equal(bare.replay.order.length, 30)
  mark('offline-replay-before-reveal', { J: bare.replay.J, rank: bare.trace.rank })
  await board.acceptBeacon(rid, beacon)
  await registry.reconcile(rid, board)
  const announced = board.archive(rid, 'bundle')
  const official = verify(announced)
  assert.equal(official.code, 8, official.summary)
  assert.equal(official.replay.J, bare.replay.J)
  assert.deepEqual(official.order, bare.replay.order)
  const codeOf = (id) => users[Number(id.slice(3)) - 1]
  const stale = registry.challenge(rid, codeOf(official.order[10]), 'leave')
  f.act(codeOf(official.order[0]), 'release')
  assert.throws(() => registry.confirm(rid, codeOf(official.order[10]), stale.nonce))
  await registry.reconcile(rid, board)
  mark('handover', { released: official.order[0], promoted: official.order[10] })
  await until(m.settle)
  await registry.reconcile(rid, board)
  const final = board.archive(rid, 'bundle')
  const independent = inspect(final, { ...anchors, trace: 'QX-017' })
  assert.equal(independent.code, 8, independent.summary)
  assert.equal(independent.changes.final, true)
  assert.equal(independent.replay.J, bare.replay.J)
  assert.ok(independent.changes.seated.includes(official.order[10]))
  for (const part of ['changes', 'draw', 'reveal']) save(part, final[part])
  save('bundle', final)
  save('heads', board.archive(rid, 'heads'))
  mark('final', {
    J: independent.replay.J,
    sequence: independent.changes.seq,
    certified: independent.certified,
  })
} finally {
  save('timeline', { type: 'controlled-quicknet-rehearsal', independence: false, log })
  f.close()
}
