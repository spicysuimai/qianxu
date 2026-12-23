/** Compile the application's read-only verifier for JS engines without Node.
 * Fail if any platform call being substituted changes shape. Nothing touches
 * the source verifier, the shipped desktop audit tool, or its release hash.
 */
import { build } from 'esbuild'
import { resolve, relative } from 'node:path'
import { readFileSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { inspect } from '../verify/verify.mjs'
import { parseStrict } from '../verify/reader.mjs'
const relativePath = (p) => relative('.', p).replaceAll('\\', '/')
export function recordings() {
  const archive = JSON.parse(readFileSync('docs/quicknet/核验摘要.json', 'utf8')).rounds
  return [
    [35040337, '递补获席', 'QX-023'],
    [35041428, '主应用停机', 'QX-031'],
    [35041371, '登记处停机', 'QX-010'],
  ].map(([round, title, ticket]) => {
    const root = 'docs/quicknet/' + round
    const raw = readFileSync(root + '/bundle.json', 'utf8')
    const bundle = parseStrict(Buffer.from(raw))
    const report = inspect(bundle, { trace: ticket })
    const pin = archive.find((r) => r.round === round)
    assert(report.code === 8 && report.certified === false && report.toolMatches && report.changes.final)
    assert.equal(report.replay.J, pin.J)
    assert.equal(report.replay.T, pin.T)
    assert.equal(bundle.trust.rid, pin.rid)
    assert.equal(report.trace.rank, pin.rank)
    assert.equal(raw, JSON.stringify(bundle))
    const extra = root + '/supplements.json'
    return {
      round,
      title,
      ticket,
      rid: pin.rid,
      fingerprint: pin.T,
      raw,
      extra: existsSync(extra) ? readFileSync(extra, 'utf8') : '',
    }
  })
}
export async function compileVerifier(platform = 'browser') {
  const adapter = {
    name: 'pocket-platform',
    setup(b) {
      b.onLoad({ filter: /\.mjs$/ }, (a) => {
        const name = relativePath(a.path)
        if (
          ![
            'server/proof-core.mjs',
            'domain/allocation.mjs',
            'server/proof-verify.mjs',
            'ceremony/chain.mjs',
            'server/public-record.mjs',
          ].includes(name)
        )
          return
        let code = readFileSync(a.path, 'utf8').replace(/\r\n/g, '\n')
        const edit = (match, repl) => {
          const modified = code.replace(match, repl)
          assert.notEqual(code, modified, 'Check runtime boundary ' + name + ' near ' + match)
          code = modified
        }
        if (name === 'server/proof-core.mjs') {
          edit(/^import .* from 'node:crypto'\n/, '')
          edit("Buffer.from(JSON.stringify(x), 'utf8')", 'utf8(JSON.stringify(x))')
          edit("createHash('sha256').update(x).digest('hex')", 'sha(x)')
          edit(/  const x = Buffer\.from\(trust\.keys\[id\].*\n  const key = createPublicKey\(.*\n/, '')
          edit(
            "verify(null, signed(id, message), key, Buffer.from(proof[1], 'hex'))",
            'checkEd(trust.keys[id], signed(id,message),proof[1])'
          )
        } else if (name === 'domain/allocation.mjs') {
          edit("import crypto from 'node:crypto'", '')
          edit("crypto.createHash('sha256').update(message, 'utf8').digest('hex')", 'sha(utf8(message))')
        } else if (name === 'ceremony/chain.mjs') {
          edit(
            "import { createRequire } from 'node:module'",
            "import { bls12_381 } from '@noble/curves/bls12-381'"
          )
          edit(
            /export const isOrigin = [\s\S]*?\n}\n\nexport function trustFields/,
            'export const isOrigin = localOrigin\n\nexport function trustFields'
          )
          edit('const require = createRequire(import.meta.url)', '')
          edit("const { bls12_381 } = require('@noble/curves/bls12-381')", '')
          edit(
            'const bytes = Buffer.alloc(8)\n    bytes.writeBigUInt64BE(BigInt(round))',
            'const bytes=roundBytes(round)'
          )
          edit(/Buffer\.from\(([^,]*), 'hex'\)/g, 'unhex($1)')
        } else if (name === 'server/proof-verify.mjs') {
          edit("Buffer.from(b.signature, 'hex')", 'unhex(b.signature)')
        } else if (name === 'server/public-record.mjs') {
          // Take only the public extra-signature check. Live control is out of scope.
          const keep = code.match(/export function supplements\([\s\S]*?\n}\n/)
          assert(keep && keep[0].includes('checkSignature'))
          code =
            "import { hash,same,checkSignature } from './proof-core.mjs'\nclass PublicConflict extends Error{}\nconst ensure=(v,m)=>{if(!v)throw new PublicConflict(m)}\n" +
            keep[0]
        }
        assert(!/node:|Buffer\.|require\(/.test(code), 'unexpected runtime dependency ' + name)
        return {
          contents:
            "import {sha,utf8,unhex,checkEd,roundBytes,localOrigin,own} from '../tools/pocket/bytes.mjs'\n" +
            code.replaceAll('Object.hasOwn(', 'own('),
          loader: 'js',
          resolveDir: resolve(a.path, '..'),
        }
      })
    },
  }
  const result = await build({
    entryPoints: ['tools/pocket/core.mjs'],
    platform: 'browser',
    bundle: true,
    write: false,
    minify: true,
    target: 'es2020',
    treeShaking: true,
    legalComments: 'inline',
    metafile: true,
    format: platform === 'browser' ? 'iife' : 'cjs',
    globalName: platform === 'browser' ? 'QxRecord' : undefined,
    plugins: [adapter],
    inject: [resolve('tools/pocket/encoding.mjs')],
  })
  const inputs = Object.keys(result.metafile.inputs)
  assert(
    inputs.every((i) => !/(vault|registry|network|office|witness|control|trial|cloud|client)\.mjs$/.test(i)),
    inputs.join(',')
  )
  const text = result.outputFiles[0].text
  assert(!text.includes('node:') && !/\bfetch\(|\beval\(|\bnew Function\(/.test(text))
  return text
}
