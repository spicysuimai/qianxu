import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createVault, openVault, random } from '../../ceremony/vault.mjs'
import { Books } from '../../ceremony/db.mjs'
import { listen, asset, constant, boardLink } from '../../ceremony/http.mjs'
import { check, isHash, isId } from '../../server/proof-core.mjs'
import { parseProofJSON } from '../../server/parser.mjs'
import { Witness } from './signer.mjs'
import { verifierHash } from '../verify/control.mjs'

export async function startWitness({ dir, port = 0, ttl = 600000, clock = Date.now, env }) {
  const token = random()
  const exists = () => existsSync(join(dir, 'vault.json'))
  const codeHash = verifierHash()
  let active = null,
    busy = false,
    last = Date.now(),
    nextAttempt = 0,
    bad = 0
  function lock() {
    active?.witness.db.close()
    active = null
  }
  const idle = setInterval(() => {
    if (!busy && active && Date.now() - last > ttl) lock()
  }, 10000)
  idle.unref()
  const http = await listen({
    port,
    limit: 6 * 1024 * 1024,
    async endpoint({ path, res, readOnly, auth, body }) {
      if (readOnly) {
        const files = ['/site.css', '/witness.js', '/mark.png', '/fern.jpg']
        if (path === '/') return asset(res, 'witness.html')
        if (files.includes(path)) return asset(res, path.slice(1))
        check(false, '没有这个页面', 404)
      }
      check(constant(auth, token), '请通过本机见证端启动入口进入', 403)
      check(!busy, '上一步仍在处理', 409)
      if (active && Date.now() - last > ttl) lock()
      busy = true
      last = Date.now()
      try {
        if (path === '/status')
          return {
            exists: exists(),
            env: env ?? null,
            toolHash: codeHash,
            card: active?.witness.key.card ?? null,
          }
        if (path === '/lock') {
          lock()
          return { locked: true }
        }
        if (path === '/init' || path === '/unlock') {
          check(!active, '请先锁定当前密钥')
          check(last >= nextAttempt, '请稍后再尝试解锁', 429)
          const init = path === '/init'
          check(init !== exists(), '本机密钥状态有变化，请刷新')
          if (init) {
            check(!env || body.env === env, '请使用对应环境的启动入口')
            check(
              /^w[1-4]$/.test(body.role) && isId(body.holder) && ['demo', 'live'].includes(body.env),
              '请核对独立保管代号、角色及环境'
            )
            check(!existsSync(join(dir, 'office.sqlite')), '该目录有原始见证簿，不允许重置')
          }
          let key
          try {
            key = init ? createVault(dir, body, body.password) : openVault(dir, body.password)
            bad = 0
          } catch (e) {
            nextAttempt = Date.now() + Math.min(30000, 250 * 2 ** Math.min(7, bad++))
            throw e
          }
          check(!env || key.card.env === env, '此目录属于另一环境，请核对启动入口')
          check(/^w[1-4]$/.test(key.card.role), '此处仅能加载单个见证人的专属密钥')
          active = { witness: new Witness(new Books(dir, key.card, { init }), key, clock) }
          return { card: key.card }
        }
        check(active, '本机会话已锁定，请重新解锁', 403)
        const w = active.witness
        if (path === '/review') {
          active.pending = null
          const packet = parseProofJSON(Buffer.from(body.packet, 'utf8'))
          const { fingerprint, rid, authorityKey } = body
          check(isId(rid) && isHash(fingerprint), '先从独立渠道核对完整编号和指纹')
          const anchors = { fingerprint, rid }
          if (packet.trust.env === 'live') {
            check(
              isHash(authorityKey) && typeof body.approval === 'string' && body.approval,
              '正式签认必须独立提供机构核准文件和公钥'
            )
            Object.assign(anchors, {
              authorityKey,
              approval: parseProofJSON(Buffer.from(body.approval, 'utf8')),
            })
          }
          const view = await w.review(packet, anchors)
          const reviewId = random()
          active.pending = { reviewId, packet, anchors, view }
          return { view, reviewId }
        }
        if (path === '/sign') {
          const q = active.pending
          check(q && constant(q.reviewId, body.reviewId), '请重新导入并逐项核对本次文件')
          const link = boardLink(q.view.board)
          const result = await w.sign(q.packet, q.anchors, { suffix: body.suffix, checks: body.checks }, link)
          active.completed = { result, link }
          active.pending = null
          return result
        }
        if (path === '/submit') {
          const q = active.completed
          check(q && q.result.rid === body.rid && q.result.C === body.C, '本次签认尚未完成')
          const response = await q.link.witness(body.rid, q.result)
          return { status: response.status, signers: response.signers, postedAt: response.postedAt }
        }
        if (path === '/reveal') {
          check(isId(body.rid), '请输入原资源编号')
          return w.reveal(body.rid, parseProofJSON(Buffer.from(body.beacon, 'utf8')))
        }
        check(false, '不支持的操作', 404)
      } finally {
        busy = false
        last = Date.now()
      }
    },
  })
  return {
    ...http,
    token,
    url: http.origin + '/#' + token,
    close: async () => {
      clearInterval(idle)
      await http.close()
      lock()
    },
  }
}
