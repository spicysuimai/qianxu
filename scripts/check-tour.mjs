import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { existsSync } from 'node:fs'
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const browser = await chromium.launch({
  executablePath: process.env.BROWSER || (existsSync(edge) ? edge : undefined),
})
try {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 1366, height: 768 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message)))
  page.on('request', (r) => {
    if (/^https?:/i.test(r.url())) errors.push(r.url().slice(0, 100))
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 140))
  })
  await page.context().setOffline(true)
  await page.goto(pathToFileURL('dist/签序-小程序演示.html').href)
  const index = async () => Number.parseInt(await page.locator('#counter').textContent())
  await page.locator('#next').click()
  assert.equal(await index(), 2)
  await page.keyboard.press('ArrowLeft')
  assert.equal(await index(), 1)
  await page.locator('#device').click()
  assert.equal(await index(), 2)
  await page.locator('#back').click()
  assert.equal(await index(), 1)
  await page.keyboard.press('Space')
  assert.equal(await index(), 2)
  await page.keyboard.press('End')
  assert.equal(await index(), 25)
  await page.keyboard.press('ArrowRight')
  assert.equal(await index(), 1)
  for (const [step, pageNo] of [1, 6, 13, 16, 23].entries()) {
    await page.locator('nav button').nth(step).click()
    assert.equal(await index(), pageNo)
  }
  await page.keyboard.press('Home')
  if (await page.locator('#full').isVisible()) {
    await page.locator('#full').click()
    await page.waitForFunction(() => document.fullscreenElement !== null, null, { timeout: 3000 })
    await page.locator('#full').click()
    await page.waitForFunction(() => document.fullscreenElement === null)
  }
  const sizes = [
    [320, 568],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1280, 720],
    [1366, 768],
    [1920, 1080],
  ]
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    const defects = await page.evaluate(async () => {
      const bad = []
      for (let n = 1; n <= 25; n++) {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: n === 1 ? 'Home' : 'ArrowRight' }))
        const check = (v, label) => {
          if (!v) bad.push(n + ' ' + label)
        }
        const $ = (id) => document.getElementById(id),
          img = $('screen')
        await Promise.all([img.decode(), $('zoom').decode()])
        check(img.naturalWidth === 991 && img.naturalHeight === 2144, '尺寸')
        check(document.documentElement.scrollWidth <= innerWidth + 1, '横向溢出')
        check(Number.parseInt($('counter').textContent) === n, '翻页')
        const box = (id) => $(id).getBoundingClientRect()
        check(box('next').right <= box('full').left + 1 || $('full').hidden, '按钮交叠')
        check(box('screen').bottom <= box('device').bottom + 1, '手机截图')
        if (innerWidth > 760) {
          check(document.documentElement.scrollHeight <= innerHeight + 2, '投屏纵向溢出')
          check(box('body').bottom <= box('crop').top + 1, '文字遮挡')
          check(box('crop').bottom <= box('next').top + 1, '按钮遮挡')
          check(Math.abs(box('crop').left - box('title').left) < 2, '特写偏移')
        }
        if (n === 22) check($('body').textContent.includes('QX-001'), '回放')
      }
      return bad
    })
    if (defects.length) errors.push(width + 'x' + height + ' ' + defects.join(','))
  }
  assert.deepEqual(errors, [])
  console.log('全程断网。25 张原生实拍、5 章、7 种屏幕、175 个布局，键盘、点击与全屏通过。')
} finally {
  await browser.close()
}
