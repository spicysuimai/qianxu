import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { start } from '../server/index.mjs'
import { mkdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
const out = resolve(process.env.QX_SHOTS || '.local/ui')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  executablePath: [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((v) => v && existsSync(v)),
})
const server = await start({ port: 0, dataDir: ':memory:', scheduler: false })
const url = 'http://127.0.0.1:' + server.address().port + '/'
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' })
const failures = [],
  log = []
page.setDefaultTimeout(5000)
page.on('pageerror', (err) => failures.push(String(err)))
page.on('console', (v) => {
  if (v.type() === 'error' && !v.text().includes('Failed to load resource'))
    failures.push(v.text().slice(0, 160))
})
const $ = (s) => page.locator(s).last()
const click = async (s) => {
  await $(s).click()
}
const label = async (s, q = 'uni-button') => {
  await page.locator(q).filter({ hasText: s }).last().click()
}
const until = (s) => page.getByText(s, { exact: true }).last().waitFor({ state: 'visible' })
const pause = (ms = 430) => page.waitForTimeout(ms)
const shot = async (name, fullPage = false) => {
  await pause()
  await page.screenshot({ path: out + '/' + name + '.png', fullPage })
}
const mark = (s) => {
  console.log(s)
  log.push(s)
}
const confirm = async () => click('.sheet-foot .btn')
const close = async () => click('.sheet-head .circle')
const visit = async (path) => {
  await page.goto('about:blank')
  await page.goto(url + '#/' + path)
  await pause(500)
}
const main = async () => click('.dock .btn')
const view = async (width, height = 844) => page.setViewportSize({ width, height })
const checkWidth = async (tag) => {
  const [w, t] = await page.evaluate(() => [window.innerWidth, document.documentElement.scrollWidth])
  assert(t <= w + 1, tag + ' overflow ' + w + ' / ' + t)
}
try {
  await page.goto(url)
  await until('蓝晒工作坊')
  await shot('01-hall')
  for (const w of [320, 375, 390, 430, 1366]) {
    await view(w, w > 900 ? 880 : 850)
    await checkWidth('hall')
  }
  await shot('00-desktop')
  await view(390)
  await click('.feature')
  await until('确认报名')
  await shot('02-detail', true)
  await main()
  await until('确认本人报名')
  await confirm()
  await until('我的登记回执')
  await until('QX-030')
  await shot('03-receipt')
  await close()
  await label('撤回报名')
  await confirm()
  await until('恢复原票报名')
  await main()
  await confirm()
  await until('我的登记回执')
  await until('QX-030')
  await close()
  mark('报名、撤回、原票重报及私人回执')
  for (const [text, next] of [
    ['推进至报名截止', '核对截止名单'],
    ['推进至封存', '核对封存名单'],
    ['推进至开奖', '查看完整顺位'],
  ]) {
    await label(text)
    await confirm()
    await until(next)
    if (next === '核对封存名单') {
      await main()
      await until('封存名单')
      await label('定位我的票')
      await pause(250)
      assert.equal(await page.locator('.roster-row').count(), 1)
      await close()
    }
  }
  await pause()
  await page.evaluate(() => window.scrollTo(0, 0))
  await pause(1750)
  await shot('04-ticket')
  const original = await $('.verdict .sub').textContent()
  await label('模拟他人放弃')
  await confirm()
  await until('递补记录')
  await pause(350)
  assert((await page.locator('.sheet .event-log').count()) >= 1)
  await close()
  assert.equal(await $('.verdict .sub').textContent(), original)
  mark('推进复核、封存、定位、开奖、他人放弃及原始名次不变')
  await click('.dock-assist')
  await until('凭证与顺位一致')
  assert.equal(await page.locator('.proof-step').count(), 4)
  assert.equal(await page.locator('.hashes .teal').count(), 5)
  await shot('05-check', true)
  await label('逐票回放', '.line-link')
  await until('01　有没有中签')
  await shot('06-trace')
  await close()
  for (const k of ['替换一个票号', '替换种子原文', '交换两个位置']) {
    await label('试着修改一份副本')
    await label(k, '.sheet .line-link')
    await until('核验未通过')
    if (k === '替换一个票号') await shot('07-conflict')
    await label('重新核验原件')
    await until('凭证与顺位一致')
  }
  await main()
  const waiting = page.waitForEvent('download')
  await confirm()
  const f = await waiting
  const dest = out + '/test-bundle.json'
  await f.saveAs(dest)
  const j = JSON.parse(readFileSync(dest, 'utf8'))
  assert.equal(j.draw.order.length, 30)
  assert(!/student|peer|joinedAt|accessToken|privateKey/.test(JSON.stringify(j)))
  const cli = spawnSync(
    process.execPath,
    ['tools/verify/verify.mjs', '--bundle', dest, '--trace', 'QX-030'],
    { encoding: 'utf8' }
  )
  assert.equal(cli.status, 8, cli.stderr + ' ' + cli.stdout.slice(0, 100))
  await close()
  mark('公开包导出、独立 CLI、四步验签、三类改动副本及原件复验')
  await click('.dock-assist')
  await $('.graph-ticket').waitFor()
  await shot('08-lab')
  await click('.lab-nav uni-button:nth-child(2)')
  await pause()
  await click('.lab-nav uni-button:nth-child(3)')
  await pause()
  mark('公平实验室三个视图')
  await visit('pages/home/index')
  await click('.new')
  await until('进入发起人视角')
  await confirm()
  await until('活动名称')
  await main()
  await until('请填写活动名称')
  await page.locator('.fields uni-input input').nth(0).fill('星光与海岸 · 摄影夜谈')
  await page.locator('.fields uni-input input').nth(1).fill('嘉庚楼 102')
  await label('海岸票面')
  await shot('09-create', true)
  await main()
  await until('名额与分配方式')
  await page.locator('.fields uni-input input').nth(0).fill('2')
  await page.locator('.fields uni-input input').nth(1).fill('9')
  await label('连续未中补偿', '.option')
  await main()
  await until('发布后锁定')
  await main()
  await until('分享公开活动')
  await label('切回同学身份')
  await until('确认报名')
  await main()
  await confirm()
  await until('我的登记回执')
  assert((await $('.sheet').innerText()).includes('QX-010'))
  await close()
  mark('表单校验、活动发布、演示身份隔离、新场补偿报名')
  await visit('pages/home/index')
  await click('.bar .demo')
  await page.locator('.sheet uni-switch').nth(1).click()
  await pause(150)
  await close()
  await until('查看活动')
  await click('.feature')
  await until('活动详情')
  assert.equal(await page.locator('.barcode').count(), 0)
  mark('投屏隐藏本人状态与回执')
  await visit('pages/home/index')
  await view(320)
  await click('.bar .demo')
  await label('200%')
  await pause(350)
  await checkWidth('settings 200%')
  await close()
  await checkWidth('hall 200%')
  await shot('10-large', true)
  await click('.feature')
  await pause()
  await checkWidth('detail 200%')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await visit('pages/verify/index?id=INK005')
  await until('凭证与顺位一致')
  await checkWidth('check 200%')
  mark('窄屏与桌面宽度、投屏、大号文字与减动模式访问')
  assert.deepEqual(failures, [])
  writeFileSync(out + '/checks.json', JSON.stringify({ log, errors: failures }, null, 2))
} catch (e) {
  console.error(
    'Location',
    page.url(),
    'Tail',
    (await page.locator('body').innerText()).slice(-430),
    failures
  )
  await shot('error', true)
  throw e
} finally {
  await browser.close()
  server.close()
}
