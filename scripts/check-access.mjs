import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { start } from '../server/index.mjs'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
const out = '.local/access'
mkdirSync(out, { recursive: true })
const exe = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const browser = await chromium.launch({
  executablePath: process.env.BROWSER || (existsSync(exe) ? exe : undefined),
})
const server = await start({ port: 0, dataDir: ':memory:', scheduler: false })
const url = 'http://127.0.0.1:' + server.address().port + '/'
const checks = [],
  issues = []
const widths = [320, 375, 390, 430, 1280]
try {
  for (const scale of [200, 150, 100]) {
    const p = await browser.newPage({
      locale: 'zh-CN',
      viewport: { width: 320, height: 710 },
      reducedMotion: 'reduce',
    })
    p.setDefaultTimeout(4200)
    p.on('pageerror', (e) => issues.push(e.message))
    const account = p.locator('.bar .demo').first(),
      modal = p.getByRole('dialog')
    const check = async (name) => {
      for (const width of widths) {
        await p.setViewportSize({ width, height: width > 600 ? 820 : 710 })
        await p.waitForTimeout(80)
        const values = await p.evaluate(() => {
          const el = document.documentElement
          return {
            overflow: el.scrollWidth - innerWidth,
            fields: [...document.querySelectorAll('.datefields input')].map((e) => [
              e.type,
              e.clientWidth - e.scrollWidth,
              e.clientHeight - e.scrollHeight,
            ]),
            wide: [
              ...document.querySelectorAll(
                'uni-button,.field,.datefields,.sheet,.ticket,.card,.box,.graph-ticket'
              ),
            ]
              .filter((e) => {
                const r = e.getBoundingClientRect()
                return (
                  r.width > 0 && (r.right > innerWidth + 2 || r.left < -2) && !e.closest('[aria-hidden=true]')
                )
              })
              .slice(0, 4)
              .map((e) => e.className),
          }
        })
        const row = { scale, width, name, ...values }
        checks.push(row)
        if (values.overflow > 1 || values.fields.some((f) => f[1] < -2 || f[2] < -2) || values.wide.length) {
          issues.push(row)
          console.log(JSON.stringify(row))
        }
        if (width === 320 && scale === 200)
          await p.screenshot({ path: out + '/' + name + '.png', fullPage: true })
      }
      await p.setViewportSize({ width: 320, height: 710 })
    }
    await p.goto(url)
    await p.getByText('蓝晒工作坊', { exact: true }).first().waitFor()
    await account.focus()
    await p.keyboard.press('Enter')
    await modal.waitFor()
    assert(await p.evaluate(() => !!document.activeElement.closest('.sheet')))
    for (const label of ['投屏隐藏私人信息', '减少动态效果']) {
      const sw = p.getByRole('switch', { name: label })
      await sw.waitFor()
      const before = await sw.getAttribute('aria-checked')
      assert(['true', 'false'].includes(before))
      await sw.press('Space')
      await p.waitForTimeout(160)
      assert.equal(await sw.getAttribute('aria-checked'), String(before !== 'true'))
      await sw.press('Enter')
      await p.waitForTimeout(160)
      assert.equal(await sw.getAttribute('aria-checked'), before)
    }
    await modal.getByText(scale + '%', { exact: true }).click()
    await p.waitForTimeout(220)
    await check('settings')
    await p.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
    assert(await p.evaluate(() => !!document.activeElement.closest('.demo')))
    await check('hall')
    await p.locator('.new').first().click()
    await p.locator('.sheet-foot .btn').click()
    await p.locator('input[type=date]').first().waitFor()
    await check('create')
    const date = p.locator('input[type=date]').first()
    const value = await date.inputValue()
    await date.focus()
    await date.press('ArrowUp')
    const after = await date.inputValue()
    assert.notEqual(after, value)
    await date.fill(value)
    await p.locator('.fields uni-input input').nth(0).fill('跨年的版画课程和一次面向所有同学的公开抽签测试')
    await p.locator('.fields uni-input input').nth(1).fill('艺术工坊 · 102')
    await p.locator('.dock .btn').last().click()
    await p.locator('.scheme').waitFor()
    await check('rules')
    for (const [name, path, sel] of [
      ['ticket', 'event/index?id=INK005', '.verdict'],
      ['proof', 'verify/index?id=INK005', '.proof-step'],
      ['lab', 'lab/index', '.graph-ticket'],
    ]) {
      await p.goto('about:blank')
      await p.goto(url + '#/pages/' + path)
      await p.locator(sel).first().waitFor()
      await p.waitForTimeout(210)
      await check(name)
    }
    await p.close()
  }
  writeFileSync(out + '/result.json', JSON.stringify({ checks, issues }, null, 2))
  console.log('Keyboard modal, switch, date, layout checks', checks.length, 'issues', issues.length)
  assert.equal(issues.length, 0)
} finally {
  await browser.close()
  server.close()
}
