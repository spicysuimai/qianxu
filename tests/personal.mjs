import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { field, genesis } from './support/field.mjs'
import { evaluate } from '../tools/observer/start.mjs'
import { ownChance, probabilities, tierFor } from '../domain/allocation.mjs'
const target = genesis + 999 * 3000
const original = JSON.parse(readFileSync('tools/verify/fixtures/quicknet-1000.json'))
const stringify = JSON.stringify
test('WF-03 | private summary keeps the actual streak, exact probability, opportunity and adjustment distinct', () => {
  const mode = 'care',
    id = 'QX-001',
    seats = 1,
    n = 100
  const history = Array.from({ length: 125 }, () => ({ n, seats, won: false }))
  const tickets = history
    .slice(0, n)
    .map((_, i) => ({
      ticketId: 'QX-' + String(i + 1).padStart(3, '0'),
      tier: i === 0 ? 'L6' : i === 1 ? 'R' : 'N',
    }))
  const candidate = { tickets, mode, seats }
  const mine = ownChance(candidate, id, history)
  assert.deepEqual(mine.window, { length: 100, half: 50, opportunity: '1', won: 0 })
  assert.equal(mine.misses, 125)
  assert.equal(mine.fraction, '31/2500')
  assert.equal(mine.deltaPp, 0.24)
  assert.equal(mine.equal, '1/100')
  assert.equal(ownChance(candidate, 'QX-003', []).deltaPp, 0)
  assert.equal(ownChance(candidate, 'QX-003', []).probability, '0.01')
  assert.equal(ownChance(candidate, 'QX-002', [{ n, seats, won: true }]).deltaPp, -0.24)
  assert.equal(Number(mine.probability), probabilities(candidate)[id])
  history[99].won = true
  assert.equal(tierFor({ history, n, seats, mode }), 'S')
  assert.throws(() => ownChance(candidate, id, history))
  tickets[0].tier = 'S'
  assert.equal(ownChance(candidate, id, history).misses, 25)
  history[69].won = true
  tickets[0].tier = 'M'
  assert.equal(ownChance(candidate, id, history).window.won, 2)
})
test('F03/F04 | compare a private receipt with the sealed public journal before and after the beacon', async (t) => {
  const f = field({ base: target - 96000, people: 13, mandate: { seats: 1 } })
  t.after(() => {
    f.close()
    rmSync(f.root, { recursive: true, force: true, maxRetries: 3 })
  })
  const {
    rid,
    nodes: { registry, board },
    m,
    users,
  } = f
  f.register()
  f.set(m.open)
  for (const u of users) f.act(u)
  const old = registry.receipt(rid, users[1])
  assert.equal(registry.view(rid, users[1]).personal.chance, null)
  f.act(users[1], 'withdraw')
  f.act(users[1], 'join')
  f.act(users[0], 'withdraw')
  f.set(m.close)
  f.act(users[1], 'dispute', '请复核本人档位')
  f.set(m.close + 1)
  registry.resolveAppeal(rid, 1)
  f.set(m.review)
  f.lock()
  for (const role of ['w2', 'w4', 'w1', 'w3']) await f.endorse(role)
  await registry.reconcile(rid, board)
  const own = registry.receipt(rid, users[1])
  const paper = () => board.archive(rid, 'bundle')
  const journal = board.archive(rid, 'projection')
  const extra = board.archive(rid, 'supplements')
  const run = (personal = own, j = journal, s = extra, bundle = paper()) =>
    evaluate({
      sources: { bundle: stringify(bundle) },
      projection: stringify(j),
      supplements: stringify(s),
      personal: stringify(personal),
    })
  const accept = run()
  assert.equal(accept.code, 6, accept.summary)
  assert.match(accept.personalCheck, /1\/12/)
  assert.equal(run(old).code, 2)
  assert.match(run(old).personalCheck, /较新/)
  assert.match(run(registry.receipt(rid, users[0])).personalCheck, /已撤回/)
  assert(accept.supplementary.join('').includes('w3'))
  assert(!stringify(accept).includes(own.basis.member))
  assert(!stringify(accept).includes('请复核本人档位'))
  for (const mutate of [
    (x) => x.records.pop(),
    (x) => x.records[0][0][2]++,
    (x) => x.confirmations.pop(),
    (x) => (x.ticket = 'QX-007'),
    (x) => x.basis.history.push({ n: 100, seats: 1, won: true }),
    (x) => (x.basis.regular = 'R'),
    (x) => (x.reviews[0].note = '修改'),
    (x) => (x.confirmations[0].message[3] = 'withdraw'),
    (x) => x.records.reverse(),
  ]) {
    const copy = structuredClone(own)
    mutate(copy)
    assert.equal(run(copy).code, 3)
  }
  const broken = structuredClone(extra)
  broken.w3[1][0][4]++
  assert.equal(run(own, journal, broken).code, 3)
  assert.equal(run(own, { journal: journal.journal.slice(1), reviews: journal.reviews }).code, 3)
  f.set(target)
  await board.acceptBeacon(rid, original)
  await registry.reconcile(rid, board)
  const before = paper()
  const winner = before.draw.order[0]
  const token = users[Number(winner.slice(-3)) - 1]
  f.act(token, 'release')
  await registry.reconcile(rid, board)
  const latest = registry.receipt(rid, token)
  assert.equal(run(latest, journal, extra, before).code, 2)
  assert.equal(run(latest).code, 8)
  assert.equal(run().code, 8)
})
