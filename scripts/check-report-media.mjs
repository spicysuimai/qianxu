import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const browser = await chromium.launch({
  executablePath: process.env.BROWSER || (existsSync(edge) ? edge : undefined),
})
const path = process.argv[2] || 'docs/汇报素材/00_素材索引.html'
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(6000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url())
  })
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
  await p.context().setOffline(true)
  await p.goto(pathToFileURL(path).href)
  const count = async (n) => assert.equal(await p.locator('figure:visible').count(), n)
  await count(65)
  const good = await p.evaluate(async () => {
    const records = JSON.parse(document.querySelector('#model').textContent).entries
    const images = Array.from(document.querySelectorAll('figure img'))
    await Promise.all(
      images.map((im) => {
        im.loading = 'eager'
        return im.decode()
      })
    )
    return images.every((im) => {
      const hit = records.find((e) => e.id === Number(im.closest('figure').dataset.id))
      return hit.width === im.naturalWidth && hit.height === im.naturalHeight
    })
  })
  assert.ok(good)
  await p.screenshot({ path: '.local/media-first.png' })
  await p.selectOption('#used', 'figures')
  await count(24)
  const nums = await p.locator('figure:visible h3 span').allInnerTexts()
  assert.deepEqual(
    nums,
    Array.from({ length: 24 }, (_, i) => '图 ' + String(i + 1).padStart(2, '0'))
  )
  await p.screenshot({ path: '.local/media-figures.png' })
  await p.locator('.photo:visible').first().click()
  await p.waitForSelector('dialog[open]')
  await p.keyboard.press('ArrowRight')
  assert.match(await p.locator('#name').innerText(), /第 6 页\s*图 2/)
  assert.match(await p.locator('#open').getAttribute('href'), /P06_图02/)
  await p.keyboard.press('Escape')
  await p.fill('#key', '图 1')
  await count(1)
  await p.fill('#key', 'P07')
  await count(3)
  await p.fill('#key', '第 14 页')
  await count(2)
  await p.locator('#reset').click()
  await count(65)
  await p.selectOption('#used', 'yes')
  await count(29)
  await p.selectOption('#used', 'no')
  await count(36)
  await p.selectOption('#used', 'screen')
  await count(51)
  await p.selectOption('#section', '8')
  await count(4)
  await p.locator('#reset').click()
  for (const width of [320, 390, 768, 1366, 1920]) {
    await p.setViewportSize({ width, height: 820 })
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      width + ' overflow'
    )
    if (width === 390) await p.screenshot({ path: '.local/media-mobile.png' })
  }
  assert.deepEqual(errors, [])
  console.log('离线索引检查通过。65 张原图，24 个连续图号，页码、分类、筛选、预览和键盘操作均通过。')
} finally {
  await browser.close()
}
