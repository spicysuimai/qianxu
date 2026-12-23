/** Headless end-to-end walk using the exact campus pages, isolated sessions,
 * actual cloud business code, an in-memory DB and a recorded signed beacon. */
import { chromium } from 'playwright-core'
import { createHash } from 'node:crypto'
import { replay } from '../tools/daily/verify.mjs'
import { start } from '../server/index.mjs'
import { CloudDouble } from '../tests/support/cloud.mjs'
import daily from '../uniCloud-aliyun/cloudfunctions/qx-daily/service.js'
import { resolve, join } from 'node:path'
import { readFileSync, mkdirSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
const folder = resolve('.local/daily-ui')
mkdirSync(folder, { recursive: true })
const live = JSON.parse(readFileSync('tests/support/daily-round.json'))
const target = 1692803367000 + (live.round - 1) * 3000
let now = target - 17 * 60000
const clock = () => now
const provider = async (r) => {
  assert.equal(r, live.round)
  return live
}
const db = new CloudDouble()
const app = await start({
  port: 0,
  staticDir: resolve('.local/campus-tests/unbound/h5'),
  dataDir: ':memory:',
  enableTrial: false,
  trustDir: null,
})
const url = 'http://127.0.0.1:' + app.address().port
const exe = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p))
const browser = await chromium.launch({ executablePath: exe })
const faults = [],
  calls = []
const label = (p, name) => p.getByText(name, { exact: true }).last()
const tap = (p, name) => label(p, name).click({ timeout: 6000 })
const txt = (p) => p.locator('body').innerText()
const waitFor = async (p, needle) => {
  await p.waitForFunction((n) => document.body.innerText.includes(n), needle, { timeout: 7000 })
}
const snap = async (p, name) => {
  await wait(330)
  await p.screenshot({ path: join(folder, name + '.png') })
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  assert(overflow < 2, name + ' body overflow ' + overflow)
}
let last
const show = async (p, name) => {
  last = p
  await snap(p, name)
}
let lost = true
async function person(uid, start = '') {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'reduce',
  })
  const p = await ctx.newPage()
  last = p
  p.setDefaultTimeout(6200)
  p.on('pageerror', (e) => faults.push(e.message.slice(0, 150)))
  await p.route('**/*', (route) => {
    const u = route.request().url()
    if (!u.startsWith(url + '/') || u.includes('/api/')) {
      faults.push(u.slice(0, 80))
      return route.abort()
    }
    return route.continue()
  })
  await p.clock.setFixedTime(new Date(now))
  await p.exposeFunction('dailyBackend', async (object, method, token, args) => {
    calls.push([uid, method])
    const user = uid && token === uid ? { uid } : null
    const result = await daily.reply(async () => {
      assert.equal(object, 'qx-daily')
      switch (method) {
        case 'account':
          return daily.account(user)
        case 'mine':
          return daily.mine(db, user, args[0], clock)
        case 'create':
          return daily.create(db, user, args[0], clock)
        case 'act':
          return daily.act(db, user, args[0], clock)
        case 'getRoom':
          return daily.getRoom(db, user, args[0], clock, provider)
        case 'getProof':
          return daily.getProof(db, args[0], clock, provider)
        default:
          throw Error(method)
      }
    })
    if (method === 'create' && lost && !result.errCode) {
      lost = false
      throw Error('lost response after commit')
    }
    return result
  })
  await p.addInitScript((token) => {
    if (token) localStorage.setItem('uni_id_token', token)
    window.fixtureCloud = {
      importObject: (object) =>
        new Proxy(
          {},
          {
            get:
              (_, method) =>
              async (...args) => {
                const answer = await window.dailyBackend(
                  object,
                  method,
                  localStorage.getItem('uni_id_token'),
                  args
                )
                if (answer.errCode)
                  throw Object.assign(new Error(answer.errMsg), { detail: answer, code: answer.errCode })
                return answer
              },
          }
        ),
    }
  }, uid)
  await p.goto(url + '/' + start)
  return p
}
async function entry(p, name, val) {
  await p
    .locator(
      'input[aria-label="' +
        name +
        '"],[aria-label="' +
        name +
        '"] input,textarea[aria-label="' +
        name +
        '"],[aria-label="' +
        name +
        '"] textarea'
    )
    .last()
    .fill(val)
}
async function publicExport(p, id, stage) {
  const label = stage === 'roster' ? '导出公开名单' : '导出公开结果'
  const [file] = await Promise.all([p.waitForEvent('download'), tap(p, label)])
  const data = readFileSync(await file.path())
  const digest = createHash('sha256').update(data).digest('hex')
  const name = id + '-' + stage + '-' + digest + '.json'
  assert.equal(file.suggestedFilename(), name)
  const doc = JSON.parse(data)
  assert.equal(doc.id, id)
  assert.equal(doc.certified, false)
  assert(!/"(?:uid|pass|account|receipt|openid|token)"\s*:/.test(data.toString()))
  return doc
}
async function resize(p, prefix) {
  for (const width of [320, 375, 430, 980]) {
    await p.setViewportSize({ width, height: 850 })
    await snap(p, prefix + '-' + width)
  }
  await p.setViewportSize({ width: 390, height: 844 })
}
try {
  const host = await person('owner')
  await waitFor(host, '发起抽签')
  await show(host, '01-hall')
  await resize(host, 'hall')
  await tap(host, '发起抽签')
  await waitFor(host, '这次抽什么？')
  await entry(host, '活动名称', '周六羽毛球 · 双打练习')
  await entry(host, '地点', '风雨球馆 · 二号场')
  await show(host, '02-create')
  await tap(host, '预览并发布')
  await waitFor(host, '发布前确认')
  await show(host, '03-preview')
  await tap(host, '确认发布')
  await waitFor(host, '上次发布还未确认')
  await tap(host, '查询并继续原请求')
  await waitFor(host, '我是发起人')
  assert.equal(db.rows('daily-rooms').size, 1)
  const [id] = db.rows('daily-rooms').keys()
  const link = '#/pages/event/index?id=' + id
  assert(host.url().endsWith(link))
  await show(host, '04-host')
  await tap(host, '分享活动')
  await waitFor(host, '复制邀请链接')
  assert(!(await txt(host)).includes('核销码：'))
  await show(host, '05-share')
  await host.locator('.sheet-head .circle').click()
  const guest = await person('', link)
  await waitFor(guest, '我要报名')
  assert(!(await txt(guest)).includes('我的票号'))
  await show(guest, '06-guest')
  await resize(guest, 'guest')
  const members = []
  for (const who of ['one', 'two', 'three']) {
    const p = await person(who, link)
    members.push(p)
    await tap(p, '我要报名')
    await tap(p, '确认报名')
    await waitFor(p, '我的票号')
    if (who === 'one') {
      await show(p, '07-ticket')
      await tap(p, '撤回报名')
      await tap(p, '确认撤回')
      await waitFor(p, '恢复原票')
      await tap(p, '恢复原票')
      await tap(p, '确认报名')
      await waitFor(p, '我的票号')
      assert((await txt(p)).includes('QX-001'))
    }
  }
  const refresh = async (p) => {
    last = p
    await p.clock.setFixedTime(new Date(now))
    await p.locator('[aria-label="刷新活动"]').first().click()
  }
  now = target - 120000
  await daily.due(db, clock, provider)
  await refresh(members[0])
  await waitFor(members[0], '名单已封存')
  await show(members[0], '08-sealed')
  await tap(members[0], '核对并保存名单')
  await waitFor(members[0], '名单已核对')
  await tap(members[0], '在本机留存封存名单')
  await waitFor(members[0], '已留存')
  await show(members[0], '09-saved')
  // A guest can keep a second, unauthenticated copy of each public snapshot.
  // Isolate downloads from the synthetic clocks driving the actors' actions.
  const reader = await person('', '#/pages/verify/index?id=' + id)
  await waitFor(reader, '名单已核对')
  const before = await publicExport(reader, id, 'roster')
  assert.equal(replay(before).order, undefined)
  now = target + 1000
  await daily.due(db, clock, provider)
  const state = (await daily.getRoom(db, null, id, clock, provider)).value
  const personFor = (x) => members[Number(x.split('-')[1]) - 1]
  const [win, next] = state.order.map(personFor)
  await tap(members[0], '重新检查')
  await waitFor(members[0], '信标、原始排名与所附变更一致')
  await waitFor(members[0], '本机留存的旧材料')
  await show(members[0], '10-replay')
  await tap(reader, '重新检查')
  await waitFor(reader, '信标、原始排名与所附变更一致')
  const drawn = await publicExport(reader, id, 'result-0')
  assert.deepEqual(replay(drawn, before).order, state.order)
  await resize(members[0], 'proof')
  await tap(members[0], '查看活动票根')
  for (const p of members) {
    await waitFor(p, '活动票根')
    await refresh(p)
    await waitFor(p, '公开结果')
  }
  await show(win, '11-won')
  await show(next, '12-wait')
  await tap(win, '放弃名额')
  await tap(win, '确认放弃')
  await waitFor(win, '已放弃')
  await refresh(next)
  await waitFor(next, '已递补中签')
  await show(next, '13-promoted')
  await tap(reader, '重新检查')
  await waitFor(reader, '含 1 笔权益变更')
  const after = await publicExport(reader, id, 'result-1')
  const verified = replay(after, drawn)
  assert.deepEqual(verified.holders, [state.order[1]])
  assert.deepEqual(verified.order, replay(drawn, before).order)
  console.log('Export | three separate public downloads, file hashes, private field checks and offline replay passed')
  await tap(next, '出示核销码')
  const pass = (await next.locator('.sheet .real-number').innerText()).replace(/\s/g, '')
  assert.match(pass, /^[A-F0-9]{12}$/)
  await next.locator('.sheet-head .circle').click()
  await refresh(host)
  await waitFor(host, '现场核销')
  await tap(host, '现场核销')
  await entry(host, '核销码', pass === '000000000000' ? '111111111111' : '000000000000')
  await tap(host, '确认核销')
  await waitFor(host, '此码无效或已不再持席')
  await tap(host, '现场核销')
  await entry(host, '核销码', pass)
  await tap(host, '确认核销')
  await waitFor(host, '已核销 1 / 1')
  await show(host, '14-checkin')
  await refresh(next)
  await waitFor(next, '已核销')
  assert(!(await txt(next)).includes('放弃名额'))
  await refresh(guest)
  await waitFor(guest, '公开结果')
  assert(!(await txt(guest)).includes(pass))
  await guest.goto(url + '/#/pages/home/index')
  await waitFor(guest, '发起抽签')
  await tap(guest, '输入活动编号')
  await entry(guest, '完整活动编号', id)
  await tap(guest, '打开活动')
  await waitFor(guest, '公开结果')
  assert.deepEqual(faults, [])
  assert(!calls.some(([, name]) => ['advance', 'simulate', 'loginFake', 'reroll'].includes(name)))
  console.log(
    'Dual-mode app | 1 host + 3 distinct participant sessions + anonymous guests, lost response, withdraw and restore, timer, portable beacon check, promotion, private redemption, invite and five widths passed.'
  )
} catch (e) {
  console.log('errors', faults.slice(-5), 'calls', calls.slice(-6))
  if (last) {
    console.log('route', last.url().slice(-80), (await txt(last)).slice(0, 590))
    await last.screenshot({ path: join(folder, 'fault.png') })
  }
  throw e
} finally {
  await browser.close()
  app.closeAllConnections()
  await new Promise((done) => app.close(done))
}
