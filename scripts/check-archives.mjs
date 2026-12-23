import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { inspect } from '../tools/verify/verify.mjs'
import { parseStrict, files } from '../tools/verify/reader.mjs'
import { verifierHash } from '../tools/verify/control.mjs'

const base = 'docs/quicknet'
const output = {
  test: 'verify saved Quicknet receipts and ordered results',
  verifierHash: verifierHash(),
  certified: false,
  rounds: [],
}
for (const dir of readdirSync(base)
  .filter((x) => /^\d+$/.test(x))
  .sort((a, b) => Number(a) - Number(b))) {
  const p = (k) => join(base, dir, k + '.json'),
    read = (k) => parseStrict(readFileSync(p(k)))
  const trust = read('trust'),
    receipt = read('receipt'),
    beacon = read('beacon')
  const trace = ['35039306', '35039337', '35039697'].includes(dir)
    ? 'QX-017'
    : dir === '35040337'
      ? 'QX-023'
      : dir === '35041371'
        ? 'QX-010'
        : dir === '35040528'
          ? 'QX-009'
          : receipt.M.length === 30
            ? 'QX-017'
            : 'QX-031'
  const small = inspect({ trust, receipt, beacon }, { trace })
  const { order, round, J, T, C, targetAt, postedAt, witnesses } = small.replay
  assert.equal(small.code, 2, dir + ' ' + small.summary)
  assert.equal(small.certified, false)
  assert.equal(round, Number(dir))
  assert.equal(trust.env, 'demo')
  assert.equal(order.length, receipt.M.length)
  assert.equal(new Set(order).size, order.length)
  assert.deepEqual([...order].sort(), receipt.M.map((t) => t[0]).sort())
  assert.ok(postedAt <= targetAt - 30000)
  const timeline = read('timeline'),
    log = timeline.log || timeline
  const rows = log.filter((i) => i.J)
  assert(rows.length > 0)
  for (const line of rows) assert.equal(line.J, J)
  const item = {
    round,
    rid: trust.rid,
    mode: receipt.R[6],
    people: order.length,
    seats: receipt.R[5],
    leadMs: targetAt - postedAt,
    witnesses,
    trace,
    rank: small.trace.rank,
    partialExit: small.code,
    T,
    C,
    J,
    toolMatches: small.toolMatches,
    fullExit: null,
    certified: false,
  }
  const fullExists = existsSync(p('bundle'))
  if (fullExists) {
    const bundle = read('bundle')
    for (const k of files) assert.deepEqual(bundle[k], read(k))
    const full = inspect(bundle, { trace })
    assert.equal(full.code, 8, dir + ' ' + full.summary)
    assert.equal(full.certified, false)
    assert.deepEqual(full.replay.order, order)
    assert.deepEqual(bundle.draw.order, order)
    assert.equal(full.replay.J, J)
    assert.equal(full.changes.final, true)
    Object.assign(item, {
      fullExit: full.code,
      matched: order.length,
      changes: full.changes.seq,
      currentHolder: full.changes.seated.includes(trace),
    })
    if (dir === '35040337') {
      assert.equal(order[0], 'QX-020')
      assert(!full.changes.seated.includes('QX-020'))
      assert.equal(item.rank, 11)
      assert(item.currentHolder)
    }
    if (['35040337', '35040528', '35041371', '35041428'].includes(dir)) assert.equal(full.toolMatches, true)
  } else assert.equal(dir, '35039306')
  output.rounds.push(item)
  console.log(
    round,
    order.length + ' tickets, trace',
    trace,
    item.rank,
    fullExists ? 'complete match' : 'partial only',
    item.toolMatches ? 'same verifier' : 'earlier verifier'
  )
}
const thirty = output.rounds.find(row=>row.round===35042238)
assert.ok(thirty && thirty.matched===30 && thirty.seats===10 && thirty.rank===21 && thirty.toolMatches)
assert.ok(output.rounds.length >= 10)
if (process.argv.includes('--save'))
  writeFileSync(join(base, '核验摘要.json'), JSON.stringify(output, null, 2) + '\n')
