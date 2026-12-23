import { validateCard, sameKey } from './vault.mjs'
import { roles, witnesses, quick, trustFields, externalRules, manifestId, resourceMeta } from './chain.mjs'
import {
  check,
  isId,
  hash,
  shape,
  same,
  isHash,
  digest,
  VERSION,
  checkTimes,
  roundFor,
} from '../server/proof-core.mjs'
import { verifierHash, reviewControl } from '../tools/verify/control.mjs'

export const slots = ['open', 'close', 'review', 'bind', 'plan', 'settle', 'start']
export const descriptionOf = (m) =>
  JSON.stringify([m.title, m.site, m.unit, m.purpose, m.eligibility, m.slot, m.cover])
const normalize = (text) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]/gu, '')
export const physical = (m) =>
  hash(['qx/physical/2', m.unit, normalize(m.site), m.start, normalize(m.purpose)])
export const mandateDigest = (m) =>
  hash(['qx/mandate/2', descriptionOf(m), m.series, m.seats, m.mode, ...slots.map((k) => m[k])])
export const verifierId = () => verifierHash()
const select = (names, map) => Object.fromEntries(names.map((id) => [id, map(id)]))

export function makePolicy({
  env,
  cards,
  origins,
  mandate: m,
  validFrom = Date.now(),
  retainUntil = m.start + 90 * 86400000,
}) {
  check(Array.isArray(cards) && cards.length === 6, '需要两方和四位见证人的公钥卡')
  const members = Object.fromEntries(cards.map((c) => [validateCard(c).role, c]))
  check(
    roles.every((role) => members[role]?.env === env),
    '角色不齐或演示与正式公钥混用'
  )
  const t = {
    version: 2,
    env,
    rid: manifestId(env, m.unit, m.slot),
    keys: select(roles, (i) => members[i].key),
    holders: select(roles, (i) => members[i].holder),
    escrow: select(witnesses, (i) => members[i].box),
    scheme: quick.scheme,
    chainHash: quick.chainHash,
    beaconKey: quick.publicKey,
    genesisMs: quick.genesisMs,
    periodMs: quick.periodMs,
    rule: VERSION,
    order: 'order3',
    origins,
    validFrom,
    retainUntil,
    toolHash: verifierId(),
    mandate: mandateDigest(m),
  }
  const policy = { trust: t, mandate: m }
  checkPolicy(policy)
  return policy
}
export function ruleArray({ trust: t, mandate: m }, hist) {
  return [
    t.rid,
    t.env,
    m.series,
    digest(descriptionOf(m)),
    hash(t),
    m.seats,
    m.mode,
    t.rule,
    t.order,
    hist,
    ...slots.map((name) => m[name]),
    quick.chainHash,
    roundFor(m.plan),
  ]
}
export function checkPolicy(policy) {
  shape(policy, ['trust', 'mandate'], '核准资源')
  const { trust: t, mandate: m } = policy
  trustFields(t)
  shape(
    m,
    ['unit', 'site', 'title', 'slot', 'purpose', 'eligibility', 'cover', 'seats', 'series', 'mode', ...slots],
    '核准事项'
  )
  check(
    isId(m.series) &&
      Number.isInteger(m.seats) &&
      m.seats >= 1 &&
      m.seats <= 300 &&
      ['equal', 'care'].includes(m.mode),
    '名额、系列或模式有误'
  )
  check(normalize(m.site) && normalize(m.purpose) && t.mandate === mandateDigest(m), '实际资源与核准记录不符')
  const R = ruleArray(policy, '0'.repeat(64))
  resourceMeta(t, { description: descriptionOf(m) })
  check(t.validFrom < m.open, '必须在报名开始前核准')
  checkTimes(R)
  externalRules(t, R, t.validFrom)
  return hash(t)
}

/** Local administrative function. Never offered on a public platform route. */
export function admit(books, card, policy, provided, now = Date.now()) {
  const T = checkPolicy(policy),
    { trust: t, mandate: m } = policy
  check(['board', 'registry'].includes(card.role) && sameKey(t, card), '本机密钥与外部预置角色不符')
  check(provided.fingerprint === T, '请从独立渠道核对完整配置指纹')
  check(t.toolHash === verifierId(), '本地复算工具与预先固定的发布不一致')
  if (t.env === 'live') {
    check(reviewControl(t, m.open, { ...provided, rid: t.rid }), '须先核对站外机构分权审核凭据')
  }
  return books.write(
    () => now,
    (at) => {
      const id = t.rid,
        k = 'policy/' + id
      const old = books.get(k)
      if (old) {
        check(same(old, policy), '同一资源已经锁定其他内容')
        return T
      }
      check(at >= t.validFrom && at < m.open, '核准已迟到或尚未生效')
      check(!books.has('physical/' + physical(m)), '实体资源已占用，不能换名、换系列或换编号重发')
      const flag = 'series-mode/' + m.series
      check(!books.has(flag) || books.get(flag) === m.mode, '同一系列已锁定其他抽签方式')
      books.set(flag, m.mode)
      books.add('physical/' + physical(m), id)
      books.add(k, policy)
      books.add('authorized/' + id, { T, at, approval: t.env === 'live' ? hash(provided.approval) : null })
      return T
    }
  )
}
export function approve(session, policy, reviewHash, now = Date.now()) {
  const T = checkPolicy(policy),
    { trust: t, mandate: m } = policy
  check(
    t.env === 'live' &&
      session.card.role === 'authority' &&
      session.card.env === t.env &&
      !Object.values(t.holders).includes(session.card.holder) &&
      !Object.values(t.keys).includes(session.card.key),
    '外部审核须独立持钥'
  )
  check(
    isHash(reviewHash) &&
      reviewHash !== '0'.repeat(64) &&
      t.validFrom <= now &&
      now < m.open &&
      verifierId() === t.toolHash,
    '事前审查时点、工具或记录不符'
  )
  return session.approve(['qx/control/2', t.rid, T, t.toolHash, t.mandate, reviewHash, now])
}

export function enrollment(books, rid) {
  const policy = books.get('policy/' + rid)
  check(
    policy && policy.trust.rid === rid && books.get('authorized/' + rid)?.T === hash(policy.trust),
    '未预先核准该实体资源',
    4
  )
  return policy
}
