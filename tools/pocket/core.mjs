import { verify } from '../../server/proof-verify.mjs'
import { supplements } from '../../server/public-record.mjs'
import { sha, utf8 } from './bytes.mjs'

export function canonical(source) {
  if (typeof source !== 'string' || !source.length || source.length > 240000) throw Error('公开文件大小不符')
  const parsed = JSON.parse(source)
  // These snapshots were exported once in one canonical shape. Exact equality
  // also rejects duplicate keys, exponent notation, redundant whitespace, etc.
  if (JSON.stringify(parsed) !== source) throw Error('公开文件编码不一致')
  return parsed
}
export function replay(sample, experiment = 'original') {
  const { raw, round, fingerprint, rid, extra } = sample
  const bundle = canonical(raw)
  if (
    !bundle.trust ||
    bundle.trust.env !== 'demo' ||
    !/^try-[a-f0-9]{24}$/.test(rid) ||
    bundle.trust.rid !== rid ||
    bundle.receipt.R[18] !== round
  )
    throw Error('只支持已保存的本次演练')
  const cfg = { requireQuicknet: true, rid, fingerprint }
  // The three-file path never sees a seed reveal, claimed order or changes.
  const { trust, receipt, beacon } = bundle
  if (experiment === 'three') return verify({ trust, receipt, beacon }, cfg)
  else if (experiment === 'swap') {
    const k = receipt.R[5]
    if (bundle.draw.order.length < k + 2) throw Error('候补数量不足')
    const a = bundle.draw.order
    ;[a[k], a[k + 1]] = [a[k + 1], a[k]]
  } else if (experiment === 'list') {
    receipt.M[receipt.M.length - 1][0] = 'QX-300'
  } else if (experiment === 'round') beacon.round++
  else if (experiment === 'hidden') delete bundle.reveal
  else if (experiment === 'seed')
    bundle.reveal.seed = (bundle.reveal.seed[0] === 'a' ? 'b' : 'a') + bundle.reveal.seed.slice(1)
  else if (experiment === 'tail') {
    if (!bundle.changes.events.length) throw Error('本场没有可移除的递补记录')
    bundle.changes.events.pop()
  } else if (experiment !== 'original') throw Error('未提供该操作')
  const report = verify(bundle, cfg)
  if (experiment !== 'original') return report
  if (
    report.certified ||
    report.code !== 8 ||
    !report.changes.final ||
    report.changes.status !== 'pass' ||
    !report.replay.J
  )
    throw Error(report.summary || '原件检查未通过')
  const additional = supplements(bundle, extra ? canonical(extra) : {})
  return {
    ...report,
    additional,
    hash: sha(utf8(raw)),
    rid,
    seats: receipt.R[5],
    mode: receipt.R[6],
    t: fingerprint,
    at: report.changes.asOf,
  }
}
export { verify }
