/** Local-only D1 contract tests. Run node scripts/remote/check-db.mjs.
 * Uses the unchanged cloud service and an actual saved Quicknet signature.
 */
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { randomUUID, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { DrawDB } from './db.mjs'
import daily from '../../uniCloud-aliyun/cloudfunctions/qx-daily/service.js'
import { replay } from '../../tools/daily/verify.mjs'
const migration = readFileSync(new URL('./0001_draw.sql', import.meta.url), 'utf8')
  .split('--> statement-breakpoint')
  .map((s) => s.trim())
const signed = JSON.parse(
  readFileSync(new URL('../../tests/support/daily-round.json', import.meta.url), 'utf8')
)
const sha = (x) => createHash('sha256').update(x).digest('hex')

export class SqliteD1 {
  sql = new DatabaseSync(':memory:')
  failNext = null
  conflicts = 0
  constructor() {
    this.sql.exec('PRAGMA foreign_keys = ON')
    assert.equal(migration.length, 7)
    for (const s of migration) {
      assert.match(s, /^CREATE (TABLE|INDEX) IF NOT EXISTS [^;]+;$/)
      this.sql.exec(s)
    }
  }
  prepare(sql) {
    assert.match(sql, /^(?:SELECT|INSERT|UPDATE) [^;]+$/i, 'one prepared DML statement only')
    assert(!/\b(?:CREATE|DELETE|DROP|ALTER|BEGIN|COMMIT|ROLLBACK|ATTACH|PRAGMA)\b/i.test(sql))
    const query = this.sql.prepare(sql)
    return {
      bind: (...args) => {
        assert(args.length <= 100)
        return {
          sql,
          first: async () => query.get(...args) ?? null,
          all: async () => ({ success: true, results: query.all(...args) }),
          run: () => ({ success: true, results: [], meta: query.run(...args) }),
        }
      },
    }
  }
  async batch(statements) {
    this.sql.exec('BEGIN IMMEDIATE')
    try {
      const rows = statements.map((s) => {
        if (this.failNext?.test(s.sql)) {
          this.failNext = null
          throw Error('simulated mid-batch fault; do not expose')
        }
        return s.run()
      })
      this.sql.exec('COMMIT')
      return rows
    } catch (e) {
      this.sql.exec('ROLLBACK')
      if (/qx_daily_conflict/.test(e.message)) this.conflicts++
      throw Object.assign(Error('D1_ERROR: failed batch'), { cause: e })
    }
  }
}

async function run() {
  const binding = new SqliteD1()
  const sql = binding.sql
  const count = (table) => sql.prepare('SELECT count(*) n FROM ' + table).get().n
  const db = () => new DrawDB(binding)
  const host = { uid: 'local-private-owner' },
    guests = Array.from({ length: 30 }, (_, i) => ({ uid: 'local-private-member-' + i }))
  const target = 1692803367000 + (signed.round - 1) * 3000
  let now = target - 17 * 60000
  const clock = () => now
  const options = {
    title: '本机回归 · 稀缺资源',
    mode: 'care',
    cover: 'sea',
    period: 5,
    close: target - 120000,
    seats: 1,
  }
  const create = (input = {}) =>
    daily.create(db(), host, { ...options, requestId: randomUUID(), ...input }, clock)
  const supplied = async (round) => {
    assert.equal(round, signed.round)
    return signed
  }
  const proof = async (id) => JSON.parse((await daily.getProof(db(), id, clock, supplied)).text)
  const state = async (id, user = null) => (await daily.getRoom(db(), user, id, clock, supplied)).value
  const act = (id, user, action = 'join', revision = 0, extra = {}) =>
    daily.act(db(), user, { id, action, revision, requestId: randomUUID(), ...extra }, clock)
  const rejectsKind = (k) => (e) => e.kind === k
  const assertRetry = (e) => e.code === 112 && !e.message.includes('qx_daily')
  try {
    const mine = db().collection('qx-daily-mine')
    assert.throws(() => db().collection('qx-daily-unexpected'))
    assert.throws(() => mine.where({}))
    assert.throws(() => mine.where({ actor: sha('a'), _id: 'not a cursor' }))
    assert.throws(() => mine.where({ actor: sha('a') }).orderBy('_id', 'desc'))
    assert.throws(() =>
      mine
        .where({ actor: sha('a') })
        .orderBy('_id', 'asc')
        .limit(22)
    )
    assert.throws(() => db().collection('qx-daily-ops').where({}))
    await assert.rejects(db().collection('qx-daily-rooms').doc('bad id').get())
    const tx = await db().startTransaction()
    await assert.rejects(tx.collection('qx-daily-ops').doc(sha('a')).update({ fingerprint: 'bad' }))
    await assert.rejects(tx.commit())
    await tx.rollback()
    const explain = (q, ...args) =>
      sql
        .prepare('EXPLAIN QUERY PLAN ' + q)
        .all(...args)
        .map((x) => x.detail)
        .join(' ')
    assert.match(
      explain(
        'SELECT _id FROM qx_daily_rooms WHERE due <= ? ORDER BY due, _id LIMIT ? OFFSET ?',
        target,
        6,
        0
      ),
      /SEARCH .*COVERING INDEX qx_daily_due/
    )
    assert.match(
      explain(
        'SELECT _id, actor, room FROM qx_daily_mine WHERE actor = ? AND _id > ? ORDER BY _id LIMIT ? OFFSET ?',
        sha('a'),
        '',
        21,
        0
      ),
      /SEARCH .*COVERING INDEX qx_daily_by_actor/
    )
    console.log('1/6 • allowlisted reads, bounded pagination and covering indexes')
    // Failure in the final statement must undo the preceding room, trail and mine writes.
    binding.failNext = /INSERT INTO qx_daily_ops/
    await assert.rejects(create(), /^Error: Daily storage unavailable$/)
    for (const t of ['rooms', 'ops', 'mine', 'trails']) assert.equal(count('qx_daily_' + t), 0)
    const requestId = randomUUID()
    const pair = await Promise.all([create({ requestId }), create({ requestId }), create({ requestId })])
    const { id, close } = pair[0].value
    assert.equal(pair.filter((r) => !r.replayed).length, 1)
    assert(pair.every((r) => r.value.id === id))
    assert.equal(count('qx_daily_rooms'), 1)
    assert.equal(count('qx_daily_ops'), 1)
    await assert.rejects(create({ requestId, seats: 2 }), rejectsKind('CONFLICT'))
    await assert.rejects(act(id, host), rejectsKind('FORBIDDEN'))
    binding.failNext = /INSERT INTO qx_daily_ops/
    await assert.rejects(act(id, guests[0]), /^Error: Daily storage unavailable$/)
    assert.equal((await state(id)).count, 0)
    assert.equal(count('qx_daily_trails'), 0)
    assert.equal(count('qx_daily_mine'), 1)
    console.log('2/6 • concurrent idempotent creation and injected mid-batch rollback')
    const stale = await db().startTransaction()
    const old = await stale.collection('qx-daily-rooms').doc(id).get()
    const nonce = randomUUID()
    const repeats = await Promise.all(
      Array.from({ length: 5 }, () => act(id, guests[0], 'join', 0, { requestId: nonce }))
    )
    assert.equal(repeats.filter((r) => !r.replayed).length, 1)
    assert(repeats.every((r) => r.value.my.ticket === 'QX-001'))
    await stale.collection('qx-daily-rooms').doc(id).update({ due: old.data.due, data: old.data.data })
    await assert.rejects(stale.commit(), assertRetry)
    await stale.rollback()
    await assert.rejects(stale.commit())
    assert.equal((await state(id)).count, 1)
    const missing = await db().startTransaction()
    const interrupted = await db().startTransaction()
    const sameActor = guests[1]
    const concurrentRequest = randomUUID()
    const key = sha(
      JSON.stringify([sha(JSON.stringify(['daily/actor/1', sameActor.uid])), concurrentRequest])
    )
    assert.equal((await missing.collection('qx-daily-ops').doc(key).get()).data, null)
    assert.equal((await interrupted.collection('qx-daily-ops').doc(key).get()).data, null)
    const same = await Promise.allSettled([
      act(id, sameActor, 'join', 0, { requestId: concurrentRequest }),
      act(id, sameActor),
    ])
    assert.equal(same.filter((x) => x.status === 'fulfilled').length, 1)
    assert.equal(same.find((x) => x.status === 'rejected').reason.kind, 'STALE')
    // A competing writer has just committed the operation. The second read
    // must surface a retriable snapshot conflict before any business checks.
    await assert.rejects(interrupted.collection('qx-daily-rooms').doc(id).get(), assertRetry)
    await interrupted.rollback()
    const unique = { _id: sha('unique'), room: id, at: now, fingerprint: sha('marker') }
    await missing.collection('qx-daily-ops').add(unique)
    await assert.rejects(missing.commit(), assertRetry)
    await missing.rollback()
    assert.equal((await db().collection('qx-daily-ops').doc(unique._id).get()).data, null)
    assert.equal(count('qx_daily_conflict'), 0)
    await act(id, guests[0], 'withdraw', 1)
    assert.equal((await act(id, guests[0], 'join', 2)).value.my.ticket, 'QX-001')
    await Promise.all(guests.slice(2).map((u) => act(id, u)))
    const entered = await Promise.all(guests.map((u) => state(id, u)))
    const users = new Map(entered.map((r, i) => [r.my.ticket, guests[i]]))
    assert.equal(users.size, 30)
    assert.equal((await state(id)).count, 30)
    assert.equal(count('qx_daily_mine'), 31)
    assert.equal(count('qx_daily_trails'), 30)
    assert(binding.conflicts > 0)
    console.log(
      '3/6 • stale + absent read guards, same-account retry, 30 distinct tickets',
      binding.conflicts,
      'aborted conflicting batches'
    )
    now = close
    await assert.rejects(act(id, { uid: 'late' }), rejectsKind('CLOSED'))
    const sealed = await proof(id)
    assert.equal(replay(sealed).round, signed.round)
    assert.equal(sealed.roster.length, 30)
    now = target
    const late = await daily.due(db(), clock, async () => ({ ...signed, round: signed.round - 1 }))
    assert.equal(late.pending, 1)
    assert.equal((await state(id)).phase, 'sealed')
    now += 16000
    await Promise.all([1, 2, 3].map(() => daily.due(db(), clock, supplied)))
    const draw = await proof(id)
    const verified = replay(draw, sealed)
    assert.equal(verified.order.length, 30)
    const [first, second] = verified.order
    const top = users.get(first),
      next = users.get(second)
    const seat = (await state(id, top)).my
    assert.equal(seat.status, 'won')
    assert.match(seat.pass, /^[0-9A-F]{12}$/)
    assert(!JSON.stringify(draw).includes(seat.pass))
    assert(!JSON.stringify(await state(id)).includes(seat.pass))
    assert(!JSON.stringify(await state(id, host)).includes(seat.pass))
    console.log('4/6 • rejected wrong round, concurrent scheduled replay of signed round', signed.round)
    const release = randomUUID()
    const freed = await Promise.all(
      [0, 1].map(() => act(id, top, 'release', seat.revision, { requestId: release }))
    )
    assert.equal(freed.filter((x) => !x.replayed).length, 1)
    const after = await proof(id)
    assert.equal(after.changes.length, 1)
    assert.deepEqual(replay(after, draw).holders, [second])
    assert.deepEqual(after.order, draw.order)
    const promoted = (await state(id, next)).my
    await assert.rejects(act(id, host, 'redeem', 0, { code: seat.pass }), rejectsKind('INVALID_CODE'))
    const checks = await Promise.allSettled(
      [1, 2].map(() => act(id, host, 'redeem', 0, { code: promoted.pass }))
    )
    assert.equal(checks.filter((x) => x.status === 'fulfilled').length, 1)
    assert.equal(checks.find((x) => x.status === 'rejected').reason.kind, 'USED')
    const stranger = await daily.mine(db(), { uid: 'observer' }, {}, clock)
    assert.deepEqual(stranger, { rows: [], next: null })
    assert(!JSON.stringify(await daily.mine(db(), next, {}, clock)).includes(promoted.pass))
    assert(!JSON.stringify(await proof(id)).includes('local-private'))
    now = (await state(id)).settle
    assert.equal((await state(id)).phase, 'closed')
    console.log('5/6 • one promotion, exactly one redemption and actor-only visibility')
    const follow = { close: now + 600000, prev: id }
    const series = await Promise.allSettled([create(follow), create(follow)])
    assert.equal(series.filter((x) => x.status === 'fulfilled').length, 1)
    assert.equal(series.find((x) => x.status === 'rejected').reason.kind, 'CONFLICT')
    const followId = series.find((x) => x.status === 'fulfilled').value.value.id
    const returning = users.get(verified.order[5])
    assert.equal((await act(followId, returning)).value.my.misses, 1)
    assert.equal((await act(followId, next)).value.my.misses, 0)
    assert.equal((await act(followId, { uid: 'newcomer' })).value.my.misses, 0)
    const page = await daily.mine(db(), host, { limit: 1 }, clock)
    assert.equal(page.rows[0].id, followId)
    assert.equal((await daily.mine(db(), host, { limit: 1, after: page.next }, clock)).rows[0].id, id)
    for (let i = 0; i < 8; i++) await create({ close: now + 600000 })
    now += 600000
    const due = await daily.due(db(), clock, supplied)
    assert.equal(due.checked, 9)
    assert.equal(due.failed, 0)
    assert.equal(count('qx_daily_conflict'), 0)
    assert.equal(sql.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), [])
    assert.equal(
      sql.prepare("SELECT count(*) n FROM qx_daily_rooms WHERE data LIKE '%local-private%'").get().n,
      0
    )
    console.log('6/6 • single successor, history and newcomer, keyset pagination, multi-batch due scan')
  } finally {
    sql.close()
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run()
