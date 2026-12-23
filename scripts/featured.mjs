/** Capture a successful final-version synthetic run. The caller supplies its public run id. */
import { resolve, join } from 'node:path'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { inspect } from '../tools/verify/verify.mjs'
import { verify } from '../server/proof-verify.mjs'
import { hash } from '../server/proof-core.mjs'
import { parseProofJSON } from '../server/parser.mjs'
const rid = process.argv[2]
assert.match(rid, /^try-[a-f0-9]{24}$/)
const root = resolve('.local/runs', rid)
const folder = resolve('docs/quicknet')
const files = [
  'trust',
  'receipt',
  'opening',
  'bundle',
  'draw',
  'reveal',
  'beacon',
  'changes',
  'timeline',
  'heads',
  'projection',
  'supplements',
]
const read = (k) => parseProofJSON(readFileSync(join(root, k + '.json')))
const { trust, receipt, beacon } = read('bundle')
const T = hash(trust)
const opts = { fingerprint: T, rid, trace: 'QX-017' }
const r = inspect(read('bundle'), opts)
assert.equal(r.code, 8)
assert.equal(r.toolMatches, true)
assert.equal(r.certified, false)
assert.equal(r.changes.final, true)
assert.equal(r.changes.seq, 1)
assert.equal(r.replay.order.length, 30)
assert.equal(read('timeline').log.at(-1).step, 'final')
assert.equal(r.replay.J, inspect({ trust, receipt, beacon }, opts).replay.J)
assert.deepEqual(verify(read('bundle')).order, r.replay.order)
const dest = join(folder, String(beacon.round))
mkdirSync(dest, { recursive: true })
for (const part of files) {
  const data = readFileSync(join(root, part + '.json'))
  if (existsSync(join(dest, part + '.json'))) assert.deepEqual(data, readFileSync(join(dest, part + '.json')))
  else writeFileSync(join(dest, part + '.json'), data, { flag: 'wx' })
}
const descriptor = {
  rid,
  T,
  round: beacon.round,
  ticket: opts.trace,
  rank: r.trace.rank,
  J: r.replay.J,
  promoted: r.replay.order[10],
  released: r.replay.order[0],
  toolHash: trust.toolHash,
}
if (process.argv.includes('--feature'))
  writeFileSync(join(folder, 'featured.json'), JSON.stringify(descriptor, null, 2) + '\n')
console.log(descriptor)
