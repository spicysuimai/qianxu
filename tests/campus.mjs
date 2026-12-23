import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { field, genesis } from './support/field.mjs'
import { CloudDouble } from './support/cloud.mjs'
import service from '../uniCloud-aliyun/cloudfunctions/qx-campus/projection.js'
import campus from '../uniCloud-aliyun/cloudfunctions/qx-campus/index.obj.js'
import { verifierHash } from '../tools/verify/control.mjs'
const target = genesis + 999 * 3000
const get = (path) => JSON.parse(readFileSync(path, 'utf8'))
const correct = get('tools/verify/fixtures/quicknet-1000.json')
const auth = { uid: 'user-a' }
const other = { uid: 'user-b' }
const host = { uid: 'host-a', role: ['qx-host'] }
const attempt = async (code, work) => assert.equal((await service.reply(work)).errCode, code)
function fixture(t) {
  const f = field({ env: 'live', base: target - 366000 })
  const db = new CloudDouble()
  t.after(() => {
    f.close()
    rmSync(f.root, { recursive: true, force: true, maxRetries: 3 })
  })
  const { rid, m, anchors } = f
  const pin = { trust: f.policy.trust, rid, open: m.open, ...anchors }
  db.rows('pins').set(rid, { _id: rid, pin: JSON.stringify(pin), revision: 0, nextAt: 0, status: 'NEW' })
  const source = () => structuredClone(db.rows('pins').get(rid))
  const archive = async (p, key) => {
    assert.deepEqual(p, pin)
    return f.nodes.board.archive(rid, key)
  }
  const sync = (pull = archive, row = source()) => service.synchronize(db, row, f.clock(), pull)
  const enroll = () => {
    f.register()
    f.set(m.open)
    f.users.forEach((u) => f.act(u))
  }
  return { f, db, rid, m, pin, source, archive, enroll, sync }
}
test('CLOUD 01 | admin-only schemas, runtime marker, strict pin and timer boundary', async (t) => {
  const { db, rid, pin, source, f } = fixture(t)
  for (const table of ['pins', 'heads', 'evidence', 'commands', 'notices', 'audit']) {
    const stem = 'uniCloud-aliyun/database/qx-' + table
    const schema = get(stem + '.schema.json')
    assert.deepEqual(schema.permission, {
      create: false,
      read: false,
      update: false,
      delete: false,
      count: false,
    })
    assert(schema.required.every((field) => schema.properties[field]))
    assert(get(stem + '.index.json').every((x) => x.MgoKeySchema.MgoIndexKeys.length > 0))
  }
  assert(readFileSync('uniCloud-aliyun/cloudfunctions/qx-campus/proof.cjs', 'utf8').includes(verifierHash()))
  assert.throws(() => service.canonical('{"a":1,"a":1}'))
  assert.throws(() => service.canonical('{"a":1.0}'))
  assert.throws(() => service.canonical('\ufeff{}'))
  assert.throws(() =>
    service.readPin({ ...source(), pin: JSON.stringify({ ...pin, authorityKey: pin.trust.keys.registry }) })
  )
  assert.throws(() =>
    service.readPin({ ...source(), pin: JSON.stringify({ ...pin, url: 'https://elsewhere.example' }) })
  )
  assert.deepEqual(service.readPin(source()), pin)
  const file = join(f.root, 'synthetic.pin.json'),
    out = join(f.root, 'row.jsonl')
  writeFileSync(file, JSON.stringify(pin))
  const run = () => spawnSync(process.execPath, ['scripts/cloud-pin.mjs', file, out], { encoding: 'utf8' })
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(service.readPin(get(out)), pin)
  assert.notEqual(run().status, 0)
  assert.equal(
    (await campus._timing.call({ getClientInfo: () => ({ source: 'client' }) })).errCode,
    'FORBIDDEN'
  )
  globalThis.uniCloud = { database: () => db }
  try {
    assert.equal((await campus.getMine.call({ getUniIdToken: () => '' })).errCode, 'AUTH_REQUIRED')
    assert.equal((await campus.getCommand.call({ getUniIdToken: () => '' }, 'abc')).errCode, 'AUTH_REQUIRED')
    assert.equal((await campus.listPublic({ url: 'https://example.org' })).errCode, 'INVALID_ARGUMENT')
    assert.equal((await campus.getPublic('try-' + rid.slice(5))).errCode, 'INVALID_ARGUMENT')
    assert.equal((await campus.listPublic({ limit: 1 })).rows[0].rid, rid)
    assert.equal((await campus.getPublic(rid)).value.status, 'unavailable')
    assert.equal((await campus.getChanges(rid)).errCode, 'INCOMPLETE')
    assert.equal((await campus.getFile(rid, 'pin')).errCode, 'INVALID_ARGUMENT')
  } finally {
    delete globalThis.uniCloud
  }
})
test('CLOUD 02 | idempotent per-account pending intents, no cross-user reads, no platform effects', async (t) => {
  const { rid, db, enroll, f, sync, m } = fixture(t)
  const fresh = { rid, requestId: 'unique-request-id-1', revision: 0 }
  const submit = (user, action, args = fresh) => service.intent(db, user, action, args, f.clock)
  await attempt('AUTH_REQUIRED', () => submit(null, 'join'))
  await attempt('FORBIDDEN', () => submit(auth, 'publish'))
  await attempt('INVALID_ARGUMENT', () => submit(auth, 'join', { ...fresh, actor: 'host-a' }))
  await attempt('INVALID_ARGUMENT', () => submit(auth, 'join', { ...fresh, ticketId: 'QX-001' }))
  assert.equal((await submit(host, 'publish')).status, 'PENDING')
  assert.equal(f.db.board.all('entry/').length, 0)
  enroll()
  assert.equal(await sync(), 'UPDATED')
  const request = { ...fresh, revision: 1 }
  await attempt('STATE_CHANGED', () => submit(auth, 'join'))
  const all = await Promise.all(Array.from({ length: 30 }, () => submit(auth, 'join', request)))
  assert(all.every((v) => v.requestId === request.requestId && v.status === 'PENDING'))
  assert.equal(db.rows('commands').size, 2)
  assert.equal(db.rows('notices').size, 2)
  const promise = await service.getCommand(db, auth, request.requestId)
  assert.deepEqual(promise, all[0])
  await attempt('NOT_FOUND', () => service.getCommand(db, other, request.requestId))
  await attempt('REQUEST_CONFLICT', () => submit(auth, 'withdraw', request))
  await attempt('FORBIDDEN', () => submit(auth, 'cancel', request))
  assert.deepEqual(await service.personal(db, other, true), { rows: [], next: null })
  db.fail = 'qx-notices'
  await attempt('RETRYABLE', () => submit(other, 'join', request))
  assert.equal(db.rows('commands').size, 2)
  assert.equal((await submit(other, 'join', request)).status, 'PENDING')
  const again = { ...request, requestId: 'unique-request-id-2' }
  await submit(auth, 'withdraw', again)
  assert.equal(db.rows('notices').size, 3)
  const p1 = await service.personal(db, auth, false, { limit: 1 })
  const p2 = await service.personal(db, auth, false, { limit: 1, after: p1.next })
  assert.notEqual(p1.rows[0].requestId, p2.rows[0].requestId)
  assert(!JSON.stringify(p1).includes('actor'))
  f.set(m.close)
  await attempt('CLOSED', () => submit(host, 'cancel', again))
  assert.deepEqual(await submit(auth, 'join', request), all[0])
  assert.equal((await submit(other, 'appeal', again)).status, 'PENDING')
  assert.equal(f.nodes.registry.view(rid).roster.length, 5)
  assert.equal(f.nodes.board.summary(rid).status, 'review')
})
test('CLOUD 03 | signed progression, failed commit recovery, stale responses, outage and rollback quarantine', async (t) => {
  const { db, rid, f, m, enroll, source, sync, archive, pin } = fixture(t)
  const {
    nodes: { registry, board },
  } = f
  const value = async () => (await service.getPublic(db, rid)).value
  const read = async (file) => JSON.parse((await service.getFile(db, rid, file)).text)
  enroll()
  db.fail = 'qx-heads'
  assert.equal(await sync(), 'RETRYABLE')
  assert.equal(db.rows('evidence').size, 0)
  assert.equal(db.rows('heads').size, 0)
  assert.equal(db.rows('audit').size, 1)
  const older = source()
  const retries = await Promise.all([sync(), sync()])
  assert.deepEqual(retries.sort(), ['SUPERSEDED', 'UPDATED'])
  assert.equal(db.rows('evidence').size, 1)
  assert.equal(await sync(), 'SAME')
  assert.equal(await sync(archive, older), 'SUPERSEDED')
  const opening = await read('bundle')
  assert.deepEqual(await read('receipt'), opening.receipt)
  await attempt('INCOMPLETE', () => read('beacon'))
  f.set(m.review)
  f.lock()
  for (const name of ['w1', 'w2', 'w3']) await f.endorse(name)
  assert.equal(await sync(), 'UPDATED')
  const sealed = await read('bundle')
  assert.equal((await value()).signers.length, 3)
  const wrong = structuredClone(sealed)
  wrong.receipt.M[0][1] = 'R'
  const acquire = (bundle) => async (_, key) => (key === 'bundle' ? bundle : {})
  assert.equal(await sync(acquire(wrong)), 'INTEGRITY_HOLD')
  assert.equal(await sync(acquire(opening)), 'INTEGRITY_HOLD')
  assert.equal(
    await sync(async () => {
      throw Error('offline')
    }),
    'INTEGRITY_HOLD'
  )
  assert.deepEqual(await read('bundle'), sealed)
  assert.match((await value()).warning, /冲突/)
  assert.equal(db.rows('audit').size, 2)
  await f.endorse('w4')
  assert.equal(await sync(), 'UPDATED')
  assert.deepEqual((await value()).extra, ['w4'])
  assert.deepEqual(Object.keys(await read('supplements')), ['w4'])
  assert.equal(await sync(acquire(sealed)), 'INTEGRITY_HOLD')
  f.set(target)
  await board.acceptBeacon(rid, correct)
  await registry.reconcile(rid, board)
  const timing = () => service.syncDue(db, f.clock, archive)
  assert.deepEqual((await timing()).stats, { UPDATED: 1 })
  assert.deepEqual((await timing()).stats, {})
  const drawn = await value()
  assert.equal(drawn.report.certified, false)
  assert.equal(drawn.report.code, 2)
  assert.equal(drawn.report.order.length, 5)
  assert.equal(drawn.partial, true)
  const before = await read('bundle')
  assert.deepEqual(Object.keys(await read('partial')), ['trust', 'receipt', 'beacon'])
  const original = drawn.report.order[0]
  const req = { rid, requestId: 'my-pending-release', revision: drawn.revision }
  const pending = await service.intent(db, auth, 'release', req, f.clock)
  assert.equal(pending.status, 'PENDING')
  assert.deepEqual(before, await archive(pin, 'bundle'))
  f.set(target + 1)
  f.act(f.users[Number(original.slice(-3)) - 1], 'release')
  await registry.reconcile(rid, board)
  assert.equal(await sync(), 'UPDATED')
  const after = await value()
  assert.deepEqual(after.report.order, drawn.report.order)
  assert.equal(after.report.changes.seq, 1)
  assert.equal((await service.personal(db, auth, true)).rows[0].seq, 1)
  assert.equal(
    await sync(async (_, key) => (key === 'bundle' ? before : archive(pin, key))),
    'INTEGRITY_HOLD'
  )
  assert.equal((await value()).report.changes.seq, 1)
  f.set(m.settle)
  await registry.reconcile(rid, board)
  await registry.reconcile(rid, board)
  assert.equal(await sync(), 'UPDATED')
  assert.equal((await value()).status, 'closed')
  assert.equal((await value()).report.replay.J, drawn.report.replay.J)
  assert.equal((await service.personal(db, auth, true)).rows[0].final, true)
  assert.equal(db.rows('evidence').size, 6)
  assert.equal(db.rows('heads').get(rid).revision, 6)
  const last = [...db.rows('evidence').values()].at(-1)
  last.data = last.data.replace('QX-001', 'QX-000')
  await attempt('INTEGRITY_HOLD', value)
  await attempt('INTEGRITY_HOLD', () => read('bundle'))
})
