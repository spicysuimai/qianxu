/** File-only acceptance for the interactive H5 handout.
 * Use only the visible client, not its engine or its application state.
 * One standalone copy, no server, no mocks, no prior browser storage.
 */
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { setTimeout as wait } from 'node:timers/promises'
import { replay } from '../tools/daily/verify.mjs'
import { parseStrict } from '../tools/verify/reader.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const out = join(root, '.local/file-e2e')
const source = resolve(root, process.argv[2] || 'dist/签序-抽签小程序-H5.html')
const executablePath = [
  process.env.BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((f) => f && existsSync(f))
assert(executablePath, 'Please set BROWSER to the path of Edge or Chromium')
assert(existsSync(source), 'Build the single-file H5 app before running this test')
mkdirSync(out, { recursive: true })
const scratch = mkdtempSync(join(out, '空白目录 课堂演示 '))
const file = '签序 抽签小程序 演示.html'
const local = join(scratch, file)
copyFileSync(source, local)
const address = pathToFileURL(local).href
const sha = (data) => createHash('sha256').update(data).digest('hex')
assert.deepEqual(readdirSync(scratch), [file])
const browser = await chromium.launch({ executablePath, headless: true })
const context = await browser.newContext({
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
  viewport: { width: 1366, height: 768 },
  offline: true,
  acceptDownloads: true,
  serviceWorkers: 'block',
})
const blocked = new Set()
const errors = []
const permitted = (url) =>
  url.split('#')[0] === address || /^(?:data:|blob:|about:(?:blank|srcdoc))/.test(url)
context.on('request', (r) => {
  if (!permitted(r.url())) blocked.add(r.url().slice(0, 160))
})
await context.route('**/*', async (route) => {
  const url = route.request().url()
  if (permitted(url)) return route.continue()
  blocked.add(url.slice(0, 160))
  await route.abort('blockedbyclient')
})
context.on('page', (p) => {
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 200)))
  p.on('websocket', (socket) => blocked.add(socket.url().slice(0, 160)))
  p.on('dialog', (dialog) => dialog.accept())
})
const page = await context.newPage()
page.setDefaultTimeout(9000)
const app = page.frameLocator('iframe#appview')
const visible = async (s) => app.getByText(s, { exact: false }).first().waitFor({ state: 'visible' })
const tap = async (s) => app.getByText(s, { exact: true }).last().click()
const enter = async (s, value) =>
  app
    .locator('input[aria-label="' + s + '"], [aria-label="' + s + '"] input')
    .last()
    .fill(value)
const outer = async (selector, label) => {
  let button = page.locator(selector)
  if (label) button = button.filter({ hasText: label })
  await button.click()
}
const screen = async (name) => {
  await wait(360)
  await page.screenshot({ path: join(out, name + '.png'), animations: 'disabled' })
  for (const area of [page, app]) {
    const overflow = await area
      .locator('body')
      .evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert(overflow <= 2, name + ' horizontal overflow ' + overflow)
  }
}
const myTicket = async () => {
  await visible('我的票号')
  return (await app.locator('.real-stub .real-number').last().innerText()).trim()
}
const title = '周六羽毛球 · 双打练习'
let id = ''
const confirmEvent = async () => {
  await visible('活动票根')
  await visible(title)
  const number = (await app.locator('.small-copy .mono').last().innerText()).trim()
  assert.match(number, /^D[A-F0-9]{16}$/)
  if (!id) id = number
  assert.equal(number, id)
}
const publicExport = async (stage) => {
  const label = stage === 'roster' ? '导出公开名单' : '导出公开结果'
  const [download] = await Promise.all([page.waitForEvent('download'), tap(label)])
  const bytes = readFileSync(await download.path())
  assert.equal(download.suggestedFilename(), 'DEMO-' + id + '-' + stage + '-' + sha(bytes) + '.json')
  const doc = parseStrict(bytes)
  assert.equal(doc.id, id)
  assert.equal(doc.kind, 'daily')
  assert.equal(doc.certified, false)
  assert.equal(doc.title, title)
  assert.equal(doc.seats, 1)
  assert.equal(doc.roster.length, 3)
  assert(
    !/"(?:uid|pass|account|receipt|openid|token)"\s*:/.test(bytes.toString()),
    'private fields in download'
  )
  return doc
}
let step = 'file boot'
try {
  await page.goto(address, { waitUntil: 'load' })
  await visible('发起抽签')
  assert.equal(await page.locator('#appview').count(), 1)
  assert.equal(await page.evaluate(() => navigator.onLine), false)
  assert.equal(page.url().split('#')[0], address)
  await screen('01-hall')
  for (const [width, height] of [
    [1024, 768],
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height })
    await visible('发起抽签')
    await screen('01-hall-' + width)
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  step = 'form + preview + publish'
  await tap('发起抽签')
  await visible('这次抽什么')
  await enter('活动名称', title)
  await enter('地点', '风雨球馆 · 二号场')
  await screen('02-create')
  await tap('预览并发布')
  await visible('发布前确认')
  await screen('03-preview')
  await tap('确认发布')
  await visible('我是发起人')
  await confirmEvent()
  await screen('04-created')
  const members = new Map()
  for (let i = 1; i <= 3; i++) {
    step = 'register role ' + i
    await outer('#role' + i)
    await visible('我要报名')
    await confirmEvent()
    assert.equal(await app.locator('.real-stub').count(), 0)
    await tap('我要报名')
    await tap('确认报名')
    const ticket = await myTicket()
    assert.equal(ticket, 'QX-00' + i)
    members.set(ticket, i)
    if (i === 1) {
      await screen('05-ticket')
      await tap('撤回报名')
      await tap('确认撤回')
      await visible('恢复原票')
      await tap('恢复原票')
      await tap('确认报名')
      await visible('撤回报名')
      assert.equal(await myTicket(), ticket)
    }
  }
  assert.equal(members.size, 3)
  await visible('3 人报名')
  await screen('06-joined')
  step = 'freeze + remember + download'
  await outer('#step', '截止报名')
  await visible('名单已封存')
  await confirmEvent()
  await screen('07-sealed')
  await tap('核对并保存名单')
  await visible('名单已核对')
  await tap('在本机留存封存名单')
  await visible('已留存')
  const roster = await publicExport('roster')
  assert.equal(replay(roster).order, undefined)
  await screen('08-retained')
  step = 'offline draw + check against prior'
  await outer('#step', '模拟开奖')
  await visible('公开结果')
  await confirmEvent()
  assert.equal(await myTicket(), 'QX-003')
  await screen('09-drawn')
  await tap('验签与导出')
  await visible('信标、原始排名与所附变更一致')
  await visible('本机留存的旧材料与本次记录相符')
  await visible('签名有效')
  const draw = await publicExport('result-0')
  const original = replay(draw, roster)
  assert.equal(original.priorCompared, true)
  assert.equal(original.order.length, 3)
  assert.equal(new Set(original.order).size, 3)
  assert.deepEqual(original.holders, original.order.slice(0, 1))
  assert.deepEqual(original.waiting, original.order.slice(1))
  await screen('10-verified')
  const [first, second] = original.order
  step = 'winner release + waitlist promotion'
  await tap('查看活动票根')
  await visible('公开结果')
  if (members.get(first) !== 3) await outer('#role' + members.get(first))
  await visible('放弃名额')
  assert.equal(await myTicket(), first)
  await tap('放弃名额')
  await tap('确认放弃')
  await visible('已放弃')
  await outer('#role' + members.get(second))
  await visible('已递补中签')
  assert.equal(await myTicket(), second)
  await confirmEvent()
  await screen('11-promoted')
  await tap('验签与导出')
  await visible('信标、原始排名与所附变更一致')
  await visible('含 1 笔权益变更')
  const after = await publicExport('result-1')
  const promoted = replay(after, draw)
  assert.deepEqual(promoted.order, original.order)
  assert.deepEqual(promoted.holders, [second])
  assert.deepEqual(promoted.waiting, original.order.slice(2))
  await screen('12-replayed')
  step = 'file isolation'
  assert.deepEqual(readdirSync(scratch), [file])
  assert.equal(sha(readFileSync(source)), sha(readFileSync(local)))
  assert.deepEqual([...blocked], [])
  assert.deepEqual(errors, [])
  console.log('PASS • file:// | Edge/Chromium offline | standalone HTML | no external requests | four sizes')
  console.log(
    'PASS • publish, 3 isolated tickets, withdraw + restore, seal + retain, saved signed Quicknet round',
    draw.round
  )
  console.log('PASS • 3 DEMO public exports, digests + independent replay, promotion', first, '→', second)
  console.log('Screenshots:', out)
} catch (e) {
  console.error('Failed step:', step, 'blocked:', [...blocked].slice(0, 4), 'errors:', errors.slice(0, 4))
  await page
    .screenshot({ path: join(out, 'failure.png'), animations: 'disabled', timeout: 4000 })
    .catch(() => {})
  for (const region of [page, app]) {
    const info = await region
      .locator('body')
      .innerText({ timeout: 900 })
      .catch(() => '')
    console.error(info.replace(/[A-F0-9]{12,}/gi, '…').slice(0, 480))
  }
  throw e
} finally {
  await browser.close()
}
