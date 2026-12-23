/** Read-only projection. The application only receives public records, never
 * invitation codes, vaults, witness packages or live administration commands. */
import {
  existsSync,
  readFileSync,
  statSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
  renameSync,
} from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { parseProofJSON } from './parser.mjs'
import { Problem, check } from './store.mjs'
import { hash, same } from './proof-core.mjs'
import {
  PublicConflict,
  entry,
  minimalReplayMatches,
  assertPin,
  authenticatedProjection,
  extendsPublic,
  activeLinks,
} from './public-record.mjs'
export { authenticatedProjection, extendsPublic, supplements } from './public-record.mjs'
import { boardLink } from '../ceremony/http.mjs'
import { trialId, trialDir, readTrial, isRunning, recent, publish, reserveTrial } from './trial-files.mjs'
const sample = JSON.parse(readFileSync(new URL('../docs/quicknet/featured.json', import.meta.url)))
if (!Number.isSafeInteger(sample.round) || sample.round <= 0) throw Error('公开实测样本轮次错误')
const demoFile = fileURLToPath(new URL('../docs/quicknet/' + sample.round + '/bundle.json', import.meta.url))
const extrasFile = fileURLToPath(
  new URL('../docs/quicknet/' + sample.round + '/supplements.json', import.meta.url)
)
const driver = fileURLToPath(new URL('../scripts/quick-trial.mjs', import.meta.url))
const { rid: sampleId, T } = sample
const error = (text, status = 409) => new Problem(status, 'EXTERNAL', text)
const ensure = (b, m) => {
  if (!b) throw error(m)
}
const read = (path) => {
  const s = statSync(path)
  ensure(s.isFile() && s.size <= 6144 * 1024, '公开资料超过限制或不可读取。')
  return parseProofJSON(readFileSync(path))
}
function pinned(directory) {
  const events = new Map()
  if (!directory) return events
  for (const name of readdirSync(directory).filter((x) => x.endsWith('.pin.json'))) {
    const item = read(join(directory, name))
    const { rid } = item
    assertPin(item)
    ensure(!events.has(rid), '同一编号有多份受信记录，拒绝自动选择。')
    events.set(rid, item)
  }
  return events
}
function startNew(dir) {
  const { item, created } = reserveTrial(dir)
  if (created) {
    const fail = () => {
      item.done = true
      item.interrupted = '未能启动本机试验，请检查 Node.js 运行环境。'
      publish(dir, item)
    }
    try {
      const env = Object.fromEntries(
        ['TEMP', 'TMP', 'TMPDIR', 'SystemRoot', 'USERPROFILE', 'HOME']
          .filter((k) => process.env[k])
          .map((k) => [k, process.env[k]])
      )
      const p = spawn(process.execPath, [driver, item.rid], {
        env: { ...env, QX_TRIAL_DIR: dir },
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
      })
      p.on('error', fail)
      p.unref()
    } catch {
      fail()
      throw error(item.interrupted, 503)
    }
  }
  return { rid: item.rid, created }
}
export function fieldReader({
  directory = trialDir(),
  trustDir = process.env.QX_TRUST_DIR,
  enableTrial = true,
} = {}) {
  const pins = pinned(trustDir)
  const canStart = enableTrial && existsSync(driver)
  const cache = new Map(),
    fetching = new Map()
  function describe(record, pin) {
    const key = hash(record.bundle)
    const existing = cache.get(pin.rid)
    const report = existing?.key === key ? existing.report : authenticatedProjection(record.bundle, pin)
    if (existing?.key !== key) {
      if (existing) extendsPublic(existing.bundle, record.bundle)
      if (cache.size >= 96) cache.delete(cache.keys().next().value)
    }
    const partial = existing?.key === key ? existing.partial : minimalReplayMatches(record.bundle, report)
    const info = entry({ ...record, report, partial })
    cache.set(pin.rid, { key, report, partial, bundle: record.bundle, at: info.at })
    return { info, bundle: record.bundle, supplemental: record.supplemental }
  }
  async function pull(pin) {
    const { rid } = pin
    const file = join(directory, 'public', rid + '.json')
    let last = null
    if (existsSync(file)) {
      last = read(file)
      ensure(last?.rid === rid && last.bundle.trust.env === 'live', '已保存的外部材料不属于本场。')
      authenticatedProjection(last.bundle, pin)
    }
    if (last && Date.now() - last.at < 2500) return describe({ ...last, via: 'external', live: true }, pin)
    try {
      const bundle = await boardLink(pin.trust.origins.board).archive(rid, 'bundle')
      authenticatedProjection(bundle, pin)
      if (last) extendsPublic(last.bundle, bundle)
      const supplemental = bundle.receipt.C
        ? await boardLink(pin.trust.origins.board)
            .archive(rid, 'supplements')
            .catch(() => last?.supplemental || {})
        : {}
      if (last?.supplemental)
        for (const [role, proof] of Object.entries(last.supplemental))
          ensure(same(proof, supplemental[role]), '追加签名缺失或冲突。')
      const record = { rid, at: Date.now(), bundle, supplemental }
      mkdirSync(join(directory, 'public'), { recursive: true })
      const view = describe({ ...record, via: 'external', live: true }, pin)
      writeFileSync(file + '.new', JSON.stringify(record), { flush: true, mode: 0o600 })
      renameSync(file + '.new', file)
      return view
    } catch (e) {
      const warning =
        e instanceof Problem || e instanceof PublicConflict
          ? '公示证据冲突，拒绝更新。请直接复核独立公告簿。'
          : '暂时取不到最新公示，已保留上次核对的记录。'
      if (!last)
        return {
          info: {
            rid,
            via: 'external',
            env: 'live',
            running: false,
            warning:
              e instanceof Problem || e instanceof PublicConflict
                ? warning
                : '公告簿尚无可核对的材料，请直接联系登记方。',
            T: pin.fingerprint,
            links: activeLinks(pin.trust, true),
            now: Date.now(),
            status: 'unavailable',
          },
        }
      return describe({ ...last, via: 'external', live: true, warning }, pin)
    }
  }
  async function get(rid) {
    if (pins.has(rid)) {
      if (!fetching.has(rid))
        fetching.set(
          rid,
          pull(pins.get(rid)).finally(() => fetching.delete(rid))
        )
      return fetching.get(rid)
    }
    if (rid === sampleId) {
      const bundle = read(demoFile)
      return describe(
        { bundle, via: 'record', at: bundle.changes.head[0][5], supplemental: read(extrasFile) },
        { fingerprint: T, rid }
      )
    }
    const data = readTrial(directory, rid)
    if (!data) throw error('没有找到对应的公开场次。', 404)
    const running = isRunning(data)
    const warning =
      data.interrupted || (!data.done && !running ? '联调服务没有返回，已保留上次取得的材料。' : '')
    if (!data.bundle)
      return {
        info: {
          rid,
          env: 'demo',
          via: 'rehearsal',
          now: Date.now(),
          status: running ? 'boot' : 'unavailable',
          running,
          warning,
        },
      }
    const fingerprint = data.events.find((e) => e.tag === 'registered')?.T
    ensure(data.bundle.trust.env === 'demo' && fingerprint && trialId(rid), '联调记录不完整。')
    return describe(
      {
        bundle: data.bundle,
        at: data.at,
        extra: data.summary,
        supplemental: data.supplemental,
        participants: data.participants,
        via: 'rehearsal',
        running,
        warning,
      },
      { fingerprint, rid }
    )
  }
  async function query(req, path, body) {
    const read = ['GET', 'HEAD'].includes(req.method)
    const launch = canStart && !(req.headers['x-qx-relay'] === '1')
    if (path === '/api/quicknet') {
      if (!read) {
        const allowed =
          req.headers.origin === 'http://' + req.headers.host &&
          (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin')
        check(launch && allowed, 'TRIAL', '请使用本机应用的浏览器入口启动实网联调。', 403)
        check(
          body?.action === 'rehearse' && Object.keys(body).length === 1,
          'TRIAL',
          '只允许发起一次固定配置的演练。',
          400
        )
        return { value: startNew(directory) }
      }
      const trials = recent(directory).slice(0, 18)
      const rows = [...pins.keys()].map((rid) => ({ rid, via: 'external' }))
      for (const t of trials)
        rows.push({
          rid: t.rid,
          via: 'rehearsal',
          at: t.startedAt,
          round: t.summary?.round,
          status: t.status,
          running: isRunning(t),
        })
      if (existsSync(demoFile)) rows.push({ rid: sampleId, via: 'record', round: sample.round })
      return { value: { rows, canStart: launch, now: Date.now() } }
    }
    const m = path.match(
      /^\/api\/quicknet\/((?:try|live)-[0-9a-f]{24})(?:\/(bundle|trust|receipt|beacon|draw|changes|reveal|partial|supplements))?$/
    )
    if (!m || !read) throw error('仅能读取已列出的公共场次。', 404)
    const [, rid, part] = m
    let out
    try {
      out = await get(rid)
    } catch (e) {
      if (e instanceof Problem) throw e
      throw error('公开凭证读取失败。请检查原始文件，勿以当前结果判断权益。')
    }
    if (!part) return { value: out.info }
    const b = out.bundle
    if (!b) throw error('暂未取得完整材料。', 404)
    const value =
      part === 'supplements'
        ? out.info.extra.length
          ? out.supplemental
          : null
        : part === 'bundle'
          ? b
          : part === 'partial'
            ? b.beacon && { trust: b.trust, receipt: b.receipt, beacon: b.beacon }
            : b[part]
    if (value == null) throw error('尚未取得这个文件。', 404)
    return { value, download: rid + '-' + part + '.json' }
  }
  return { get, query }
}
