/** Independent replay for platform-managed daily draws. No cloud or service import. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseStrict } from '../verify/reader.mjs'
import { allocate } from '../verify/order.mjs'
import { verifyQuicknet, chainHash } from '../verify/quicknet.mjs'
const hash = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex')
const must = (ok, msg) => {
  if (!ok) throw Error(msg)
}
const match = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export function replay(e, prior) {
  const expected = [
    'kind',
    'certified',
    'chain',
    'protocol',
    'id',
    'series',
    'prev',
    'title',
    'location',
    'note',
    'cover',
    'seats',
    'mode',
    'open',
    'close',
    'target',
    'settle',
    'round',
    'rules',
    'updated',
    'roster',
    'seal',
  ]
  if (e.beacon) expected.push('beacon', 'order', 'orderHash', 'changes', 'holders', 'waiting')
  must(
    match(Object.keys(e).sort(), expected.sort()) &&
      e.protocol === 'daily-v1' &&
      e.kind === 'daily' &&
      e.certified === false &&
      e.chain === chainHash,
    '材料不是日常抽签 v1'
  )
  must(
    /^D[A-F0-9]{16}$/.test(e.id) &&
      /^D[A-F0-9]{16}$/.test(e.series) &&
      (!e.prev || /^D[A-F0-9]{16}$/.test(e.prev)),
    '编号错误'
  )
  const round = 1 + Math.ceil((e.close + 120000 - 1692803367000) / 3000)
  must(
    [e.open, e.close, e.target, e.settle, e.updated].every((t) => Number.isSafeInteger(t) && t > 0) &&
      e.open <= e.updated &&
      e.updated < e.close &&
      e.close - e.open >= 30000 &&
      round === e.round &&
      e.target === 1692803367000 + 3000 * (round - 1) &&
      [5, 30, 60, 1440, 4320].includes((e.settle - e.target) / 60000),
    '时点或预定轮次不符'
  )
  must(
    Number.isInteger(e.seats) && e.seats > 0 && e.seats <= 300 && ['equal', 'care'].includes(e.mode),
    '名额或规则错误'
  )
  must(
    hash([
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
      chainHash,
      round,
    ]) === e.rules,
    '规则摘要不符'
  )
  must(
    Array.isArray(e.roster) &&
      e.roster.length <= 300 &&
      e.roster.every(
        (r, i) =>
          Array.isArray(r) &&
          r.length === 2 &&
          /^QX-\d{3}$/.test(r[0]) &&
          r[0] > 'QX-000' &&
          r[0] <= 'QX-300' &&
          (!i || e.roster[i - 1][0] < r[0]) &&
          (e.mode === 'equal'
            ? r[1] === 'E'
            : /^(N|R|L[1-6])$/.test(r[1]) || (e.seats * 10 <= e.roster.length && /^[MSP]$/.test(r[1])))
      ),
    '名单、顺序或档位不符'
  )
  must(hash(['qx/daily/list/1', e.rules, e.updated, e.roster]) === e.seal, '名单摘要不符')
  if (prior) {
    const check = replay(prior)
    must(e.id === prior.id && e.seal === check.seal, '与自存名单不同')
    if (prior.beacon)
      must(
        e.beacon &&
          prior.orderHash === e.orderHash &&
          match(prior.changes, e.changes.slice(0, prior.changes.length)),
        '既有顺序或递补记录变化'
      )
  }
  const result = {
    kind: 'daily',
    certified: false,
    id: e.id,
    rules: e.rules,
    seal: e.seal,
    priorCompared: !!prior,
    round,
    scope: '只复核材料内的一致性。平台负责资格、名单和权益变更，未经独立见证。',
  }
  if (!e.beacon) return { ...result, status: '名单已核对，材料中尚无开奖结果' }
  const { version, ...file } = e.beacon
  must(
    version === 2 && file.chainHash === chainHash && file.scheme === 'bls-unchained-g1-rfc9380',
    '信标版本不符'
  )
  const { Z } = verifyQuicknet(round, file)
  const key = hash(['qx/daily/key/1', e.rules, e.seal, Z])
  const { order } = allocate({
    tickets: e.roster.map(([ticketId, tier]) => ({ ticketId, tier })),
    mode: e.mode,
    seats: e.seats,
    key,
  })
  must(
    match(e.order, order) && hash(['qx/daily/order/1', e.seal, key, order]) === e.orderHash,
    '中签或候补顺序不符'
  )
  const holders = order.slice(0, e.seats),
    waiting = order.slice(e.seats)
  let last = e.target
  for (const line of e.changes) {
    must(
      match(Object.keys(line).sort(), ['action', 'at', 'promoted', 'ticketId']) &&
        Number.isSafeInteger(line.at) &&
        line.at >= last &&
        line.at < e.settle &&
        ['release', 'leave'].includes(line.action),
      '权益变更时点或操作错误'
    )
    last = line.at
    const list = line.action === 'leave' ? waiting : holders,
      idx = list.indexOf(line.ticketId)
    must(idx >= 0, '变更票号不符')
    list.splice(idx, 1)
    const next = line.action === 'release' && waiting.length ? waiting.shift() : null
    if (next) holders.push(next)
    must(next === line.promoted, '未按原顺序递补')
  }
  must(match(e.waiting, waiting) && match(e.holders, holders), '当前席位或候补不符')
  return { ...result, status: '信标、原始排名与所附变更一致', order, holders, waiting }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const [p, old, ...extra] = process.argv.slice(2)
    must(p && !extra.length, '用法  node tools/daily/verify.mjs 结果.json [自存名单.json]')
    const read = (path) => parseStrict(readFileSync(path))
    console.log(JSON.stringify(replay(read(p), old ? read(old) : null), null, 2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 3
  }
}
