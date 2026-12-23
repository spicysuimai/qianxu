/** Only imported by the short-lived rehearsal in scripts/quick-trial.mjs.
 * Demo credentials and secret keys never cross this process boundary. */
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Books } from '../ceremony/db.mjs'
import { createVault, random } from '../ceremony/vault.mjs'
import { Registrar, codeHash } from '../ceremony/registry.mjs'
import { Board } from '../ceremony/board.mjs'
import { Witness } from '../tools/witness/signer.mjs'
import { check, hash } from '../server/proof-core.mjs'
import { admit, checkPolicy } from '../ceremony/policy.mjs'
import { boardLink, exchange, listen } from '../ceremony/http.mjs'
import { serveOffice, registryEndpoint } from '../ceremony/services.mjs'
import { roles } from '../ceremony/chain.mjs'
import { setTimeout as pause } from 'node:timers/promises'
const role = process.argv[2]
check(process.send && roles.includes(role), '本模块仅由本机演练启动')
const dir = mkdtempSync(join(tmpdir(), 'qianxu-rehearsal-'))
const key = createVault(dir, { role, env: 'demo', holder: 'rehearsal-' + role }, random())
const books = new Books(dir, key.card, { init: true })
let service,
  runner,
  ending = false,
  active
const say = (type, extra = {}) => {
  if (!ending && process.connected) process.send({ type, role, ...extra })
}
const error = (e) => say('error', { message: e.message?.slice(0, 140) || '角色服务暂时不可用' })
async function exit() {
  if (ending) return
  ending = true
  clearInterval(runner)
  clearTimeout(stop)
  await service?.close()
  await active?.catch(() => {})
  books.close()
  // dir is created with mkdtemp exclusively for this demo role. No user files.
  rmSync(dir, { force: true, recursive: true, maxRetries: 3, retryDelay: 80 })
  if (process.connected) process.disconnect()
}
process.once('disconnect', exit)
process.once('SIGTERM', exit)
const stop = setTimeout(exit, 360000)
const isRegistry = role === 'registry',
  isBoard = role === 'board'
const office = isRegistry
  ? new Registrar(books, key)
  : isBoard
    ? new Board(books, key)
    : new Witness(books, key)
const guest = random()
let assigned
if (isRegistry) {
  // This route only exists in the rehearsal; no guest endpoint is installed by office.mjs.
  service = await listen({
    limit: 16384,
    endpoint: async (ctx) => {
      const base = '/r/' + assigned + '/'
      if (!ctx.readOnly && assigned && ctx.path === base + 'guest') {
        check(ctx.req.headers.origin === ctx.origin && key.card.env === 'demo', '需使用本机体验入口')
        return { code: guest }
      }
      const response = await registryEndpoint(office, ctx)
      if (response && assigned && [base + 'public', base + 'personal'].includes(ctx.path))
        response.guest = true
      return response
    },
  })
}
if (isBoard) service = await serveOffice(office, { tickMs: 900, report: (e) => error(e) })
say('ready', { card: key.card, origin: service?.origin, pid: process.pid })

async function start({ policy, anchors }) {
  check(
    !assigned &&
      policy.trust.env === 'demo' &&
      policy.trust.rid.startsWith('try-') &&
      policy.trust.keys[role] === key.card.key &&
      policy.trust.holders[role] === key.card.holder &&
      Object.values(policy.trust.origins).every((x) => /^http:\/\/127\.0\.0\.1:[0-9]+$/.test(x)) &&
      policy.trust.rid === anchors.rid &&
      checkPolicy(policy) === anchors.fingerprint,
    '只允许在本机联调环境处理本次新建的虚拟场次'
  )
  const { trust: t, mandate: m } = policy
  const { origins, rid } = t
  assigned = rid
  const remote = boardLink(origins.board)
  if (isBoard || isRegistry) {
    check(service.origin === origins[role], '预置的演练来源不同')
    admit(books, key.card, policy, anchors)
  }
  if (isBoard) {
    say('pinned')
    return
  }
  if (isRegistry) {
    const users = Array.from({ length: 30 }, () => random())
    const accounts = [
      { subject: 'owner', role: 'host', credential: codeHash(random()) },
      ...[...users, guest].map((v, i) => ({
        role: 'student',
        subject: 'synthetic-' + i,
        credential: codeHash(v),
      })),
    ]
    office.provision(rid, accounts)
    await office.reconcile(rid, remote)
    say('registered')
    let admitted = 0
    const sync = async () => {
      const at = Date.now()
      if (at >= m.open && at < m.close && admitted < users.length) {
        for (const code of users.slice(admitted)) {
          const { nonce } = office.challenge(rid, code, 'join')
          office.confirm(rid, code, nonce)
          admitted++
        }
        say('joined', { count: admitted })
      }
      if (at >= m.close && at <= m.bind) {
        for (const issue of office.get(rid).reviews) if (!issue.answer) office.resolveAppeal(rid, issue.index)
      }
      const state = office.get(rid)
      if (
        at < m.review ||
        state.stopped ||
        state.final ||
        (state.posted && !state.J && at < m.plan) ||
        (state.J && state.ack === state.events.length && at < m.settle && state.head && state.published)
      )
        return
      await office.reconcile(rid, remote)
      if (office.get(rid).J && !state.published) {
        const b = await remote.archive(rid, 'bundle')
        if (b.draw && b.reveal)
          office.update(rid, (s) => {
            s.published = true
          })
      }
    }
    runner = setInterval(() => {
      if (!active && !ending)
        active = sync()
          .catch(error)
          .finally(() => {
            active = undefined
          })
    }, 700)
    return
  }
  // Four isolated signers. These checks are automatic for the explicitly
  // marked synthetic environment, never for a live mandate.
  const at = m.review + Number(role[1]) * 1200
  while (Date.now() < at && !ending) await pause(Math.min(1000, at - Date.now()))
  let issue
  while (!ending && Date.now() <= m.bind) {
    try {
      const packet = await exchange(origins.registry, '/r/' + rid + '/packet-' + role)
      const view = await office.review(packet, anchors)
      check(view.env === 'demo' && hash(packet.trust) === hash(t) && view.rid === rid, '演练信任范围不匹配')
      const signed = await office.sign(
        packet,
        anchors,
        { checks: [true, true, true, true], suffix: view.C.slice(-8) },
        remote
      )
      await remote.witness(rid, signed)
      say('signed', { C: view.C })
      return
    } catch (e) {
      issue = e
      await pause(750)
    }
  }
  if (!ending) throw issue ?? Error('签认窗口已结束')
}
process.on('message', (msg) => {
  if (msg?.type === 'stop') {
    void exit()
    return
  }
  if (msg?.type === 'begin') start(msg).catch(error)
})
