import { chromium } from 'playwright-core'
import { start } from '../server/index.mjs'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { inspect } from '../tools/verify/verify.mjs'
import { boardLink } from '../ceremony/http.mjs'
import { hash } from '../server/proof-core.mjs'
import { recent } from '../server/trial-files.mjs'
const featured = JSON.parse(readFileSync('docs/quicknet/featured.json'))
const online = process.argv.includes('--online')
const exactThirty = online && process.argv.includes('--thirty')
const people = exactThirty ? 30 : 31
const trace = exactThirty ? 'QX-017' : 'QX-031'
const output = resolve(
  process.env.QX_OFFICE_SHOTS || (exactThirty ? '.local/field-thirty' : '.local/field-ui')
)
const trialDirectory = resolve('.local/check-quick-' + Date.now())
const make = (port) => start({ port, dataDir: ':memory:', trialDirectory, enableTrial: true, trustDir: null })
let server = await make(0)
const endpoint = 'http://127.0.0.1:' + server.address().port
const down = () =>
  new Promise((ok) => {
    if (!server.listening) return ok()
    server.close(ok)
    server.closeAllConnections()
  })
mkdirSync(output, { recursive: true })
const browser = await chromium.launch({
  executablePath: [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((v) => v && existsSync(v)),
})
const errors = [],
  checks = [],
  data = []
const log = (tag, detail = {}) => {
  const item = { at: Date.now(), tag, ...detail }
  data.push(item)
  console.log(JSON.stringify(item))
}
const observe = (p) => {
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error' && !e.text().includes('Failed to load resource'))
      errors.push(e.text().slice(0, 250))
  })
  p.setDefaultTimeout(7800)
}
const context = await browser.newContext({ viewport: { width: 390, height: 850 }, locale: 'zh-CN' })
const p = await context.newPage()
observe(p)
const click = (s) => p.locator(s).last().click()
const text = (str, page = p) => page.getByText(str, { exact: true }).last()
const shot = async (name, page = p, fullPage = true) => {
  await delay(450)
  await page.screenshot({ path: join(output, name + '.png'), fullPage, animations: 'disabled' })
}
const view = async (width, page = p) => page.setViewportSize({ width, height: width > 900 ? 930 : 850 })
const tab = (i) => p.locator('.q-tabs uni-button').nth(i).click()
async function widths(name, scale = 1) {
  for (const width of [320, 375, 390, 430, 1250]) {
    await view(width)
    await delay(80)
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    assert(overflow <= 1, name + '/' + scale + ' overflow ' + width + ' by ' + overflow)
    checks.push([name, scale, width, overflow])
    if (scale === 1 && [390, 1250].includes(width)) await shot(name + (width === 390 ? '-small' : ''))
    if (scale === 2 && width === 320) await shot(name + '-200', p, false)
  }
}
async function download(selector) {
  const wait = p.waitForEvent('download')
  await selector.click()
  const downloaded = await wait
  return readFileSync(await downloaded.path())
}
async function eventual(read, predicate, until) {
  while (Date.now() < until) {
    const response = await read()
    if (predicate(response)) return response
    await delay(1100)
  }
  throw Error('超时，保留现场 ' + trialDirectory)
}
try {
  await p.goto(endpoint)
  await text('蓝晒工作坊').waitFor()
  await shot('21-hall', p, false)
  await click('.quick-entry')
  await text(String(featured.round)).waitFor()
  if (!online) {
    for (const scale of [1, 1.5, 2]) {
      if (scale > 1) {
        await p.evaluate((x) => localStorage.setItem('qx3:scale', String(x)), scale)
        await p.reload()
        await text(String(featured.round)).waitFor()
        await p.locator('.screen.large').waitFor()
      }
      await widths('22-quick', scale)
      await tab(1)
      await p.locator('.q-search input').fill('QX-017')
      await text(
        '原始第 ' + featured.rank + ' 位 · ' + (featured.rank <= 10 ? '中签' : '候补 ' + (featured.rank - 10))
      ).waitFor()
      await widths('23-trace', scale)
      await tab(2)
      await text('三文件与完整包原序一致').waitFor()
      await widths('24-files', scale)
    }
    const full = JSON.parse(await download(text('保存当前公开包')))
    const three = JSON.parse(await download(text('仅取三文件复算包')))
    assert.equal(inspect(full).code, 8)
    assert.equal(inspect(three).code, 2)
    assert.equal(inspect(three).replay.J, inspect(full).replay.J)
    assert.deepEqual(
      JSON.parse(await download(text('supplements.json'))),
      JSON.parse(readFileSync('docs/quicknet/' + featured.round + '/supplements.json'))
    )
    assert.deepEqual(
      await download(text('trust.json')),
      readFileSync('docs/quicknet/' + featured.round + '/trust.json')
    )
    await p.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await p.locator('.q-light').evaluate((el) => getComputedStyle(el).animationName), 'none')
    log('offline', { widths: checks.length, code: 8, three: 2, order: inspect(full).replay.J })
  } else {
    const port = server.address().port
    await text('开始实网联调').click()
    await click('.sheet-foot .btn')
    await text('前往登记处报名').waitFor({ timeout: 25000 })
    const [entry] = recent(trialDirectory)
    const {
      rid,
      summary: { origins, T, targetAt: target, round, R },
    } = entry
    const remote = boardLink(origins.board)
    log('register', { rid, T, round, target })
    const twice = await p.evaluate(async () =>
      fetch('/api/quicknet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rehearse' }),
      }).then((r) => r.json())
    )
    assert.deepEqual(twice, { rid, created: false })
    await shot('25-open', p, false)
    if (!exactThirty) {
      const pageWait = context.waitForEvent('page')
      await text('前往登记处报名').click()
      const reg = await pageWait
      observe(reg)
      await reg.waitForURL(origins.registry + '/r/' + rid)
      assert.equal(new URL(reg.url()).origin, origins.registry)
      await text('进入体验身份', reg).click()
      const joinButton = reg.getByRole('button', { name: /确认报名|^报名$|^申请报名$/ }).first()
      await joinButton.waitFor()
      await joinButton.click()
      await reg.locator('#yes').click()
      await reg
        .getByText(/QX-031/)
        .first()
        .waitFor()
      await shot('26-guest', reg)
      log('joined', { ticket: 'QX-031' })
      await reg.close()
    } else log('no-guest', { people, trace })
    const sealed = await eventual(
      () => remote.archive(rid, 'bundle'),
      (x) => x.receipt.posted,
      R[13] + 500
    )
    assert.equal(inspect(sealed).code, 6)
    assert.equal(sealed.receipt.M.length, people)
    await text('同稿见证已签收').waitFor()
    await shot('27-sealed', p)
    await tab(2)
    const original = JSON.parse(await download(text('保存当前公开包')))
    assert.deepEqual(original, sealed)
    await p.close()
    await down()
    await assert.rejects(fetch(endpoint + '/api/health'))
    assert(Date.now() < target)
    log('platform-stopped', {
      C: sealed.receipt.C,
      posted: sealed.receipt.posted[0][3],
      msUntilRound: target - Date.now(),
    })
    const publicPage = await context.newPage()
    await publicPage.goto(origins.board + '/b/' + rid)
    await publicPage.getByText(/封存/).first().waitFor()
    await shot('28-independent', publicPage)
    await delay(Math.max(0, target - Date.now()))
    const beacon = await eventual(
      () => remote.archive(rid, 'bundle'),
      (x) => x.beacon,
      R[15] + 10000
    )
    const bare = inspect({ ...sealed, beacon: beacon.beacon }, { fingerprint: T, rid, trace })
    assert.equal(bare.code, 2)
    assert.equal(bare.replay.order.length, people)
    assert.equal(sealed.receipt.R[5], 10)
    assert.equal(bare.replay.order.length - sealed.receipt.R[5], people - 10)
    assert.equal(bare.replay.order[bare.trace.rank - 1], trace)
    assert.equal(hash(beacon.receipt), hash(sealed.receipt))
    await assert.rejects(fetch(endpoint + '/api/health'))
    log('offline-replay', {
      J: bare.replay.J,
      trace,
      rank: bare.trace.rank,
      code: bare.code,
      seats: 10,
      waitlist: people - 10,
    })
    const announced = await eventual(
      () => remote.archive(rid, 'bundle'),
      (x) => x.draw && x.reveal,
      R[15] + 12000
    )
    assert.equal(8, inspect(announced).code)
    assert.deepEqual(announced.draw.order, bare.replay.order)
    await publicPage.reload()
    await publicPage.getByText('原始顺位与当前席位', { exact: true }).waitFor()
    await shot('29-standalone', publicPage)
    await publicPage.close()
    server = await make(port)
    const again = await context.newPage()
    observe(again)
    await again.goto(endpoint + '/#/pages/quick/index?id=' + rid)
    await text('原轮签名已核对', again).waitFor()
    await shot('30-return', again)
    const end = await eventual(
      () => recent(trialDirectory)[0],
      (x) => x.done,
      R[15] + 135000
    )
    const after = inspect(end.bundle, { fingerprint: T, rid })
    assert(after.changes.final)
    assert.equal(after.replay.J, bare.replay.J)
    assert.equal(after.certified, false)
    log('final', { code: after.code, independence: after.independence, J: after.replay.J })
    const dir = resolve('docs/quicknet/' + round)
    mkdirSync(dir, { recursive: true })
    for (const [key, obj] of Object.entries({
      bundle: end.bundle,
      ...end.bundle,
      timeline: data,
      events: end.events,
    }))
      writeFileSync(join(dir, key + '.json'), JSON.stringify(obj), { flag: 'wx' })
  }
  assert.deepEqual(errors, [])
  writeFileSync(
    join(output, online ? 'start-online.json' : 'quick-ui.json'),
    JSON.stringify({ errors, checks, data }, null, 2)
  )
} catch (e) {
  console.log('error', errors)
  if (!p.isClosed()) {
    console.log((await p.locator('body').innerText()).slice(0, 390))
    await shot('failure', p, false)
  }
  throw e
} finally {
  await down()
  await browser.close()
}
