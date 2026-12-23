import { allocate } from './allocation.mjs'
import {
  keysList,
  VERSION,
  check,
  isId,
  isTime,
  isHash,
  digest,
  hash,
  encode,
  network,
  same,
  shape,
  targetAt,
  checkTimes,
  checkTickets,
  checkSignature,
  body,
  move,
} from './proof-core.mjs'

import { networked, trustFields, externalRules, verifyBeaconFile, resourceMeta } from '../ceremony/chain.mjs'
const labels = ['唯一场次与见证', '名单与档位', '随机信标与种子', '中签与候补']
const detail = (label, value) => ({ label, value: String(value) })
const pair = (x) => Array.isArray(x) && x.length === 2 && Array.isArray(x[0])
const when = (x) => new Date(x).toISOString()

export function verifyRegistration(t, r, { opening = false } = {}) {
  const real = networked(t)
  if (real) trustFields(t)
  else {
    shape(t, ['version', 'env', 'rid', 'keys', 'scheme', 'chainHash'], '受信配置')
    check(
      t.version === 2 && t.env === 'demo' && t.scheme === 'demo-ed25519' && isId(t.rid),
      '仅支持 v2 模拟场',
      4
    )
    shape(t.keys, keysList, '公钥角色')
    check(
      Object.values(t.keys).every(isHash) && new Set(Object.values(t.keys)).size === 7,
      '公钥格式异常或角色复用'
    )
  }
  const { P, R, description, opened, registry } = r
  check(Array.isArray(R) && R.length === 19 && R[0] === t.rid && R[1] === t.env, '凭证属于其他场次或环境', 4)
  check(
    isId(R[2]) && typeof description === 'string' && R[3] === digest(description) && R[4] === hash(t),
    '公示或信任配置指纹不符'
  )
  check(
    Number.isInteger(R[5]) && R[5] > 0 && R[5] <= 300 && ['equal', 'care'].includes(R[6]) && isHash(R[9]),
    '名额、模式或历史版本无效'
  )
  check(R[7] === VERSION && R[8] === 'order3', '不支持的规则版本', 4)
  if (real) {
    resourceMeta(t, r)
    externalRules(t, R, opening ? t.validFrom : opened?.[0]?.[3])
    check(
      t.mandate === hash(['qx/mandate/2', description, R[2], R[5], R[6], ...R.slice(10, 17)]),
      '预先核准的实际资源或时点不符'
    )
  } else check(t.chainHash === network(t.keys.beacon) && R[17] === t.chainHash, '模拟信标网络不符')
  checkTimes(R)
  check(
    Array.isArray(P) && isHash(P[3]) && same(P, ['qx/register/2', t.rid, hash(['qx/rules/2', R]), P[3]]),
    '登记内容不匹配'
  )
  checkSignature(t, 'registry', P, registry)
  if (opening) return
  check(pair(opened), '缺少首次登记签收')
  const [msg, proof] = opened
  check(
    msg[2] === 1 &&
      isTime(msg[3]) &&
      msg[3] < R[10] &&
      same(msg, ['qx/open/2', t.rid, 1, msg[3], hash([P, registry])]),
    '首次登记签收过晚或摘要冲突'
  )
  checkSignature(t, 'board', msg, proof)
}

function verifyWitnesses(t, r) {
  check(
    isHash(r.C) && Array.isArray(r.witnesses) && [3, 4].includes(r.witnesses.length),
    '须有 3 至 4 名不同见证人'
  )
  let previous = ''
  for (const proof of r.witnesses) {
    const id = proof?.[0]
    check(Array.isArray(proof) && /^w[1-4]$/.test(id) && id > previous, '重复、无资格或乱序的见证签名')
    checkSignature(t, id, ['qx/witness/2', t.rid, r.C], proof)
    previous = id
  }
  check(pair(r.posted), '缺少完整签收记录')
  const [msg, proof] = r.posted
  check(isTime(msg[3]) && msg[3] >= r.R[12] && msg[3] <= r.R[13], '签收时间超出见证窗口')
  check(same(msg, ['qx/posted/2', t.rid, 2, msg[3], hash(body(r))]), '外部签收内容与封存稿不符')
  checkSignature(t, 'board', msg, proof)
}

export function verifyList(t, r) {
  const { A, P, R, M, C, accepted } = r
  checkTickets(R[6], R[5], M)
  const F = hash(['qx/roster/2', M])
  check(
    Array.isArray(A) &&
      Number.isSafeInteger(A[4]) &&
      A[4] >= M.length &&
      isHash(A[5]) &&
      isHash(A[7]) &&
      same(A, ['qx/accepted/2', t.rid, P[2], P[3], A[4], A[5], R[9], A[7], F, M.length]),
    '受理记录、身份批次或名单摘要不符'
  )
  checkSignature(t, 'registry', A, accepted)
  check(hash(['qx/seal/2', P, A]) === C, '封存承诺与截止签收不符')
  return F
}

function verifyClaim(draw, r, order, J, t) {
  if (networked(t)) {
    const { attestation, ...claim } = draw
    checkSignature(t, 'registry', ['qx/publication/2', t.rid, hash(claim)], attestation)
    draw = claim
  }
  shape(
    draw,
    ['version', 'env', 'rid', 'C', 'J', 'seats', 'rule', 'algorithm', 'round', 'roster', 'seed', 'order'],
    '平台声明'
  )
  const { R, M, P, C } = r
  check(draw.rid === R[0] && draw.env === R[1] && draw.C === C, '平台引用的场次或封存承诺不符')
  check(draw.rule === R[7] && draw.algorithm === R[8] && draw.round === R[18], '平台抽取规则或轮次不符')
  check(draw.seats === R[5], '名额不符 · 应为 ' + R[5] + '，公布 ' + String(draw.seats))
  check(isHash(draw.seed) && hash(['qx/seed/2', R[0], draw.seed]) === P[3], '平台种子副本与承诺冲突')
  check(Array.isArray(draw.roster) && draw.roster.length === M.length, '平台名单人数不符')
  for (let i = 0; i < M.length; i++) {
    if (!same(M[i], draw.roster[i])) {
      const field = M[i][0] === draw.roster[i]?.[0] ? '档位' : '票号'
      throw new Error(
        '名单第 ' +
          (i + 1) +
          ' 项' +
          field +
          '不符 · 应为 ' +
          M[i].join(' / ') +
          '，公布 ' +
          String(draw.roster[i]).slice(0, 32)
      )
    }
  }
  check(Array.isArray(draw.order), '平台顺位格式错误')
  for (let i = 0; i < Math.max(order.length, draw.order.length); i++)
    if (draw.order[i] !== order[i])
      throw new Error(
        '第 ' +
          (i + 1) +
          ' 位不符 · 应为 ' +
          (order[i] ?? '无') +
          '，公布 ' +
          String(draw.order[i] ?? '缺失').slice(0, 32)
      )
  check(draw.J === J, '平台原序摘要不符')
}

export function verifyChanges(c, t, r, order, J) {
  shape(c, ['version', 'events', 'head'], '递补记录')
  const { rid } = t,
    { R } = r
  const state = { seated: order.slice(0, R[5]), waiting: order.slice(R[5]), events: [] }
  check(Array.isArray(c.events) && c.events.length <= order.length && pair(c.head), '递补记录缺失或过长')
  let last = J,
    time = targetAt(R[14])
  const refs = new Set()
  for (const entry of c.events) {
    check(pair(entry), '变更事件格式不符')
    const [msg, proof] = entry
    const [tag, id, j, seq, previous, at, action, ticketId, promotedId, authRef] = msg
    check(
      msg.length === 10 &&
        tag === 'qx/change/2' &&
        id === rid &&
        j === J &&
        seq === state.events.length + 1 &&
        previous === last,
      '递补链断裂 · 第 ' + (state.events.length + 1) + ' 笔'
    )
    check(
      isTime(at) && at >= time && at < R[15] && isHash(authRef) && !refs.has(authRef),
      '递补时点或授权引用无效'
    )
    checkSignature(t, 'registry', msg, proof)
    check(move(state, action, ticketId) === promotedId, '未依原候补顺位递补')
    state.events.push({ seq, action, ticketId, promotedId, at })
    refs.add(authRef)
    last = hash(msg)
    time = at
  }
  const [head, proof] = c.head,
    [, , , seq, , asOf, flag] = head
  check(same(head, ['qx/head/2', rid, J, c.events.length, last, asOf, flag]), '递补进度与所附记录不符')
  check(isTime(asOf) && asOf >= time && [0, 1].includes(flag) && (!flag || asOf >= R[15]), '递补终态时间无效')
  checkSignature(t, 'board', head, proof)
  return {
    ...state,
    status: 'pass',
    summary: (flag ? '终态已核对' : '已核对至 ' + when(asOf)) + ' · ' + seq + ' 笔变更',
    seq,
    asOf,
    final: Boolean(flag),
  }
}

export function verify(bundle, opts = {}) {
  const steps = labels.map((title) => ({ title, status: 'skipped', summary: '未检查', details: [] }))
  const replay = {}
  const report = {
    ok: false,
    code: 4,
    mode: 'demo',
    certified: false,
    steps,
    replay,
    order: [],
    changes: {
      status: 'missing',
      summary: '未核对当前席位',
      seq: 0,
      asOf: null,
      final: false,
      seated: [],
      waiting: [],
      events: [],
    },
  }
  let step = 0
  const set = (status, summary, ...details) => Object.assign(steps[step], { status, summary, details })
  const finish = (code, summary) => Object.assign(report, { ok: code === 8, code, summary })
  try {
    const { trust: t, receipt: r, beacon: b, reveal, draw, changes } = bundle
    const permitted = [
      'trust',
      'receipt',
      'beacon',
      'reveal',
      'draw',
      'changes',
      'commitment',
      'sealHash',
      'round',
      'witnesses',
      'order',
    ]
    check(
      Object.keys(bundle).every((k) => permitted.includes(k)),
      '合并包包含未知字段',
      4
    )
    for (const file of [t, r, b, reveal, draw, changes])
      if (file != null) check(encode(file).length <= 1048576, '材料超过 1 MiB', 4)
    if (!t || !r) {
      set('missing', '缺少受信配置或受理记录')
      return finish(2, steps[0].summary)
    }
    check(r.version === 2, '签收材料版本无效', 4)
    const openFields = ['version', 'description', 'R', 'P', 'registry', 'opened']
    shape(
      r,
      r.C === undefined
        ? r.stop
          ? [...openFields, 'stop']
          : openFields
        : [...openFields, 'C', 'A', 'M', 'accepted', 'witnesses', 'posted'],
      '签收记录'
    )
    const real = networked(t)
    if (real) {
      check(
        Object.keys(bundle).every((k) => permitted.slice(0, 6).includes(k)),
        '实网归档应仅包含原件',
        4
      )
      report.mode = t.env
      report.beaconSource = 'quicknet'
      report.independence =
        t.env === 'live'
          ? '仅核对签名和顺序，外部控制及事前信任请用独立端核实'
          : '实网信标联调，角色独立性未核实'
      report.source = opts.fingerprint ? '另行核对了预置指纹' : '仅核对材料自洽性'
      check(!opts.fingerprint || opts.fingerprint === hash(t), '预先记录的信任指纹不符')
      check(!opts.rid || opts.rid === t.rid, '资源编号不符', 4)
    } else check(!opts.requireQuicknet, '拒绝把模拟信标用于外部场次', 4)
    verifyRegistration(t, r)
    const { P, R, C, M } = r
    for (const [key, value] of Object.entries({
      commitment: P[3],
      round: R[18],
      sealHash: C ?? null,
      witnesses: r.witnesses?.length ?? 0,
    }))
      if (Object.hasOwn(bundle, key)) check(bundle[key] === value, '材料副本与原件不符 · ' + key)
    Object.assign(replay, { G: P[2], S: P[3], round: R[18], targetAt: targetAt(R[14]) })
    if (C === undefined) {
      check(!b && !draw && !changes && !reveal, '未封存却附有后续记录')
      if (r.stop) {
        const [m, s, a] = r.stop,
          [, , , kind, at, why] = m
        check(
          Array.isArray(r.stop) &&
            r.stop.length === 3 &&
            pair(a) &&
            isTime(at) &&
            isHash(why) &&
            (kind === 'cancelled' ? at >= R[10] && at < R[11] : kind === 'failed' && at > R[13]) &&
            same(m, ['qx/stop/2', t.rid, hash(P), kind, at, why]) &&
            isTime(a[0][3]) &&
            a[0][3] >= at &&
            (kind !== 'cancelled' || a[0][3] < R[11]) &&
            same(a[0], ['qx/stopped/2', t.rid, 2, real ? a[0][3] : at, hash([m, s])]),
          '终止原因、时点或场次无效'
        )
        checkSignature(t, 'registry', m, s)
        checkSignature(t, 'board', a[0], a[1])
        set(
          'fail',
          kind === 'failed' ? '见证超时，本场未成立' : '报名截止前已取消',
          detail(real ? '签收时间' : '模拟登记时间', when(at))
        )
        return finish(7, steps[0].summary)
      }
      set(
        'missing',
        real ? '登记已核对，等待见证签认' : '登记已核对，等待模拟见证',
        detail('种子承诺 S', P[3])
      )
      return finish(2, steps[0].summary)
    }
    verifyWitnesses(t, r)
    Object.assign(replay, { C, postedAt: r.posted[0][3], witnesses: r.witnesses.map(([id]) => id) })
    set(
      'pass',
      r.witnesses.length + (real ? ' / 4 份同稿见证签名' : ' / 4 位模拟见证同稿签认'),
      detail('资源', t.rid),
      detail('受信配置 T', R[4]),
      detail('登记时间', when(r.opened[0][3])),
      detail('完整签收', when(replay.postedAt)),
      detail('见证截止', when(R[13])),
      detail('见证人', replay.witnesses.join(' · ')),
      detail('封存承诺 C', C)
    )
    step = 1
    replay.F = verifyList(t, r)
    set(
      'pass',
      M.length + ' 张有效票 · ' + R[5] + ' 席',
      detail('模式', R[6]),
      detail('规则', R[7] + ' / ' + R[8]),
      detail('规则摘要 G', P[2]),
      detail('名单指纹 F', replay.F),
      detail('范围', '仅核对匿名档位，不代替登记方核查私人历史')
    )
    step = 2
    if (!b) {
      set(
        'missing',
        real ? '已封存，等待指定的 Quicknet 轮次' : '已封存，等待预定模拟信标',
        detail('预定轮次', R[18])
      )
      return finish(6, steps[step].summary)
    }
    if (real) verifyBeaconFile(b, R[18])
    else {
      check(b.version === 2, '模拟信标版本无效', 4)
      shape(b, ['version', 'scheme', 'chainHash', 'round', 'signature'], '模拟信标')
      check(b.scheme === t.scheme && b.chainHash === R[17] && b.round === R[18], '模拟信标链或预定轮次不符')
      checkSignature(t, 'beacon', ['qx/demo-beacon/2', R[17], R[18]], ['beacon', b.signature])
    }
    const Z = digest(Buffer.from(b.signature, 'hex')),
      K = hash(['qx/draw/2', C, R[17], R[18], Z])
    Object.assign(replay, { Z, K })
    const info = [
      detail(real ? 'Quicknet 主网' : '模拟网络', b.scheme),
      detail('轮次', b.round),
      detail('信标签名摘要 Z', Z),
      detail('种子承诺 S', P[3]),
      detail('抽取键 K', K),
    ]
    if (!reveal) set('missing', real ? '原轮信标通过 · 种子未揭示' : '模拟信标通过 · 种子未揭示', ...info)
    else {
      try {
        shape(reveal, ['version', 'rid', 'C', 'seed'], '揭示')
        check(
          reveal.version === 2 &&
            reveal.rid === t.rid &&
            reveal.C === C &&
            isHash(reveal.seed) &&
            hash(['qx/seed/2', t.rid, reveal.seed]) === P[3],
          '种子原文与封存承诺冲突'
        )
        set(
          'pass',
          real ? 'Quicknet 原轮签名与种子承诺一致' : '模拟信标与种子承诺一致',
          ...info,
          detail('已揭示原文', reveal.seed)
        )
      } catch (error) {
        set('fail', error.message, ...info)
      }
    }
    step = 3
    const result = allocate({
      tickets: M.map(([ticketId, tier]) => ({ ticketId, tier })),
      seats: R[5],
      mode: R[6],
      key: K,
    })
    const { order } = result
    const J = hash(['qx/order/2', t.rid, C, K, R[5], order])
    Object.assign(replay, result, { J })
    report.order = order
    const orderInfo = [detail('公分母 D', result.D), detail('起点 U', result.U), detail('全序摘要 J', J)]
    if (!draw) set('missing', '应有顺位已重建，缺平台声明', ...orderInfo)
    else {
      try {
        check(draw.version === 2, '平台声明版本无效')
        verifyClaim(draw, r, order, J, t)
        if (Object.hasOwn(bundle, 'order')) check(same(bundle.order, order), '包内排名副本与应有顺位不符')
        const k = Math.min(order.length, R[5])
        set('pass', '逐位一致 · ' + k + ' 人中签，' + (M.length - k) + ' 人候补', ...orderInfo)
      } catch (error) {
        set('fail', error.message, ...orderInfo)
      }
    }
    if (changes) {
      try {
        check(changes.version === 2, '变更版本无效')
        report.changes = verifyChanges(changes, t, r, order, J)
      } catch (error) {
        Object.assign(report.changes, { status: 'fail', summary: error.message })
      }
    }
    const conflict = steps.find((s) => s.status === 'fail'),
      missing = steps.find((s) => s.status === 'missing')
    if (conflict) return finish(3, conflict.summary)
    if (missing) return finish(2, missing.summary)
    if (report.changes.status === 'fail') return finish(5, report.changes.summary)
    if (real && t.env === 'live') return finish(2, '原序一致 · 请另行核对外部控制和事前信任')
    return finish(8, real ? '实网联调 · 未认证外部独立性' : '模拟见证 · 仅供演示')
  } catch (error) {
    set('fail', error.message)
    return finish([2, 3, 4, 5, 6, 7].includes(error.code) ? error.code : 3, error.message)
  }
}
