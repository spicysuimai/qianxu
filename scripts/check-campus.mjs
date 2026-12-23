/** Isolated Edge browser + a local provider double. Nothing here is part of the released build. */
import { chromium } from 'playwright-core'
import { start } from '../server/index.mjs'
import { CloudDouble } from '../tests/support/cloud.mjs'
import { field } from '../tests/support/field.mjs'
import service from '../uniCloud-aliyun/cloudfunctions/qx-campus/projection.js'
import { resolve } from 'node:path'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

const server = await start({
  port: 0,
  staticDir: resolve('.local/campus-tests/unbound/h5'),
  dataDir: ':memory:',
  enableTrial: false,
  trustDir: null,
})
const browser = await chromium.launch({
  executablePath: [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((v) => v && existsSync(v)),
})
const endpoint = 'http://127.0.0.1:' + server.address().port
const dir = resolve('.local/campus-tests/checks')
mkdirSync(dir, { recursive: true })
const base = Date.now() - 7000
const f = field({
  env: 'live',
  base,
  mandate: {
    close: base + 120000,
    review: base + 142000,
    bind: base + 190000,
    plan: base + 496000,
    settle: base + 605000,
    start: base + 660000,
  },
})
const { rid, m, anchors } = f
const db = new CloudDouble()
const pin = { trust: f.policy.trust, rid, open: m.open, ...anchors }
const row = { _id: rid, pin: JSON.stringify(pin), revision: 0, nextAt: 0, status: 'NEW' }
db.rows('pins').set(rid, row)
f.register()
f.set(m.open + 100)
const faults = [],
  calls = [],
  issues = []
const open = await service.synchronize(db, row, Date.now(), (_, key) => f.nodes.board.archive(rid, key))
assert.equal(open, 'UPDATED')
try {
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2.5,
    locale: 'zh-CN',
  })
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => issues.push(e.message.slice(0, 155)))
  await p.route('**/*', (route) => {
    const url = route.request().url()
    if (!url.startsWith(endpoint + '/') || url.includes('/api/')) {
      faults.push(url.split('?')[0].slice(0, 55))
      return route.abort()
    }
    return route.continue()
  })
  let lost = true,
    lag = false
  await p.exposeFunction('testCall', async (method, token, args) => {
    calls.push(method)
    const session =
      token === 'actor-one'
        ? { uid: 'first' }
        : token === 'actor-two'
          ? { uid: 'second', role: ['qx-host'] }
          : null
    if (lag && method === 'getMine') await delay(380)
    const data = await service.reply(async () => {
      if (['getPublic', 'listPublic', 'getFile'].includes(method)) return service[method](db, ...args)
      if (method === 'account') return session ? { host: !!session.role } : service.fail('AUTH_REQUIRED')
      if (method === 'getCommand') return service.getCommand(db, session, args[0])
      if (method === 'getMine' || method === 'getNotices')
        return service.personal(db, session, method === 'getNotices', args[0])
      if (service.actionList.includes(method)) return service.intent(db, session, method, args[0])
      throw Error('unhandled method')
    })
    if (method === 'join' && lost) {
      lost = false
      throw Error('simulated unavailable response')
    }
    return data
  })
  await p.addInitScript(() => {
    window.fixtureCloud = {
      importObject(name) {
        if (name === 'qx-daily')
          return {
            account: async () => ({ errCode: 0, scope: 'isolated-' + localStorage.getItem('uni_id_token') }),
          }
        if (name !== 'qx-campus') throw Error('unapproved mock')
        return new Proxy(
          {},
          {
            get:
              (_, method) =>
              (...args) =>
                window.testCall(method, localStorage.getItem('uni_id_token'), args),
          }
        )
      },
    }
  })
  const label = (name) => p.getByText(name, { exact: true }).last()
  const tap = async (name) => label(name).click()
  const has = async (s) => assert((await p.locator('body').innerText()).includes(s), '缺少 ' + s)
  const switchTo = async (name) => p.evaluate((s) => localStorage.setItem('uni_id_token', s), name)
  await p.goto(endpoint + `/#/pages/quick/index?id=${rid}`)
  await label(m.title).waitFor()
  assert.equal(await p.getByText('开始实网联调').count(), 0)
  await tap('我的办理记录')
  await has('请使用已登录的校园网页')
  await p.locator('.sheet-head .circle').last().click()
  await switchTo('actor-one')
  await tap('我的办理记录')
  await tap('本人报名')
  assert.equal(await p.getByText('申请取消活动').count(), 0)
  await tap('确认记录意向')
  await label('查询原请求并重试').waitFor()
  await has('未收到完整回复')
  await tap('查询原请求并重试')
  await label('本人报名 · 已记下意向').waitFor()
  assert.equal(calls.filter((x) => x === 'join').length, 1)
  assert.equal(db.rows('commands').size, 1)
  assert.equal(db.rows('notices').size, 1)
  assert.equal(f.nodes.registry.view(rid).roster?.length || 0, 0)
  await tap('查原请求')
  const key = [...db.rows('commands').values()][0].requestId
  await p.getByText(key, { exact: false }).last().waitFor()
  for (const w of [320, 375, 390, 430, 1250]) {
    await p.setViewportSize({ width: w, height: 850 })
    await delay(100)
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  }
  await p.locator('.sheet-head .circle').last().click()
  lag = true
  await tap('我的办理记录')
  await delay(90)
  await switchTo('actor-two')
  await delay(600)
  assert.equal(await p.locator('.sheet').count(), 0)
  lag = false
  await tap('我的办理记录')
  await label('申请取消活动').waitFor()
  assert(!(await p.locator('body').innerText()).includes(key))
  await p.locator('.sheet-head .circle').last().click()
  // A full registration is authorized only at the independently controlled registry.
  // The client imports a signed, scoped statement and never sends it to the cloud.
  await p.setViewportSize({ width: 390, height: 844 })
  await switchTo('actor-one')
  await p.reload()
  await label('导入查签凭条').waitFor()
  f.act(f.users[0])
  const statement = () => f.nodes.registry.view(rid, f.users[0]).personal.slip
  const validSlip = statement()
  assert.match(validSlip, /^QXS2\./)
  assert(!validSlip.includes(f.users[0]))
  const useSlip = async (raw, open = true) => {
    if (open) await tap('导入查签凭条')
    await p.locator('.sheet textarea').last().fill(raw)
    await tap('在本机核对并保存')
  }
  await useSlip(validSlip.replace('QX-001', 'QX-002'))
  await p.waitForFunction(() => document.body.innerText.includes('签名不符'))
  await useSlip(validSlip.replace(rid, 'live-' + '1'.repeat(24)), false)
  await p.waitForFunction(() => document.body.innerText.includes('签名不符'))
  await useSlip(validSlip, false)
  await label('QX-001').waitFor()
  await p.evaluate(() => window.scrollTo(0, 0))
  await delay(2150)
  await p.screenshot({ path: resolve(dir, 'signed-slip.png') })
  f.act(f.users[0], 'withdraw')
  const withdrawn = statement()
  await useSlip(withdrawn)
  await p.waitForFunction(() => document.body.innerText.includes('办理撤回'))
  await useSlip(validSlip)
  await p.waitForFunction(() => document.body.innerText.includes('已有更晚的记录'))
  await p.locator('.sheet-head .circle').last().click()
  await switchTo('actor-two')
  await p.reload()
  await label('导入查签凭条').waitFor()
  await delay(160)
  assert(!(await p.locator('body').innerText()).includes('办理撤回'))
  await p.evaluate(() => localStorage.setItem('qx3:project', 'true'))
  await p.reload()
  await label(m.title).waitFor()
  assert.equal(await label('我的办理记录').count(), 0)
  assert.equal(await label('前往登记处报名').count(), 0)
  await p.goto(endpoint + '/?entrance=live#/pages/create/index?kind=live')
  await tap('关闭投屏')
  await label(m.title).waitFor()
  await tap('发起人如何申请独立见证？')
  await label('整理申请材料').waitFor()
  await delay(420)
  await p.screenshot({ path: resolve(dir, 'independent.png') })
  await tap('整理申请材料')
  await label('申请材料 · 交给登记方').waitFor()
  assert.deepEqual(faults, [])
  assert.deepEqual(issues, [])
  console.log(
    'campus UI (local double) | visitor / student / host, lost reply recovery, stale session blocked, signed slip import, withdrawal and rollback rejection, projection privacy, five widths passed'
  )
} finally {
  if (issues.length || faults.length) console.log({ issues, faults })
  await browser.close()
  server.closeAllConnections()
  await new Promise((done) => server.close(done))
  f.close()
  rmSync(f.root, { recursive: true, force: true, maxRetries: 3 })
}
