import automation from 'miniprogram-automator'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const target = resolve('.local/native')
mkdirSync(target, { recursive: true })
const m = await automation.connect({ wsEndpoint: 'ws://127.0.0.1:9474' })
const errors = []
m.on('exception', (err) => errors.push(String(err.message || err)))
try {
  for (const [name, route, match] of [
    ['home', 'home/index', /近期开放|全部活动/],
    ['event', 'event/index?id=BLUE01', /蓝晒/],
    ['ticket', 'event/index?id=INK005', /活字与纸的下午/],
    ['verify', 'verify/index?id=INK005', /凭证与顺位一致/],
    ['lab', 'lab/index', /机会|实验|模拟/],
    ['quick', 'quick/index', /35040337|同稿见证已签收|DRAND/],
  ]) {
    const page = await m.reLaunch('/pages/' + route)
    let content = ''
    for (let tries = 0; tries < 25; tries++) {
      await delay(300)
      const screen = await page.$('.screen')
      if (screen) content = await screen.text()
      if (match.test(content)) break
    }
    assert.ok(match.test(content), name + ' 未显示预期内容，请检查本机演示服务、演示身份和示例场次')
    await delay(850)
    await m.screenshot({ path: joinFile(name) })
    console.log(name + ' 走查完成')
  }
  assert.deepEqual(errors, [])
} finally {
  await m.disconnect()
}
function joinFile(name) {
  return resolve(target, name + '.png')
}
