import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { field, defaults, genesis } from './support/field.mjs'
import { verify, verifyRegistration } from '../server/proof-verify.mjs'
import { digest, hash, roundFor, targetAt, body } from '../server/proof-core.mjs'
import { quick, trustFields, verifyBeaconFile } from '../ceremony/chain.mjs'
import { obtain, authenticate, relayURL, relays } from '../ceremony/network.mjs'
import { admit, approve, checkPolicy, makePolicy } from '../ceremony/policy.mjs'
import { createVault, openVault, protect, random } from '../ceremony/vault.mjs'
import { Books } from '../ceremony/db.mjs'
import { Registrar, codeHash } from '../ceremony/registry.mjs'
import { Board } from '../ceremony/board.mjs'
import { serveOffice } from '../ceremony/services.mjs'
import { exchange, boardLink } from '../ceremony/http.mjs'
import { inspect } from '../tools/verify/verify.mjs'
import { verifierHash, reviewControl } from '../tools/verify/control.mjs'
import { verifyQuicknet } from '../tools/verify/quicknet.mjs'
import { Witness } from '../tools/witness/signer.mjs'
import { expectedTier } from '../tools/witness/review.mjs'
import { evaluate } from '../tools/observer/start.mjs'
import { authenticatedProjection, extendsPublic, fieldReader } from '../server/field-reader.mjs'
import { start } from '../server/index.mjs'

const fix = (round) =>
  JSON.parse(readFileSync(new URL('../tools/verify/fixtures/quicknet-' + round + '.json', import.meta.url)))
const correct = fix(1000),
  other = fix(1001)
const target = genesis + 999 * 3000
const featured = JSON.parse(readFileSync(new URL('../docs/quicknet/featured.json', import.meta.url)))
const saved = () =>
  JSON.parse(readFileSync(new URL('../docs/quicknet/' + featured.round + '/bundle.json', import.meta.url)))
function make(t, opt = {}) {
  const f = field({ base: target - (opt.env === 'live' ? 366000 : 96000), ...opt })
  t.after(() => {
    f.close()
    rmSync(f.root, { recursive: true, force: true, maxRetries: 3 })
  })
  return f
}
function signCheck(view) {
  return { checks: [true, true, true, true], suffix: view.C.slice(-8) }
}
function enroll(f) {
  f.register()
  f.set(f.m.open)
  f.users.forEach((u) => f.act(u))
}
async function sealed(t, opt = {}) {
  const f = make(t, opt)
  enroll(f)
  f.set(f.m.review)
  f.lock()
  for (const id of ['w1', 'w2', 'w3']) await f.endorse(id)
  return f
}
async function published(f) {
  const {
    rid,
    nodes: { registry, board },
  } = f
  f.set(target)
  await board.acceptBeacon(rid, correct)
  await registry.reconcile(rid, board)
  return board.archive(rid, 'bundle')
}
const results = (bundle, code, options = {}) => {
  for (const verifier of [verify, inspect]) {
    const r = verifier(bundle, options)
    assert.equal(r.code, code, verifier.name + ' ' + r.summary)
    assert.equal(r.certified, false)
  }
}
const changed = (x) => (x[0] === '1' ? '2' : '1') + x.slice(1)

test('F01/F12 | two origins, six distinct role cards, sealed entity, preapproved series, no reset or reuse', (t) => {
  const f = make(t)
  const { policy, db, keys, m, origins, cards, clock, anchors } = f
  const T = hash(policy.trust)
  assert.equal(checkPolicy(policy), T)
  assert.equal(admit(db.board, keys.board.card, policy, anchors, clock()), T)
  assert.throws(() => admit(db.board, keys.board.card, policy, { fingerprint: random() }, clock()), /指纹/)
  for (const amend of [
    { title: '改标题' },
    { series: 'different', slot: 'same-site', site: '测试工坊 102' },
    { slot: 'other' },
    { seats: 300 },
  ])
    assert.throws(() => f.approveOne({ ...m, ...amend }), /锁定|占用/)
  assert.throws(() => f.approveOne({ ...m, slot: 'different', start: m.start + 1, mode: 'equal' }), /系列/)
  const raw = { env: 'demo', origins, mandate: m, cards, validFrom: clock() }
  for (const seats of [0, 301, 2.5]) assert.throws(() => makePolicy({ ...raw, mandate: { ...m, seats } }))
  for (const seats of [1, 300])
    assert.equal(makePolicy({ ...raw, mandate: { ...m, seats } }).mandate.seats, seats)
  assert.throws(() => makePolicy({ ...raw, cards: cards.slice(1) }))
  assert.throws(() => makePolicy({ ...raw, origins: { registry: origins.board, board: origins.board } }))
  assert.throws(
    () =>
      makePolicy({ ...raw, cards: cards.map((c) => (c.role === 'w2' ? { ...c, holder: 'duplicate' } : c)) }),
    /签名/
  )
  for (const k of ['keys', 'holders', 'escrow']) {
    const t = structuredClone(policy.trust)
    t[k].w1 = t[k].w2
    assert.throws(() => trustFields(t))
  }
  assert.throws(() => makePolicy({ ...raw, env: 'live' }))
  assert.equal(roundFor(target), 1000)
  assert.equal(roundFor(target + 1), 1001)
  assert.equal(targetAt(target - 2999), target)
  assert.throws(() => makePolicy({ ...raw, mandate: { ...m, bind: target - 29999 } }))
  assert.ok(makePolicy({ ...raw, mandate: { ...m, bind: target - 30000 } }))
  assert.throws(() => approve(keys.registry, policy, random(), clock()))
  assert.throws(() => keys.w1.attest(['qx/change/2']))
})
test('F02 | public card alone, missing prior ledger, wrong password and another office cannot substitute for a signer', (t) => {
  const f = make(t)
  const dir = join(f.root, 'w1')
  assert.throws(() => openVault(dir, random()), /无法解锁/)
  const key = openVault(dir, f.passwords.w1)
  assert.deepEqual(key.card, f.keys.w1.card)
  assert.throws(() => createVault(dir, key.card, random()), /重复/)
  assert.throws(() => new Books(dir, f.keys.w2.card))
  assert.throws(() => new Books(join(f.root, 'not-enrolled'), key.card), /停止签发/)
  assert.throws(() => new Books(dir, key.card, { init: true }))
  assert.throws(() => openVault(dir, '123'))
  const locked = JSON.parse(readFileSync(join(dir, 'vault.json')))
  assert(!JSON.stringify(locked).includes(f.passwords.w1))
  assert(!JSON.stringify(locked).includes('"d":'))
  const clock = f.clock()
  assert.throws(
    () =>
      f.db.board.write(
        () => clock - 1,
        () => {}
      ),
    /时钟回退/
  )
  assert.throws(() =>
    f.db.board.write(f.clock, () => {
      f.db.board.add('partial', {})
      throw Error('interruption')
    })
  )
  assert.equal(f.db.board.has('partial'), false)
})
test('F03/T04/T06 | unique person, host aliases, retries and precise withdrawal/entry cutoffs', (t) => {
  const f = make(t)
  const {
    rid,
    m,
    admin,
    users,
    nodes: { registry: r, board: b },
  } = f
  const alias = random()
  assert.throws(
    () =>
      r.provision(rid, f.accounts.concat({ subject: 'owner', role: 'student', credential: codeHash(alias) })),
    /主办方/
  )
  const roll = f.accounts.concat({ subject: 'member-0', role: 'student', credential: codeHash(alias) })
  f.register(rid, roll)
  assert.doesNotThrow(() => f.register(rid, roll))
  assert.throws(() => f.register(), /更换名册/)
  assert.throws(() => f.act(admin))
  assert.throws(() => f.act(users[0]))
  f.set(m.open)
  assert.throws(() => f.act(admin), /动作/)
  const a = r.challenge(rid, users[0], 'join'),
    duplicate = r.challenge(rid, alias, 'join')
  assert.throws(() => r.confirm(rid, users[0], a.nonce), /失效/)
  const res = r.confirm(rid, alias, duplicate.nonce)
  assert.deepEqual(r.confirm(rid, users[0], duplicate.nonce), res)
  assert.throws(() => r.confirm(rid, users[1], duplicate.nonce), /本人/)
  assert.throws(() => f.act(users[0]), /动作/)
  f.act(users[0], 'withdraw')
  assert.equal(f.act(alias).ticket, res.ticket)
  f.set(m.close - 1)
  const next = r.challenge(rid, users[2], 'join')
  const early = f.act(users[1])
  assert.equal(early.at, m.close - 1)
  assert.equal(r.view(rid).count, 2)
  f.set(m.close)
  assert.throws(() => r.confirm(rid, users[2], next.nonce), /失效/)
  assert.throws(() => f.act(users[1], 'withdraw'))
  assert.throws(() => f.act(admin, 'cancel', '取消整场'))
  f.set(m.close + 1)
  assert.throws(() => f.act(users[3]))
  assert.equal(r.view(rid, alias).personal.id, 'QX-001')
  assert.deepEqual(r.view(rid).roster, [
    ['QX-001', 'N'],
    ['QX-002', 'N'],
  ])
  const acceptance = r.receipt(rid, alias)
  assert.equal(acceptance.records.length, 3)
  assert.equal(acceptance.confirmations.length, 3)
  assert(!JSON.stringify(b.archive(rid, 'bundle')).includes('member-0'))
})
test('F03/F04 | unhandled objections block, signed inputs correct stale views, never invent a late attendee', async (t) => {
  const f = make(t)
  const {
    users,
    rid,
    m,
    nodes: { registry: r, board: b },
  } = f
  enroll(f)
  f.act(users[0], 'dispute', '签号错误')
  assert.throws(() => r.resolveAppeal(rid, 1))
  f.set(m.review)
  assert.throws(() => f.lock(), /未决/)
  const original = r.get(rid)
  const bad = structuredClone(original)
  bad.tickets['QX-001'].active = false
  f.db.registry.set('room/' + rid, bad)
  assert.equal(r.resolveAppeal(rid, 1), 'corrected')
  assert.throws(() => r.resolveAppeal(rid, 1))
  assert.equal(r.view(rid).count, users.length)
  const fixed = r.get(rid)
  const missing = structuredClone(fixed)
  missing.entries.splice(1, 1)
  f.db.registry.set('room/' + rid, missing)
  assert.throws(() => r.draft(rid), /缺页/)
  f.db.registry.set('room/' + rid, fixed)
  const draft = r.draft(rid)
  const out = structuredClone(draft)
  out.receipt.M.pop()
  assert.throws(() => b.reserve(rid, out))
  const over = structuredClone(draft)
  over.projection.journal[0][1] = 'QX-092'
  assert.throws(() => b.reserve(rid, over))
  f.lock()
  const q = await r.packet(rid, 'w1')
  const witness = f.nodes.w1
  const view = await witness.review(q, f.anchors)
  assert.equal(view.disputes, 1)
  const data = await f.keys.w1.open(q.encrypted, [rid, view.T, view.C, 'w1'])
  for (const change of [
    (p) => p.entries.shift(),
    (p) => p.bases[0][2].pop(),
    (p) => (p.bases[0][1].scarce = 'M'),
    (p) => p.reviews.pop(),
    (p) => (p.bases[1][1].member = p.bases[0][1].member),
    (p) => (p.seed = random()),
  ]) {
    const changed = structuredClone(data)
    change(changed)
    const encrypted = await protect(f.keys.w1.card.box, data.scope, changed)
    await assert.rejects(witness.review({ ...q, encrypted }, f.anchors))
  }
  await assert.rejects(f.nodes.w2.review(q, f.anchors))
  await assert.rejects(witness.review(q, { ...f.anchors, fingerprint: random() }))
  await f.endorse('w1')
})
test('F05 | durable lock survives restart, stale backup must challenge board again, only distinct same-C signatures count', async (t) => {
  const f = make(t)
  const {
    m,
    rid,
    nodes: { registry: r, board: b, w1 },
    anchors,
  } = f
  enroll(f)
  f.set(m.review)
  const draft = f.lock()
  const packet = await r.packet(rid, 'w1')
  const v = await w1.review(packet, anchors)
  await assert.rejects(w1.sign(packet, anchors, { checks: [true], suffix: '123' }, b), /四项/)
  let attestation
  const channel = {
    statusNonce(id, request) {
      return (attestation = b.statusNonce(id, request))
    },
  }
  const first = await w1.sign(packet, anchors, signCheck(v), channel)
  const reopened = new Books(join(f.root, 'w1'), f.keys.w1.card)
  f.db.reopened = reopened
  const client = new Witness(reopened, openVault(join(f.root, 'w1'), f.passwords.w1), f.clock)
  assert.ok((await client.review(packet, anchors)).locked)
  await assert.rejects(client.sign(packet, anchors, signCheck(v), { statusNonce: () => attestation }), /挑战/)
  assert.deepEqual(await client.sign(packet, anchors, signCheck(v), b), first)
  assert.throws(() => b.statusNonce(rid, { role: 'w1', nonce: random(), C: random() }))
  assert.throws(() => b.witness(rid, { ...first, C: random() }))
  const current = b.witness(rid, first)
  assert.equal(b.witness(rid, first).signers.length, 1)
  assert.equal(current.status, 'signing')
  const { C } = draft.receipt
  assert.throws(() => b.witness(rid, { C, signature: ['w2', first.signature[1]] }))
  // A second, fully signed registrar draft may not replace a prior board lock.
  const alternative = structuredClone(draft)
  const x = alternative.receipt
  x.M[0][1] = 'R'
  x.A[8] = hash(['qx/roster/2', x.M])
  x.accepted = f.keys.registry.attest(x.A)
  x.C = hash(['qx/seal/2', x.P, x.A])
  assert.throws(() => b.reserve(rid, alternative), /另一份名单/)
  const local = f.db.w1.get('lock/' + rid)
  f.db.w1.set('lock/' + rid, { ...local, C: x.C })
  await assert.rejects(w1.review(packet, anchors), /锁定/)
  f.db.w1.set('lock/' + rid, local)
  // Simulate a restored blank pre-sign book. Old responses still fail.
  const backup = join(f.root, 'restore')
  mkdirSync(backup)
  const empty = new Books(backup, f.keys.w1.card, { init: true })
  f.db.empty = empty
  await assert.rejects(
    new Witness(empty, f.keys.w1, f.clock).sign(packet, anchors, signCheck(v), {
      statusNonce: () => attestation,
    }),
    /挑战/
  )
  await f.endorse('w2')
  assert.equal(b.archive(rid, 'receipt').C, undefined)
  await f.endorse('w3')
  const before = b.archive(rid, 'bundle')
  assert.deepEqual(b.archive(rid, 'body'), body(before.receipt))
  const hashBefore = hash(before)
  await f.endorse('w4')
  assert.equal(hash(b.archive(rid, 'bundle')), hashBefore)
  assert.deepEqual(b.summary(rid).extra, ['w4'])
  const afterRestart = new Books(join(f.root, 'board'), f.keys.board.card)
  f.db.recovered = afterRestart
  assert.deepEqual(new Board(afterRestart, f.keys.board, f.clock).archive(rid, 'sealed'), before)
  results(before, 6)
  // Loss of the board response after reserve does not prevent original-round recovery.
  const room = r.get(rid)
  delete room.lock
  f.db.registry.set('room/' + rid, room)
  f.set(m.bind + 1)
  await r.reconcile(rid, b)
  assert.deepEqual(r.get(rid).posted, before.receipt.posted)
})
test('F06 | exact deadline accepted, pre-signed envelope one ms late cannot reopen resource', async (t) => {
  const f = make(t)
  const {
    m,
    rid,
    nodes: { registry: r, board: b },
  } = f
  enroll(f)
  f.set(m.review)
  f.lock()
  await f.endorse('w1')
  await f.endorse('w2')
  const last = await f.endorse('w3', false)
  f.set(m.bind)
  assert.throws(() => b.deadline(rid))
  assert.equal(b.witness(rid, last).postedAt, m.bind)
  assert.throws(() => b.stop(rid, { message: [], proof: [] }))
  const g = make(t)
  enroll(g)
  g.set(g.m.review)
  g.lock()
  await g.endorse('w1')
  await g.endorse('w2')
  const tooLate = await g.endorse('w3', false)
  g.set(g.m.bind + 1)
  assert.throws(() => g.nodes.board.witness(g.rid, tooLate), /结束/)
  await g.nodes.registry.reconcile(g.rid, g.nodes.board)
  assert.equal(g.nodes.registry.view(g.rid).status, 'pending')
  await g.nodes.board.poll(g.rid)
  await g.nodes.registry.reconcile(g.rid, g.nodes.board)
  results(g.nodes.board.archive(g.rid, 'bundle'), 7)
  assert.equal(g.nodes.registry.view(g.rid).status, 'failed')
  assert.equal(g.db.registry.get('series/autumn').active, null)
  assert.throws(() => g.nodes.board.witness(g.rid, tooLate))
  assert.throws(() => g.approveOne(g.m))
  assert.throws(() => r.stopRequest(rid, g.nodes.board.summary(g.rid).deadline))
})
test('F06 | third signature persisted but complete posting delayed across deadline remains unsealed', async (t) => {
  const f = make(t)
  enroll(f)
  f.set(f.m.review)
  f.lock()
  const b = f.nodes.board
  await f.endorse('w1')
  await f.endorse('w2')
  const packet = await f.endorse('w3', false)
  f.set(f.m.bind)
  const post = b.post.bind(b)
  b.post = () => {
    throw Error('disk-unavailable')
  }
  assert.throws(() => b.witness(f.rid, packet), /disk/)
  assert.ok(b.archive(f.rid, 'body'))
  assert.equal(b.archive(f.rid, 'sealed'), null)
  b.post = post
  f.set(f.m.bind + 1)
  assert.throws(() => b.post(f.rid), /禁止补签/)
  await b.poll(f.rid)
  await f.nodes.registry.reconcile(f.rid, b)
  results(b.archive(f.rid, 'bundle'), 7)
})
test('T06 | cancellation only after independent receipt before close, uncertain reply resolves to signed decision', async (t) => {
  for (const onTime of [true, false]) {
    const f = make(t)
    const {
      rid,
      m,
      nodes: { board: b, registry: r },
    } = f
    enroll(f)
    f.set(m.close - 1)
    f.act(f.admin, 'cancel', '测试取消')
    const request = r.stopRequest(rid)
    if (onTime) b.stop(rid, request)
    f.set(m.close)
    if (!onTime) assert.throws(() => b.stop(rid, request))
    await r.reconcile(rid, b)
    if (onTime) {
      assert.equal(r.view(rid).status, 'cancelled')
      results(b.archive(rid, 'bundle'), 7)
      assert.equal(f.db.registry.get('series/autumn').active, null)
    } else {
      assert.equal(r.view(rid).status, 'review')
      f.set(m.review)
      f.lock()
      await f.endorse('w1')
    }
  }
})
test('F07 | official client and independent BLS replay reject adjacent round, wrong chain, damaged data, no signature', async () => {
  const proof = await authenticate(1000, correct)
  const { version, ...content } = proof
  assert.equal(verifyQuicknet(1000, content).Z, correct.randomness)
  assert.equal(verifyBeaconFile(proof, 1000), correct.randomness)
  assert.equal(new Set(relays.map((origin) => relayURL(1000, origin))).size, 4)
  assert.throws(() => relayURL(1000, 'https://different.invalid'))
  for (const bad of [
    other,
    { ...proof, round: 1001 },
    { ...proof, signature: other.signature },
    { ...proof, chainHash: random() },
    { ...proof, signature: changed(proof.signature) },
    { ...proof, scheme: 'demo-ed25519' },
    { round: 1000, randomness: correct.randomness },
  ]) {
    await assert.rejects(authenticate(1000, bad))
    assert.throws(() => verifyBeaconFile(bad, 1000))
  }
  await assert.rejects(authenticate(1000, { ...correct, randomness: random() }))
  await assert.rejects(obtain(roundFor(Date.now() + 60000)), /尚未到达/)
  const normal = globalThis.fetch,
    attempts = []
  try {
    globalThis.fetch = async (url) => {
      attempts.push(url)
      if (url.startsWith(relays[0])) throw Error('unavailable')
      return Response.json(url.startsWith(relays[1]) ? correct : other)
    }
    const recovery = await obtain(1000)
    assert.deepEqual(recovery.proof, proof)
    assert.equal(recovery.origin, relays[1])
    assert.ok(attempts.every((s) => s.endsWith('/public/1000')))
    globalThis.fetch = async () => {
      throw Error('unavailable')
    }
    await assert.rejects(obtain(1000), (e) => e.code === 6)
  } finally {
    globalThis.fetch = normal
  }
})
test('F08/F09 | journal is public, private seed and history withheld, signer can reveal over independent channel only after valid designated round', async (t) => {
  const f = await sealed(t)
  const {
    rid,
    nodes: { board: b, registry: r, w1, w4 },
    m,
  } = f
  const sealedFiles = b.archive(rid, 'bundle'),
    seed = r.get(rid).seed
  const raw = JSON.stringify([sealedFiles, b.archive(rid, 'projection'), b.summary(rid), r.view(rid)])
  for (const s of [
    seed,
    ...f.users,
    'member-0',
    'principal',
    '"history"',
    '"regular"',
    '"credential"',
    '"authorizations"',
  ])
    assert(!raw.includes(s), s)
  assert.equal(b.archive(rid, 'reveal'), null)
  const beacon = await authenticate(1000, correct)
  await assert.rejects(w1.reveal(rid, beacon))
  await assert.rejects(b.acceptBeacon(rid, correct))
  f.set(target)
  await assert.rejects(w1.reveal(rid, { ...beacon, signature: other.signature }))
  await assert.rejects(w4.reveal(rid, beacon))
  await assert.rejects(b.acceptBeacon(rid, other))
  const before = { ...sealedFiles, beacon }
  results(before, 2)
  const order = inspect(before).replay
  assert.deepEqual(verify(before).order, order.order)
  assert.equal(order.order.length, f.users.length)
  await Promise.all([b.acceptBeacon(rid, correct), b.acceptBeacon(rid, correct)])
  const recovered = await w1.reveal(rid, beacon)
  assert.equal(recovered.seed, seed)
  const broken = { ...recovered, seed: random() }
  assert.throws(() => b.disclose(rid, { reveal: broken }))
  b.disclose(rid, { reveal: recovered })
  const restricted = b.archive(rid, 'bundle')
  assert.ok(!restricted.draw)
  results(restricted, 2)
  await r.reconcile(rid, b)
  const after = b.archive(rid, 'bundle')
  assert.deepEqual(after.draw.order, order.order)
  results(after, 8)
  for (const reveal of [undefined, broken, recovered]) {
    const v = { ...after, reveal }
    for (const verifier of [verify, inspect]) {
      const report = verifier(v)
      assert.equal(report.replay.J, order.J)
      assert.deepEqual(report.replay.order, order.order)
      assert.equal(report.code, reveal === broken ? 3 : reveal ? 8 : 2)
    }
  }
  f.set(m.settle)
  await r.reconcile(rid, b)
  results(b.archive(rid, 'bundle'), 8)
})
test('F10 | archive, external pin and independent observer refuse altered rules, conflicting self-saved copy and shorter progress', () => {
  const bundle = saved()
  const { trust, receipt, beacon, changes } = bundle
  assert.equal(trust.toolHash, verifierHash())
  const origin = { rid: trust.rid, fingerprint: hash(trust) }
  results(bundle, 8, origin)
  const record = JSON.stringify(bundle)
  const baseline = inspect(bundle, origin)
  assert.equal(baseline.replay.J, featured.J)
  assert.equal(baseline.replay.order.indexOf('QX-017'), featured.rank - 1)
  assert.equal(baseline.certified, false)
  for (const amend of [
    (b) => b.receipt.M.pop(),
    (b) => b.receipt.witnesses.pop(),
    (b) => b.receipt.R[5]++,
    (b) => (b.receipt.posted[0][3] = b.receipt.R[13] + 1),
    (b) => (b.trust.origins.board = 'https://b.example.org'),
    (b) => (b.reveal.seed = random()),
    (b) => b.draw.order.reverse(),
    (b) => (b.beacon.signature = other.signature),
    (b) => (b.receipt.witnesses[2] = b.receipt.witnesses[0]),
  ]) {
    const altered = structuredClone(bundle)
    amend(altered)
    for (const verifyOne of [inspect, verify]) {
      const r = verifyOne(altered, origin)
      assert(!r.ok && !r.certified)
    }
  }
  const reference = JSON.stringify(receipt)
  assert.equal(evaluate({ sources: { bundle: record }, reference }).code, 8)
  const shorter = structuredClone(bundle)
  shorter.changes.events = []
  assert.throws(() => extendsPublic(bundle, shorter))
  assert.throws(() => extendsPublic(bundle, { trust, receipt, beacon }))
  assert.throws(() => extendsPublic(bundle, { ...bundle, changes: { ...changes, head: [[], []] } }))
  assert.equal(evaluate({ sources: { bundle: JSON.stringify(shorter) }, reference: record }).code, 3)
  const another = structuredClone(receipt)
  another.M.pop()
  assert.equal(evaluate({ sources: { bundle: record }, reference: JSON.stringify(another) }).code, 3)
  assert.equal(
    evaluate({
      sources: { trust: JSON.stringify(trust), receipt: reference, beacon: JSON.stringify(beacon) },
    }).code,
    2
  )
  assert.throws(() => evaluate({ sources: { bundle: record, trust: '{}' } }))
  assert.throws(() => evaluate({ sources: { bundle: '{"trust":1,"tr\\u0075st":2}' } }))
  assert(
    !inspect(bundle, { ...origin, authorityKey: random(), approval: { message: [], signature: '' } })
      .certified
  )
  assert.throws(() => authenticatedProjection(bundle, { ...origin, fingerprint: random() }))
  assert.equal(JSON.stringify(bundle), record)
  results(bundle, 8, origin)
})
test('F11/E04 | two releases before prior board reply, stale leave, omitted prefix, idempotent settlement and next-series history', async (t) => {
  const f = await sealed(t, { people: 10, mandate: { seats: 2 } })
  const {
    rid,
    m,
    nodes: { registry: r, board: b },
  } = f
  const original = await published(f)
  const order = original.draw.order
  const number = (id) => Number(id.slice(3)) - 1,
    token = (id) => f.users[number(id)]
  const sub = (id) => 'member-' + number(id)
  const stale = r.challenge(rid, token(order[2]), 'leave')
  const first = f.act(token(order[0]), 'release')
  const snap = r.progress(rid)
  assert.throws(() => r.confirm(rid, token(order[2]), stale.nonce), /变化/)
  f.set(target + 1)
  f.act(token(order[1]), 'release')
  f.set(target + 8)
  b.progress(rid, snap)
  await r.reconcile(rid, b)
  const two = b.archive(rid, 'bundle')
  assert.equal(two.changes.events.length, 2)
  assert.deepEqual(
    two.changes.events.map((x) => x[0][8]),
    order.slice(2, 4)
  )
  assert.equal(order[0], first.ticket)
  assert.throws(() => r.sync(rid, original), /前缀/)
  assert.throws(() => b.progress(rid, snap), /缩短/)
  f.act(token(order[4]), 'leave')
  f.act(token(order[2]), 'release')
  await r.reconcile(rid, b)
  const current = b.archive(rid, 'bundle')
  const inspectCurrent = inspect(current)
  assert.equal(inspectCurrent.changes.seq, 4)
  assert.deepEqual(inspectCurrent.changes.seated, [order[3], order[5]])
  assert.equal(r.view(rid, token(order[2])).personal.notices.length, 3)
  assert.equal(r.view(rid, token(order[3])).personal.notices.length, 2)
  const before = r.get(rid).notices.length
  await r.reconcile(rid, b)
  r.sync(rid, current)
  assert.equal(r.get(rid).notices.length, before)
  assert.throws(() => r.redeem(rid, sub(order[3]), order[3], current))
  for (const change of [
    (x) => x.events.pop(),
    (x) => x.events.shift(),
    (x) => (x.events[0][0][8] = order[6]),
    (x) => (x.events[0][0][9] = random()),
    (x) => (x.head[0][6] = 1),
  ]) {
    const broken = structuredClone(current)
    change(broken.changes)
    results(broken, 5)
    assert.deepEqual(inspect(broken).replay.order, order)
  }
  f.set(m.settle)
  assert.throws(() => f.act(token(order[3]), 'release'))
  const journal = f.db.registry,
    save = journal.add.bind(journal)
  journal.add = (k, v) => {
    if (k === 'participated/' + rid + '/' + r.get(rid).tickets[order[3]].principal)
      throw Error('simulated power loss')
    return save(k, v)
  }
  await assert.rejects(r.reconcile(rid, b), /power loss/)
  assert.equal(journal.all('participated/').length, 0)
  assert.equal(journal.get('series/autumn').active, rid)
  journal.add = save
  await r.reconcile(rid, b)
  const final = b.archive(rid, 'bundle')
  const completed = inspect(final)
  assert(completed.changes.final)
  assert.deepEqual(completed.replay.order, order)
  assert.deepEqual(completed.changes.seated, [order[3], order[5]])
  assert.equal(journal.all('participated/').length, 10)
  assert.equal(journal.get('series/autumn').active, null)
  assert.throws(() => r.redeem(rid, sub(order[3]), order[5], final))
  assert.throws(() => r.redeem(rid, sub(order[0]), order[0], final))
  assert.throws(() => r.redeem(rid, sub(order[3]), order[3], { ...final, draw: undefined }))
  assert.equal(r.redeem(rid, sub(order[3]), order[3], final)[0][3], order[3])
  assert.throws(() => r.redeem(rid, sub(order[3]), order[3], final), /重复/)
  r.sync(rid, final)
  assert.equal(journal.all('settlement/').length, 1)
  assert.equal(journal.all('participated/').length, 10)
  const next = f.approveOne({ ...defaults(m.settle), slot: 'tomorrow' })
  f.register(next.rid)
  f.set(next.m.open)
  for (let i = 0; i < 6; i++) {
    f.act(token(order[i]), 'join', '', next.rid)
    const p = r.view(next.rid, token(order[i])).personal
    assert.equal(p.history[0].won, i !== 4)
    assert.equal(p.regular, i === 4 ? 'L1' : 'R')
  }
  const state = journal.get('series/autumn')
  state.people[r.get(rid).tickets[order[6]].principal] = []
  journal.set('series/autumn', state)
  assert.throws(() => f.act(token(order[6]), 'join', '', next.rid), /缺页/)
})
test('F12 | live protocol harness requires an independent root and detached prior approval, never elevates an unanchored or demo bundle', async (t) => {
  // Entirely synthetic fixture and historical clock. The approval is generated
  // for this specific unit test and is never saved in the distribution.
  const f = make(t, { env: 'live' })
  const {
    rid,
    anchors,
    policy,
    m,
    nodes: { registry: r, board: b },
  } = f
  const t0 = policy.trust
  assert.equal(targetAt(m.plan) - m.bind, 301000)
  assert.throws(() =>
    makePolicy({
      env: 'live',
      cards: f.cards,
      origins: f.origins,
      mandate: { ...m, bind: target - 299999 },
      validFrom: f.clock(),
    })
  )
  assert.throws(() =>
    admit(f.db.board, f.keys.board.card, policy, { fingerprint: anchors.fingerprint }, f.clock())
  )
  assert.throws(() => approve(f.keys.authority, policy, random(), m.open))
  assert.throws(() => reviewControl(t0, m.open, { ...anchors, authorityKey: t0.keys.registry }))
  assert.throws(() => reviewControl(t0, m.open, { ...anchors, authorityKey: random() }))
  assert.throws(() =>
    reviewControl(t0, m.open, {
      ...anchors,
      approval: { ...anchors.approval, signature: changed(anchors.approval.signature) },
    })
  )
  assert.throws(() => reviewControl(t0, m.open, { ...anchors, rid: 'incorrect' }))
  assert.equal(reviewControl(t0, m.open, anchors), true)
  enroll(f)
  // Even a valid registrar signature cannot redefine a previously approved mandate.
  const { opened, ...opening } = structuredClone(r.get(rid).receipt)
  opening.R[5]++
  opening.P[2] = hash(['qx/rules/2', opening.R])
  opening.registry = f.keys.registry.attest(opening.P)
  assert.throws(() => verifyRegistration(t0, opening, { opening: true }), /核准/)
  assert.throws(() => b.register(rid, opening))
  f.set(m.review)
  f.lock()
  const q = await r.packet(rid, 'w1')
  await assert.rejects(f.nodes.w1.review(q, { rid, fingerprint: anchors.fingerprint }))
  for (const id of ['w1', 'w2', 'w3']) await f.endorse(id)
  const result = await published(f)
  results(result, 2)
  results(result, 2, { rid, fingerprint: anchors.fingerprint })
  assert.equal(verify(result, anchors).certified, false)
  for (const key of Object.keys(anchors)) {
    const bad = { ...anchors }
    delete bad[key]
    const replay = inspect(result, bad)
    assert(!replay.certified)
    assert.notEqual(replay.code, 0)
  }
  assert.equal(inspect({ ...result, approval: anchors.approval }).certified, false)
  assert.equal(inspect(result, { ...anchors, fingerprint: random() }).certified, false)
  assert.equal(inspect(result, { ...anchors, authorityKey: f.keys.w1.card.key }).certified, false)
  const ok = inspect(result, anchors)
  assert.equal(ok.code, 0, ok.summary)
  assert.equal(ok.certified, true)
  assert.deepEqual(ok.replay.order, verify(result).order)
  const dir = join(f.root, 'public')
  mkdirSync(dir)
  const save = (name, object) => {
    const file = join(dir, name + '.json')
    writeFileSync(file, JSON.stringify(object))
    return file
  }
  const file = save(rid, result)
  const review = save('approval', anchors.approval)
  const cli = (...flags) =>
    spawnSync(process.execPath, ['tools/verify/verify.mjs', '--bundle', file, ...flags], {
      windowsHide: true,
      encoding: 'utf8',
    })
  assert.equal(cli().status, 2)
  assert.equal(cli('--witnessed', 'true').status, 4)
  const flags = [
    '--rid',
    rid,
    '--fingerprint',
    anchors.fingerprint,
    '--authority-key',
    anchors.authorityKey,
    '--approval',
    review,
  ]
  assert.equal(cli(...flags).status, 0)
  save('approval', { ...anchors.approval, signature: '0'.repeat(128) })
  assert.notEqual(cli(...flags).status, 0)
  const input = { trust: t0, ...anchors, open: m.open }
  save(rid + '.pin', input)
  const reader = fieldReader({ trustDir: dir, directory: join(f.root, 'home') })
  assert.equal((await reader.query({ method: 'GET', headers: {} }, '/api/quicknet')).value.rows[0].rid, rid)
  save(rid + '.pin', { ...input, authorityKey: random() })
  assert.throws(() => fieldReader({ trustDir: dir }))
  const validFetch = globalThis.fetch
  try {
    globalThis.fetch = async (url) => {
      assert.equal(url, f.origins.board + '/b/' + rid + '/bundle')
      return Response.json(result)
    }
    const view = await reader.get(rid)
    assert.equal(view.info.report.certified, false)
    assert.equal(view.info.via, 'external')
    const cache = join(f.root, 'home', 'public', rid + '.json')
    const last = JSON.parse(readFileSync(cache))
    last.at -= 5000
    writeFileSync(cache, JSON.stringify(last))
    globalThis.fetch = async () => Response.json({ trust: t0, receipt: result.receipt })
    const stale = await reader.get(rid)
    assert.match(stale.info.warning, /冲突/)
    assert.deepEqual(stale.bundle, result)
  } finally {
    globalThis.fetch = validFetch
  }
})
test('E01/T05 | empty and all-win cases keep fixed original sequence even when observed after handover deadline', async (t) => {
  for (const people of [0, 1, 5]) {
    const f = await sealed(t, { people, mandate: { seats: 10, mode: 'equal' } })
    const {
      rid,
      nodes: { registry: r, board: b },
    } = f
    f.set(f.m.settle + 2000)
    await b.acceptBeacon(rid, correct)
    await r.reconcile(rid, b)
    const result = b.archive(rid, 'bundle')
    results(result, 8)
    const outcome = inspect(result)
    assert.equal(outcome.replay.order.length, people)
    assert.equal(outcome.changes.final, true)
    assert.equal(outcome.changes.seated.length, people)
    assert.equal(outcome.changes.waiting.length, 0)
    assert.equal(r.get(rid).notices.length, people)
    if (people) assert.throws(() => f.act(f.users[0], 'release'))
    await r.reconcile(rid, b)
    assert.equal(f.db.registry.all('settlement/').length, 1)
  }
})
test('E05 | 300 ticket cap, withdrawal does not free a number, complete encrypted review and exact order', async (t) => {
  const f = make(t, { people: 301, mandate: { seats: 30 } })
  const {
    rid,
    nodes: { registry: r, board: b },
    users,
  } = f
  f.register()
  f.set(f.m.open)
  for (const u of users.slice(0, 300)) f.act(u)
  assert.throws(() => f.act(users[300]))
  assert.equal(r.view(rid).issued, 300)
  f.act(users[299], 'withdraw')
  assert.throws(() => f.act(users[300]))
  assert.equal(f.act(users[299]).ticket, 'QX-300')
  f.set(f.m.review)
  f.lock()
  const q = await r.packet(rid, 'w1')
  const view = await f.nodes.w1.review(q, f.anchors)
  assert.equal(view.rates.length, 300)
  assert(view.rates.every((row) => row.fraction === '1/10' && row.tier === 'N'))
  for (const role of ['w1', 'w2', 'w4']) await f.endorse(role)
  const final = await published(f)
  const first = inspect(final).replay
  assert.equal(new Set(first.order).size, 300)
  assert.equal(first.points.length, 30)
  assert.deepEqual(verify(final).order, first.order)
  assert.equal(b.summary(rid).count, 300)
  assert.equal(r.view(rid, users[0]).personal.probability, '0.1')
})
test('T03/E06 | grant channels do not accept browser cross-origin writes, command injection into application storage or simulation credentials', async (t) => {
  const { createServer } = await import('node:net')
  const free = async () => {
    const s = createServer()
    await new Promise((yes) => s.listen(0, '127.0.0.1', yes))
    const port = s.address().port
    await new Promise((yes) => s.close(yes))
    return port
  }
  const rb = await free(),
    bb = await free()
  const origins = { registry: 'http://127.0.0.1:' + rb, board: 'http://127.0.0.1:' + bb }
  const f = await sealed(t, { origins })
  const {
    rid,
    nodes: { registry: r, board: b },
  } = f
  const app = await serveOffice(r, { port: rb, tickMs: 0 })
  const book = await serveOffice(b, { port: bb, tickMs: 0 })
  const server = await start({
    port: 0,
    dataDir: ':memory:',
    trustDir: null,
    trialDirectory: join(f.root, 'test-public'),
    enableTrial: false,
  })
  const platform = 'http://127.0.0.1:' + server.address().port
  try {
    const raw = await fetch(origins.registry + '/r/' + rid + '/public')
    assert.equal(raw.headers.get('access-control-allow-origin'), null)
    assert.equal(raw.headers.get('x-frame-options'), 'DENY')
    const publicView = await raw.json()
    assert(!publicView.personal && !publicView.guest)
    const req = (path) =>
      fetch(origins.registry + '/r/' + rid + '/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
    assert.equal((await req('guest')).status, 404)
    assert.equal((await req('confirm')).status, 403)
    const bad = await fetch(origins.registry + '/r/' + rid + '/challenge', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + f.users[0],
        Origin: platform,
        'Content-Type': 'application/json',
      },
      body: '{"action":"withdraw","note":""}',
    })
    assert.equal(bad.status, 403)
    const rpc = async (path, obj) =>
      fetch(platform + '/api/quicknet' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: platform },
        body: JSON.stringify(obj),
      })
    assert.equal((await rpc('', { action: 'rehearse' })).status, 403)
    for (const name of ['sign', 'advance', 'claim', 'pin', 'upload', 'admin'])
      assert.equal((await rpc('/' + rid + '/' + name, {})).status, 404)
    assert.equal((await fetch(platform + '/api/quicknet/' + rid + '/bundle')).status, 404)
    const link = boardLink(origins.board)
    f.set(target)
    await link.beacon(rid, correct)
    const reveal = await f.nodes.w1.reveal(rid, b.archive(rid, 'beacon'))
    await link.disclose(rid, reveal)
    await r.reconcile(rid, link)
    const active = await exchange(origins.registry, '/r/' + rid + '/personal', null, { token: f.users[0] })
    assert.equal(active.personal.id, 'QX-001')
    assert.equal(active.personal.probability, '0.4')
    const archive = await link.archive(rid, 'bundle')
    results(archive, 8)
    assert(!JSON.stringify(archive).includes(f.users[0]))
  } finally {
    await app.close()
    await book.close()
    await new Promise((yes) => {
      server.close(yes)
      server.closeAllConnections()
    })
  }
})
