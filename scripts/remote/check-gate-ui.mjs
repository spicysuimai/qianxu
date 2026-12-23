// Explicit --online-url creates a single, clearly named test room. No secret logs or snapshots.
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
const root = process.argv[2] || 'http://127.0.0.1:4332/'
const target = new URL(root)
assert(target.protocol === 'https:' || target.hostname === '127.0.0.1')
const ex = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
].find((x) => x && existsSync(x))
const b = await chromium.launch({ executablePath: ex, headless: true })
let step = 'start',
  errors = 0
const show = (p, t) => p.getByText(t, { exact: false }).first().waitFor({ state: 'visible', timeout: 15000 })
const tap = (p, t) => p.getByText(t, { exact: true }).last().click({ timeout: 10500 })
const input = (p, n) => p.locator('input[aria-label="' + n + '"],[aria-label="' + n + '"] input').last()
async function device(mobile = true) {
  const page = await b.newPage({
    locale: 'zh-CN',
    viewport: mobile ? { width: 375, height: 812 } : { width: 1366, height: 768 },
    reducedMotion: 'reduce',
    isMobile: mobile,
    hasTouch: mobile,
  })
  page.setDefaultTimeout(12000)
  page.on('pageerror', () => {
    errors++
  })
  return page
}
try {
  const [host, a, c] = await Promise.all([device(false), device(), device()])
  step = 'choose one credential per person'
  await host.goto(root)
  await tap(host, '发起抽签')
  await input(host, '活动名称').fill('签序 · 持码验收')
  await tap(host, '一人一码')
  await input(host, '资格码份数').fill('3')
  await tap(host, '5 分钟')
  await tap(host, '预览并发布')
  await show(host, '一人一码 · 3 份资格')
  step = 'confirm ticket policy and publish'
  await tap(host, '确认发布')
  await show(host, '我是发起人')
  const invite = host.url()
  assert(invite.startsWith(root + '#/pages/event/index?id='))
  await tap(host, '管理资格码')
  step = 'read host-only code and close'
  await host.locator('.gate-code').first().waitFor({ state: 'visible' })
  const value = (await host.locator('.gate-code').first().innerText()).trim()
  assert(value.length === 27)
  await host.locator('.sheet-head .circle').last().click()
  await Promise.all(
    [a, c].map(async (p) => {
      await p.goto(invite)
      await show(p, '绑定资格码')
      assert(!(await p.getByText('我要报名', { exact: true }).isVisible()))
      await input(p, '本场资格码').fill(value)
      assert(!p.url().includes(value))
    })
  )
  step = 'bind once'
  await tap(a, '绑定资格码')
  await show(a, '资格已绑定')
  await tap(a, '我要报名')
  await tap(a, '确认报名')
  await show(a, '我的票号')
  const ticket = await a.locator('.real-stub .real-number').last().innerText()
  assert(ticket.trim() === 'QX-001')
  step = 'second device denied'
  await tap(c, '绑定资格码')
  await show(c, '该码已绑定')
  assert(!(await c.getByText('我的票号', { exact: true }).isVisible()))
  step = 'owner-only view'
  await host.reload()
  await show(host, '1 人报名')
  await tap(host, '管理资格码')
  await show(host, '1 / 3 已绑定')
  assert(!(await host.locator('.sheet').innerText()).includes(value))
  step = 'export private recovery key'
  await a.goto(root)
  await a.reload()
  await tap(a, '我的身份与换机')
  await tap(a, '查看个人恢复码')
  const transfer = (await a.locator('.secret').innerText()).trim()
  assert(transfer.startsWith('QX1-'))
  step = 'restore same identity on second device'
  await tap(c, '我的身份与换机')
  await input(c, '个人恢复码').fill(transfer)
  await Promise.all([c.waitForNavigation({ waitUntil: 'domcontentloaded' }), tap(c, '恢复身份并刷新')])
  await show(c, '我的票号')
  assert((await c.locator('.real-stub .real-number').last().innerText()).trim() === ticket.trim())
  assert(!(await c.getByText('我要报名', { exact: true }).isVisible()))
  assert.equal(c.url(), invite)
  assert.equal(errors, 0)
  console.log(
    'PASS • one code, two independent mobile contexts • second claim refused • private identity restored • one original ticket'
  )
} catch (e) {
  console.error('FAIL', step, e.name, errors, 'page errors')
  process.exitCode = 1
} finally {
  await b.close()
}
