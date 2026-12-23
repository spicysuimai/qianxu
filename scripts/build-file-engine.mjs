/** Build-time adapter for the one-file offline classroom client.
 * Same service, allocation and Quicknet verification as the mini-program.
 * Excludes the entire transport. A caller must supply a saved signed round.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = fileURLToPath(new URL('../', import.meta.url))
const bytes = "import {sha,utf8,unhex,roundBytes,own} from '../tools/pocket/bytes.mjs'\n"
const read = (file) => readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n')
function replace(s, match, value) {
  const out = s.replace(match, value)
  assert.notEqual(out, s, 'Offline adapter out of sync with ' + match)
  return out
}
function service(online = false) {
  let s = read('uniCloud-aliyun/cloudfunctions/qx-daily/service.js')
  s = replace(
    s,
    /const \{ randomBytes \} = require\('node:crypto'\)[\s\S]*?(?=const DAY = )/,
    [
      "import {bytesToHex} from '@noble/hashes/utils'",
      "import {hash,allocate,probabilities,tierFor,quick,verifyBeaconFile,roundFor,targetAt} from './domain/daily-engine.mjs'",
      'const randomBytes = n => globalThis.crypto.getRandomValues(new Uint8Array(n))',
      '',
    ].join('\n')
  )
  s = replace(s, "randomBytes(n).toString('hex')", 'bytesToHex(randomBytes(n))')
  s = replace(
    s,
    /const trusted = \[[\s\S]*?(?=async function advance\()/,
    online ? read('scripts/remote/quicknet.js') + '\n' : "async function fetchRound(){throw Error('仅支持已保存的离线演练轮次。')}\n"
  )
  s = replace(s, 'module.exports = {', 'export default {')
  return s
}
function core() {
  let s = read('server/proof-core.mjs')
  s = replace(s, /^import .* from 'node:crypto'\n/, bytes)
  s = replace(s, "Buffer.from(JSON.stringify(x), 'utf8')", 'utf8(JSON.stringify(x))')
  s = replace(s, "createHash('sha256').update(x).digest('hex')", 'sha(x)')
  return replace(s, /export function checkSignature[\s\S]*?(?=export function checkTickets)/, '')
}
function allocation() {
  let s = read('domain/allocation.mjs')
  s = replace(s, "import crypto from 'node:crypto'", bytes)
  s = replace(s, "crypto.createHash('sha256').update(message, 'utf8').digest('hex')", 'sha(utf8(message))')
  return s
    .replaceAll('Object.hasOwn(', 'own(')
    .replaceAll('history.at(-1)', 'history[history.length-1]')
    .replaceAll('history.at(-1 - misses)', 'history[history.length-1-misses]')
    .replaceAll('history.findLastIndex(item=>item.won)', 'history.map(item=>item.won).lastIndexOf(true)')
}
function chain() {
  let s = read('ceremony/chain.mjs')
  s = replace(
    s,
    "import { createRequire } from 'node:module'",
    bytes + "import {bls12_381} from '@noble/curves/bls12-381'"
  )
  s = replace(s, 'const require = createRequire(import.meta.url)', '')
  s = replace(s, "const { bls12_381 } = require('@noble/curves/bls12-381')", '')
  s = replace(
    s,
    /const bytes = Buffer\.alloc\(8\)\s+bytes\.writeBigUInt64BE\(BigInt\(round\)\)/,
    'const bytes = roundBytes(round)'
  )
  return s.replaceAll(/Buffer\.from\(([^,]+), 'hex'\)/g, 'unhex($1)')
}
function database() {
  let s = read('tests/support/cloud.mjs')
  s = replace(
    s,
    "import assert from 'node:assert/strict'",
    "const assert = Object.assign(ok => {if(!ok) throw Error('本机演练状态不一致')}, {equal(a,b){assert(a===b)}})"
  )
  // Only maps, JSON records and primitive values are stored by this adapter.
  return replace(
    s,
    'const clone = structuredClone',
    'const clone = globalThis.structuredClone || (x => x instanceof Map ? new Map(Array.from(x, ([k,v])=>[k,clone(v)])) : JSON.parse(JSON.stringify(x)))'
  )
}

export function webEngineSources() {
  return new Map([
    ['service.mjs', service(true)],
    ['domain/daily-engine.mjs', replace(read('domain/daily-engine.mjs'), /^export \{ parseProofJSON \}.*/m, '')],
    ['domain/allocation.mjs', allocation()],
    ['server/proof-core.mjs', core()],
    ['ceremony/chain.mjs', chain()],
  ])
}

export async function buildFileEngine() {
  const sources = new Map([
    ['offline-daily', service()],
    [
      'domain/daily-engine.mjs',
      replace(read('domain/daily-engine.mjs'), /^export \{ parseProofJSON \}.*/m, ''),
    ],
    ['domain/allocation.mjs', allocation()],
    ['server/proof-core.mjs', core()],
    ['ceremony/chain.mjs', chain()],
    ['tests/support/cloud.mjs', database()],
  ])
  const result = await build({
    stdin: {
      contents: [
        "import daily from 'offline-daily'",
        "import {CloudDouble} from './tests/support/cloud.mjs'",
        'window.QXEngine = {daily,CloudDouble}',
      ].join('\n'),
      resolveDir: root,
    },
    bundle: true,
    write: false,
    target: 'es2020',
    platform: 'browser',
    format: 'iife',
    minify: true,
    charset: 'utf8',
    legalComments: 'inline',
    metafile: true,
    plugins: [
      {
        name: 'offline-service',
        setup(ctx) {
          ctx.onResolve({ filter: /^offline-daily$/ }, () => ({
            path: 'offline-daily',
            namespace: 'classroom',
          }))
          ctx.onLoad({ filter: /.*/, namespace: 'classroom' }, () => ({
            contents: sources.get('offline-daily'),
            resolveDir: root,
            loader: 'js',
          }))
          const files = new Map([...sources].map(([k, v]) => [join(root, k), v]))
          ctx.onLoad({ filter: /\.mjs$/ }, ({ path }) => {
            const contents = files.get(path)
            if (contents) return { contents, resolveDir: dirname(path), loader: 'js' }
          })
        },
      },
    ],
  })
  assert.equal(result.warnings.length, 0)
  assert.equal(Object.values(result.metafile.outputs)[0].imports.length, 0)
  const js = result.outputFiles[0].text
  assert(
    !/node:|(?<!\.)\bBuffer\.|\bfetch\(|XMLHttpRequest|WebSocket|api\.drand\.sh|\beval\(|\bnew Function\(|<\/script/i.test(
      js
    )
  )
  return js
}
