import { preview } from './product-preview.mjs'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
const app = process.env.QX_CHECK_INSTANCE
  ? { url: process.env.QX_CHECK_INSTANCE, stop: async () => {} }
  : await preview(0)
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(app.url))
const browser = await chromium.launch({
  executablePath: [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((x) => x && existsSync(x)),
})
const out = resolve('.local/product-screens')
mkdirSync(out, { recursive: true })
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' })
page.setDefaultTimeout(6600)
const errors = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 120)))
page.on('request', (r) => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(r.url()) && !r.url().startsWith('data:'))
    errors.push('remote request')
})
const host = page.frameLocator('#host'),
  person = page.frameLocator('#user')
const text = (p, s) => p.getByText(s, { exact: true }).last()
const tap = (p, n) => text(p, n).click()
const visible = (p, n, timeout = 6800) =>
  p.locator('body').getByText(n, { exact: false }).first().waitFor({ timeout })
const screen = async (n) => {
  await wait(1250)
  await page.screenshot({
    path: resolve(out, 'preview-' + n + '.png'),
    fullPage: true,
    animations: 'disabled',
  })
}
try {
  assert.equal((await fetch(app.url + '/health').then((r) => r.json())).bound, false)
  assert.equal((await fetch(app.url + '/start', { method: 'POST' })).status, 403)
  assert.equal((await fetch(app.url + '/.env')).status, 403)
  const gallery = await fetch(app.url + '/界面预览.html')
  assert.equal(gallery.status, 200)
  assert.match(gallery.headers.get('content-type'), /^text\/html/)
  assert.equal((await gallery.text()).split('<figure>').length - 1, 13)
  const photos = await fetch(app.url + '/截图清单.json').then((r) => r.json())
  assert.equal(photos.entries.length, 13)
  for (const { file, sha256 } of photos.entries) {
    const image = await fetch(app.url + '/微信截图/' + encodeURIComponent(file))
    assert.equal(image.status, 200)
    assert.equal(image.headers.get('content-type'), 'image/png')
    assert.equal(createHash('sha256').update(Buffer.from(await image.arrayBuffer())).digest('hex'), sha256)
  }
  await page.goto(app.url)
  await visible(host, '发起抽签')
  await visible(person, '已递补中签')
  await screen('desktop')
  const witness = await browser.newPage()
  await witness.goto(app.url + '/witness')
  await witness.waitForFunction(
    () => document.querySelector('.state')?.textContent.includes('已复算'),
    undefined,
    { timeout: 7200 }
  )
  assert.equal(await witness.locator('.round').count(), 3)
  assert((await witness.locator('.verdict').innerText()).includes('QX-023'))
  await witness.locator('.round').nth(2).click()
  await witness.waitForFunction(
    () =>
      document.querySelector('.state')?.textContent.includes('已复算') &&
      document.querySelector('.verdict')?.textContent.includes('QX-010'),
    undefined,
    { timeout: 7200 }
  )
  await witness.close()
  await page.locator('#sample').click()
  await visible(host, '我是发起人')
  await tap(person, '验签与导出')
  await visible(person, '信标、原始排名与所附变更一致')
  await page.locator('#live').click()
  await visible(host, '目前没有已核准的见证场')
  await tap(host, '发起人如何申请独立见证？')
  await visible(host, '整理申请材料')
  await page.locator('#home').click()
  await tap(host, '发起抽签')
  await host
    .locator('input[aria-label="活动名称"],[aria-label="活动名称"] input')
    .last()
    .fill('小组试用 · 天文社')
  await tap(host, '预览并发布')
  await tap(host, '确认发布')
  await visible(host, '我是发起人')
  await visible(person, '小组试用 · 天文社')
  await tap(person, '我要报名')
  await tap(person, '确认报名')
  await visible(person, 'QX-001')
  await page.locator('#member').selectOption('2')
  await visible(person, '我要报名')
  assert(!(await person.locator('body').innerText()).includes('QX-001'))
  await tap(person, '我要报名')
  await tap(person, '确认报名')
  await visible(person, 'QX-002')
  await page.locator('#member').selectOption('1')
  await visible(person, 'QX-001')
  await page.locator('#exercise').click()
  await visible(person, '星空夜谈')
  await visible(host, '星空夜谈')
  await tap(person, '我要报名')
  await tap(person, '确认报名')
  await visible(person, 'QX-003')
  await page.locator('#exercise').click()
  await visible(person, 'QX-003')
  await screen('exercise')
  for (const w of [1200, 1024, 770, 740, 390, 320]) {
    await page.setViewportSize({ width: w, height: 850 })
    await wait(140)
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'overflow ' + w)
    if (w === 390) await screen('phone')
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  if (process.argv.includes('--online')) {
    console.log('Waiting for fixed public round.')
    await visible(person, '名单已封存', 82000)
    await tap(person, '核对并保存名单')
    await visible(person, '名单已核对')
    await tap(person, '在本机留存封存名单')
    await visible(person, '已留存')
    const end = Date.now() + 202000
    do {
      await wait(6000)
      await tap(person, '重新检查')
      await wait(1000)
      if ((await person.locator('body').innerText()).includes('信标、原始排名与所附变更一致')) break
    } while (Date.now() < end)
    await visible(person, '信标、原始排名与所附变更一致')
    await visible(person, '本机留存的旧材料与本次记录相符')
    await screen('actual')
    console.log('Retained pre-draw list and verified the actual Quicknet result in the browser.')
  }
  assert.deepEqual(errors, [])
  console.log(
    'Preview | two origins, actor isolation, creation, live application, recorded proof replay, invite, restoration, local-only access checks and six widths passed'
  )
} catch (e) {
  await screen('failed')
  for (const f of [host, person])
    console.log(
      (
        await f
          .locator('body')
          .innerText({ timeout: 1300 })
          .catch(() => '')
      ).slice(0, 145)
    )
  console.log(errors)
  throw e
} finally {
  await browser.close()
  await app.stop()
}
