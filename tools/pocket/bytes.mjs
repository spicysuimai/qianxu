// Platform-specific byte conversions only. Verification uses the same pinned
// Noble libraries as the release, with strict Ed25519 point validation.
import { sha256 } from '@noble/hashes/sha2'
import { hexToBytes, bytesToHex } from '@noble/hashes/utils'
import { ed25519 } from '@noble/curves/ed25519'
import { TextEncoder } from './encoding.mjs'
const encoder = new TextEncoder()
export const utf8 = (s) => encoder.encode(s)
export const sha = (b) => bytesToHex(sha256(b))
export const unhex = hexToBytes
export const checkEd = (key, message, signature) =>
  ed25519.verify(unhex(signature), message, unhex(key), { zip215: false })
export function roundBytes(round) {
  const out = new Uint8Array(8)
  const view = new DataView(out.buffer)
  view.setUint32(0, Math.floor(round / 0x100000000), false)
  view.setUint32(4, round % 0x100000000, false)
  return out
}
export function localOrigin(origin, live) {
  if (live || typeof origin !== 'string' || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/.test(origin))
    return false
  const port = Number(origin.split(':').pop())
  return port <= 65535 && port !== 80
}
export const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)
