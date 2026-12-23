import { chromium } from 'playwright-core'
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
const source = resolve('docs/双模式'),
  out = resolve('.local/product-screens')
mkdirSync(out, { recursive: true })
const manifest = JSON.parse(readFileSync(join(source, '截图清单.json')))
assert.equal(manifest.entries.length, 13)
for (const x of manifest.entries) {
  const b = readFileSync(join(source, '微信截图', x.file))
  assert.equal(createHash('sha256').update(b).digest('hex'), x.sha256)
  assert.equal(b.readUInt32BE(16), x.width)
  assert.equal(b.readUInt32BE(20), x.height)
}
const browser = await chromium.launch({
  executablePath: [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((x) => x && existsSync(x)),
})
try {
  const p = await browser.newPage({ locale: 'zh-CN' })
  p.setDefaultTimeout(4000)
  const faults = []
  p.on('pageerror', (e) => faults.push(e.message))
  p.on('request', (r) => {
    if (!r.url().startsWith('file:')) faults.push('nonlocal resource')
  })
  await p.goto(pathToFileURL(join(source, '界面预览.html')).href)
  assert.equal(await p.locator('figure').count(), 13)
  await p.evaluate(() => Promise.all([...document.querySelectorAll('figure img')].map((x) => x.decode())))
  for (const width of [1440, 1024, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 900 })
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (width === 1440 || width === 390)
      await p.screenshot({ path: join(out, width + '.png'), fullPage: width === 1440 })
    await p.locator('.take').first().click()
    await p.keyboard.press('ArrowLeft')
    assert((await p.locator('#which').innerText()).startsWith('13 / 13'))
    await p.keyboard.press('ArrowRight')
    await p.locator('#big').evaluate((x) => x.decode())
    assert(await p.locator('dialog').evaluate((x) => x.scrollWidth <= x.clientWidth + 1))
    await p.keyboard.press('Escape')
    assert(!(await p.locator('dialog').isVisible()))
    await p.evaluate(() => window.scrollTo(0, 0))
  }
  assert.deepEqual(faults, [])
  console.log('微信图集 13 张原图哈希和尺寸一致，五种宽度、全屏翻页、关闭与离线加载通过。')
} finally {
  await browser.close()
}
