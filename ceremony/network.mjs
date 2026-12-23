/** Quicknet, fixed by v2. All arguments in milliseconds, never a relative round. */
import { fetchBeacon } from 'drand-client'

import { parseProofJSON } from '../server/parser.mjs'
import { check, digest, isTime } from '../server/proof-core.mjs'

import { quick } from './chain.mjs'
export { quick }
export const relays = Object.freeze([
  'https://api.drand.sh',
  'https://drand.cloudflare.com',
  'https://api2.drand.sh',
  'https://api3.drand.sh',
])
export const timeOf = (round) => {
  const ms = quick.genesisMs + (round - 1) * quick.periodMs
  check(Number.isSafeInteger(round) && round > 0 && isTime(ms), '必须使用固定的正整数轮次')
  return ms
}
export function relayURL(round, origin = relays[0]) {
  timeOf(round)
  check(relays.includes(origin), '未知中继')
  return origin + '/' + quick.chainHash + '/public/' + round
}
const pinned = Object.freeze({
  hash: quick.chainHash,
  public_key: quick.publicKey,
  schemeID: quick.scheme,
  genesis_time: quick.genesisMs / 1000,
  period: 3,
  metadata: { beaconID: 'quicknet' },
  groupHash: 'f477d5c89f21a17c863a7f937c6a6d15859414d2be09cd448d4279af331c5d3e',
})

/** No network lookups during signature verification. Both API variants are supported.
 * The client is given only the bytes to verify and a locally pinned chain. */
export async function authenticate(round, raw) {
  timeOf(round)
  const allowed = ['version', 'chainHash', 'scheme', 'round', 'signature', 'randomness']
  check(
    raw &&
      Object.keys(raw).every((k) => allowed.includes(k)) &&
      (!Object.hasOwn(raw, 'version') || raw.version === 2) &&
      (!Object.hasOwn(raw, 'chainHash') || raw.chainHash === quick.chainHash) &&
      (!Object.hasOwn(raw, 'scheme') || raw.scheme === quick.scheme),
    '信标链、方案或字段无效'
  )
  check(
    round === raw.round && typeof raw.signature === 'string' && /^[0-9a-f]{96}$/.test(raw.signature),
    '轮次或签名格式不符'
  )
  const randomness = digest(Buffer.from(raw.signature, 'hex'))
  check(!Object.hasOwn(raw, 'randomness') || randomness === raw.randomness, '中继随机值与签名字节不符')
  const beacon = { round, signature: raw.signature, randomness }
  try {
    const verified = await fetchBeacon(
      {
        options: {
          disableBeaconVerification: false,
          noCache: true,
          chainVerificationParams: { chainHash: quick.chainHash, publicKey: quick.publicKey },
        },
        chain: () => ({ info: async () => pinned }),
        get: async (number) => {
          check(number === round, '拒绝换轮')
          return beacon
        },
        latest: async () => {
          throw new Error('禁止使用最新轮')
        },
      },
      round
    )
    check(
      verified.round === round && verified.signature === raw.signature && verified.randomness === randomness,
      '验签输出不符'
    )
  } catch {
    throw new Error('Quicknet 指定轮公开签名未通过验证')
  }
  return { version: 2, scheme: quick.scheme, chainHash: quick.chainHash, round, signature: beacon.signature }
}

async function read(url, signal) {
  const res = await fetch(url, { redirect: 'error', signal, headers: { accept: 'application/json' } })
  if (!res.ok || Number(res.headers.get('content-length')) > 8192) {
    await res.body?.cancel()
    throw Error('HTTP ' + res.status)
  }
  const chunks = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.length
    check(size <= 8192, '信标响应过大')
    chunks.push(chunk)
  }
  return parseProofJSON(Buffer.concat(chunks))
}

export async function fromRelay(round, origin, signal = AbortSignal.timeout(6500)) {
  return authenticate(round, await read(relayURL(round, origin), signal))
}

export async function obtain(round, { signal, timeout = 7500 } = {}) {
  check(Date.now() >= timeOf(round), '预定信标尚未到达', 6)
  const stop = new AbortController()
  const abort = AbortSignal.any([stop.signal, AbortSignal.timeout(timeout), ...(signal ? [signal] : [])])
  try {
    return await Promise.any(
      relays.map(async (origin) => ({
        proof: await fromRelay(round, origin, abort),
        origin,
        receivedAt: Date.now(),
      }))
    )
  } catch {
    throw Object.assign(Error('尚未取得第 ' + round + ' 轮有效签名，将继续等候同一轮'), { code: 6 })
  } finally {
    stop.abort()
  }
}
