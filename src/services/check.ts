import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import type { Verify } from './types'
// The protocol arrays are restricted to ASCII, so the bytes are also valid UTF-8.
// A phone checks binding hashes locally. It does not assert independent custody.
function hash(v: unknown[]) {
  const s = JSON.stringify(v)
  if (!/^[\x20-\x7e]+$/.test(s)) throw Error('不支持的编码')
  return bytesToHex(sha256(Uint8Array.from(s.split('').map((c) => c.charCodeAt(0)))))
}
export function bindings(bundle: any, r: Verify, eventId: string) {
  const { R, M, P, A, C } = bundle.receipt || {}
  if (!A || !M || !R || !P) return []
  const rows: { name: string; pass: boolean }[] = []
  const row = (name: string, pass: boolean) => rows.push({ name, pass })
  row(
    '规则 G',
    R[0] === eventId.toLowerCase() &&
      R[1] === 'demo' &&
      R[7] === 'focus8-v3' &&
      R[8] === 'order3' &&
      hash(['qx/rules/2', R]) === P[2] &&
      P[2] === A[2]
  )
  row('名单 F', M.length === A[9] && hash(['qx/roster/2', M]) === A[8])
  row('封存 C', hash(['qx/seal/2', P, A]) === C && C === r.replay?.C)
  if (bundle.reveal) row('种子 S', hash(['qx/seed/2', R[0], bundle.reveal.seed]) === P[3] && P[3] === A[3])
  if (bundle.draw && r.replay?.K)
    row(
      '顺序 J',
      hash(['qx/order/2', R[0], C, r.replay.K, R[5], bundle.draw.order]) === bundle.draw.J &&
        bundle.draw.J === r.replay.J
    )
  return rows
}
