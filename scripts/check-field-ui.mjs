import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { createServer } from 'node:net'
import { field, genesis } from '../tests/support/field.mjs'
import { serveOffice } from '../ceremony/services.mjs'
import { startWitness } from '../tools/witness/service.mjs'
import { boardLink } from '../ceremony/http.mjs'
import { random } from '../ceremony/vault.mjs'
import { targetAt } from '../server/proof-core.mjs'
const dest = resolve(process.env.QX_OFFICE_SHOTS || '.local/field-ui')
mkdirSync(dest, { recursive: true })
const errors = [],
  report = []
async function free() {
  const s = createServer()
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok))
  const port = s.address().port
  await new Promise((ok) => s.close(ok))
  return port
}
const rb = await free(),
  bb = await free(),
  origins = { registry: 'http://127.0.0.1:' + rb, board: 'http://127.0.0.1:' + bb }
// A historical interoperability fixture, not claimed as the current time.
const f = field({ base: genesis + 999 * 3000 - 96000, origins, people: 30, mandate: { seats: 10 } })
const {
  rid,
  nodes: { registry, board },
  users,
  m,
  anchors,
} = f
const bp = boardLink(origins.board)
const a = await serveOffice(registry, { port: rb, tickMs: 0 })
const b = await serveOffice(board, { port: bb, tickMs: 0 })
const ws = await startWitness({ dir: join(f.root, 'w1'), clock: f.clock })
const browser = await chromium.launch({
  executablePath: [
    process.env.BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((x) => x && existsSync(x)),
})
const context = await browser.newContext({ viewport: { width: 1250, height: 900 }, locale: 'zh-CN' })
const page = await context.newPage()
page.setDefaultTimeout(5400)
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('status of 4')) errors.push(m.text().slice(0, 180))
})
const selector = (s) => page.locator(s)
const btn = (text) => page.getByRole('button', { name: text, exact: true }).last().click()
const viewText = (s) => page.getByText(s, { exact: true }).first().waitFor({ state: 'visible' })
const snap = async (name, fullPage = false) => {
  await page.waitForTimeout(520)
  await page.screenshot({ path: join(dest, name + '.png'), fullPage })
}
async function fit(name) {
  for (const w of [320, 375, 390, 430, 1250]) {
    await page.setViewportSize({ width: w, height: w < 800 ? 844 : 900 })
    const delta = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(delta <= 1, name + ' · ' + w + ' 横向溢出 ' + delta)
    if (w === 390) await snap(name + '-phone')
  }
  await snap(name)
  report.push(name)
}
const u = origins.registry + '/r/' + rid
try {
  registry.provision(rid, f.accounts)
  await registry.reconcile(rid, bp)
  f.set(m.open)
  for (const person of users.slice(0, 29)) f.act(person)
  await page.goto(u)
  await viewText('办理本人事项')
  await fit('11-registry')
  await selector('input[type=password]').first().fill(users.at(-1))
  await selector('form button.primary').first().click()
  await btn('报名')
  await selector('dialog[open]').waitFor()
  await selector('dialog input[type=password]').fill(users.at(-1))
  await btn('确认报名')
  await viewText('保存本人回执')
  assert.equal(registry.view(rid).count, 30)
  await fit('12-registered')
  const [receipt] = await Promise.all([page.waitForEvent('download'), btn('保存本人回执')])
  assert.equal(JSON.parse(readFileSync(await receipt.path(), 'utf8')).ticket, 'QX-030')
  await btn('撤回报名')
  await selector('dialog input[type=password]').fill(users.at(-1))
  await btn('确认撤回报名')
  await btn('恢复原票报名')
  await selector('dialog input[type=password]').fill(users.at(-1))
  await btn('确认报名')
  await viewText('已报名')
  assert.equal(registry.view(rid).issued, 30)
  f.set(m.review)
  await registry.reconcile(rid, bp)
  const draft = board.archive(rid, 'draft')
  await page.goto(u)
  await page.getByText('为见证人提供加密包').click()
  const [packet] = await Promise.all([page.waitForEvent('download'), page.getByText('见证人 01').click()])
  await page.goto(ws.url)
  await selector('#unlock [name=password]').fill(f.passwords.w1)
  await selector('#unlock button').click()
  await selector('#card').waitFor()
  await fit('13-witness')
  await selector('#load [name=rid]').fill(rid)
  await selector('#load [name=fingerprint]').fill('a'.repeat(64))
  await selector('#load [name=packet]').setInputFiles(await packet.path())
  await selector('#load button').click()
  await selector('#error:not([hidden])').waitFor()
  assert.equal(await selector('#sign:visible').count(), 0)
  await selector('#load [name=fingerprint]').fill(anchors.fingerprint)
  await selector('#load button').click()
  await selector('#sign:visible').waitFor()
  assert.equal(await selector('#tickets tr').count(), 30)
  await fit('14-review')
  for (const input of await selector('#checklist input').all()) await input.check()
  await selector('[name=suffix]').fill(draft.C.slice(-8))
  await selector('#sign-button').click()
  await selector('#send').waitFor()
  await selector('#send').click()
  await page.getByText(/已接收，目前有/).waitFor()
  await snap('15-signed')
  for (const id of ['w3', 'w2']) await bp.witness(rid, await f.endorse(id, false))
  assert.equal(board.summary(rid).status, 'sealed')
  await page.goto(origins.board + '/b/' + rid)
  await viewText('签收原件')
  await fit('16-board')
  f.set(targetAt(m.plan))
  const raw = JSON.parse(readFileSync('tools/verify/fixtures/quicknet-1000.json'))
  await bp.beacon(rid, raw)
  await registry.reconcile(rid, bp)
  await viewText('原始顺位与当前席位')
  assert.equal(await selector('#sync:not([hidden])').count(), 0)
  await fit('17-drawn')
  assert.equal(await selector('tbody tr').count(), 30)
  await page.goto(u)
  await selector('input[type=password]').first().fill(users[29])
  await selector('form button.primary').first().click()
  await viewText('保存本人回执')
  await page.getByText('封存首轮机会', { exact: true }).waitFor()
  await fit('18-personal')
  assert.deepEqual(errors, [])
  writeFileSync(
    join(dest, 'roles.json'),
    JSON.stringify({ report, errors, source: 'historical-1000', device: 'headless-edge' }, null, 2)
  )
  console.log(report)
} catch (e) {
  console.error(
    String(e.message).slice(0, 350),
    (
      await selector('#error')
        .first()
        .textContent({ timeout: 300 })
        .catch(() => '')
    )?.slice(0, 200),
    errors
  )
  await snap('error', true)
  process.exitCode = 1
} finally {
  await browser.close()
  await ws.close()
  await a.close()
  await b.close()
  f.close()
}
