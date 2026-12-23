/** A detached campus approval is a different input from a public draw bundle.
 * No dependency on a service, the application, or a key embedded in the bundle. */
import { createHash, verify } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const hex = (x) => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x) && x !== '0'.repeat(64)
const sha = (x) => createHash('sha256').update(x).digest('hex')
const root = dirname(fileURLToPath(import.meta.url))
export function manifest() {
  const list = []
  for (const name of ['control.mjs', 'order.mjs', 'quicknet.mjs', 'reader.mjs', 'verify.mjs'])
    list.push([name, sha(readFileSync(join(root, name)))])
  for (const dep of ['@noble/curves/bls12-381', '@noble/hashes/sha2']) {
    const dir = dirname(require.resolve(dep))
    const add = (base, rel = '') => {
      for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) =>
        a.name < b.name ? -1 : a.name > b.name ? 1 : 0
      )) {
        if (entry.isDirectory() && entry.name === 'abstract') add(join(base, entry.name), rel + 'abstract/')
        else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name === 'package.json'))
          list.push([
            dep.split('/').slice(0, 2).join('/') + '/' + rel + entry.name,
            sha(readFileSync(join(base, entry.name))),
          ])
      }
    }
    add(dir)
  }
  return list
}
export const verifierHash = () => sha(JSON.stringify(manifest()))
export function reviewControl(t, open, opts) {
  if (!opts.approval && !opts.authorityKey) return false
  if (!opts.approval || !opts.authorityKey || !opts.fingerprint || !opts.rid)
    throw Object.assign(Error('正式核对需要四个外部输入，缺登记编号、配置指纹、机构公钥或事前审核证明'), {
      code: 2,
    })
  if (t.env !== 'live') throw Error('教学联调材料不能升级为正式记录')
  const a = opts.approval
  const id = opts.authorityKey
  if (
    !hex(id) ||
    Object.values(t.keys).includes(id) ||
    Object.values(t.escrow).includes(id) ||
    !a ||
    Object.keys(a).sort().join(',') !== 'message,signature' ||
    !Array.isArray(a.message) ||
    typeof a.signature !== 'string' ||
    !/^[a-f0-9]{128}$/.test(a.signature)
  )
    throw Error('外部核准角色或文件格式无效')
  const [, rid, T, tools, mandate, review, at] = a.message
  if (
    JSON.stringify(a.message) !== JSON.stringify(['qx/control/2', rid, T, tools, mandate, review, at]) ||
    rid !== t.rid ||
    rid !== opts.rid ||
    T !== opts.fingerprint ||
    T !== sha(JSON.stringify(t)) ||
    !Number.isSafeInteger(open) ||
    !Number.isSafeInteger(t.validFrom) ||
    tools !== t.toolHash ||
    tools !== verifierHash() ||
    mandate !== t.mandate ||
    !hex(review) ||
    !Number.isSafeInteger(at) ||
    at < t.validFrom ||
    at >= open
  )
    throw Error('工具、本场信任配置、审批时点或分权审核记录不符')
  const publicKey = Buffer.from('302a300506032b6570032100' + id, 'hex')
  if (
    !verify(
      null,
      Buffer.from(JSON.stringify(a.message)),
      { key: publicKey, type: 'spki', format: 'der' },
      Buffer.from(a.signature, 'hex')
    )
  )
    throw Error('外部核准签名不符')
  return true
}
