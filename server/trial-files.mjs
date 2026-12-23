import {
  writeFileSync,
  readFileSync,
  readdirSync,
  renameSync,
  existsSync,
  mkdirSync,
  statSync,
} from 'node:fs'
import { randomBytes } from 'node:crypto'
import { join, resolve } from 'node:path'
import { manifestId } from '../ceremony/chain.mjs'
import { parseProofJSON } from './parser.mjs'
import { check, Problem } from './store.mjs'
export const trialDir = () => resolve(process.env.QX_TRIAL_DIR || '.local/quicknet')
export const trialId = (id) => /^try-[0-9a-f]{24}$/.test(id)
export const trialLife = 350000
export function readTrial(dir, rid) {
  if (!trialId(rid)) return null
  const file = join(dir, rid + '.json')
  if (!existsSync(file) || statSync(file).size > 1048576) return null
  const data = parseProofJSON(readFileSync(file))
  return data.rid === rid && data.rid === manifestId('demo', 'atelier', data.slot) ? data : null
}
export function recent(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((x) => /^try-[0-9a-f]{24}\.json$/.test(x))
    .map((name) => {
      try {
        return readTrial(dir, name.slice(0, -5))
      } catch {
        return null
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.startedAt - a.startedAt)
}
export function publish(dir, item, init = false) {
  check(
    trialId(item.rid) && item.rid === manifestId('demo', 'atelier', item.slot),
    'ID',
    '无效联调编号。',
    400
  )
  const file = join(dir, item.rid + '.json')
  const dest = init ? file : file + '.tmp'
  writeFileSync(dest, JSON.stringify(item), { mode: 0o600, flag: init ? 'wx' : 'w', flush: true })
  if (!init) renameSync(dest, file)
}
export const isRunning = (t) => !t.done && Date.now() - t.startedAt <= trialLife
export function reserveTrial(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const active = recent(dir).find(isRunning)
  if (active) return { item: active, created: false }
  const startedAt = Date.now(),
    slot = 'rehearsal-' + randomBytes(12).toString('hex')
  const rid = manifestId('demo', 'atelier', slot)
  const item = { startedAt, at: startedAt, slot, rid, done: false, events: [] }
  try {
    publish(dir, item, true)
  } catch {
    throw new Problem(503, 'UNAVAILABLE', '无法建立联调目录，请检查磁盘空间和权限。')
  }
  return { item, created: true }
}
