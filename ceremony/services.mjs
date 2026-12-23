import { check, isId, isHash, shape, targetAt } from '../server/proof-core.mjs'
import { verify } from '../server/proof-verify.mjs'
import { publicOptions } from './board.mjs'
import { asset, listen, send, boardLink } from './http.mjs'
import { isOrigin } from './chain.mjs'

const publicFile = (path, res) => {
  if (['/site.js', '/site.css', '/mark.png', '/fern.jpg'].includes(path)) {
    asset(res, path.slice(1))
    return true
  }
  return false
}
export async function boardEndpoint(board, { path, url, readOnly, res, origin, body }) {
  if (readOnly) {
    if (publicFile(path, res)) return
    if (path === '/' || /^\/b\/[a-z0-9-]{1,64}$/.test(path)) return asset(res, 'index.html')
    if (path === '/health') return { role: 'board', env: board.key.card.env, now: board.clock() }
    if (path === '/events') return board.db.all('entry/').map((x) => board.summary(x.bundle.trust.rid))
    const match = path.match(/^\/b\/([a-z0-9-]{1,64})\/([a-z]+)$/)
    check(match, '未找到公示入口', 404)
    const [, rid, part] = match
    const policy = board.policy(rid)
    check(policy.trust.origins.board === origin, '当前来源不在预置公示入口')
    if (part === 'snapshot') {
      const cert = board.archive(rid, 'bundle')
      return { d: board.summary(rid), cert, vr: verify(cert, publicOptions(policy.trust)) }
    }
    if (part === 'check') return verify(board.archive(rid, 'bundle'), publicOptions(policy.trust))
    const output = board.archive(rid, part)
    check(output, '尚未取得该材料', 404)
    return send(res, output, 200, url.searchParams.get('download') === '1' ? part + '.json' : undefined)
  }
  const match = path.match(
    /^\/submit\/([a-z0-9-]{1,64})\/(register|reserve|statusNonce|witness|stop|disclose|progress|beacon)$/
  )
  check(match, '公告簿不受理此类操作', 404)
  const [, rid, action] = match
  check(board.policy(rid).trust.origins.board === origin, '目标与预设公告簿地址不符')
  if (action === 'beacon') return board.acceptBeacon(rid, body)
  if (action === 'disclose' && body?.version === 2) return board.disclose(rid, { reveal: body })
  if (action === 'witness') check(!body.rid || body.rid === rid, '签认文件属于其他场次')
  return board[action](rid, body)
}

export async function registryEndpoint(registry, ctx, onAction = () => {}) {
  const { path, readOnly, auth, res, body, origin } = ctx
  if (readOnly) {
    if (publicFile(path, res)) return
    if (path === '/' || /^\/r\/[a-z0-9-]{1,64}$/.test(path)) return asset(res, 'index.html')
    if (path === '/health') return { role: 'registry', env: registry.key.card.env, now: registry.clock() }
    if (path === '/events') return registry.db.all('room/').map((s) => registry.view(s.rid))
  }
  const match = path.match(
    /^\/r\/([a-z0-9-]{1,64})\/(public|personal|receipt|challenge|confirm|packet-w[1-4])$/
  )
  check(match, '未找到独立报名入口', 404)
  const [, rid, action] = match
  check(registry.policy(rid).trust.origins.registry === origin, '目标与预设登记地址不符')
  if (readOnly && action === 'public') return registry.view(rid)
  if (readOnly && action.startsWith('packet-')) {
    const role = action.slice(-2)
    return send(res, await registry.packet(rid, role), 200, rid + '-' + role + '.json')
  }
  check(isHash(auth), '请使用登记方发给本人的资格凭据', 403)
  if (readOnly && action === 'personal') return registry.view(rid, auth)
  if (readOnly && action === 'receipt') return registry.receipt(rid, auth)
  if (!readOnly && action === 'challenge') {
    shape(body, ['action', 'note'], '操作意图')
    return registry.challenge(rid, auth, body.action, body.note)
  }
  if (!readOnly && action === 'confirm') {
    shape(body, ['nonce'], '本人确认')
    const result = registry.confirm(rid, auth, body.nonce)
    onAction(rid)
    return result
  }
  check(false, '操作方法错误', 405)
}

export async function serveOffice(office, { port, origin, tickMs = 1500, report = () => {}, onAction } = {}) {
  const { role, env } = office.key.card
  const isBoard = role === 'board'
  check(isBoard || role === 'registry', '不支持的机构角色')
  check(!origin ? env === 'demo' : isOrigin(origin, env === 'live'), '正式入口须提供外部 HTTPS 地址')
  const active = new Map(),
    status = new Map()
  async function dispatch(rid) {
    if (active.has(rid)) return active.get(rid)
    const job = (async () => {
      try {
        if (isBoard) await office.poll(rid)
        else {
          const s = office.get(rid)
          if (s.final || s.stopped) return
          const t = office.policy(rid).trust,
            now = office.clock()
          // Avoid polling a remote authority unnecessarily while waiting for a fixed time.
          if (
            s.receipt.opened &&
            !s.cancellation &&
            (now < s.receipt.R[12] || (s.posted && !s.J && now < targetAt(s.receipt.R[14])))
          )
            return
          await office.reconcile(rid, boardLink(t.origins.board))
        }
        status.delete(rid)
      } catch (err) {
        const message = err.cause?.code ? '远端暂不可用，将重试原记录' : err.message
        if (status.get(rid) !== message) report({ role, rid, message })
        status.set(rid, message)
      }
    })()
    active.set(rid, job)
    try {
      await job
    } finally {
      active.delete(rid)
    }
  }
  const run = () => {
    for (const s of office.db.all(isBoard ? 'entry/' : 'room/')) {
      const rid = isBoard ? s.bundle.trust.rid : s.rid
      if (!active.has(rid)) void dispatch(rid)
    }
  }
  const endpoint = (ctx) =>
    isBoard
      ? boardEndpoint(office, ctx)
      : registryEndpoint(office, ctx, (rid) => {
          if (onAction) onAction(rid)
          if (tickMs) void dispatch(rid)
        })
  const http = await listen({ port, origin, endpoint, limit: isBoard ? 3 * 1024 * 1024 : 16384 })
  const timer = tickMs ? setInterval(run, tickMs) : null
  if (tickMs) run()
  return {
    ...http,
    dispatch,
    status,
    close: async () => {
      clearInterval(timer)
      await http.close()
      await Promise.allSettled(active.values())
    },
  }
}
