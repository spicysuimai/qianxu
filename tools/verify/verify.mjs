#!/usr/bin/env node
/** Independently implemented v2 transcript checker for offline and Quicknet events.
 * Does not execute, import or fetch application code. See README.md. */
import { createHash, verify as checkEd25519 } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { verifyQuicknet, chainHash as quickHash, chainPublic } from './quicknet.mjs'
import { reviewControl, verifierHash } from './control.mjs'
import { allocate } from './order.mjs'
import { load, files } from './reader.mjs'

const sha = (x) => createHash('sha256').update(x).digest('hex')
const h = (list) => sha(JSON.stringify(list))
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const hex = (x, len = 64) => typeof x === 'string' && x.length === len && /^[a-f0-9]+$/.test(x)
const label = (x) => typeof x === 'string' && /^[a-z0-9-]{1,64}$/.test(x)
const count = (n) => Number.isSafeInteger(n) && n >= 0
const ms = (n) => count(n) && n <= 8640000000000000
const names = ['registry', 'board', 'w1', 'w2', 'w3', 'w4', 'beacon']
const fail = (reason, code = 3) => {
  throw Object.assign(new Error(reason), { code })
}
const must = (condition, reason, code) => {
  if (!condition) fail(reason, code)
}
function obj(item, keys) {
  must(
    item &&
      !Array.isArray(item) &&
      typeof item === 'object' &&
      eq(Object.keys(item).sort(), keys.split(' ').sort()),
    '文件字段不完整或含未知字段'
  )
}
const pair = (x) => Array.isArray(x) && x.length === 2
const role = (id) => (id[0] === 'w' ? 'witness' : id)

export function validateSignature(keys, id, value, sig) {
  must(pair(sig) && sig[0] === id && hex(sig[1], 128) && names.includes(id), '签名格式错误 · ' + id)
  // The 12-byte DER prefix denotes an Ed25519 SubjectPublicKeyInfo.
  const publicKey = Buffer.from('302a300506032b6570032100' + keys[id], 'hex')
  const message = Buffer.from(JSON.stringify(['qx/sign/2', role(id), id, value]))
  const ok = checkEd25519(
    null,
    message,
    { key: publicKey, type: 'spki', format: 'der' },
    Buffer.from(sig[1], 'hex')
  )
  must(ok, '签名无效 · ' + id)
}

function verifyReceipts(bundle, replay, options, checkingDraft = false) {
  const { trust: t, receipt: r } = bundle
  if (!t || !r) fail('缺受信配置或签收记录', 2)
  const real = t.scheme === 'bls-unchained-g1-rfc9380'
  if (real) {
    obj(
      t,
      'version env rid keys holders escrow scheme chainHash beaconKey genesisMs periodMs rule order origins validFrom retainUntil toolHash mandate'
    )
    must(
      t.version === 2 &&
        r.version === 2 &&
        (t.env === 'live' || t.env === 'demo') &&
        label(t.rid) &&
        t.rid.startsWith(t.env === 'demo' ? 'try-' : 'live-') &&
        t.rule === 'focus8-v3' &&
        t.order === 'order3',
      '未知协议、规则或环境',
      4
    )
    must(
      t.chainHash === quickHash &&
        t.beaconKey === chainPublic &&
        t.genesisMs === 1692803367000 &&
        t.periodMs === 3000,
      '未知网络或链参数不符'
    )
    obj(t.keys, 'registry board w1 w2 w3 w4')
    obj(t.holders, 'registry board w1 w2 w3 w4')
    obj(t.escrow, 'w1 w2 w3 w4')
    obj(t.origins, 'registry board')
    const pub = Object.values(t.keys).concat(Object.values(t.escrow))
    must(
      pub.every((k) => hex(k) && k !== '0'.repeat(64)) &&
        new Set(pub).size === 10 &&
        Object.values(t.holders).every(label) &&
        new Set(Object.values(t.holders)).size === 6,
      '密钥或角色复用'
    )
    must(
      t.origins.registry !== t.origins.board &&
        Object.values(t.origins).every((s) => {
          const u = new URL(s)
          return (
            u.origin === s &&
            (u.protocol === 'https:' ||
              (t.env === 'demo' &&
                u.protocol === 'http:' &&
                ['127.0.0.1', '[::1]', 'localhost'].includes(u.hostname)))
          )
        }),
      '披露的独立入口不合规'
    )
    must(
      [t.mandate, t.toolHash].every((v) => hex(v) && v !== '0'.repeat(64)) &&
        ms(t.validFrom) &&
        ms(t.retainUntil),
      '工具或配置有效期不符'
    )
    must(!options.rid || options.rid.toLowerCase() === t.rid, '活动编号不符', 4)
  } else {
    obj(t, 'version env rid keys scheme chainHash')
    must(
      t.version === 2 && t.env === 'demo' && r.version === 2 && t.scheme === 'demo-ed25519',
      '仅支持 v2 教学模拟材料',
      4
    )
    const { keys, rid, chainHash: simChain } = t
    obj(keys, names.join(' '))
    must(label(rid) && (!options.rid || options.rid.toLowerCase() === rid), '活动编号不符', 4)
    must(names.every((id) => hex(keys[id])) && new Set(Object.values(keys)).size === 7, '身份公钥重复或无效')
    must(h(['qx/demo-network/2', keys.beacon]) === simChain, '模拟链与预置公钥冲突')
    must(!options.approval && !options.authorityKey, '不接受为模拟场提供外部授权')
  }
  const { keys, rid, chainHash } = t
  const basic = 'version R P registry opened description'
  obj(
    r,
    checkingDraft
      ? basic + ' A C M accepted'
      : r.C === undefined
        ? basic + (r.stop ? ' stop' : '')
        : basic + ' A C M accepted witnesses posted'
  )
  const { R, P, registry, opened, description, A, C, M, accepted, witnesses, posted } = r
  must(Array.isArray(R) && R.length === 19 && R[0] === rid && R[1] === t.env, '凭证属于其他活动或环境', 4)
  const [
    ,
    ,
    series,
    D,
    T,
    seats,
    mode,
    version,
    order,
    hist,
    open,
    close,
    review,
    bind,
    plan,
    settle,
    start,
    chain,
    round,
  ] = R
  must(typeof description === 'string' && sha(description) === D && hex(hist), '公示或历史批次无效')
  if (real) {
    const d = JSON.parse(description)
    must(
      Array.isArray(d) &&
        d.length === 7 &&
        d.every(
          (x) =>
            typeof x === 'string' &&
            x.length > 0 &&
            x.trim() === x &&
            x.length <= 320 &&
            !/[\u0000-\u001f\u007f]/.test(x)
        ) &&
        ['fern', 'sea', 'print'].includes(d[6]) &&
        label(d[2]) &&
        label(d[5]) &&
        JSON.stringify(d) === description &&
        (t.env === 'demo' ? 'try-' : 'live-') + h(['qx/resource/2', d[2], d[5]]).slice(0, 24) === rid,
      '公示与独立资源编号不符'
    )
    must(start < t.retainUntil && opened?.[0]?.[3] >= t.validFrom, '签收或存档超期')
    must(h(t) === T, '信任配置应按原始紧凑文件提供')
    must(
      h([
        'qx/mandate/2',
        description,
        series,
        seats,
        mode,
        open,
        close,
        review,
        bind,
        plan,
        settle,
        start,
      ]) === t.mandate,
      '核准事项与实际公告、名额或时点不符'
    )
  }
  must(T === (options.T ?? h(t)) && (!options.fingerprint || T === options.fingerprint), '受信配置指纹不匹配')
  must(
    label(series) && count(seats) && seats > 0 && seats <= 300 && ['equal', 'care'].includes(mode),
    '活动参数无效'
  )
  must(version === 'focus8-v3' && order === 'order3', '未知规则版本', 4)
  const times = [open, close, review, bind, plan, settle, start]
  must(times.every((x, i) => ms(x) && (!i || x > times[i - 1])) && plan >= 1692803367000, '活动时间不合法')
  const expected = 1 + Math.floor((plan - 1692803367000 + 2999) / 3000)
  const targetAt = 1692803367000 + (expected - 1) * 3000
  must(
    chain === chainHash &&
      round === expected &&
      targetAt >= bind + (t.env === 'live' ? 300000 : 30000) &&
      targetAt < settle,
    '轮次或见证窗口无效'
  )
  const G = h(['qx/rules/2', R]),
    S = P?.[3]
  must(hex(S) && eq(P, ['qx/register/2', rid, G, S]), '登记参数被替换')
  validateSignature(keys, 'registry', P, registry)
  must(
    pair(opened) &&
      ms(opened[0][3]) &&
      opened[0][3] < open &&
      eq(opened[0], ['qx/open/2', rid, 1, opened[0][3], h([P, registry])]),
    '首次登记凭证无效'
  )
  validateSignature(keys, 'board', ...opened)
  Object.assign(replay, { G, S, T, round, targetAt, registeredAt: opened[0][3] })
  if (C === undefined) {
    must(!bundle.draw && !bundle.beacon && !bundle.reveal && !bundle.changes, '缺封存但附有后续材料')
    if (r.stop) {
      const [event, sign, board] = r.stop,
        kind = event[3],
        time = event[4]
      must(
        Array.isArray(r.stop) &&
          r.stop.length === 3 &&
          pair(board) &&
          ms(time) &&
          hex(event[5]) &&
          ((kind === 'failed' && time > bind) || (kind === 'cancelled' && open <= time && time < close)) &&
          eq(event, ['qx/stop/2', rid, h(P), kind, time, event[5]]) &&
          ms(board[0][3]) &&
          board[0][3] >= time &&
          (kind !== 'cancelled' || board[0][3] < close) &&
          eq(board[0], ['qx/stopped/2', rid, 2, real ? board[0][3] : time, h([event, sign])]),
        '终止证据不符'
      )
      validateSignature(keys, 'registry', event, sign)
      validateSignature(keys, 'board', ...board)
      fail(kind === 'failed' ? '见证未按时完成，本场未成立' : '报名结束前已取消', 7)
    }
    fail('已登记，未附最终封存', 2)
  }
  must(Array.isArray(M) && M.length <= 300 && hex(C), '名单或封存格式错误')
  for (let i = 0; i < M.length; i++) {
    const item = M[i]
    must(
      pair(item) &&
        typeof item[0] === 'string' &&
        /^QX-\d{3}$/.test(item[0]) &&
        item[0] > 'QX-000' &&
        item[0] <= 'QX-300' &&
        (!i || M[i - 1][0] < item[0]),
      '名单不规范'
    )
    const allowed = mode === 'equal' ? ['E'] : ['N', 'R', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6']
    if (mode === 'care' && seats * 10 <= M.length) allowed.push('M', 'S', 'P')
    must(allowed.includes(item[1]), '档位不适用 · ' + item[0])
  }
  const F = h(['qx/roster/2', M])
  must(
    Array.isArray(A) &&
      count(A[4]) &&
      A[4] >= M.length &&
      hex(A[5]) &&
      hex(A[7]) &&
      eq(A, ['qx/accepted/2', rid, G, S, A[4], A[5], hist, A[7], F, M.length]),
    '名单与受理证明不符'
  )
  validateSignature(keys, 'registry', A, accepted)
  must(C === h(['qx/seal/2', P, A]), '封存承诺不符')
  if (checkingDraft) {
    Object.assign(replay, { F, C })
    return
  }
  must(Array.isArray(witnesses) && witnesses.length >= 3 && witnesses.length <= 4, '见证人数不符')
  const seen = []
  for (const proof of witnesses) {
    const id = proof[0]
    must(['w1', 'w2', 'w3', 'w4'].includes(id) && id > (seen.at(-1) ?? ''), '重复见证或角色错误')
    validateSignature(keys, id, ['qx/witness/2', rid, C], proof)
    seen.push(id)
  }
  must(pair(posted), '缺少事前签收')
  const postedAt = posted[0][3],
    B = [P, registry, opened, R, A, accepted, M, C, witnesses]
  must(
    ms(postedAt) &&
      postedAt >= review &&
      postedAt <= bind &&
      eq(posted[0], ['qx/posted/2', rid, 2, postedAt, h(B)]),
    '签收内容或时间冲突'
  )
  validateSignature(keys, 'board', ...posted)
  Object.assign(replay, { F, C, witnesses: seen, postedAt })
  for (const [key, value] of Object.entries({ commitment: S, sealHash: C, round, witnesses: seen.length })) {
    if (Object.hasOwn(bundle, key)) must(bundle[key] === value, '包内摘要副本冲突 · ' + key)
  }
}

function claim(bundle, replay) {
  const {
    receipt: { R, M },
  } = bundle
  let d = bundle.draw
  if (!d) return '未附平台声明'
  if (bundle.trust.scheme !== 'demo-ed25519') {
    const { attestation, ...declaration } = d
    validateSignature(
      bundle.trust.keys,
      'registry',
      ['qx/publication/2', bundle.trust.rid, h(declaration)],
      attestation
    )
    d = declaration
  }
  obj(d, 'version env rid C J seats rule algorithm round roster seed order')
  const [rid, env, , , , seats, , rule, algorithm] = R
  for (const [key, value] of Object.entries({
    version: 2,
    rid,
    env,
    C: replay.C,
    seats,
    rule,
    algorithm,
    round: replay.round,
    J: replay.J,
  }))
    must(d[key] === value, '平台声明冲突 · ' + key)
  must(hex(d.seed) && h(['qx/seed/2', rid, d.seed]) === replay.S, '平台种子冲突')
  for (const [key, list] of [
    ['roster', M],
    ['order', replay.order],
  ]) {
    must(Array.isArray(d[key]) && d[key].length === list.length, key + ' 数量不符')
    for (let i = 0; i < list.length; i++)
      must(
        eq(d[key][i], list[i]),
        key + ' 第 ' + (i + 1) + ' 项应为 ' + String(list[i]) + '，公布 ' + String(d[key][i]).slice(0, 32)
      )
  }
  if (Object.hasOwn(bundle, 'order')) must(eq(bundle.order, replay.order), '包内排名副本冲突')
}

function changes(bundle, replay) {
  const {
    trust: { rid, keys },
    receipt: { R },
    changes: c,
  } = bundle
  obj(c, 'version events head')
  const { J, order } = replay,
    seats = R[5],
    settle = R[15]
  must(
    c.version === 2 && Array.isArray(c.events) && c.events.length <= order.length && pair(c.head),
    '变更记录不合法'
  )
  const holding = new Set(order.slice(0, seats)),
    waiting = new Set(order.slice(seats)),
    auth = new Set()
  let atLeast = replay.targetAt,
    last = J,
    i = 0
  for (const event of c.events) {
    must(pair(event), '无效事件')
    const [m, proof] = event
    const [, , , , , at, action, id, promoted, ref] = m
    i++
    must(
      eq(m, ['qx/change/2', rid, J, i, last, at, action, id, promoted, ref]) &&
        ms(at) &&
        at >= atLeast &&
        at < settle &&
        hex(ref) &&
        !auth.has(ref),
      '变更授权或链序不符 · ' + i
    )
    validateSignature(keys, 'registry', m, proof)
    if (action === 'release') {
      must(holding.delete(id), '放弃者未持席')
      const next = waiting.values().next().value ?? ''
      must(promoted === next, '未优先递补首位候补者')
      if (next) {
        waiting.delete(next)
        holding.add(next)
      }
    } else must(action === 'leave' && promoted === '' && waiting.delete(id), '退出候补者无效')
    last = h(m)
    atLeast = at
    auth.add(ref)
  }
  const [head, proof] = c.head,
    [, , , , , asOf, final] = head
  must(
    eq(head, ['qx/head/2', rid, J, i, last, asOf, final]) &&
      ms(asOf) &&
      asOf >= atLeast &&
      (final === 0 || (final === 1 && asOf >= settle)),
    '变更尾部不完整或进度无效'
  )
  validateSignature(keys, 'board', head, proof)
  return {
    seq: i,
    asOf,
    final: final === 1,
    seated: [...holding],
    waiting: [...waiting],
    status: final ? (bundle.trust.env === 'live' ? '所供终态已核对' : '模拟终态') : '仅核对至所附时点',
  }
}

export function reviewDraft(trust, receipt, options) {
  const replay = {}
  must(
    options.fingerprint && options.rid && trust?.scheme === 'bls-unchained-g1-rfc9380' && receipt?.C,
    '须先提供站外固定的编号、指纹与完整待签稿'
  )
  verifyReceipts({ trust, receipt }, replay, options, true)
  must(trust.toolHash === verifierHash(), '独立工具与预先公开的指纹不符')
  if (trust.env === 'live')
    must(reviewControl(trust, receipt.R[10], options), '缺少机构签署的正式事前核准证明')
  return replay
}

export function inspect(bundle, options = {}) {
  const replay = {}
  const report = {
    mode: 'demo',
    certified: false,
    independence: '本机模拟见证和信标，不提供外部独立性证明',
    source: options.fingerprint ? '核对外部给定的配置指纹' : '仅校验所附教学材料',
    replay,
  }
  const done = (code, summary) => Object.assign(report, { code, summary, ok: code === 8 || code === 0 })
  try {
    const allowed = files.concat('commitment', 'sealHash', 'order', 'round', 'witnesses')
    must(!options.fingerprint || hex(options.fingerprint), '外部指纹格式无效', 4)
    must(
      !options.rid || (typeof options.rid === 'string' && label(options.rid.toLowerCase())),
      '外部编号格式无效',
      4
    )
    if (bundle.trust?.scheme === 'bls-unchained-g1-rfc9380')
      must(
        Object.keys(bundle).every((key) => files.includes(key)),
        '实网归档应仅包含原件',
        4
      )
    must(
      Object.keys(bundle).every((k) => allowed.includes(k)),
      '合并包包含未知字段',
      4
    )
    for (const name of files)
      if (bundle[name] != null)
        must(Buffer.byteLength(JSON.stringify(bundle[name])) <= 1048576, '材料超过限制', 4)
    const real = bundle.trust?.scheme === 'bls-unchained-g1-rfc9380'
    if (real)
      Object.assign(report, {
        mode: bundle.trust.env,
        beaconSource: 'quicknet',
        independence: '外部人员及控制关系未核实',
        source: options.fingerprint ? '已提供外部指纹，待比对' : '仅材料自洽，缺外部指纹',
      })
    verifyReceipts(bundle, replay, options)
    let approval = false
    if (real) {
      report.toolMatches = verifierHash() === bundle.trust.toolHash
      if (options.fingerprint) report.source = '已比对另行提供的配置指纹'
      if (!report.toolMatches) report.toolNotice = '复核版本与当时登记版本不同，请另行比对受信的历史工具'
      approval = reviewControl(bundle.trust, bundle.receipt.R[10], options)
      if (approval) report.independence = '已核对外部机构的事前分权审核签名，实际分管仍依赖该机构'
    }
    const {
      beacon: b,
      receipt: { M, R },
      trust: { keys, chainHash, rid },
      reveal: r,
    } = bundle
    const { C, round } = replay
    if (!b) return done(6, real ? '已封存，等待指定 Quicknet 签名' : '已封存，等待原轮模拟信标')
    obj(b, 'version scheme chainHash round signature')
    if (real) {
      const { version, ...file } = b
      must(version === 2, '信标版本不符', 4)
      verifyQuicknet(round, file)
    } else {
      must(
        b.version === 2 && b.scheme === 'demo-ed25519' && b.chainHash === chainHash && b.round === round,
        '模拟信标轮次或链错误'
      )
      validateSignature(keys, 'beacon', ['qx/demo-beacon/2', chainHash, round], ['beacon', b.signature])
    }
    const Z = sha(Buffer.from(b.signature, 'hex')),
      K = h(['qx/draw/2', C, chainHash, round, Z])
    const computed = allocate({
      tickets: M.map(([ticketId, tier]) => ({ ticketId, tier })),
      mode: R[6],
      seats: R[5],
      key: K,
    })
    Object.assign(replay, { Z, K, ...computed, J: h(['qx/order/2', rid, C, K, R[5], computed.order]) })
    if (options.trace) {
      const index = computed.order.indexOf(options.trace)
      report.trace =
        index === -1
          ? { ticketId: options.trace, status: '未在名单' }
          : {
              ...computed.intervals.find((x) => x.ticketId === options.trace),
              rank: index + 1,
              poolIndex: computed.pool.indexOf(options.trace),
              result: index < R[5] ? '中签' : '候补第 ' + (index + 1 - R[5]) + ' 位',
            }
    }
    let conflict = ''
    report.reveal = '未揭示'
    if (r) {
      try {
        obj(r, 'version rid seed C')
        must(
          r.version === 2 &&
            r.rid === rid &&
            r.C === C &&
            hex(r.seed) &&
            replay.S === h(['qx/seed/2', rid, r.seed]),
          '揭示原文与承诺不符'
        )
        report.reveal = '揭示通过'
      } catch (e) {
        report.reveal = conflict = e.message
      }
    }
    try {
      report.claim = claim(bundle, replay) ?? '逐位一致'
    } catch (e) {
      report.claim = e.message
      conflict ||= e.message
    }
    if (bundle.changes) {
      try {
        report.changes = changes(bundle, replay)
      } catch (e) {
        report.changes = { error: e.message }
      }
    } else report.changes = { status: '未附变更进度，不能认定当前权益' }
    if (conflict) return done(3, conflict)
    if (!r || !bundle.draw) return done(2, '已重建顺位，缺少种子揭示或平台声明')
    if (report.changes.error) return done(5, report.changes.error)
    if (real && bundle.trust.env === 'live') {
      if (!approval || !report.toolMatches) return done(2, '已重建并核对原序，缺独立机构事前审核凭据')
      report.certified = true
      return done(0, '正式原序与外部审核材料一致，实际持席以最新有效记录为准')
    }
    return done(8, real ? '真实 Quicknet 联调原序一致，未认证外部独立性' : '模拟场原始顺位一致')
  } catch (e) {
    return done(Number.isInteger(e.code) ? e.code : 3, e.message)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let result
  try {
    const { bundle, options } = load(process.argv.slice(2))
    result = inspect(bundle, options)
  } catch (error) {
    result = { code: 4, summary: error.message, ok: false, certified: false }
  }
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  process.exitCode = result.code
}
