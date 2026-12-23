// 命题 7。离线运行 node scripts/remote/check-course.mjs，使用内存 SQLite 模拟 D1。
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import daily from '../../uniCloud-aliyun/cloudfunctions/qx-daily/service.js'
import { replay } from '../../tools/daily/verify.mjs'
import { SqliteD1 } from './check-db.mjs'
import { DrawDB } from './db.mjs'

const signed = JSON.parse(readFileSync(new URL('../../tests/support/daily-round.json', import.meta.url)))
const target = 1692803367000 + (signed.round - 1) * 3000
const close = target - 120000
let now = close - 60000
const clock = () => now
const beacon = async (round) => {
  assert.equal(round, signed.round)
  assert.ok(now >= target)
  return signed
}
const binding = new SqliteD1()
const db = new DrawDB(binding)
async function create(title) {
  const options = { title, seats: 10, mode: 'equal', cover: 'sea', period: 5, close, requestId: randomUUID() }
  const { value } = await daily.create(db, { uid: 'host' }, options, clock)
  assert.equal(value.round, signed.round)
  assert.equal(value.protocol, 'daily-v2')
  assert.match(value.seedCommit, /^[a-f0-9]{64}$/)
  assert.equal(value.seed, undefined)
  assert.equal(value.seal, '')
  return value.id
}
const act = (id, i, action = 'join', revision = 0) =>
  daily.act(db, { uid: 'student-' + i }, { id, action, revision, requestId: randomUUID() }, clock)
const room = async (id) => (await daily.getRoom(db, null, id, clock, beacon)).value
const proof = async (id) => JSON.parse((await daily.getProof(db, id, clock, beacon)).text)

try {
  const main = await create('三十人争十席')
  const small = await create('五人十席')
  // 三次报名使用独立请求编号，排除单纯请求重试去重。
  const first = (await act(main, 1)).value.my
  const initial = await room(main)
  await assert.rejects(act(main, 1), { kind: 'STALE' })
  await assert.rejects(act(main, 1, 'join', first.revision), { kind: 'STALE' })
  assert.equal((await room(main)).issued, 1)
  for (let i = 2; i <= 30; i++) await act(main, i)
  for (let i = 1; i <= 5; i++) await act(small, i)

  const extra = (await act(main, 31)).value.my
  now = close - 1
  const withdrawn = (await act(main, 31, 'withdraw', extra.revision)).value
  assert.equal(withdrawn.my.status, 'withdrawn')
  assert.equal(withdrawn.count, 30)
  now = close
  await assert.rejects(act(main, 1, 'withdraw', first.revision), { kind: 'CLOSED' })
  const saved = await proof(main)
  assert.equal(saved.beacon, undefined)
  assert.equal(saved.seedCommit, initial.seedCommit)
  assert.equal(saved.seed, undefined)
  assert.equal(saved.sealedAt, close)
  assert.match(saved.rosterHash, /^[a-f0-9]{64}$/)
  assert.match(saved.seal, /^[a-f0-9]{64}$/)
  assert.equal(replay(saved).order, undefined)
  assert.equal(saved.roster.filter(([id]) => id === first.ticket).length, 1)
  assert.ok(!saved.roster.some(([id]) => id === extra.ticket))
  now = close + 1
  await assert.rejects(act(main, 1, 'withdraw', first.revision), { kind: 'CLOSED' })
  assert.deepEqual(await proof(main), saved)

  now = target
  const result = await room(main)
  assert.equal(result.holders.length, 10)
  assert.equal(result.waiting.length, 20)
  assert.deepEqual([...result.holders, ...result.waiting], result.order)
  assert.deepEqual(
    [...result.order].sort(),
    saved.roster.map(([ticket]) => ticket)
  )
  console.log('1/6  30 人报名，10 人中签，20 人按序候补')

  const published = await proof(main)
  const verified = replay(published, saved)
  assert.equal(verified.priorCompared, true)
  assert.equal(verified.revealVerified, true)
  assert.equal(verified.sealedBeforeTarget, true)
  assert.equal(published.seed, result.seed)
  assert.equal(published.seal, saved.seal)
  assert.match(result.seed, /^[a-f0-9]{64}$/)
  for (const key of ['order', 'holders', 'waiting']) assert.deepEqual(verified[key], result[key])
  console.log('2/6  仅用封存名单与公告独立复算，全部名次一致，Quicknet 轮次', verified.round)

  const altered = structuredClone(published)
  altered.roster.at(-1)[0] = extra.ticket
  assert.throws(() => replay(altered, saved), /名单摘要不符/)
  const wrongSeed = (published.seed[0] === '0' ? '1' : '0') + published.seed.slice(1)
  assert.throws(() => replay({ ...published, seed: wrongSeed }, saved), /种子原文与事前承诺不符/)
  const wrongBeacon = { ...published.beacon, randomness: '0'.repeat(64) }
  assert.throws(() => replay({ ...published, beacon: wrongBeacon }, saved), /随机值与签名字节不符/)
  console.log('3/6  替换名单、改动种子原文、伪造信标随机值均未通过核对')
  console.log('4/6  同一身份三次报名，仅一票入池')

  const all = replay(await proof(small))
  assert.deepEqual([...all.holders].sort(), ['QX-001', 'QX-002', 'QX-003', 'QX-004', 'QX-005'])
  assert.deepEqual(all.waiting, [])
  console.log('5/6  5 人报名，10 个名额，全部中签，无候补')
  console.log('6/6  截止前可撤回，截止时及之后拒绝撤回，封存名单不变')
} finally {
  binding.sql.close()
}
