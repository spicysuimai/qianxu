#!/usr/bin/env node
// Separate offline interoperability check. It never creates a draw or upgrades a demo.
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
import { parseStrict } from './reader.mjs'

export const chainHash = '52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971'
const key = Buffer.from(
  '83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a',
  'hex'
)
const sha = (x) => createHash('sha256').update(x).digest()
const scheme = 'bls-unchained-g1-rfc9380'
export const chainPublic = key.toString('hex')

export function verifyQuicknet(expectedRound, proof) {
  if (!Number.isSafeInteger(expectedRound) || expectedRound < 1 || proof?.round !== expectedRound)
    throw new Error('必须提供预先固定的正整数轮次，且与所附轮次一致')
  const allowed = ['round', 'signature', 'randomness', 'chainHash', 'scheme']
  if (
    Object.keys(proof).some((k) => !allowed.includes(k)) ||
    ('chainHash' in proof && proof.chainHash !== chainHash) ||
    ('scheme' in proof && proof.scheme !== scheme)
  )
    throw new Error('网络、方案或信标字段不符')
  if (typeof proof.signature !== 'string' || !/^[a-f0-9]{96}$/.test(proof.signature))
    throw new Error('要求 48 字节小写十六进制签名')
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64BE(BigInt(expectedRound))
  const bls = require('@noble/curves/bls12-381').bls12_381.shortSignatures
  const sig = bls.Signature.fromBytes(Buffer.from(proof.signature, 'hex'))
  if (bls.Signature.toHex(sig) !== proof.signature || !bls.verify(sig, bls.hash(sha(bytes)), key))
    throw new Error('Quicknet 签名未通过')
  const Z = sha(Buffer.from(proof.signature, 'hex')).toString('hex')
  if ('randomness' in proof && proof.randomness !== Z) throw new Error('随机值与签名字节不符')
  return {
    source: 'quicknet',
    chainHash,
    scheme,
    round: expectedRound,
    Z,
    signatureValid: true,
    certified: false,
    scope: '只核对目标轮信标，不认证抽签活动',
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [round, path, ...extra] = process.argv.slice(2)
    if (!/^[1-9]\d*$/.test(round) || !path || extra.length)
      throw new Error('用法：node quicknet.mjs 轮号 文件路径')
    const info = statSync(path)
    if (!info.isFile() || info.size > 1048576) throw new Error('文件无效或过大')
    const result = verifyQuicknet(Number(round), parseStrict(readFileSync(path)))
    process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exitCode = 3
  }
}
