// Verify the saved public H5 files without logging in, calling the service or writing new events.
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { replay } from '../../tools/daily/verify.mjs'
const get = (path) => {
  const content = readFileSync(new URL('../../docs/web/' + path + '.json', import.meta.url), 'utf8')
  assert(
    !/"(?:uid|session|username|actor|account|pass|credential|password|device|token|authorization|receipt|secret|openid)"\s*:/i.test(
      content
    )
  )
  return JSON.parse(content)
}
for (const [dir, n, seats, round] of [
  ['35063494', 3, 1, 35063494],
  ['35063627/30', 30, 10, 35063627],
  ['35063627/5', 5, 10, 35063627],
]) {
  const saved = get(dir + '/roster'),
    result = get(dir + (n === 3 ? '/result-0' : '/result'))
  assert(saved.sealedAt < saved.target && !saved.seed && !saved.beacon)
  assert.equal(saved.round, round)
  assert.equal(saved.seats, seats)
  assert.equal(saved.roster.length, n)
  assert.equal(new Set(saved.roster.map((x) => x[0])).size, n)
  const verified = replay(result, saved)
  assert(verified.priorCompared && verified.sealedBeforeTarget)
  assert.deepEqual(verified.order, result.order)
  assert.equal(verified.holders.length, Math.min(n, seats))
  assert.equal(verified.waiting.length, n - Math.min(n, seats))
  const clone = structuredClone(result)
  clone.roster[0][0] = 'QX-300'
  assert.throws(() => replay(clone, saved))
  const seed = (result.seed[0] === '0' ? '1' : '0') + result.seed.slice(1)
  assert.throws(() => replay({ ...result, seed }, saved), /种子原文与事前承诺不符/)
  assert.throws(() => replay({ ...result, beacon: { ...result.beacon, randomness: '0'.repeat(64) } }, saved))
  if (n === 3) {
    const changed = get(dir + '/result-1')
    assert.deepEqual(verified.holders, ['QX-002'])
    assert.deepEqual(replay(changed, result).holders, ['QX-001'])
    assert.deepEqual(replay(changed, saved).holders, ['QX-001'])
  }
  if (n === 30) assert(!result.order.includes('QX-031'))
  console.log(
    'PASS',
    result.id,
    'round',
    round,
    'entries',
    n,
    'seats',
    verified.holders.length,
    'waiting',
    verified.waiting.length,
    'drawn',
    new Date(result.drawnAt).toISOString(),
    'tampered copies rejected'
  )
}
