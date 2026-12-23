import automation from 'miniprogram-automator'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
const target = resolve('.local/pocket-native')
const expected = JSON.parse(readFileSync('docs/quicknet/核验摘要.json', 'utf8')).rounds
mkdirSync(target, { recursive: true })
const m = await automation.connect({ wsEndpoint: 'ws://127.0.0.1:9474' })
const errors = []
m.on('exception', (e) => errors.push(String(e.message || e)))
try {
  const p = await m.reLaunch('/pages/pocket/index')
  await p.waitFor('.verdict')
  const body = async () => (await p.$('.pocket')).text()
  const click = async (sel, index = 0) => {
    const item = (await p.$$(sel))[index]
    assert(item, sel + index)
    await item.tap()
    await delay(450)
  }
  const shot = async (name, top = false) => {
    await m.callWxMethod('pageScrollTo', { scrollTop: 0, duration: 0 })
    await delay(230)
    const offset = await (await p.$('.tabs')).offset()
    const info = await m.systemInfo()
    await m.callWxMethod('pageScrollTo', {
      scrollTop: top ? 0 : Math.max(0, Math.floor(offset.top - Math.max(94, info.statusBarHeight + 46))),
      duration: 0,
    })
    await delay(410)
    const path = resolve(target, name + '.png')
    await m.screenshot({ path })
    const buf = readFileSync(path)
    console.log(name, buf.readUInt32BE(16), buf.readUInt32BE(20))
  }
  for (const [i, n] of [35040337, 35041428, 35041371].entries()) {
    const row = expected.find((x) => x.round === n)
    if (i) await click('.round', i)
    await p.waitFor('.verdict')
    let screen = await body()
    assert(
      screen.includes(String(n)) &&
        screen.includes(row.trace) &&
        screen.includes('原始第 ' + row.rank + ' 位'),
      screen.slice(-300)
    )
    if (!i) {
      await shot('receipt', true)
      assert(screen.includes('递补持席'))
      await shot('promoted')
      await click('.pill', 1)
      assert((await body()).includes('已放弃'))
      await click('.pill', 0)
      await click('.line')
      assert.equal((await p.$$('.ledger button')).length, 30)
      await click('.ledger button', 10)
    }
    await click('.tab', 1)
    assert((await body()).includes('终态已核对'))
    await click('.line')
    assert((await body()).includes(row.J))
    await click('.tab', 2)
    await click('.demo', 0)
    assert((await body()).includes(row.people + ' 个名次逐位一致'))
    if (!i) {
      await shot('three')
      for (const [idx, title] of [
        '中签与候补',
        '唯一场次与见证',
        '随机信标与种子',
        '30 个名次逐位一致',
        '随机信标与种子',
        '权益变更',
      ].entries()) {
        await click('.demo', idx + 1)
        const a = await (await p.$('.test-output')).text()
        assert(a.includes(title) && (idx === 3 || a.includes('检出冲突')), a)
        if (idx === 0) await shot('swapped')
      }
      await click('.reset')
      assert((await body()).includes('原件复核通过'))
    }
    console.log(n, row.people, 'offline positions verified on simulator')
  }
  assert.deepEqual(errors, [])
} finally {
  await m.disconnect()
}
