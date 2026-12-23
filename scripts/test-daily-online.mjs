/** No uploaded activity or user data. Fetches only a fixed public beacon. */
import { CloudDouble } from '../tests/support/cloud.mjs'
import daily from '../uniCloud-aliyun/cloudfunctions/qx-daily/service.js'
import { replay } from '../tools/daily/verify.mjs'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
const db = new CloudDouble(),
  now = Date.now(),
  host = { uid: randomUUID() }
const { value: e } = await daily.create(db, host, {
  title: '签序日常抽签 · 自动化联调',
  note: '本地合成身份，未分配实际权益',
  seats: 10,
  mode: 'equal',
  cover: 'fern',
  close: now + 57000,
  period: 5,
  requestId: randomUUID(),
})
const folder = '.local/daily-network/' + e.round
mkdirSync(folder, { recursive: true })
const write = (n, v) => writeFileSync(folder + '/' + n + '.json', JSON.stringify(v, null, 2))
const players = Array.from({ length: 30 }, () => ({ uid: randomUUID() }))
const list = await Promise.all(
  players.map(async (u) => [
    u,
    (await daily.act(db, u, { id: e.id, action: 'join', revision: 0, requestId: randomUUID() })).value.my
      .ticket,
  ])
)
const who = (t) => list.find((pair) => pair[1] === t)[0]
console.log('created', e.id, 'round', e.round, 'target', new Date(e.target).toISOString())
const fetchLog = []
const get = async (round) => {
  assert.equal(round, e.round)
  assert(Date.now() >= e.target)
  fetchLog.push({ round, at: Date.now() })
  return daily.fetchRound(round)
}
await delay(Math.max(0, e.close - Date.now() + 50))
await daily.due(db, Date.now, get)
const fixed = JSON.parse((await daily.getProof(db, e.id)).text)
assert.equal(fixed.roster.length, 30)
assert(!fixed.beacon)
write('before', fixed)
const savedAt = Date.now()
assert(savedAt < e.target)
console.log('retained', savedAt, 'aheadMs', e.target - savedAt)
await delay(Math.max(0, e.target - Date.now() + 1250))
for (let i = 0; i < 4; i++) {
  const run = await daily.due(db, Date.now, get)
  if (run.drawn) break
  await delay(16000)
}
const result = JSON.parse((await daily.getProof(db, e.id, Date.now, get)).text)
assert.equal(result.holders.length, 10)
assert.equal(result.waiting.length, 20)
assert.equal(replay(result, fixed).order.length, 30)
write('draw', result)
const first = result.order[0],
  eleventh = result.order[10]
await daily.act(db, who(first), { id: e.id, action: 'release', revision: 2, requestId: randomUUID() })
const final = JSON.parse((await daily.getProof(db, e.id)).text)
const report = replay(final, fixed)
assert.deepEqual(report.order, result.order)
assert(report.holders.includes(eleventh))
assert.equal(report.holders.length, 10)
assert.equal(report.waiting.length, 19)
write('after', final)
const stats = {
  scope: 'Local test accounts, in-memory DB, public Quicknet, cloud timer emulated',
  certified: false,
  id: e.id,
  round: e.round,
  created: e.open,
  close: e.close,
  savedAt,
  target: e.target,
  aheadMs: e.target - savedAt,
  fetchLog,
  first,
  eleventh,
  participants: final.roster.length,
  unchanged: 30,
  seated: 10,
  waiting: 19,
  finished: Date.now(),
}
write('summary', stats)
console.log(stats)
