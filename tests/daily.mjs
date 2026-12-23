import test from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { group, target, beacon } from './support/daily.mjs'
import daily from '../uniCloud-aliyun/cloudfunctions/qx-daily/service.js'
import api from '../uniCloud-aliyun/cloudfunctions/qx-daily/index.obj.js'
import { replay } from '../tools/daily/verify.mjs'
import { mobileVerifier } from '../scripts/build-daily-mobile.mjs'
const code = (k) => (e) => e.kind === k
test('DAILY 01 | cloud objects refuse impersonation, anonymous writes and client timer calls', async () => {
  const { open, act, people, host, get, settings, db, clock } = group()
  assert.equal((await api._timing.call({ getClientInfo: () => ({ source: 'client' }) })).errCode, 'FORBIDDEN')
  for (const k of ['rooms', 'ops', 'mine', 'trails']) {
    const base = 'uniCloud-aliyun/database/qx-daily-' + k
    const { permission } = JSON.parse(readFileSync(base + '.schema.json'))
    assert.deepEqual(permission, { read: false, create: false, count: false, update: false, delete: false })
    assert.ok(JSON.parse(readFileSync(base + '.index.json')).length)
  }
  await assert.rejects(open({}, null), code('AUTH_REQUIRED'))
  for (const v of [
    { simulants: 2 },
    { owner: 'owner' },
    { role: 'host' },
    { round: 100 },
    { seats: 0 },
    { seats: 301 },
    { title: '  ' },
    { close: clock() + 2000 },
    { mode: 'live' },
  ])
    await assert.rejects(open(v), code('INVALID'))
  const { value: e } = await open()
  assert.equal(e.count, 0)
  assert.equal(e.round, 1000)
  assert.equal(e.certified, false)
  await assert.rejects(get('live-' + 'a'.repeat(24)), code('INVALID'))
  await assert.rejects(act(e.id, host), code('FORBIDDEN'))
  await assert.rejects(act(e.id, people[0], 'cancel', 0, { reason: 'no' }), code('FORBIDDEN'))
  for (const a of ['draw', 'advance', 'fill', 'reroll', 'pick'])
    await assert.rejects(act(e.id, host, a), code('INVALID'))
  await assert.rejects(act(e.id, people[0], 'join', 0, { uid: 'peer' }), code('INVALID'))
  assert.equal((await daily.mine(db, people[0], {}, clock)).rows.length, 0)
  assert.equal((await daily.mine(db, host, {}, clock)).rows[0].title, settings.title)
})
test('DAILY 02 | commit, retry, cross-device collision, rollback and cutoff', async () => {
  const {
    db,
    clock,
    host,
    open,
    act,
    set,
    people: [a, b, c],
    get,
    unique,
  } = group()
  const r = unique()
  const [{ value: e }, again] = await Promise.all([open({ requestId: r }), open({ requestId: r })])
  assert.equal(e.id, again.value.id)
  await assert.rejects(open({ requestId: r, seats: 3 }), code('CONFLICT'))
  const id = e.id
  db.fail = 'qx-daily-ops'
  await assert.rejects(act(id, c), /transaction failure/)
  assert.equal((await get(id)).count, 0)
  const key = unique()
  const results = await Promise.all(
    Array.from({ length: 4 }, () => act(id, a, 'join', 0, { requestId: key }))
  )
  assert.equal(results.filter((x) => !x.replayed).length, 1)
  const first = results[0].value.my
  assert.equal((await get(id)).my, null)
  assert.equal((await get(id, host)).my, null)
  assert(!JSON.stringify(await get(id)).includes(first.receipt))
  const snaps = await Promise.allSettled([act(id, b), act(id, b)])
  assert.equal(snaps.filter((x) => x.status === 'fulfilled').length, 1)
  await act(id, a, 'withdraw', 1)
  assert.equal((await act(id, a, 'join', 0, { requestId: key })).value.my.status, 'withdrawn')
  set(e.close - 1)
  assert.equal((await act(id, a, 'join', 2)).value.my.ticket, first.ticket)
  set(e.close)
  await assert.rejects(act(id, a, 'withdraw', 3), code('CLOSED'))
  await assert.rejects(act(id, c), code('CLOSED'))
  await assert.rejects(act(id, host, 'cancel', 0, { reason: '迟到' }), code('CLOSED'))
  assert.equal((await get(id)).count, 2)
  assert.equal((await daily.mine(db, a, {}, clock)).rows.length, 1)
})
test('DAILY 03 | real signed beacon, unattended timer, frozen queue, release vs leave and single use', async () => {
  const { db, clock, host, open, act, set, people, get, proof, unique } = group()
  const {
    value: { id, close, settle },
  } = await open()
  const folks = people.slice(0, 30)
  await Promise.all(folks.map((u) => act(id, u)))
  set(close)
  const sealed = await proof(id)
  assert.equal(sealed.roster.length, 30)
  assert.equal(replay(sealed).round, 1000)
  set(target)
  const stats = await daily.due(db, clock, async () => ({ ...beacon, round: 999 }))
  assert.equal(stats.pending, 1)
  assert.equal((await get(id)).phase, 'sealed')
  set(target + 16000)
  await Promise.all([1, 2, 3].map(() => daily.due(db, clock, async () => beacon)))
  const room = await get(id)
  const who = (id) => folks[Number(id.slice(-3)) - 1]
  const [top, other, next] = room.order.map(who)
  assert.equal(room.phase, 'drawn')
  assert.equal(new Set(room.order).size, 30)
  const o = (await get(id, other)).my
  const w = (await get(id, next)).my
  assert(o.pass)
  for (const u of [null, host, top, next]) {
    const str = JSON.stringify(await get(id, u))
    assert(!str.includes(o.pass) && !str.includes(o.receipt) && !str.includes(other.uid))
  }
  await assert.rejects(act(id, top, 'redeem', 0, { code: o.pass }), code('FORBIDDEN'))
  const requestId = unique()
  await act(id, host, 'redeem', 0, { code: o.pass, requestId })
  assert((await act(id, host, 'redeem', 0, { code: o.pass, requestId })).replayed)
  await assert.rejects(act(id, host, 'redeem', 0, { code: o.pass }), code('USED'))
  await assert.rejects(act(id, other, 'release', 3), code('USED'))
  await act(id, top, 'release', 2)
  await assert.rejects(act(id, next, 'leave', w.revision), code('STALE'))
  const p = (await get(id, next)).my
  assert.equal(p.status, 'promoted')
  assert.equal(p.rank, 3)
  assert.equal((await get(id)).holders.length, 2)
  const publicProof = await proof(id)
  assert.deepEqual(replay(publicProof, sealed).order, room.order)
  const str = JSON.stringify(publicProof)
  assert(!str.includes(o.pass) && !str.includes(o.receipt) && !str.includes('actor'))
  for (const change of [
    (x) => x.order.reverse(),
    (x) => x.roster.pop(),
    (x) => x.seats++,
    (x) => (x.changes[0].promoted = null),
    (x) => (x.beacon.signature = 'f'.repeat(96)),
    (x) => (x.certified = true),
  ]) {
    const copy = structuredClone(publicProof)
    change(copy)
    assert.throws(() => replay(copy, sealed))
  }
  set(settle)
  assert.equal((await get(id)).phase, 'drawn')
  assert.equal(room.plannedSettle, settle)
  assert.equal(room.settle, settle + 16000)
  set(room.settle)
  await assert.rejects(act(id, next, 'release', p.revision), code('CLOSED'))
  assert.equal((await get(id)).phase, 'closed')
})
test('DAILY 04 | empty, oversupply, cancellation, follow-on care series, protected newcomers', async () => {
  const f = group()
  const { open, act, set, people, host, get, proof } = f
  const a = (await open({ mode: 'care', seats: 1 })).value
  const b = (await open()).value,
    c = (await open()).value,
    d = (await open()).value
  await act(c.id, people[0])
  await act(d.id, host, 'cancel', 0, { reason: '天气有变' })
  for (const u of people.slice(0, 10)) await act(a.id, u)
  await assert.rejects(open({ prev: a.id, mode: 'care' }), code('CONFLICT'))
  set(target)
  await get(a.id)
  set(a.settle + 100)
  assert.deepEqual(replay(await proof(b.id)).order, [])
  assert.deepEqual(replay(await proof(c.id)).holders, ['QX-001'])
  assert.equal((await get(d.id)).phase, 'cancelled')
  const origin = await get(a.id)
  const options = { prev: a.id, mode: 'care', close: a.settle + 120000, seats: 1 }
  await assert.rejects(open(options, people[0]), code('FORBIDDEN'))
  const again = (await open(options)).value
  await assert.rejects(open(options), code('CONFLICT'))
  for (const u of people.slice(0, 11)) await act(again.id, u)
  set(again.close)
  const next = await get(again.id, people[10])
  assert.equal(next.my.tier, 'N')
  assert.equal(next.my.rate, 1 / 11)
  assert.equal(next.roster.find((t) => t.id === origin.holders[0]).tier, 'R')
  assert.equal(next.roster.filter((t) => t.tier === 'L1').length, 9)
})

test('DAILY 05 | immutable first issue cap, restore the 300th ticket and paginate', async () => {
  const { db, host, open, people, get, act, clock } = group()
  const {
    value: { id },
  } = await open({ mode: 'care' })
  for (const u of people.slice(0, 300)) await act(id, u)
  await assert.rejects(act(id, people[300]), code('FULL'))
  await act(id, people[299], 'withdraw', 1)
  await assert.rejects(act(id, people[301]), code('FULL'))
  const restored = await act(id, people[299], 'join', 2)
  assert.equal(restored.value.my.ticket, 'QX-300')
  assert.equal(restored.value.count, 300)
  assert.equal((await get(id, people[300])).my, null)
  assert(Buffer.byteLength((await db.rows('daily-rooms').get(id)).data) < 700000)
  for (let i = 0; i < 3; i++) await open()
  const p1 = await daily.mine(db, host, { limit: 2 }, clock)
  const p2 = await daily.mine(db, host, { limit: 2, after: p1.next }, clock)
  assert.equal(p2.next, null)
  assert.equal(new Set([...p1.rows, ...p2.rows].map((r) => r.id)).size, 4)
})
test('DAILY 06 | retry after upstream outage never redraws, old proof and timing must match', async () => {
  const { db, open, people, get, act, clock, set, proof } = group()
  const e = (await open()).value
  await act(e.id, people[0])
  set(e.close)
  const before = await proof(e.id)
  set(target)
  const result = await daily.due(db, clock, async () => {
    throw Error('provider offline')
  })
  assert.equal(result.pending, 1)
  set(target + 15500)
  const seen = []
  await daily.due(db, clock, async (n) => {
    seen.push(n)
    return beacon
  })
  await daily.due(db, clock, async (n) => {
    seen.push(n)
    return beacon
  })
  assert.deepEqual(seen, [1000])
  const after = await proof(e.id)
  assert.deepEqual(replay(after, before).order, ['QX-001'])
  assert.throws(() => replay(after, { ...before, updated: before.close }))
  assert.equal((await get(e.id)).phase, 'drawn')
})

test('DAILY 07 | corrupted stored inputs are held without blocking unaffected rooms', async () => {
  const { db, open, get, act, set, clock, people } = group()
  const ids = []
  for (let i = 0; i < 9; i++) {
    const {
      value: { id },
    } = await open()
    await act(id, people[i])
    ids.push(id)
  }
  const damage = (id, edit) => {
    const row = db.rows('daily-rooms').get(id)
    const event = JSON.parse(row.data)
    edit(event)
    row.data = JSON.stringify(event)
  }
  for (const id of ids.slice(0, 6))
    damage(id, (e) => {
      e.roster[0][0] = 'QX-009'
    })
  set(target - 120000)
  await assert.rejects(get(ids[0]), code('CONFLICT'))
  const stats = await daily.due(db, clock, async () => beacon)
  assert.equal(stats.failed, 6)
  assert.equal(stats.checked, 9)
  assert.equal(JSON.parse(db.rows('daily-rooms').get(ids[8]).data).phase, 'sealed')
  damage(ids[6], (e) => {
    e.tickets[0].active = false
  })
  damage(ids[7], (e) => {
    e.seats += 1
  })
  set(target)
  await assert.rejects(get(ids[6]), code('CONFLICT'))
  await assert.rejects(get(ids[7]), code('CONFLICT'))
  const again = await daily.due(db, clock, async () => beacon)
  assert.equal(again.failed, 8)
  assert.equal(again.drawn, 1)
  assert.equal((await get(ids[8])).phase, 'drawn')
})

const hex = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const flip = (s) => (s[0] === '0' ? '1' : '0') + s.slice(1)
async function portableReplay() {
  const js = await mobileVerifier()
  const reader = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'))
  return reader.proofReader().replay
}

test('DAILY 08 | public seed commitment, offline verification and hidden pre-draw seed in both modes', async () => {
  const offline = await portableReplay()
  for (const mode of ['equal', 'care']) {
    const { db, open, act, host, people, set, get, proof, clock } = group()
    for (const input of [
      { seed: 'a'.repeat(64) },
      { seedCommit: 'b'.repeat(64) },
      { plannedSettle: target },
    ]) {
      await assert.rejects(open(input), code('INVALID'))
    }
    const { value: first } = await open({ mode })
    const { value: another } = await open({ mode })
    const { id } = first
    const stored = () => JSON.parse(db.rows('daily-rooms').get(id).data)
    const secret = stored().seed
    assert.match(secret, /^[a-f0-9]{64}$/)
    assert.notEqual(secret, JSON.parse(db.rows('daily-rooms').get(another.id).data).seed)
    assert.equal(first.seedCommit, hex(['qx/daily/seed/2', id, secret]))
    assert.equal(first.seal, '')
    assert.equal(first.rosterHash, '')
    const joined = await act(id, people[0])
    assert.equal(joined.value.seedCommit, first.seedCommit)
    for (const u of people.slice(1, 5)) await act(id, u)
    await assert.rejects(proof(id), code('CLOSED'))
    for (const v of [
      first,
      joined,
      await get(id),
      await get(id, host),
      await daily.mine(db, host, {}, clock),
    ]) {
      assert(!JSON.stringify(v).includes(secret))
    }
    set(first.close)
    const before = await proof(id)
    assert.equal(before.protocol, 'daily-v2')
    assert.equal(before.seedCommit, first.seedCommit)
    assert.equal(before.sealedAt, first.close)
    assert.equal(before.rosterHash, hex(['qx/daily/list/2', id, before.updated, before.roster]))
    assert.equal(before.seal, hex(['qx/daily/seal/2', first.rules, first.seedCommit, before.rosterHash]))
    assert(!JSON.stringify(before).includes(secret))
    assert(!JSON.stringify(await get(id, host)).includes(secret))
    assert.equal(offline(before).order, undefined)
    assert.throws(() => replay({ ...before, seed: secret }))
    set(target)
    const after = await proof(id)
    assert.equal(after.seed, secret)
    assert.equal((await get(id)).seed, secret)
    assert.equal(after.seal, before.seal)
    assert.equal(after.seedCommit, first.seedCommit)
    for (const verify of [replay, offline]) {
      const v = verify(after, before)
      assert.equal(v.revealVerified, true)
      assert.equal(v.sealedBeforeTarget, true)
      assert.deepEqual(v.order, after.order)
      for (const patch of [
        { seed: flip(after.seed) },
        { seedCommit: flip(after.seedCommit) },
        { rosterHash: flip(after.rosterHash) },
        { seal: flip(after.seal) },
        { gate: 22 },
        { plannedSettle: after.plannedSettle + 1 },
        { drawnAt: after.drawnAt + 30 },
        { settle: after.settle + 30 },
      ])
        assert.throws(() => verify({ ...after, ...patch }, before))
      assert.throws(() => verify(after, { ...before, sealedAt: before.sealedAt + 1 }), /自存名单/)
    }
    const damaged = stored()
    damaged.seed = flip(damaged.seed)
    db.rows('daily-rooms').get(id).data = JSON.stringify(damaged)
    await assert.rejects(get(id), code('CONFLICT'))
  }
})

test('DAILY 09 | late wake-up after planned settlement gives the complete period exactly once', async () => {
  const { open, act, people, set, get, proof, db, host, clock } = group()
  const { value: e } = await open({ period: 5, seats: 1 })
  for (const u of people.slice(0, 3)) await act(e.id, u)
  const woke = target + 6 * 3600000
  set(woke)
  const result = await get(e.id)
  const drawn = await proof(e.id)
  assert.equal(result.phase, 'drawn')
  assert.equal(result.settle, woke + 300000)
  assert.equal(result.plannedSettle, target + 300000)
  assert.equal(result.drawnAt, woke)
  assert.equal((await daily.mine(db, host, {}, clock)).rows[0].drawnAt, woke)
  assert.equal((await daily.mine(db, people[0], {}, clock)).rows[0].drawnAt, woke)
  assert.equal(result.sealedAt, woke)
  assert.equal(replay(drawn).sealedBeforeTarget, false)
  assert.equal(result.round, e.round)
  const person = (ticket) => people[Number(ticket.slice(-3)) - 1]
  set(result.settle - 1)
  const top = person(result.order[0])
  const freed = (await act(e.id, top, 'release', (await get(e.id, top)).my.revision)).value
  assert.equal(freed.settle, result.settle)
  const changed = await proof(e.id)
  assert.deepEqual(replay(changed, drawn).holders, [result.order[1]])
  changed.changes[0].at = woke - 1
  assert.throws(() => replay(changed, drawn), /权益变更/)
  const next = person(result.order[1])
  const revision = (await get(e.id, next)).my.revision
  set(result.settle)
  await assert.rejects(act(e.id, next, 'release', revision), code('CLOSED'))
  assert.equal((await get(e.id)).phase, 'closed')
  set(result.settle + 7 * 86400000)
  assert.equal((await get(e.id)).settle, result.settle)
  assert.equal((await proof(e.id)).drawnAt, woke)
})

test('DAILY 10 | admission quota is public, committed and immutable across a series', async () => {
  const { open, host, act, people, get, proof, set } = group()
  const owner = { ...host, web: true }
  for (const gate of [-1, 1, 1.5, 301, '2', null])
    await assert.rejects(open({ gate }, owner), code('INVALID'))
  await assert.rejects(open({ gate: 2 }), code('FORBIDDEN'))
  const e = (await open({ gate: 2, mode: 'care' }, owner)).value
  assert.equal(e.gate, 2)
  for (const u of people.slice(0, 2)) await act(e.id, { ...u, web: true })
  await assert.rejects(act(e.id, { ...people[2], web: true }), code('FULL'))
  set(e.close)
  const before = await proof(e.id)
  assert.equal(before.gate, 2)
  assert.throws(() => replay({ ...before, gate: 0 }), /规则摘要/)
  set(e.target)
  assert.equal(replay(await proof(e.id), before).gate, 2)
  set(e.settle)
  const opts = { prev: e.id, mode: e.mode, close: e.settle + 90000 }
  await assert.rejects(open({ ...opts, gate: 0 }, owner), code('CONFLICT'))
  await assert.rejects(open({ ...opts, seats: 3 }, owner), code('INVALID'))
  await assert.rejects(open(opts), code('FORBIDDEN'))
  const next = (await open(opts, owner)).value
  assert.equal(next.gate, 2)
  assert.equal(next.series, e.series)
  assert.equal((await get(e.id, owner)).next, next.id)
  assert.equal((await get(e.id)).next, '')
})

test('DAILY 11 | existing v1 rooms keep their original commitments, schedule and proof shape', async () => {
  const { db, open, act, people, set, get, proof } = group()
  const { id } = (await open()).value
  for (const u of people.slice(0, 4)) await act(id, u)
  // Recreate an unmodified legacy record with the published v1 encoding.
  const row = db.rows('daily-rooms').get(id)
  const e = JSON.parse(row.data)
  e.protocol = 'daily-v1'
  for (const field of ['gate', 'seedCommit', 'seed', 'rosterHash', 'plannedSettle']) delete e[field]
  e.rules = hex([
    'qx/daily/rules/1',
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
    e.settle,
    beacon.chainHash,
    e.round,
  ])
  e.seal = hex(['qx/daily/list/1', e.rules, e.updated, e.roster])
  row.data = JSON.stringify(e)
  set(e.close)
  const old = await proof(id)
  assert.equal(old.seal, e.seal)
  set(e.settle + 1000)
  const late = await get(id)
  assert.equal(late.phase, 'closed')
  assert.equal(late.settle, e.settle)
  const published = await proof(id)
  for (const key of ['seed', 'seedCommit', 'gate', 'rosterHash', 'sealedAt', 'drawnAt', 'plannedSettle']) {
    assert(!(key in old))
    assert(!(key in published))
  }
  assert.equal(published.protocol, 'daily-v1')
  for (const verify of [replay, await portableReplay()]) {
    assert.deepEqual(verify(published, old).order, late.order)
    assert.throws(() => verify({ ...published, protocol: 'daily-v2' }))
  }
  const next = (await open({ prev: id, close: e.settle + 150000 })).value
  assert.equal(next.protocol, 'daily-v2')
  assert.deepEqual(await proof(id), published)
})
