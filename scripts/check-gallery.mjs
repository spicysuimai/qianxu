import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { mkdirSync, existsSync } from 'node:fs'
const dir = '.local/gallery-check'
mkdirSync(dir, { recursive: true })
const win = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const b = await chromium.launch({
  executablePath: process.env.BROWSER || (existsSync(win) ? win : undefined),
})
try {
  for (const file of ['dist/签序-课堂看图演示.html', 'docs/实网预览.html']) {
    const p = await b.newPage({ reducedMotion: 'reduce' })
    await p.context().setOffline(true)
    const issues = []
    p.on('console', (m) => {
      if (m.type() === 'error') issues.push(m.text().slice(0, 160))
    })
    p.on('pageerror', (e) => issues.push(e.message))
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) issues.push('外部连接 ' + r.url())
    })
    await p.goto(pathToFileURL(file).href)
    assert.equal(await p.locator('.card').count(), 21)
    await p.evaluate(async () => {
      await Promise.all(
        [...document.querySelectorAll('.card img, #heroImg')].map((img) => {
          img.loading = 'eager'
          return img.decode()
        })
      )
    })
    for (const [width, height] of [
      [320, 568],
      [390, 844],
      [768, 1024],
      [1280, 720],
      [1920, 1080],
    ]) {
      await p.setViewportSize({ width, height })
      await p.evaluate(() => window.scrollTo(0, 0))
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      if ([320, 1280].includes(width)) await p.screenshot({ path: dir + '/cover-' + width + '.png' })
      await p.click('#start')
      await p.click('#next')
      await p.keyboard.press('ArrowLeft')
      for (let i = 0; i < 4; i++) {
        assert((await p.locator('#page').innerText()).includes(i + 1 + ' / 4'))
        assert(
          await p.evaluate(async () => {
            await document.querySelector('#full').decode()
            const r = document.querySelector('#next').getBoundingClientRect()
            return (
              r.bottom <= innerHeight + 1 &&
              r.right <= innerWidth + 1 &&
              document.querySelector('dialog').scrollWidth <= innerWidth + 1
            )
          })
        )
        if (i === 2 && [320, 1280].includes(width))
          await p.screenshot({ path: dir + '/preview-' + width + '.png' })
        await p.keyboard.press('ArrowRight')
      }
      assert(!(await p.locator('dialog').isVisible()))
      await p.locator('.card').nth(10).click()
      await p.click('.pic')
      assert(await p.locator('.pic.zoom').isVisible())
      await p.keyboard.press('Escape')
      await p.locator('.card').last().click()
      await p.keyboard.press('ArrowLeft')
      assert((await p.locator('#marker').innerText()).includes('31 人'))
      await p.click('#close')
    }
    assert.deepEqual(issues, [])
    console.log(file, '21 screenshots, 5 viewport sizes, offline, dialog, zoom, keyboard OK')
    await p.close()
  }
} finally {
  await b.close()
}
