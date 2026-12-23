/** Public-only application verifier. No access to a registry, database or HTTP service. */
import { verify } from './proof-verify.mjs'
import { hash, targetAt, same, checkSignature } from './proof-core.mjs'
import { trustFields, resourceMeta } from '../ceremony/chain.mjs'
import { reviewControl } from '../tools/verify/control.mjs'
export class PublicConflict extends Error {}
const ensure = (flag, text) => {
  if (!flag) throw new PublicConflict(text)
}
const parts = ['trust', 'receipt', 'beacon', 'reveal', 'draw', 'changes']
export function assertPin(pin) {
  const { trust: t, rid, fingerprint, open } = pin
  trustFields(t)
  ensure(
    t.env === 'live' &&
      t.rid === rid &&
      hash(t) === fingerprint &&
      Number.isSafeInteger(open) &&
      reviewControl(t, open, pin),
    '受信目录的机构预核准材料不符。'
  )
  return true
}
const publicOptions = (item) => ({ requireQuicknet: true, rid: item.rid, fingerprint: item.fingerprint })
export function authenticatedProjection(bundle, pin) {
  ensure(
    bundle && Object.values(bundle).every((x) => x && typeof x === 'object' && !Array.isArray(x)),
    '公开文件为空或类型无效。'
  )
  const report = verify(bundle, publicOptions(pin))
  const { receipt: r, trust: t } = bundle
  ensure(
    report.replay.G && [2, 6, 7, 8].includes(report.code) && !report.changes?.status?.includes('fail'),
    '公开材料冲突，已停止展示本次更新。'
  )
  if (t.env === 'live')
    ensure(pin.open === r.R[10] && reviewControl(t, r.R[10], pin), '外部核准与实际开放时点不符。')
  return report
}
export function extendsPublic(old, next) {
  const before = old.receipt,
    after = next.receipt
  ensure(
    same(old.trust, next.trust) &&
      ['description', 'R', 'P', 'registry', 'opened'].every((k) => same(before[k], after[k])),
    '公告簿更换了首次登记材料。'
  )
  if (before.C || before.stop) ensure(same(before, after), '已保存的签收与当前公示冲突。')
  for (const key of ['beacon', 'draw', 'reveal'])
    if (old[key]) ensure(same(old[key], next[key]), '已保存的原序或信标被替换。')
  if (old.changes) {
    const x = old.changes,
      y = next.changes
    ensure(
      y &&
        y.head[0][5] >= x.head[0][5] &&
        same(x.events, y.events.slice(0, x.events.length)) &&
        (!x.head[0][6] || same(x, y)),
      '权益记录截短、回退或终态冲突。'
    )
  }
}
export function minimalReplayMatches(bundle, report) {
  if (!report.replay.J) return null
  const { trust, receipt, beacon } = bundle
  const minimal = verify(
    { trust, receipt, beacon },
    publicOptions({ rid: trust.rid, fingerprint: receipt.R[4] })
  )
  return minimal.replay.J === report.replay.J && same(minimal.order, report.order)
}
function phase(bundle, now) {
  const { receipt: r, beacon, changes } = bundle
  if (r.stop) return r.stop[0][3]
  if (beacon) return changes?.head?.[0]?.[6] ? 'closed' : 'drawn'
  if (r.C) return now >= targetAt(r.R[14]) ? 'waiting' : 'sealed'
  return now > r.R[13]
    ? 'pending'
    : now >= r.R[12]
      ? 'signing'
      : now >= r.R[11]
        ? 'review'
        : now >= r.R[10]
          ? 'open'
          : 'scheduled'
}
export function activeLinks(t, active) {
  return active
    ? { registry: t.origins.registry + '/r/' + t.rid, board: t.origins.board + '/b/' + t.rid }
    : null
}
export function supplements(bundle, proofs) {
  const { trust: t, receipt: r } = bundle
  const all = Object.entries(proofs || {})
  if (!all.length) return []
  ensure(r.posted && all.length + r.witnesses.length <= 4, '签收尚未成立或追加签名数量异常。')
  for (const [who, [endorsement, [m, sig]]] of all) {
    const at = m?.[4]
    ensure(
      /^w[1-4]$/.test(who) &&
        !r.witnesses.some((s) => s[0] === who) &&
        Number.isSafeInteger(at) &&
        at >= r.posted[0][3] &&
        at <= r.R[13] &&
        same(m, ['qx/supplement/2', t.rid, r.C, who, at, hash(endorsement)]),
      '补充签认时段、签名或角色不符。'
    )
    checkSignature(t, who, ['qx/witness/2', t.rid, r.C], endorsement)
    checkSignature(t, 'board', m, sig)
  }
  return all.map((x) => x[0])
}
export function entry({
  bundle,
  report,
  warning = '',
  at,
  via,
  running = false,
  extra,
  supplemental,
  participants,
  live = false,
  partial = minimalReplayMatches(bundle, report),
}) {
  const { trust: t, receipt: r } = bundle
  const { title, site, eligibility, purpose } = resourceMeta(t, r)
  const R = r.R,
    now = Date.now(),
    round = R[18]
  const info = report.replay
  const signers = info.witnesses || []
  const status = phase(bundle, now)
  const confirmed = !!info.C
  return {
    via,
    rid: t.rid,
    mode: R[6],
    T: R[4],
    title,
    site,
    eligibility,
    purpose,
    env: t.env,
    series: R[2],
    now,
    at,
    warning,
    running,
    status,
    round,
    open: R[10],
    close: R[11],
    review: R[12],
    bind: R[13],
    plan: R[14],
    targetAt: targetAt(R[14]),
    settle: R[15],
    start: R[16],
    seats: R[5],
    registered: r.opened[0][3],
    posted: info.postedAt ?? null,
    count: r.M?.length ?? participants ?? null,
    signers: confirmed ? signers : (extra?.signers ?? []),
    extra: supplements(bundle, supplemental),
    origin: typeof extra?.received?.origin === 'string' ? extra.received.origin : null,
    toolHash: t.toolHash,
    links: activeLinks(t, live || (running && now - at < 10000)),
    files: parts
      .filter((k) => bundle[k])
      .concat(Object.keys(supplemental || {}).length ? ['supplements'] : []),
    report,
    roster: r.M ?? [],
    chain: t.chainHash,
    beaconURL: 'https://api.drand.sh/' + t.chainHash + '/public/' + round,
    partial,
  }
}
