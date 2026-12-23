import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runInNewContext } from 'node:vm'
import { chromium } from 'playwright-core'
import { inspect } from '../tools/verify/verify.mjs'
import { parseStrict } from '../tools/verify/reader.mjs'
import { recordings } from '../tools/pocket/build-core.mjs'
const load = (p) => readFileSync(p, 'utf8')
const out = '.local/pocket-ui'
mkdirSync(out, { recursive: true })
const pocket = load('dist/pocket/mp-weixin/common/pocket-core.js')
const page = resolve('dist/签序-断网查签.html')
const env = { module: { exports: {} } }
runInNewContext(pocket, env, { timeout: 2500 })
const core = env.module.exports
const lex = ['{"n":1.0}', '{"n":1,"n":2}', '{"n":2,"\\u006e":1}', '{"n":2e2}', '{"n":-0}', '\uFEFF{"n":1}']
for (const str of lex) assert.throws(() => core.canonical(str))
const same = (a, b, key) =>
  assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), key)
const scenarios = []
for (const n of ['empty', 'one', 'all', 'care', 'rare', 'maximum', 'equal']) {
  const data = parseStrict(readFileSync('tools/verify/fixtures/' + n + '.json'))
  const a = inspect(data),
    b = core.verify(data)
  assert.equal(a.code, 8)
  assert.equal(b.code, 8, n + ' ' + b.summary)
  for (const key of [
    'J',
    'C',
    'K',
    'S',
    'F',
    'G',
    'Z',
    'U',
    'D',
    'pool',
    'order',
    'points',
    'intervals',
    'swaps',
    'rejects',
  ])
    same(b.replay[key], a.replay[key], n + ' ' + key)
  scenarios.push({ n, count: a.replay.order.length, J: a.replay.J })
}
const all = recordings()
let people = 0,
  negative = 0
for (const s of all) {
  const data = core.canonical(s.raw)
  const a = inspect(data),
    b = core.replay(s)
  assert.equal(a.code, 8)
  assert.equal(b.code, 8)
  assert.equal(b.hash, (await import('node:crypto')).createHash('sha256').update(s.raw).digest('hex'))
  for (const key of [
    'J',
    'C',
    'K',
    'S',
    'F',
    'G',
    'Z',
    'U',
    'D',
    'pool',
    'order',
    'points',
    'intervals',
    'swaps',
    'rejects',
  ])
    same(b.replay[key], a.replay[key], s.round + ' ' + key)
  const three = core.replay(s, 'three')
  same(three.order, b.order)
  assert.equal(three.code, 2)
  assert.equal(three.changes.status, 'missing')
  for (const [action, code] of Object.entries({ swap: 3, round: 3, seed: 3, list: 3, hidden: 2, tail: 5 })) {
    if (action === 'tail' && !data.changes.events.length) continue
    const result = core.replay(s, action)
    assert.equal(result.code, code)
    if (['round', 'list'].includes(action)) assert(!result.replay.J)
    else assert.equal(result.replay.J, b.replay.J)
    assert(!result.certified)
    negative++
  }
  const wrong = JSON.parse(s.raw)
  wrong.trust.env = 'live'
  assert.throws(() => core.replay({ ...s, raw: JSON.stringify(wrong) }))
  assert.throws(() => core.replay({ ...s, fingerprint: '1'.repeat(64) }))
  const changed = JSON.parse(s.raw)
  changed.beacon.signature = '0'.repeat(96)
  assert.throws(() => core.replay({ ...s, raw: JSON.stringify(changed) }))
  assert.equal(core.replay(s).replay.J, b.replay.J)
  people += b.order.length
}
console.log(
  'Seven independent fixtures incl. 300 tickets,',
  people,
  'Quicknet positions,',
  negative,
  'isolated variants match'
)
const win = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const browser = await chromium.launch({
  executablePath: process.env.BROWSER || (existsSync(win) ? win : undefined),
})
const widths = [320, 375, 390, 430, 768, 960, 1280, 1920],
  errors = []
try {
  const p = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1366, height: 850 },
    reducedMotion: 'reduce',
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 210))
  })
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('unexpected network access ' + r.url())
  })
  p.setDefaultTimeout(4000)
  await p.context().setOffline(true)
  await p.goto(pathToFileURL(page).href)
  const q = (sel) => p.locator(sel)
  const text = (sel) => q(sel).innerText()
  const ready = () =>
    p.waitForFunction(() => document.querySelector('.state')?.textContent.includes('已复算'))
  const check = async (label) => {
    for (const width of widths) {
      await p.setViewportSize({ width, height: width >= 700 ? 768 : 780 })
      await p.waitForTimeout(55)
      const details = await p.evaluate(() => [
        document.documentElement.scrollWidth - innerWidth,
        ...[
          ...document.querySelectorAll(
            '.pocket button,.panel,.ticket-body>.row,.ticket-body>.details,.tabs,.mono,.verdict,.summary,.hero'
          ),
        ]
          .filter((n) => n.scrollWidth - n.clientWidth > 3)
          .map((n) => n.className),
      ])
      assert.deepEqual(details, [0], label + width + ':' + details.join(','))
      if ([320, 390, 1280].includes(width))
        await p.screenshot({ path: out + '/' + label + '-' + width + '.png', fullPage: true })
    }
    await p.setViewportSize({ width: 1280, height: 840 })
  }
  for (const [i, s] of all.entries()) {
    if (i) await q('.round').nth(i).click()
    await ready()
    const full = core.replay(s)
    assert((await text('.verdict')).includes(s.ticket))
    assert((await text('.roundno')).includes(String(s.round)))
    if (i === 0) await check('query')
    await q('.search').fill('999')
    assert((await text('.panel')).includes('没有这张票'))
    await q('.search').fill(s.ticket)
    await q('.verdict').waitFor()
    await q('.line').click()
    const ranks = await q('.ledger button .num').allTextContents()
    same(ranks, full.order)
    if (i === 0) await check('list')
    await q('.ledger button').first().click()
    assert((await text('.verdict')).includes(full.order[0]))
    if (i === 0) assert((await text('.verdict')).includes('已放弃'))
    await q('.tab').nth(1).click()
    await q('.line').click()
    assert((await text('.digest')).includes(full.replay.J))
    if (i === 0) await check('hash')
    for (let j = 0; j < 2; j++) {
      const [file] = await Promise.all([p.waitForEvent('download'), q('.exports button').nth(j).click()])
      const bytes = readFileSync(await file.path())
      const v = inspect(parseStrict(bytes))
      if (!j) assert.equal(bytes.toString(), s.raw)
      assert.equal(v.code, j ? 2 : 8)
      assert.equal(v.replay.J, full.replay.J)
    }
    await q('.tab').nth(2).click()
    for (let j = 0; j < (await q('.demo').count()); j++) {
      await q('.demo').nth(j).click()
      await ready()
      const output = await text('.test-output')
      if (j === 0 || j === 4) assert(output.includes(full.order.length + ' 个名次逐位一致'))
      else assert(output.includes('检出冲突'), output)
      if (j === 1 && i === 0) await check('swap')
    }
    await q('.reset').click()
    await ready()
    assert((await text('.test-output')).includes('原件复核通过'))
    assert((await text('.test-output')).includes(full.replay.J))
  }
  assert.deepEqual(errors, [])
  const data = {
    frozen: all.map((s) => s.round),
    people,
    negative,
    scenarios,
    widths,
    layouts: widths.length * 4,
    offline: true,
    errors,
  }
  writeFileSync(out + '/report.json', JSON.stringify(data, null, 2) + '\n')
  console.log('Offline browser, 3 rounds, 6 verified downloads,', data.layouts, 'layout checks OK')
} finally {
  await browser.close()
}
