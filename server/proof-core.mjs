import { createPublicKey, createHash, verify } from 'node:crypto'

export const VERSION = 'focus8-v3'
export const keysList = ['registry', 'board', 'w1', 'w2', 'w3', 'w4', 'beacon']
export const genesis = 1692803367000
export const period = 3000
export const isHash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
export const isId = (value) => typeof value === 'string' && /^[a-z0-9-]{1,64}$/.test(value)
export const isTime = (x) => Number.isSafeInteger(x) && x >= 0 && x <= 8640000000000000
export const ticketOK = (t) => typeof t === 'string' && /^QX-\d{3}$/.test(t) && t > 'QX-000' && t <= 'QX-300'
export const encode = (x) => Buffer.from(JSON.stringify(x), 'utf8')
export const digest = (x) => createHash('sha256').update(x).digest('hex')
export const hash = (x) => digest(encode(x))
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
export const roleOf = (id) => (/^w[1-4]$/.test(id) ? 'witness' : id)
export const signed = (id, body) => encode(['qx/sign/2', roleOf(id), id, body])
export const network = (publicKey) => hash(['qx/demo-network/2', publicKey])
export const body = (r) => [r.P, r.registry, r.opened, r.R, r.A, r.accepted, r.M, r.C, r.witnesses]
export const check = (ok, message, code = 3) => {
  if (!ok) throw Object.assign(new Error(message), { code })
}
export function shape(o, names, label) {
  check(
    o && typeof o === 'object' && !Array.isArray(o) && same(Object.keys(o).sort(), [...names].sort()),
    label + '字段不符'
  )
}
export function roundFor(plan) {
  check(isTime(plan) && plan >= genesis, '开奖时间无效')
  return 1 + Math.ceil((plan - genesis) / period)
}
export const targetAt = (plan) => genesis + (roundFor(plan) - 1) * period

export function checkTimes(R) {
  const times = R.slice(10, 17),
    target = targetAt(R[14])
  check(
    times.every((x, i) => isTime(x) && (!i || x > times[i - 1])),
    '活动时点必须严格递增'
  )
  check(
    R[18] === roundFor(R[14]) && target - R[13] >= 30000 && target < R[15],
    '预定轮次或 30 秒见证间隔不符'
  )
}
export function checkSignature(trust, id, message, proof) {
  check(
    keysList.includes(id) &&
      Array.isArray(proof) &&
      proof.length === 2 &&
      proof[0] === id &&
      typeof proof[1] === 'string' &&
      /^[a-f0-9]{128}$/.test(proof[1]),
    '签名格式或角色无效 · ' + String(id)
  )
  const x = Buffer.from(trust.keys[id], 'hex').toString('base64url')
  const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x } })
  check(verify(null, signed(id, message), key, Buffer.from(proof[1], 'hex')), '签名核对失败 · ' + id)
}
export function checkTickets(mode, seats, list) {
  check(Array.isArray(list) && list.length <= 300, '名单人数无效')
  const allowed = mode === 'equal' ? ['E'] : ['N', 'R', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6']
  if (mode === 'care' && seats * 10 <= list.length) allowed.push('M', 'S', 'P')
  list.forEach((pair, i) => {
    check(Array.isArray(pair) && pair.length === 2 && ticketOK(pair[0]), '第 ' + (i + 1) + ' 张票号无效')
    check(!i || pair[0] > list[i - 1][0], '名单重复或未排序 · ' + pair[0])
    check(allowed.includes(pair[1]), '不适用的申请档位 · ' + pair[0])
  })
}

// Apply exactly one authorized transition to a local replay, never to the original ranking.
export function move(state, action, ticketId) {
  check(action === 'leave' || action === 'release', '变更类型无效')
  const list = action === 'leave' ? state.waiting : state.seated
  const i = list.indexOf(ticketId)
  check(i !== -1, '变更人资格不符 · ' + ticketId)
  list.splice(i, 1)
  if (action === 'release' && state.waiting.length) {
    const promoted = state.waiting.shift()
    state.seated.push(promoted)
    return promoted
  }
  return ''
}
