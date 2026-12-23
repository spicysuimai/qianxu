import { createRequire } from 'node:module'
import { check, digest, isTime, shape, isHash, isId, hash, VERSION } from '../server/proof-core.mjs'

export const quick = Object.freeze({
  network: 'quicknet',
  chainHash: '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971',
  publicKey:
    '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a',
  scheme: 'bls-unchained-g1-rfc9380',
  periodMs: 3000,
  genesisMs: 1692803367000,
})

export const roles = Object.freeze(['registry', 'board', 'w1', 'w2', 'w3', 'w4'])
export const witnesses = Object.freeze(roles.slice(2))
export const zero = '0'.repeat(64)
export const networked = (t) => t?.scheme === quick.scheme
export const isOrigin = (s, live = false) => {
  try {
    const url = new URL(s)
    return (
      url.origin === s &&
      (url.protocol === 'https:' ||
        (!live && url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)))
    )
  } catch {
    return false
  }
}

export function trustFields(t) {
  shape(
    t,
    [
      'version',
      'env',
      'rid',
      'keys',
      'holders',
      'escrow',
      'scheme',
      'chainHash',
      'beaconKey',
      'genesisMs',
      'periodMs',
      'rule',
      'order',
      'origins',
      'validFrom',
      'retainUntil',
      'toolHash',
      'mandate',
    ],
    '外部信任配置'
  )
  const live = t.env === 'live'
  check(
    t.version === 2 &&
      (live || t.env === 'demo') &&
      isId(t.rid) &&
      t.rid.startsWith(live ? 'live-' : 'try-') &&
      t.rule === VERSION &&
      t.order === 'order3',
    '环境、编号或算法版本错误',
    4
  )
  check(
    t.scheme === quick.scheme &&
      t.chainHash === quick.chainHash &&
      t.beaconKey === quick.publicKey &&
      t.genesisMs === quick.genesisMs &&
      t.periodMs === quick.periodMs,
    'Quicknet 参数与预置信任根不一致'
  )
  shape(t.keys, roles, '签认角色')
  shape(t.holders, roles, '保管角色')
  shape(t.escrow, witnesses, '托管角色')
  const keys = [...Object.values(t.keys), ...Object.values(t.escrow)]
  check(keys.every((k) => isHash(k) && k !== zero) && new Set(keys).size === 10, '密钥无效或重复使用')
  check(
    Object.values(t.holders).every(isId) && new Set(Object.values(t.holders)).size === 6,
    '保管主体代号重复或格式错误'
  )
  shape(t.origins, ['registry', 'board'], '独立渠道')
  check(
    Object.values(t.origins).every((s) => isOrigin(s, live)) && t.origins.registry !== t.origins.board,
    '登记和公示须使用两个独立来源'
  )
  check(
    isTime(t.validFrom) &&
      isTime(t.retainUntil) &&
      t.retainUntil > t.validFrom &&
      [t.toolHash, t.mandate].every((k) => isHash(k) && k !== zero),
    '工具指纹、资源核准或有效期无效'
  )
}

export function externalRules(t, R, at) {
  const delay = t.env === 'live' ? 300000 : 30000
  check(
    R[17] === quick.chainHash && quick.genesisMs + (R[18] - 1) * quick.periodMs - R[13] >= delay,
    '公布到目标轮的间隔不足'
  )
  check(t.validFrom <= at && R[16] < t.retainUntil, '信任配置尚未生效或留存不足')
}

// The public/offline replay path must authenticate a saved file synchronously.
// Network admission additionally runs the pinned official drand client.
const require = createRequire(import.meta.url)
export function verifyBeaconFile(b, round) {
  shape(b, ['version', 'scheme', 'chainHash', 'round', 'signature'], 'Quicknet 信标')
  check(
    b.version === 2 &&
      b.scheme === quick.scheme &&
      b.chainHash === quick.chainHash &&
      b.round === round &&
      Number.isSafeInteger(round) &&
      round > 0,
    'Quicknet 链、方案或固定轮次不符'
  )
  check(typeof b.signature === 'string' && /^[0-9a-f]{96}$/.test(b.signature), 'Quicknet 签名格式不符')
  try {
    const { bls12_381 } = require('@noble/curves/bls12-381')
    const bls = bls12_381.shortSignatures
    const bytes = Buffer.alloc(8)
    bytes.writeBigUInt64BE(BigInt(round))
    const signature = bls.Signature.fromBytes(Buffer.from(b.signature, 'hex'))
    check(
      bls.Signature.toHex(signature) === b.signature &&
        bls.verify(
          signature,
          bls.hash(Buffer.from(digest(bytes), 'hex')),
          Buffer.from(quick.publicKey, 'hex')
        ),
      '签名不匹配'
    )
  } catch (e) {
    if (e.code === 'MODULE_NOT_FOUND') throw Error('缺少固定版本的 Quicknet 验签依赖')
    throw Error('原轮 Quicknet 签名无效')
  }
  return digest(Buffer.from(b.signature, 'hex'))
}

export function manifestId(env, unit, slot) {
  check(['demo', 'live'].includes(env) && isId(unit) && isId(slot), '单位或实际资源编号不合规')
  return (env === 'live' ? 'live-' : 'try-') + hash(['qx/resource/2', unit, slot]).slice(0, 24)
}
export function resourceMeta(t, r) {
  const d = JSON.parse(r.description)
  check(
    Array.isArray(d) &&
      d.length === 7 &&
      JSON.stringify(d) === r.description &&
      d.every(
        (x) =>
          typeof x === 'string' &&
          x === x.trim() &&
          x.length > 0 &&
          x.length <= 320 &&
          !/[\u0000-\u001f\u007f]/.test(x)
      ),
    '资源公示内容不符合约定'
  )
  const [title, site, unit, purpose, eligibility, slot, cover] = d
  check(
    ['fern', 'sea', 'print'].includes(cover) && manifestId(t.env, unit, slot) === t.rid,
    '实体资源与信任配置不符'
  )
  return { title, site, unit, purpose, eligibility, slot, cover }
}
