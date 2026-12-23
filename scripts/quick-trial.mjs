/** One interactive public Quicknet rehearsal. No path exists here for a live resource.
 * This supervisor is not the platform. A platform exit does not affect the six processes. */
import { fork } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { publish, readTrial, trialDir, reserveTrial } from '../server/trial-files.mjs'
import { roles } from '../ceremony/chain.mjs'
import { makePolicy } from '../ceremony/policy.mjs'
import { targetAt, hash, check } from '../server/proof-core.mjs'
import { exchange, boardLink } from '../ceremony/http.mjs'
import { inspect } from '../tools/verify/verify.mjs'
const dir = trialDir()
const id = process.argv[2]
const { item, created } = id ? { item: readTrial(dir, id), created: true } : reserveTrial(dir)
check(
  item && created && !item.done && !item.events.length && Date.now() - item.startedAt < 15000,
  '本次联调已经启动或已结束，请勿重复启动'
)
const children = new Map(),
  cards = {},
  origins = {},
  pids = new Set(),
  signed = new Set()
const snapshot = () => {
  item.at = Date.now()
  publish(dir, item)
}
const add = (tag, data = {}) => {
  const at = Date.now()
  item.events.push({ at, tag, ...data })
  console.log(new Date(at).toISOString(), tag, JSON.stringify(data))
  snapshot()
}
const ready = new Set()
let stopped = false
const finish = async () => {
  if (stopped) return
  stopped = true
  await Promise.all(
    [...children.values()].map(async (child) => {
      if (child.exitCode !== null || child.signalCode) return
      const wait = new Promise((yes) => child.once('exit', yes))
      if (child.connected) child.send({ type: 'stop' }, () => {})
      const timeout = setTimeout(() => {
        if (child.exitCode === null) child.kill()
      }, 9000)
      await wait
      clearTimeout(timeout)
    })
  )
}
process.once('SIGTERM', () => {
  void finish()
})
process.once('SIGINT', () => {
  void finish()
})
const until = async (condition, expires) => {
  while (!condition()) {
    check(!stopped && Date.now() <= expires, '启动超时或提前关闭')
    await delay(80)
  }
}
try {
  add('boot', { rid: item.rid })
  for (const role of roles) {
    const c = fork(new URL('./trial-node.mjs', import.meta.url), [role], {
      execArgv: [],
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true,
      env: Object.fromEntries(
        ['TEMP', 'TMP', 'TMPDIR', 'SystemRoot', 'USERPROFILE', 'HOME']
          .filter((k) => process.env[k])
          .map((k) => [k, process.env[k]])
      ),
    })
    children.set(role, c)
    c.on('message', (msg) => {
      if (msg.role !== role || stopped) return
      if (msg.type === 'ready') {
        cards[role] = msg.card
        if (['registry', 'board'].includes(role)) origins[role] = msg.origin
        pids.add(msg.pid)
        ready.add(role)
      }
      if (['pinned', 'registered'].includes(msg.type)) ready.add(msg.type)
      if (msg.type === 'signed' && !signed.has(role)) {
        signed.add(role)
        add('signature', { role, C: msg.C })
      }
      if (msg.type === 'error') console.warn(role, msg.message)
    })
    c.on('error', (err) => console.warn(role, err.code))
  }
  await until(() => ready.size === 6, Date.now() + 18000)
  check(pids.size === 6, '需要 6 个不同的演练进程')
  const now = Date.now()
  const m = {
    unit: 'atelier',
    slot: item.slot,
    title: '蓝晒工作坊 · 实网抽签',
    site: '本机演练室',
    purpose: 'Quicknet 公开联调',
    eligibility: '30 个合成身份及 1 个可选体验身份，不发放真实名额',
    cover: 'fern',
    seats: 10,
    series: 'quicknet',
    mode: 'equal',
    open: now + 5500,
    close: now + 43000,
    review: now + 52000,
    bind: now + 78000,
    plan: now + 109000,
    settle: now + 151000,
    start: now + 540000,
  }
  const policy = makePolicy({
    env: 'demo',
    mandate: m,
    cards: roles.map((r) => cards[r]),
    origins,
    validFrom: now,
  })
  const { rid } = policy.trust
  check(rid === item.rid, '配置编号错误')
  const anchors = { rid, fingerprint: hash(policy.trust) }
  const msg = { type: 'begin', policy, anchors }
  children.get('board').send(msg)
  await until(() => ready.has('pinned'), m.open)
  for (const role of roles.filter((r) => r !== 'board')) children.get(role).send(msg)
  await until(() => ready.has('registered'), m.open + 3000)
  const remote = boardLink(origins.board)
  add('registered', { T: anchors.fingerprint, target: targetAt(m.plan), processes: pids.size })
  let last,
    recorded = false
  while (!stopped && Date.now() < m.settle + 125000) {
    let summary, bundle, registration
    try {
      ;[summary, bundle, registration] = await Promise.all([
        remote.archive(rid, 'summary'),
        remote.archive(rid, 'bundle'),
        exchange(origins.registry, '/r/' + rid + '/public'),
      ])
    } catch {
      await delay(1100)
      continue
    }
    check(
      summary.rid === rid && summary.T === anchors.fingerprint && hash(bundle.trust) === anchors.fingerprint,
      '联调场次指纹不符'
    )
    const proofHash = hash(bundle)
    if (last !== proofHash) {
      const result = inspect(bundle, anchors)
      check([2, 6, 7, 8].includes(result.code) && result.replay.G, '独立重算发生冲突')
      if (bundle.beacon && !recorded) {
        const before = inspect(
          { trust: bundle.trust, receipt: bundle.receipt, beacon: bundle.beacon },
          anchors
        )
        check(before.code === 2 && before.replay.J === result.replay.J, '三文件独立复算冲突')
        add('reconstructed', { round: bundle.beacon.round, J: before.replay.J })
        recorded = true
      }
      last = proofHash
    }
    if (summary.extra?.length && bundle.receipt.posted && !item.supplemental)
      item.supplemental = await remote.archive(rid, 'supplements')
    item.summary = summary
    item.bundle = bundle
    item.participants = registration.count
    item.joined = registration.issued
    if (item.status !== summary.status) {
      item.status = summary.status
      add('stage', { status: item.status })
    } else snapshot()
    if (summary.status === 'closed' && registration.status === 'closed') {
      const result = inspect(bundle, anchors)
      check(result.code === 8 && result.changes.final && !result.certified, '演练终态未核对')
      add('finished', { J: result.replay.J, seq: result.changes.seq })
      break
    }
    if (bundle.receipt.stop) break
    await delay(summary.status === 'signing' ? 500 : 1250)
  }
  if (!item.bundle?.beacon && !item.bundle?.receipt?.stop)
    item.interrupted = '未取得有效原轮，保留原始封存，未改用其他信标。'
} catch (e) {
  console.error(e.message)
  item.interrupted = '演练中断，保留已有公开材料。未确认的步骤不能作为凭据。'
  process.exitCode = 1
} finally {
  item.done = true
  snapshot()
  await finish()
}
