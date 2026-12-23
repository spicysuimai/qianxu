import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { observer } from '../tools/observer/start.mjs'
import { field, genesis } from '../tests/support/field.mjs'
import { rmSync } from 'node:fs'
const out = resolve(process.env.QX_OFFICE_SHOTS || '.local/field-ui')
const featured = JSON.parse(readFileSync('docs/quicknet/featured.json'))
const sample = resolve('docs/quicknet/' + featured.round)
mkdirSync(out, { recursive: true })
const external = process.env.QX_OFFLINE_URL
const app = external ? { origin: external, close() {} } : await observer()
const browser = await chromium.launch({
  executablePath: [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((x) => x && existsSync(x)),
})
try {
  const p = await browser.newPage({ viewport: { width: 1250, height: 900 }, locale: 'zh-CN' })
  const errors = [],
    foreign = [],
    checks = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5000)
  await p.route('**/*', (r) => {
    if (
      !r
        .request()
        .url()
        .startsWith(app.origin + '/') &&
      !r.request().url().startsWith('blob:')
    ) {
      foreign.push(r.request().url())
      return r.abort()
    }
    return r.continue()
  })
  const locator = (s) => p.locator(s)
  const shot = async (name) => {
    await p.waitForTimeout(400)
    for (const width of [320, 375, 390, 430, 1250]) {
      await p.setViewportSize({ width, height: 920 })
      const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      assert.ok(overflow <= 1, name + ' ' + width + ' ' + overflow)
      checks.push([name, width, overflow])
      if ([390, 1250].includes(width))
        await p.screenshot({
          path: join(out, name + (width === 390 ? '-small' : '') + '.png'),
          fullPage: true,
          animations: 'disabled',
        })
    }
  }
  await p.goto(app.origin, { waitUntil: 'networkidle' })
  await shot('19-observer')
  for (const [name, code] of [
    ['minimal', 2],
    ['sample', 8],
  ]) {
    await locator('#' + name).click()
    await locator('#verdict').waitFor()
    assert.equal(await locator('#code').textContent(), '退出码 ' + code)
    assert.match(await locator('#trace').textContent(), new RegExp('原始第 ' + featured.rank + ' 位'))
    if (code === 8) {
      await locator('#find').selectOption(featured.promoted)
      assert.match(await locator('#trace').textContent(), /持席/)
      await shot('20-replay')
      const pending = p.waitForEvent('download')
      await locator('#export').click()
      const download = await pending
      const trace = JSON.parse(readFileSync(await download.path()))
      assert.equal(trace.replay.J, featured.J)
    }
    await locator('#again').click()
  }
  await locator('#files').setInputFiles(
    ['trust', 'receipt', 'beacon'].map((name) => join(sample, name + '.json'))
  )
  await locator('#ticket').fill('qx-017')
  await locator('#prior').setInputFiles(join(sample, 'receipt.json'))
  await locator('#inspect').click()
  await locator('#verdict').waitFor()
  assert.match(await locator('#comparison').textContent(), /一致/)
  await locator('#again').click()
  const copy = JSON.parse(readFileSync(join(sample, 'receipt.json')))
  copy.M.pop()
  await locator('#prior').setInputFiles({
    name: 'receipt.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(copy)),
  })
  await locator('#inspect').click()
  await locator('#verdict').waitFor()
  assert.equal(await locator('#code').textContent(), '退出码 3')
  await locator('#again').click()
  await locator('#files').setInputFiles({
    name: 'bundle.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"trust":1,"trust":2}'),
  })
  await locator('#inspect').click()
  await locator('#error').waitFor()
  assert.match(await locator('#error').textContent(), /重复/)
  await p.reload()
  const f = field({ base: genesis + 999 * 3000 - 96000, people: 5 })
  try {
    const {
      rid,
      nodes: { registry, board },
      users,
      m,
    } = f
    f.register()
    f.set(m.open)
    for (const u of users) f.act(u)
    f.set(m.review)
    f.lock()
    for (const id of ['w1', 'w3', 'w4', 'w2']) await f.endorse(id)
    f.set(genesis + 999 * 3000)
    await board.acceptBeacon(rid, JSON.parse(readFileSync('tools/verify/fixtures/quicknet-1000.json')))
    await registry.reconcile(rid, board)
    const receipt = registry.receipt(rid, users[2])
    const upload = (key, data, name) =>
      locator('#' + key).setInputFiles({
        name: name + '.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(data)),
      })
    await upload('files', board.archive(rid, 'bundle'), 'bundle')
    await upload('own', receipt, 'user')
    await upload('journal', board.archive(rid, 'projection'), 'projection')
    await upload('additional', board.archive(rid, 'supplements'), 'supplements')
    await locator('#inspect').click()
    await locator('#self').waitFor()
    assert.match(await locator('#self').textContent(), /2\/5/)
    assert.match(await locator('#secondary').textContent(), /w2/)
    const saving = p.waitForEvent('download')
    await locator('#export').click()
    const file = readFileSync(await (await saving).path(), 'utf8')
    assert.equal(JSON.parse(file).code, 8)
    for (const secret of [
      receipt.basis.member,
      users[2],
      'personalCheck',
      '本人在池',
      '"basis"',
      '"history"',
    ])
      assert(!file.includes(secret))
    assert.equal(await locator('#own').inputValue(), '')
    await locator('#again').click()
    assert.equal(await locator('#self').textContent(), '')
  } finally {
    f.close()
    rmSync(f.root, { recursive: true, force: true, maxRetries: 3 })
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(foreign, [])
  writeFileSync(
    join(out, 'observer.json'),
    JSON.stringify(
      { checks, errors, foreign, rank: featured.rank, referenceConflict: 3, partial: 2, full: 8 },
      null,
      2
    )
  )
  console.log(
    'observer ok',
    checks.length,
    'layouts, same-origin only, partial/full, saved proof, conflict and duplicate checks passed'
  )
} finally {
  await browser.close()
  await app.close()
}
