#!/usr/bin/env node
/** Administrative CLI. The issuing keys are unlocked only on their own device.
 * The public API has no routes to enroll officers, issue tickets as staff,
 * approve exceptions, change the schedule, or choose a random source. */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { stdin, stderr } from 'node:process'
import { createInterface } from 'node:readline/promises'
import { check, encode, hash, isId, roleOf } from '../server/proof-core.mjs'
import { parseProofJSON } from '../server/parser.mjs'
import { openVault, createVault, random } from './vault.mjs'
import { Books } from './db.mjs'
import { makePolicy, admit, approve, checkPolicy } from './policy.mjs'
import { Registrar, codeHash } from './registry.mjs'
import { Board } from './board.mjs'
import { serveOffice } from './services.mjs'
import { boardLink } from './http.mjs'
import { verifierHash } from '../tools/verify/control.mjs'
const usage = `签序 · 分权管理
  init 目录 registry|board|authority demo|live 保管代号
  compose 公开配置.json 新的输出目录
  approve 机构目录 policy.json 分权记录摘要 新核准文件.json
  pin 本机目录 policy.json 外部配置指纹 [机构公钥 核准文件.json]
  issue 登记目录 主体名册.json 新私有凭据文件.json
  register 登记目录 资源编号 私有凭据文件.json
  serve 本机目录 端口 [外部来源]
  appeals 登记目录 资源编号
  resolve 登记目录 资源编号 异议序号
  deliver 登记目录 资源编号 已核对本人代号 票号
  manifest
所有密钥只在本机口令提示后解锁。正式场只能从机构授权的 HTTPS 入口提供服务。`

function load(path) {
  return parseProofJSON(readFileSync(path))
}
function save(path, obj) {
  writeFileSync(path, encode(obj), { flag: 'wx', mode: 0o600, flush: true })
}
async function prompt(hidden = true) {
  if (!stdin.isTTY) {
    // Noninteractive service startup accepts one local pipe or protected FD.
    if (process.env.QX_LOCAL_STDIN !== '1') throw Error('请在本机终端输入口令')
    return readFileSync(0, 'utf8').replace(/\r?\n$/, '')
  }
  const rl = createInterface({ input: stdin, output: stderr, terminal: true })
  const write = rl._writeToOutput
  if (hidden) rl._writeToOutput = () => {}
  stderr.write('本机密钥口令（输入不回显） ')
  try {
    return await rl.question('')
  } finally {
    rl._writeToOutput = write
    rl.close()
    stderr.write('\n')
  }
}

async function main() {
  const [cmd, path, ...args] = process.argv.slice(2)
  if (cmd === 'manifest') {
    console.log(verifierHash())
    return
  }
  if (!cmd || cmd === '--help') {
    console.log(usage)
    return
  }
  check(path, '缺少输入目录或文件')
  if (cmd === 'compose') {
    const input = load(path)
    const policy = makePolicy(input)
    const out = resolve(args[0])
    mkdirSync(out, { recursive: true })
    save(join(out, 'policy.json'), policy)
    save(join(out, 'trust.json'), policy.trust)
    console.log(
      '核对编号',
      policy.trust.rid,
      '\n受信指纹',
      checkPolicy(policy),
      '\n工具指纹',
      policy.trust.toolHash
    )
    return
  }
  const dir = resolve(path)
  const init = cmd === 'init'
  check(init || existsSync(join(dir, 'vault.json')), '缺少原始密钥，请检查保管目录')
  if (init)
    check(
      ['board', 'registry', 'authority'].includes(args[0]) &&
        ['demo', 'live'].includes(args[1]) &&
        isId(args[2]) &&
        !existsSync(join(dir, 'office.sqlite')),
      '初始化角色、环境、代号或保管目录无效'
    )
  const pw = await prompt()
  if (init && stdin.isTTY) {
    stderr.write('请重复输入。')
    check(pw === (await prompt()), '两次口令不一致')
  }
  const key = init
    ? createVault(dir, { role: args[0], env: args[1], holder: args[2] }, pw)
    : openVault(dir, pw)
  const db = new Books(dir, key.card, { init })
  let running = false
  try {
    const { role, env } = key.card
    if (init) {
      console.log('仅分发公钥卡', join(dir, 'card.json'))
      return
    }
    if (cmd === 'approve') {
      check(role === 'authority' && env === 'live', '需使用外部审核机构正式密钥')
      const policy = load(args[0])
      const authorization = approve(key, policy, args[1])
      const stored = db.write(Date.now, () => {
        const id = 'approval/' + policy.trust.rid
        const old = db.get(id)
        if (old) {
          check(
            old.message[2] === authorization.message[2] && old.message[5] === args[1],
            '机构已经核准另一版本'
          )
          return old
        }
        return db.add(id, authorization)
      })
      save(args[2], stored)
      console.log('已签发核准凭证', policy.trust.rid)
      return
    }
    check(['registry', 'board'].includes(role), '该密钥不能启动登记或公告服务')
    if (cmd === 'pin') {
      const [file, fingerprint, authorityKey, approvalFile] = args
      const policy = load(file)
      console.log(
        '预置完成',
        admit(db, key.card, policy, {
          fingerprint,
          authorityKey,
          approval: approvalFile ? load(approvalFile) : null,
        })
      )
      return
    }
    const office = role === 'board' ? new Board(db, key) : new Registrar(db, key)
    if (cmd === 'serve') {
      const [address, publicOrigin] = args,
        port = Number(address)
      check(Number.isInteger(port) && port >= 1024 && port <= 65535, '端口无效')
      const origin = publicOrigin || 'http://127.0.0.1:' + port
      check(
        db.all('policy/').every((p) => p.trust.origins[role] === origin),
        '本机来源与预先锁定的渠道不符'
      )
      const app = await serveOffice(office, { port, origin, report: (e) => console.warn(e.rid, e.message) })
      console.log('独立服务已启动', role, app.origin)
      running = true
      let stopping = false
      const finish = async () => {
        if (stopping) return
        stopping = true
        await app.close()
        db.close()
      }
      process.once('SIGINT', finish)
      process.once('SIGTERM', finish)
      return
    }
    check(role === 'registry', '不是登记方操作')
    if (cmd === 'issue') {
      const accounts = load(args[0])
      check(Array.isArray(accounts) && accounts.length > 0 && accounts.length <= 10000, '名册数量无效')
      const codes = accounts.map((row) => {
        check(isId(row.subject) && ['student', 'host'].includes(row.role), '资格代号或身份无效')
        return { subject: row.subject, role: row.role, code: random() }
      })
      save(args[1], codes)
      console.log('已写入私有凭据。请逐人独立交付，禁止发送完整名册。')
      return
    }
    const rid = args[0]
    check(isId(rid), '缺活动编号')
    if (cmd === 'register') {
      const accounts = load(args[1]).map(({ subject, role, code }) => ({
        subject,
        role,
        credential: codeHash(code),
      }))
      office.provision(rid, accounts)
      await office.reconcile(rid, boardLink(office.policy(rid).trust.origins.board))
      console.log('首次登记已签收', rid)
    } else if (cmd === 'appeals') {
      console.log(
        JSON.stringify(
          office
            .get(rid)
            .reviews.map(({ at, index, ticket, resolution, note }) => ({
              at,
              index,
              ticket,
              resolution,
              note,
            })),
          null,
          2
        )
      )
    } else if (cmd === 'resolve') {
      console.log(office.resolveAppeal(rid, Number(args[1])))
    } else if (cmd === 'deliver') {
      const proof = await boardLink(office.policy(rid).trust.origins.board).archive(rid, 'bundle')
      console.log(JSON.stringify(office.redeem(rid, args[1], args[2], proof)))
    } else throw Error(usage)
  } finally {
    if (!running) db.close()
  }
}
main().catch((e) => {
  console.error(String(e.message).slice(0, 700))
  process.exitCode = 1
})
