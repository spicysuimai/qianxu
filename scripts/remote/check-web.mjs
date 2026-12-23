/**
 * Real-browser acceptance for the hosted H5 app. This creates one visible test
 * event at the supplied site. No API calls, mocked time, storage injection or
 * accounts from the operator's normal browser profile. --online also draws.
 *   node scripts/remote/check-web.mjs [URL] [--online]
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import QrCode from 'qrcode-reader'
import png from 'pngjs'
import { parseStrict } from '../../tools/verify/reader.mjs'
import { replay } from '../../tools/daily/verify.mjs'

const args = process.argv.slice(2)
const online = args.includes('--online')
const sites = args.filter((arg) => arg !== '--online')
if (sites.length > 1 || sites.some((s) => s.startsWith('-'))) {
  throw Error('Usage: node scripts/remote/check-web.mjs [URL] [--online]')
}
const url = URL.parse(sites[0] || process.env.QX_WEB_URL || 'http://127.0.0.1:4332/')
if (!url || url.username || url.password || url.search || url.hash || !['/','/qianxu/'].includes(url.pathname) ||
    !(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) {
  throw Error('Provide only the public HTTPS site root or a local preview root')
}
const root = fileURLToPath(new URL('../../', import.meta.url))
const out = join(root, '.local/remote-ui', new Date().toISOString().replace(/[:.]/g, '-'))
const executablePath = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => p && existsSync(p))
assert(executablePath, 'Set BROWSER to the executable path for Edge or Chromium')
const title = '签序联调 · 1 席'
const browser = await chromium.launch({ executablePath, headless: true })
const sessions = []
let step = 'opening the site'
let id = ''
let invite = ''
let pageErrors = 0
let lastStatus = null
let last = null

async function person(width, height, mobile = false) {
  const context = await browser.newContext({
    acceptDownloads: true,
    viewport: { width, height },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    reducedMotion: 'reduce',
    isMobile: mobile,
    hasTouch: mobile,
  })
  sessions.push(context)
  const page = await context.newPage()
  page.setDefaultTimeout(16000)
  page.setDefaultNavigationTimeout(35000)
  page.on('pageerror', () => { pageErrors++ })
  page.on('response', (res) => {
    if (res.status() >= 400 && res.url().startsWith(url.origin + '/')) lastStatus = res.status()
  })
  return page
}
const shown = async (page, text, timeout = 16000) => {
  last = page
  await page.getByText(text, { exact: false }).first().waitFor({ state: 'visible', timeout })
}
const tap = async (page, text) => {
  last = page
  await page.getByText(text, { exact: true }).last().click()
}
const screen = async (page, name) => {
  await wait(360)
  const u = new URL(page.url())
  assert(u.origin === url.origin && u.pathname === url.pathname && !u.search)
  assert(await page.locator('.qx-real').count() > 0)
  assert(!await page.getByText('出示给现场核销人', { exact: true }).isVisible())
  const body = await page.locator('body').innerText()
  assert(!/(?:Bearer |(?:^|\s)[0-9A-F]{4} [0-9A-F]{4} [0-9A-F]{4}(?:\s|$)|回执原文|私有回执)/.test(body))
  await page.screenshot({
    animations: 'disabled', path: join(out, name + '.png'),
    mask: [page.locator('.sheet .real-number, input[type="password"], .sheet input[aria-label="核销码"]')],
  })
  assert(await page.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2))
}
async function event(page) {
  await shown(page, '活动票根')
  await shown(page, title)
  const number = (await page.locator('.small-copy .mono').last().innerText()).trim()
  assert(/^D[A-F0-9]{16}$/.test(number))
  if (!id) id = number
  assert(number === id)
  assert(page.url() === url.href + '#/pages/event/index?id=' + id)
}
async function ticket(page) {
  await shown(page, '我的票号')
  const number = (await page.locator('.real-stub .real-number').last().innerText()).trim()
  assert(/^QX-00[123]$/.test(number))
  return number
}
async function readInvite(host) {
  await tap(host, '分享活动')
  await shown(host, '扫码报名')
  invite = (await host.locator('.web-url').last().innerText()).trim()
  assert(invite === host.url() && invite === url.href + '#/pages/event/index?id=' + id)
  const qr = host.locator('.web-invite-qr').last()
  await qr.waitFor({ state: 'visible' })
  await wait(300)
  const bitmap = png.PNG.sync.read(await qr.screenshot({ animations: 'disabled' }))
  const decoded = await new Promise((resolve) => {
    const decoder = new QrCode()
    decoder.callback = (error, value) => resolve(error ? null : value?.result)
    decoder.decode(bitmap)
  }).catch(() => null)
  if (decoded) assert(decoded === invite)
  else console.warn('QR not decoded by the test reader. Continuing with the displayed invitation URL.')
  await screen(host, '04-invite')
  await host.locator('.sheet-head .circle').last().click()
  await host.locator('.web-url').waitFor({ state: 'hidden' })
  return !!decoded
}
async function exportPublic(page, stage) {
  const text = stage === 'roster' ? '导出公开名单' : '导出公开结果'
  const [dl] = await Promise.all([page.waitForEvent('download'), tap(page, text)])
  try {
    const bytes = readFileSync(await dl.path())
    const digest = createHash('sha256').update(bytes).digest('hex')
    assert(dl.suggestedFilename() === id + '-' + stage + '-' + digest + '.json')
    assert(!/"(?:uid|pass|account|receipt|openid|token|credential|authorization)"\s*:/i.test(bytes.toString()))
    const doc = parseStrict(bytes)
    assert(doc.kind === 'daily' && !doc.certified && doc.id === id && doc.title === title)
    assert(doc.roster.length === 3 && doc.seats === 1 && doc.mode === 'equal')
    assert(doc.close - doc.open >= 30000 && doc.close - doc.open < 90000)
    writeFileSync(join(out,stage+'.json'),bytes)
    return doc
  } finally {
    await dl.delete()
  }
}
// Use normal controls to recover delayed updates without ever asking the
// service to choose a different round. No action submission in this loop.
async function awaitStatus(page, needle, timeout, verify = false) {
  const end = Date.now() + timeout
  while (true) {
    try {
      await shown(page, needle, Math.max(100, Math.min(9200, end - Date.now())))
      return
    } catch (e) {
      if (e.name !== 'TimeoutError' || Date.now() >= end) throw e
      if (verify) await tap(page, '重新检查')
      else await page.locator('[aria-label="刷新活动"]').last().click()
    }
  }
}
async function independent(){
  const sheet=await person(1366,896)
  await sheet.goto(new URL('verify/',url).href)
  await sheet.locator('#prior').setInputFiles(join(out,'roster.json'))
  await sheet.locator('#result').setInputFiles(join(out,'result-0.json'))
  await sheet.locator('#verify').click()
  await shown(sheet,'复算通过，事前名单一致')
  await sheet.screenshot({path:join(out,'13-independent.png'),fullPage:true})
  for(const selector of ['#seed','#roster']){
    const old=await sheet.locator('#reply').innerText()
    await sheet.locator(selector).click()
    const verdict=await sheet.locator('#reply').innerText()
    assert(verdict.includes('已拒绝篡改副本')&&verdict!==old)
  }
  await sheet.screenshot({path:join(out,'14-tamper.png'),fullPage:true})
  console.log('PASS • separate offline verification page • real files, modified seed and roster rejected')
}
async function checkOutcome(host, members) {
  const a = members[0]
  step = 'seal after the real registration deadline'
  console.log('Waiting for the one-minute deadline…')
  await awaitStatus(a, '名单已封存', 100000)
  await screen(a, '07-seal')
  step = 'keep and independently verify the pre-draw list'
  await tap(a, '核对并保存名单')
  await shown(a, '名单已核对')
  await tap(a, '在本机留存封存名单')
  await shown(a, '已留存')
  const before = await exportPublic(a, 'roster')
  assert.equal(replay(before).order, undefined)
  assert(before.protocol==='daily-v2' && before.seedCommit && !before.seed && before.seal && before.rosterHash)
  assert(before.target > Date.now())
  await screen(a, '08-saved')
  console.log('Public roster retained • waiting for Quicknet', before.round)
  step = 'wait for the original Quicknet round and cross-check the old copy'
  // Keep the host and the other students on the live event. Student A
  // consults the independent proof page only after the scheduled time.
  await wait(Math.max(0, Math.min(124000, before.target + 3000 - Date.now())))
  await tap(a, '重新检查')
  const verdict = '信标、原始排名与所附变更一致'
  await awaitStatus(a, verdict, 127000, true)
  await shown(a, '本机留存的旧材料与本次记录相符')
  await shown(a, '签名有效')
  const draw = await exportPublic(a, 'result-0')
  assert(draw.seed && draw.seedCommit===before.seedCommit && draw.seal===before.seal)
  const result = replay(draw, before)
  assert(result.priorCompared && result.round === before.round && result.order.length === 3)
  assert.deepEqual(result.holders, result.order.slice(0, 1))
  assert.deepEqual(result.waiting, result.order.slice(1))
  await screen(a, '09-verified')
  await tap(a, '查看活动票根')
  await Promise.all([host, ...members].map((page) => awaitStatus(page, '公开结果', 35000)))
  const byTicket = new Map()
  for (const member of members) byTicket.set(await ticket(member), member)
  assert.equal(byTicket.size, 3)
  const [winner, promoted] = result.order
  const first = byTicket.get(winner)
  const second = byTicket.get(promoted)
  assert(first && second)
  step = 'release the first seat and confirm waitlist promotion'
  await shown(first, '放弃名额')
  await screen(first, '10-winner')
  await tap(first, '放弃名额')
  await tap(first, '确认放弃')
  await shown(first, '已放弃')
  await awaitStatus(second, '已递补中签', 35000)
  await shown(second, '已按原顺序递补')
  await screen(second, '11-promoted')
  step = 'independently replay the change from the host view'
  await tap(host, '验签与导出')
  await awaitStatus(host, '含 1 笔权益变更', 30000, true)
  await shown(host, verdict)
  const after = await exportPublic(host, 'result-1')
  const final = replay(after, draw)
  assert.deepEqual(final.order, result.order)
  assert.deepEqual(final.holders, [promoted])
  assert.deepEqual(final.waiting, result.order.slice(2))
  assert.deepEqual(replay(after, before).order, final.order)
  await screen(host, '12-final')
  await independent()
  console.log('PASS • signed round', result.round, '• 3 independently replayed exports • promotion', winner, '→', promoted)
}

try {
  mkdirSync(out, { recursive: true })
  const [host, ...members] = await Promise.all([
    person(1366, 768), person(390, 844, true), person(375, 812, true), person(430, 932, true),
  ])
  const res = await host.goto(url.href, { waitUntil: 'domcontentloaded' })
  assert(res?.ok() && new URL(host.url()).origin === url.origin)
  await shown(host, '发起抽签')
  await screen(host, '01-host')
  step = 'one-minute creation form'
  await tap(host, '发起抽签')
  await shown(host, '这次抽什么')
  await host.locator('input[aria-label="活动名称"], [aria-label="活动名称"] input').last().fill(title)
  await tap(host, '1 分钟')
  await shown(host, '60 秒后截止')
  await screen(host, '02-create')
  step = 'preview and publish exactly once'
  await tap(host, '预览并发布')
  await shown(host, '发布前确认')
  const plannedText = await host.locator('.sheet').last().innerText()
  const planned = plannedText.match(/第\s*(\d+)\s*轮/)?.[1]
  assert(planned && plannedText.includes('1 个名额'))
  await screen(host, '03-preview')
  await tap(host, '确认发布')
  try {
    await shown(host, '我是发起人', 12000)
  } catch (e) {
    // Only resume an explicitly pending request via the native retry button.
    const retry = host.getByText('查询并继续原请求', { exact: true }).last()
    if (e.name !== 'TimeoutError' || !(await retry.isVisible())) throw e
    await retry.click()
    await shown(host, '我是发起人')
  }
  await event(host)
  assert(!(await host.getByText('我要报名', { exact: true }).isVisible()))
  assert((await host.locator('body').innerText()).includes(planned))
  step = 'read actual share panel and invitation URL'
  const qrRead = await readInvite(host)
  console.log('Created one test event • published round', planned, '• invitation link matched • QR decoded', qrRead)
  step = 'open the invitation in three independent phone browsers'
  await Promise.all(members.map(async (page) => {
    const response = await page.goto(invite, { waitUntil: 'domcontentloaded' })
    assert(response?.ok())
    await event(page)
    await shown(page, '我要报名')
    assert.equal(await page.locator('.real-stub').count(), 0)
    assert(!(await page.getByText('我是发起人', { exact: true }).isVisible()))
  }))
  const issued = []
  for (const page of members) {
    step = 'register phone ' + (issued.length + 1)
    await tap(page, '我要报名')
    await tap(page, '确认报名')
    issued.push(await ticket(page))
  }
  assert.deepEqual(issued, ['QX-001', 'QX-002', 'QX-003'])
  step = 'verify the host sees all three entries in the same event'
  await awaitStatus(host, '3 人报名', 30000)
  await screen(host, '05-host-roster')
  step = 'reload each browser and ensure isolated identities persist'
  await Promise.all([host, ...members].map(async (p, i) => {
    const response = await p.reload({ waitUntil: 'domcontentloaded' })
    assert(response?.ok())
    await event(p)
    await shown(p, '3 人报名')
    if (i === 0) {
      await shown(p, '我是发起人')
      assert.equal(await p.locator('.real-stub').count(), 0)
    } else {
      assert.equal(await ticket(p), issued[i - 1])
      assert(!(await p.getByText('我要报名', { exact: true }).isVisible()))
      assert(!(await p.getByText('我是发起人', { exact: true }).isVisible()))
    }
  }))
  await screen(members[0], '06-student')
  console.log('PASS • desktop owner + three mobile browsers • invitation, count and isolated tickets after reload')
  if (online) await checkOutcome(host, members)
  step = 'browser exceptions'
  assert.equal(pageErrors, 0)
  console.log('Screenshots:', out)
} catch (error) {
  // Avoid browser/request dumps and error stacks that could include secrets.
  let visibleHint = ''
  if (last && !last.isClosed()) {
    const text = await last.locator('body').innerText({ timeout: 900 }).catch(() => '')
    const hints = ['身份不可用', '网站数据', '暂时未取得确认', '云空间未配置', '活动不存在', '请核对', '稍后重试',
      '网络', '未取得', '报名已截止', '签名无效', '暂未通过本机核对', '已取消', '等待原轮信标', '无法连接']
    visibleHint = hints.filter((v) => text.includes(v)).join(' / ')
  }
  const kind = error?.name === 'TimeoutError' ? 'timeout' : error?.code === 'ERR_ASSERTION' ? 'assertion' : 'operation'
  const line = String(error?.stack || '').match(/check-web\.mjs:(\d+):/)?.[1] || '?'
  console.error('FAILED •', step, kind, 'line', line, 'page errors', pageErrors, 'last HTTP error', lastStatus, visibleHint)
  console.error('Only completed screenshots were retained in', out)
  process.exitCode = 1
} finally {
  await Promise.allSettled(sessions.map((context) => context.close()))
  await browser.close()
}
