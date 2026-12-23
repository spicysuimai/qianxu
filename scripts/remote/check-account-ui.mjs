// Only run with an explicit address on a deployment you own. Creates a test account and a one-seat draw.
import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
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
const out = '.local/account-' + new Date().toISOString().replace(/[:.]/g, '-')
mkdirSync(out, { recursive: true })
const username = 'demo_' + randomBytes(5).toString('hex'),
  password = randomBytes(19).toString('hex')
const show = (p, t, wait = 18000) =>
  p.getByText(t, { exact: false }).first().waitFor({ state: 'visible', timeout: wait })
const tap = (p, t) => p.getByText(t, { exact: true }).last().click({ timeout: 15000 })
const fill = (p, n, v) =>
  p
    .locator('input[aria-label="' + n + '"],[aria-label="' + n + '"] input')
    .last()
    .fill(v)
async function device(mobile = true) {
  const page = await b.newPage({
    locale: 'zh-CN',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
    isMobile: mobile,
    hasTouch: mobile,
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(16000)
  page.on('pageerror', () => {
    errors++
  })
  return page
}
async function shot(p, n) {
  await p.waitForTimeout(450)
  assert(!(await p.locator('body').innerText()).includes(password))
  assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
  await p.screenshot({
    path: out + '/' + n + '.png',
    animations: 'disabled',
    mask: [p.locator('input[type=password]:not(:placeholder-shown)')],
  })
}
async function enter(p, reg = false) {
  await tap(p, '登录 / 注册')
  await show(p, '登录签序账号')
  if (reg) {
    await shot(p, '01-login')
    await tap(p, '注册账号')
    await show(p, '注册签序账号')
    await shot(p, '02-register')
  }
  await fill(p, '用户名', username)
  await fill(p, '密码', password)
  if (reg) await fill(p, '确认密码', password)
  await tap(p, reg ? '注册并登录' : '登录')
  await show(p, '退出登录', 24000)
  await show(p, username)
}
let current
try {
  const [a, c, g] = await Promise.all([device(false), device(), device()])
  current = a
  step = 'register'
  console.log('Screenshots', out)
  await a.goto(root)
  await show(a, '发起抽签')
  await shot(a, '00-home')
  await enter(a, true)
  await show(a, '发起抽签')
  await shot(a, '03-account')
  step = 'create as account'
  await tap(a, '发起抽签')
  await fill(a, '活动名称', '签序 · 账号同步测试')
  await tap(a, '5 分钟')
  await tap(a, '预览并发布')
  await tap(a, '确认发布')
  await show(a, '我是发起人')
  const invite = a.url()
  assert(invite.startsWith(root + '#/pages/event/index?id='))
  current = c
  step = 'join as separate guest'
  await g.goto(invite)
  await tap(g, '我要报名')
  await tap(g, '确认报名')
  await show(g, 'QX-001')
  console.log('PASS • registered, created, joined in another browser')
  step = 'same account in another browser'
  await c.goto(root)
  await enter(c)
  await show(c, '签序 · 账号同步测试')
  await shot(c, '04-synced')
  await c.goto(invite)
  await show(c, '我是发起人')
  await show(c, '1 人报名')
  await c.reload()
  await show(c, '我是发起人')
  await shot(c, '05-host')
  console.log('PASS • second browser sees the same history and host rights after reload')
  step = 'logout returns to guest'
  await tap(c, '退出登录')
  await show(c, '登录 / 注册')
  await show(c, '我要报名')
  assert(!(await c.getByText('我是发起人', { exact: true }).isVisible()))
  await a.reload()
  await show(a, '我是发起人')
  await tap(a, '退出登录')
  await show(a, '登录 / 注册')
  assert.equal(errors, 0)
  console.log('PASS • logout switches to guest without ending the first session; both sessions signed out')
} catch (e) {
  const body = await current
    ?.locator('body')
    .innerText({ timeout: 2000 })
    .catch(() => '')
  const hints = [
    '暂时无法',
    '暂时未收到',
    '输入',
    '用户名或密码',
    '重试',
    '账号已',
    '操作过于频繁',
    '已注册',
    '我的签',
    '签厅',
    '登录 / 注册',
    '退出登录',
    '我是发起人',
    '暂无',
  ].filter((t) => body?.includes(t))
  console.error(
    'FAILED',
    step,
    e.name,
    errors,
    hints,
    String(e.stack).match(/check-account-ui.mjs:(\d+)/)?.[1]
  )
  process.exitCode = 1
} finally {
  await b.close()
}
