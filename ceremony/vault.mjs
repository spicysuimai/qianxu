import {
  generateKeyPairSync,
  randomBytes,
  createPrivateKey,
  createPublicKey,
  sign,
  scryptSync,
  createCipheriv,
  createDecipheriv,
  verify,
} from 'node:crypto'
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CompactEncrypt, compactDecrypt, importJWK } from 'jose'
import { check, encode, hash, isHash, isId, roleOf, shape, signed } from '../server/proof-core.mjs'
import { parseProofJSON } from '../server/parser.mjs'
import { roles, witnesses } from './chain.mjs'

export const random = () => randomBytes(32).toString('hex')
const publicHex = (privateKey) =>
  Buffer.from(createPublicKey(privateKey).export({ format: 'jwk' }).x, 'base64url').toString('hex')
const types = Object.freeze({
  registry: [
    'register',
    'accepted',
    'entry',
    'slip',
    'stop',
    'resolved',
    'propose',
    'record',
    'progress',
    'publication',
    'change',
    'dispute',
    'inventory',
    'intent',
    'consent',
    'claim',
    'review',
    'clear',
    'manage',
    'register-roster',
  ],
  board: ['open', 'lock', 'posted', 'stopped', 'head', 'checkpoint', 'nonce', 'deadline', 'supplement'],
  witness: ['witness', 'release'],
})
export function validateCard(c) {
  shape(c, ['version', 'env', 'role', 'holder', 'key', 'box', 'attestation'], '角色登记卡')
  const { env, role, holder, key, box, attestation } = c
  check(
    c.version === 2 &&
      ['live', 'demo'].includes(env) &&
      (roles.includes(role) || role === 'authority') &&
      isId(holder) &&
      isHash(key) &&
      (witnesses.includes(role) ? isHash(box) && key !== box : box === ''),
    '角色登记卡无效'
  )
  const msg = encode(['qx/card/2', env, role, holder, key, box])
  check(
    typeof attestation === 'string' &&
      /^[a-f0-9]{128}$/.test(attestation) &&
      verify(
        null,
        msg,
        { key: Buffer.from('302a300506032b6570032100' + key, 'hex'), type: 'spki', format: 'der' },
        Buffer.from(attestation, 'hex')
      ),
    '登记卡签名无效'
  )
  return c
}

function unlock(payload) {
  const { env, role, holder, ed, x } = payload
  const secret = createPrivateKey({ key: ed, format: 'jwk' })
  check(secret.asymmetricKeyType === 'ed25519', '签名密钥类型错误')
  const key = publicHex(secret),
    box = x ? publicHex(createPrivateKey({ key: x, format: 'jwk' })) : ''
  const proof = (data) => sign(null, encode(data), secret).toString('hex')
  const card = Object.freeze(
    validateCard({
      version: 2,
      env,
      role,
      holder,
      key,
      box,
      attestation: proof(['qx/card/2', env, role, holder, key, box]),
    })
  )
  return Object.freeze({
    card,
    attest(message) {
      const family = roleOf(role)
      check(
        Array.isArray(message) && types[family]?.some((tag) => message[0] === 'qx/' + tag + '/2'),
        '密钥角色不允许签发该凭证'
      )
      return [role, sign(null, signed(role, message), secret).toString('hex')]
    },
    approve(message) {
      check(role === 'authority' && env === 'live' && message[0] === 'qx/control/2', '须由独立核准机构签发')
      return { message, signature: proof(message) }
    },
    async open(encrypted, scope) {
      check(!!box && typeof encrypted === 'string' && encrypted.length < 8 * 1024 * 1024, '托管包无效')
      const key = await importJWK(x, 'ECDH-ES')
      const { plaintext, protectedHeader } = await compactDecrypt(encrypted, key, {
        keyManagementAlgorithms: ['ECDH-ES'],
        contentEncryptionAlgorithms: ['A256GCM'],
      })
      check(
        protectedHeader.kid === hash([scope, box]) && protectedHeader.typ === 'qx-escrow-v2',
        '包与见证人或场次不匹配'
      )
      return parseProofJSON(plaintext)
    },
  })
}

export async function protect(box, scope, body) {
  const key = await importJWK(
    { kty: 'OKP', crv: 'X25519', x: Buffer.from(box, 'hex').toString('base64url') },
    'ECDH-ES'
  )
  return new CompactEncrypt(encode(body))
    .setProtectedHeader({ alg: 'ECDH-ES', enc: 'A256GCM', typ: 'qx-escrow-v2', kid: hash([scope, box]) })
    .encrypt(key)
}
const derive = (pw, salt) => {
  check(
    typeof pw === 'string' && pw.length >= 12 && pw.length <= 256 && pw.trim() === pw,
    '请用 12 至 256 位独立口令，不要在首尾留空格'
  )
  return scryptSync(pw, salt, 32, { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 })
}
const keyPair = (kind) => generateKeyPairSync(kind).privateKey.export({ format: 'jwk' })
export function createVault(dir, { role, env, holder }, password) {
  check(
    !existsSync(join(dir, 'vault.json')) && !existsSync(join(dir, 'card.json')),
    '本目录已有密钥或公钥卡，请勿重复初始化'
  )
  const payload = {
    env,
    role,
    holder,
    ed: keyPair('ed25519'),
    x: witnesses.includes(role) ? keyPair('x25519') : null,
  }
  const session = unlock(payload)
  const salt = randomBytes(32),
    iv = randomBytes(12),
    k = derive(password, salt)
  const cipher = createCipheriv('aes-256-gcm', k, iv)
  cipher.setAAD(encode(session.card))
  const data = Buffer.concat([cipher.update(encode(payload)), cipher.final()])
  k.fill(0)
  const locked = {
    card: session.card,
    box: [salt, iv, cipher.getAuthTag(), data].map((b) => b.toString('base64url')),
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(join(dir, 'vault.json'), encode(locked), { flag: 'wx', mode: 0o600, flush: true })
  writeFileSync(join(dir, 'card.json'), encode(session.card), { flag: 'wx', mode: 0o600, flush: true })
  return session
}
export function openVault(dir, password) {
  let k
  try {
    const { card, box } = parseProofJSON(readFileSync(join(dir, 'vault.json')))
    const [salt, iv, tag, ciphertext] = box.map((x) => Buffer.from(x, 'base64url'))
    check(salt.length === 32 && iv.length === 12 && tag.length === 16, '密钥封装无效')
    k = derive(password, salt)
    const decrypt = createDecipheriv('aes-256-gcm', k, iv)
    decrypt.setAAD(encode(card))
    decrypt.setAuthTag(tag)
    const session = unlock(parseProofJSON(Buffer.concat([decrypt.update(ciphertext), decrypt.final()])))
    check(
      hash(card) === hash(session.card) &&
        hash(card) === hash(parseProofJSON(readFileSync(join(dir, 'card.json')))),
      '角色登记卡与密钥不一致'
    )
    return session
  } catch {
    throw Error('无法解锁。请核对口令、目录和公钥卡，禁止用新密钥替代旧记录')
  } finally {
    k?.fill(0)
  }
}
export const sameKey = (t, c) =>
  t.env === c.env &&
  t.keys[c.role] === c.key &&
  t.holders[c.role] === c.holder &&
  (!c.box || t.escrow[c.role] === c.box)
