import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import assert from 'node:assert/strict'
export async function mobileVerifier() {
  const adapter = {
    name: 'mobile-readonly',
    setup(ctx) {
      ctx.onLoad({ filter: /(?:daily[\\/]verify|verify[\\/](?:order|quicknet))\.mjs$/ }, ({ path }) => {
        let s = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
        if (path.endsWith('quicknet.mjs')) {
          const chain = s.slice(s.indexOf('export const chainHash'), s.indexOf('const key = Buffer'))
          const key = s.match(/'(83cf[a-f0-9]+)'/)?.[1]
          assert(key?.length === 192)
          s =
            "import {bls12_381} from '@noble/curves/bls12-381'\n" +
            chain +
            "const key=unhex('" +
            key +
            "');const scheme='bls-unchained-g1-rfc9380'\n" +
            s
              .slice(s.indexOf('export function verifyQuicknet'), s.indexOf('if (process.argv'))
              .replace(
                /const bytes = Buffer.alloc\(8\)[\s\S]*?const sig =/,
                'const bytes=roundBytes(expectedRound); const bls=bls12_381.shortSignatures; const sig ='
              )
              .replaceAll("Buffer.from(proof.signature, 'hex')", 'unhex(proof.signature)')
              .replace('bls.hash(sha(bytes))', 'bls.hash(unhex(sha(bytes)))')
              .replace("sha(unhex(proof.signature)).toString('hex')", 'sha(unhex(proof.signature))')
        } else if (path.endsWith('order.mjs')) {
          s = s
            .replace(/import .*node:crypto.*/, '')
            .replace(/const H = .*/, 'const H = input=>sha(utf8(JSON.stringify(input)))')
        } else {
          s = s
            .slice(s.search(/import\s*\{\s*allocate/), s.search(/if\s*\(process\.argv/))
            .replace(
              /const hash\s*=[\s\S]*?\.digest\('hex'\)/,
              'const hash = o=>sha(utf8(JSON.stringify(o)))'
            )
          assert(s.includes('export function replay'))
        }
        assert(!/node:|Buffer\.|require\(|process\.argv|createHash/.test(s))
        return {
          loader: 'js',
          resolveDir: dirname(path),
          contents:
            "import {sha,utf8,unhex,checkEd,roundBytes,own} from '../pocket/bytes.mjs'\n" +
            s.replaceAll('Object.hasOwn(', 'own('),
        }
      })
    },
  }
  const result = await build({
    stdin: {
      contents:
        "export {replay} from './tools/daily/verify.mjs'; export {checkEd,utf8,sha} from './tools/pocket/bytes.mjs'",
      resolveDir: resolve('.'),
    },
    platform: 'browser',
    format: 'iife',
    globalName: 'ReadOnly',
    target: 'es2020',
    minify: true,
    write: false,
    bundle: true,
    legalComments: 'inline',
    plugins: [adapter],
    inject: [resolve('tools/pocket/encoding.mjs')],
  })
  const code = result.outputFiles[0].text
  assert(!/\bfetch\(|\beval\(|\bnew Function\(|node:/.test(code))
  // Avoid top-level BigInt literals or runtime initialization on older phones.
  const portable = code.replace(/\b(0x[0-9a-f]+|[0-9]+)n\b/gi, "BigInt('$1')")
  return (
    "let engine; export function proofReader(){if(typeof BigInt==='undefined')throw Error('此设备不支持本机复算，请导出材料到电脑核对。'); if(!engine){\n" +
    portable +
    '\nengine=ReadOnly}return engine}\n'
  )
}
