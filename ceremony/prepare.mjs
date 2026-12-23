#!/usr/bin/env node
/** Assemble public configuration locally. No vault or network access. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { roles } from './chain.mjs'
import { makePolicy, checkPolicy, slots } from './policy.mjs'
import { reviewControl, verifierHash } from '../tools/verify/control.mjs'
import { parseProofJSON } from '../server/parser.mjs'
import { check, targetAt, roundFor } from '../server/proof-core.mjs'

const guide =
  '生成草稿　node ceremony/prepare.mjs template demo|live event.json\n合并公钥　node ceremony/prepare.mjs assemble event.json cards public.json\n预览配置　node ceremony/prepare.mjs preview policy.json\n只读入口　node ceremony/prepare.mjs share policy.json 外部指纹 机构公钥 approval.json 活动编号.pin.json'
const read = (path) => parseProofJSON(readFileSync(path))
const save = (file, value, pretty) =>
  writeFileSync(file, JSON.stringify(value, null, pretty ? 2 : 0), { mode: 0o600, flag: 'wx', flush: true })
const show = (t) => new Date(t + 28800000).toISOString().slice(0, 19) + '+08:00'
function preview(policy) {
  const { trust: t, mandate: m } = policy
  const T = checkPolicy(policy)
  check(t.toolHash === verifierHash(), '复算工具与登记指纹不符')
  console.log(m.title, m.unit, m.site, m.purpose)
  console.log(
    '资格',
    m.eligibility,
    '\n资源原号',
    m.slot,
    '\n系列',
    m.series,
    m.mode === 'equal' ? '等权' : '未中补偿',
    '名额',
    m.seats
  )
  console.log('渠道', t.origins)
  console.log('登记编号', t.rid, '\n完整指纹', T, '\n工具指纹', t.toolHash)
  console.table(roles.map((role) => ({ role, holder: t.holders[role], publicKey: t.keys[role] })))
  for (const [i, name] of slots.entries())
    console.log(
      ['开放报名', '报名截止', '异议截止', '签认截止', '计划开奖', '递补截止', '实际开始'][i],
      show(m[name])
    )
  console.log(
    '固定原轮',
    roundFor(m.plan),
    show(targetAt(m.plan)),
    '\n签认提前量',
    (targetAt(m.plan) - m.bind) / 1000,
    '秒'
  )
  return T
}
function time(text) {
  if (Number.isSafeInteger(text)) return text
  check(
    typeof text === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+08:00$/.test(text) &&
      Number.isFinite(Date.parse(text)) &&
      show(Date.parse(text)) === text,
    '请严格使用北京时间 yyyy-mm-ddThh:mm:ss+08:00'
  )
  return Date.parse(text)
}
function main() {
  const [action, a, b, c, d, e] = process.argv.slice(2)
  if (action === 'template') {
    check(a === 'demo' || a === 'live', guide)
    const external = a === 'live'
    const origins = external
      ? { registry: 'https://register.example.org', board: 'https://records.example.org' }
      : { registry: 'http://127.0.0.1:4323', board: 'http://127.0.0.1:4324' }
    const base = Math.ceil(Date.now() / 60000) * 60000
    const schedule = external ? [1440, 2880, 2940, 3000, 3010, 3140, 4320] : [15, 30, 40, 60, 62, 70, 90]
    const mandate = {
      unit: 'studio',
      slot: 'replace-with-physical-id',
      site: '校园工坊 102',
      purpose: '蓝晒体验',
      title: '蓝晒工作坊',
      eligibility: '由独立登记方核准的参与者',
      series: 'cyanotype',
      cover: 'fern',
      mode: 'equal',
      seats: 10,
    }
    slots.forEach((key, i) => (mandate[key] = show(base + schedule[i] * 60000)))
    save(b, { env: a, origins, mandate }, true)
    return
  }
  if (action === 'assemble') {
    const event = read(a)
    const cards = roles.map((role) => read(join(b, role + '.json')))
    const m = event.mandate
    check(m.slot !== 'replace-with-physical-id', '请先填写由登记方唯一分配的实体编号')
    for (const k of slots) m[k] = time(m[k])
    if (event.retainUntil) event.retainUntil = time(event.retainUntil)
    const publicData = { ...event, cards, validFrom: Date.now() }
    const policy = makePolicy(publicData)
    preview(policy)
    save(c, publicData)
    return
  }
  if (action === 'preview') return preview(read(a))
  if (action === 'share') {
    const policy = read(a),
      {
        trust,
        mandate: { open },
      } = policy
    check(preview(policy) === b, '外部配置指纹不符')
    const item = { trust, rid: trust.rid, open, fingerprint: b, authorityKey: c, approval: read(d) }
    check(reviewControl(trust, open, item) && e.endsWith('.pin.json'), '预核准或只读文件名不符')
    save(e, item)
    return
  }
  console.log(guide)
}
try {
  main()
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
