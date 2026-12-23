import { CloudDouble } from './cloud.mjs'
import daily from '../../uniCloud-aliyun/cloudfunctions/qx-daily/service.js'
import { readFileSync } from 'node:fs'
export const target = 1692803367000 + 999 * 3000
export const raw = JSON.parse(readFileSync('tools/verify/fixtures/quicknet-1000.json'))
export const beacon = {
  version: 2,
  chainHash: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
  scheme: 'bls-unchained-g1-rfc9380',
  round: 1000,
  signature: raw.signature,
}
export function group() {
  const db = new CloudDouble(),
    host = { uid: 'owner' }
  let now = target - 700000,
    serial = 0
  const clock = () => now
  const set = (t) => {
    now = t
  }
  const unique = () => 'op-daily-' + String(++serial).padStart(8, '0')
  const settings = {
    title: '活动 · 观星',
    location: '图书馆',
    seats: 2,
    mode: 'equal',
    cover: 'fern',
    close: target - 120000,
    period: 5,
  }
  const open = (opt = {}, session = host) =>
    daily.create(db, session, { ...settings, requestId: unique(), ...opt }, clock)
  const act = (id, u, action = 'join', revision = 0, m = {}) =>
    daily.act(db, u, { id, action, revision, requestId: unique(), ...m }, clock)
  const get = async (id, u, fetch = async () => beacon) =>
    (await daily.getRoom(db, u, id, clock, fetch)).value
  const proof = async (id) => JSON.parse((await daily.getProof(db, id, clock, async () => beacon)).text)
  const people = Array.from({ length: 304 }, (_, i) => ({ uid: 'real-user-test-' + i }))
  return { db, host, people, settings, open, clock, set, unique, act, get, proof }
}
