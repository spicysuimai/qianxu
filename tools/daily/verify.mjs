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
  must(e && typeof e === 'object' && !Array.isArray(e), '公开材料格式错误')
  const v2 = e.protocol === 'daily-v2'
  const digest = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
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
  if (v2) {
    expected.push('gate', 'plannedSettle', 'seedCommit', 'rosterHash', 'sealedAt')
    if (e.beacon) expected.push('seed', 'drawnAt')
  }
  if (e.beacon) expected.push('beacon', 'order', 'orderHash', 'changes', 'holders', 'waiting')
  must(
    match(Object.keys(e).sort(), expected.sort()) &&
      (v2 || e.protocol === 'daily-v1') &&
      e.kind === 'daily' &&
      e.certified === false &&
      e.chain === chainHash,
    '日常抽签协议或公开字段不匹配'
  )
  must(
    /^D[A-F0-9]{16}$/.test(e.id) &&
      /^D[A-F0-9]{16}$/.test(e.series) &&
      (!e.prev || /^D[A-F0-9]{16}$/.test(e.prev)),
    '编号错误'
  )
  const round = 1 + Math.ceil((e.close + 120000 - 1692803367000) / 3000)
  const planned = v2 ? e.plannedSettle : e.settle
  must(
    [e.open, e.close, e.target, e.settle, planned, e.updated].every(
      (t) => Number.isSafeInteger(t) && t > 0
    ) &&
      e.open <= e.updated &&
      e.updated < e.close &&
      e.close - e.open >= 30000 &&
      round === e.round &&
      e.target === 1692803367000 + 3000 * (round - 1) &&
      [5, 30, 60, 1440, 4320].includes((planned - e.target) / 60000),
    '时点或预定轮次不符'
  )
  must(
    Number.isInteger(e.seats) && e.seats > 0 && e.seats <= 300 && ['equal', 'care'].includes(e.mode),
    '名额或规则错误'
  )
  if (v2) {
    must(Number.isInteger(e.gate) && (e.gate === 0 || (e.gate >= e.seats && e.gate <= 300)), '资格份数不符')
    must(digest(e.seedCommit), '种子承诺格式错误')
    must(Number.isSafeInteger(e.sealedAt) && e.sealedAt >= e.close, '封存时点不符')
    if (e.beacon) {
      must(
        Number.isSafeInteger(e.drawnAt) &&
          e.drawnAt >= Math.max(e.target, e.sealedAt) &&
          e.settle === e.drawnAt + (planned - e.target),
        '实际开奖或递补时长不符'
      )
      must(
        digest(e.seed) && hash(['qx/daily/seed/2', e.id, e.seed]) === e.seedCommit,
        '种子原文与事前承诺不符'
      )
    } else must(e.settle === planned, '开奖前计划递补时间不符')
  }
  must(
    hash([
      v2 ? 'qx/daily/rules/2' : 'qx/daily/rules/1',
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
      planned,
      chainHash,
      round,
      ...(v2 ? [e.gate, e.seedCommit] : []),
    ]) === e.rules,
    '规则摘要不符'
  )
  must(
    Array.isArray(e.roster) &&
      e.roster.length <= (v2 && e.gate ? e.gate : 300) &&
      e.roster.every(
        (r, i) =>
          Array.isArray(r) &&
          r.length === 2 &&
          /^QX-\d{3}$/.test(r[0]) &&
          r[0] > 'QX-000' &&
          r[0] <= 'QX-300' &&
          (!v2 || !e.gate || Number(r[0].slice(3)) <= e.gate) &&
          (!i || e.roster[i - 1][0] < r[0]) &&
          (e.mode === 'equal'
            ? r[1] === 'E'
            : /^(N|R|L[1-6])$/.test(r[1]) || (e.seats * 10 <= e.roster.length && /^[MSP]$/.test(r[1])))
      ),
    '名单、顺序或档位不符'
  )
  if (v2) {
    must(hash(['qx/daily/list/2', e.id, e.updated, e.roster]) === e.rosterHash, '名单摘要不符')
    must(hash(['qx/daily/seal/2', e.rules, e.seedCommit, e.rosterHash]) === e.seal, '截止封存承诺不符')
  } else must(hash(['qx/daily/list/1', e.rules, e.updated, e.roster]) === e.seal, '名单摘要不符')
  if (prior) {
    const check = replay(prior)
    must(
      e.id === prior.id &&
        e.protocol === prior.protocol &&
        e.seal === check.seal &&
        (!v2 || e.sealedAt === prior.sealedAt),
      '与自存名单不同'
    )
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
    protocol: e.protocol,
    certified: false,
    id: e.id,
    rules: e.rules,
    seal: e.seal,
    priorCompared: !!prior,
    round,
    scope: '只复核材料内的一致性。平台负责资格、名单和权益变更，未经独立见证。',
  }
  if (v2) {
    Object.assign(result, {
      gate: e.gate,
      seedCommit: e.seedCommit,
      rosterHash: e.rosterHash,
      sealedAt: e.sealedAt,
      sealedBeforeTarget: e.sealedAt < e.target,
      plannedSettle: planned,
      periodMs: planned - e.target,
      ...(e.beacon ? { seed: e.seed, drawnAt: e.drawnAt, settle: e.settle, revealVerified: true } : {}),
    })
  }
  if (!e.beacon) return { ...result, status: '名单已核对，材料中尚无开奖结果' }
  const { version, ...file } = e.beacon
  must(
    version === 2 && file.chainHash === chainHash && file.scheme === 'bls-unchained-g1-rfc9380',
    '信标版本不符'
  )
  const { Z } = verifyQuicknet(round, file)
  const key = v2
    ? hash(['qx/daily/key/2', e.rules, e.seal, e.seed, Z])
    : hash(['qx/daily/key/1', e.rules, e.seal, Z])
  const { order } = allocate({
    tickets: e.roster.map(([ticketId, tier]) => ({ ticketId, tier })),
    mode: e.mode,
    seats: e.seats,
    key,
  })
  const orderHash = v2
    ? hash(['qx/daily/order/2', e.seal, e.beacon.signature, order, e.sealedAt, e.drawnAt, e.settle])
    : hash(['qx/daily/order/1', e.seal, key, order])
  must(match(e.order, order) && orderHash === e.orderHash, '中签或候补顺序不符')
  const holders = order.slice(0, e.seats),
    waiting = order.slice(e.seats)
  must(Array.isArray(e.changes) && e.changes.length <= e.roster.length, '权益变更记录异常')
  let last = v2 ? e.drawnAt : e.target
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
