import automation from 'miniprogram-automator'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
const target = resolve(process.env.QX_NATIVE_OUT || '.local/native-hd')
const sample = JSON.parse(readFileSync('docs/quicknet/featured.json', 'utf8'))
mkdirSync(target, { recursive: true })
const m = await automation.connect({ wsEndpoint: 'ws://127.0.0.1:9474' })
const errors = []
m.on('exception', (err) => errors.push(String(err.message || err)))
try {
  const page = await m.reLaunch('/pages/quick/index?id=' + sample.rid)
  await page.waitFor('.q-tabs')
  const tabs = await page.$$('.q-tabs button')
  assert.equal(tabs.length, 3)
  const offset = await (await page.$('.q-tabs')).offset()
  const info = await m.systemInfo()
  const y = offset.top - Math.max(94, info.statusBarHeight + 46)
  const shot = async (name, top = y) => {
    await m.callWxMethod('pageScrollTo', { scrollTop: Math.floor(top), duration: 0 })
    await delay(750)
    await m.screenshot({ path: resolve(target, name + '.png') })
    const data = readFileSync(resolve(target, name + '.png'))
    console.log(name, data.readUInt32BE(16), data.readUInt32BE(20), '容器位置', await page.scrollTop())
  }
  await shot('witness')
  await tabs[1].tap()
  await page.waitFor('.q-search input')
  const actions = await page.$$('.q-table button')
  const winner = (await Promise.all(actions.map(async (button) => [button, await button.text()]))).find(
    ([, label]) => label.includes(sample.promoted)
  )
  assert(winner)
  await winner[0].tap()
  await delay(500)
  const content = await (await page.$('.screen')).text()
  assert(
    content.includes('原始第 11 位') &&
      content.includes('持席') &&
      content.includes(sample.released + ' 放弃席位') &&
      content.includes(sample.promoted + ' 递补')
  )
  await shot('promoted')
  await tabs[2].tap()
  await page.waitFor('.q-files')
  assert((await (await page.$('.screen')).text()).includes('三文件与完整包原序一致'))
  await shot('replay')
  assert.deepEqual(errors, [])
} finally {
  await m.disconnect()
}
