import { readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { TextDecoder } from 'node:util'

export const files = ['trust', 'receipt', 'beacon', 'reveal', 'draw', 'changes']
const max = 1024 * 1024
const strictUTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** Detect duplicate field names (including escaped spellings) before JSON.parse
 * can collapse an object. JSON.parse remains the sole grammar parser. */
export function parseStrict(bytes) {
  const raw = strictUTF8.decode(bytes)
  const nesting = []
  let previous = ''
  for (const [token] of raw.matchAll(/"(?:\\.|[^"\\])*"|[{}\[\]:]/g)) {
    if (token === '{' || token === '[') nesting.push(new Set())
    else if (token === '}' || token === ']') nesting.pop()
    else if (token === ':') {
      const key = JSON.parse(previous)
      const keys = nesting.at(-1)
      if (keys.has(key)) throw new Error('JSON 字段重复 · ' + key.slice(0, 30))
      keys.add(key)
    }
    if (nesting.length > 32) throw new Error('嵌套过深')
    previous = token
  }
  return JSON.parse(raw, (_k, value, context) => {
    if (
      typeof value === 'number' &&
      (!Number.isSafeInteger(value) || value < 0 || context.source !== String(value))
    )
      throw new Error('仅允许规范的非负安全整数')
    return value
  })
}

function read(path, limit) {
  const info = statSync(path)
  if (!info.isFile() || info.size > limit) throw new Error('文件并非普通文件或超过限制')
  const bytes = readFileSync(path)
  if (bytes.length > limit) throw new Error('文件超过限制')
  return bytes
}

export function load(argv) {
  const inputs = new Map()
  const allowed = files.concat('bundle', 'trace', 'fingerprint', 'rid', 'approval', 'authority-key')
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].slice(2)
    if (
      !argv[i].startsWith('--') ||
      !allowed.includes(name) ||
      inputs.has(name) ||
      !argv[i + 1] ||
      argv[i + 1].startsWith('--')
    )
      throw new Error('参数无效或重复 · ' + argv[i])
    inputs.set(name, argv[i + 1])
  }
  const fingerprint = inputs.get('fingerprint'),
    trace = inputs.get('trace'),
    rid = inputs.get('rid')
  if (fingerprint !== undefined && !/^[0-9a-f]{64}$/.test(fingerprint)) throw new Error('受信配置指纹无效')
  if (trace !== undefined && !/^QX-\d{3}$/.test(trace)) throw new Error('票号格式错误')
  const combined = inputs.has('bundle')
  if (combined && files.some((f) => inputs.has(f))) throw new Error('合并包与分文件选项不可同时使用')
  if (!combined && !files.some((f) => inputs.has(f)))
    throw new Error('需要 --bundle 路径，或 --trust、--receipt 等文件路径')
  let bundle, trustRaw
  if (combined) {
    bundle = parseStrict(read(inputs.get('bundle'), max * 6))
    if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) throw new Error('合并包无效')
    if (bundle.trust) trustRaw = Buffer.from(JSON.stringify(bundle.trust))
  } else {
    bundle = {}
    for (const file of files)
      if (inputs.has(file)) {
        const bytes = read(inputs.get(file), max)
        if (file === 'trust') trustRaw = bytes
        bundle[file] = parseStrict(bytes)
      }
  }
  const T = trustRaw && createHash('sha256').update(trustRaw).digest('hex')
  const approval = inputs.has('approval') ? parseStrict(read(inputs.get('approval'), max)) : undefined
  return {
    bundle,
    options: { T, fingerprint, trace, rid, approval, authorityKey: inputs.get('authority-key') },
  }
}
