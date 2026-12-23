import automation from 'miniprogram-automator'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
const ids = JSON.parse(readFileSync('.local/native-daily-ids.json'))
const m = await automation.connect({ wsEndpoint: 'ws://127.0.0.1:9486' })
const dir = resolve(process.env.QX_NATIVE_OUT || '.local/native-daily')
mkdirSync(dir, { recursive: true })
const faults = []
m.on('exception', (e) => faults.push(String(e.message || e).slice(0, 176)))
let page
try {
  async function screen(name, route, contains) {
    if (route) page = await m.reLaunch('/pages/' + route)
    let s = ''
    for (let n = 0; n < 36; n++) {
      await wait(280)
      const node = await page.$('.screen')
      if (!node) continue
      s = await node.text()
      if (s.includes(contains)) break
    }
    console.log(name, contains, s.includes(contains))
    if (!s.includes(contains)) console.log(s.replace(/[0-9a-fA-F]{12,}/g, '...').slice(0, 360))
    await wait(440)
    await m.screenshot({ path: resolve(dir, name + '.png') })
    assert(s.includes(contains), name + ' did not reach expected state')
    assert(!s.includes('切换身份') && !s.includes('模拟报名') && !s.includes('手动快进'))
    return s
  }
  if (!process.argv.includes('--witness-only')) {
    if (process.argv.includes('--photos')) {
      await screen('01-home', 'home/index', '发起抽签')
      await screen('02-create', 'create/index', '中签名额')
      await screen('03-invite', 'event/index?id=' + ids.open, 'QX-030')
      await screen('04-share', null, '分享活动').then(async () => {
        await (await page.$('.dock .btn')).tap()
        await wait(850)
        await m.screenshot({ path: resolve(dir, '04-share.png') })
      })
    } else if (!process.argv.includes('--resume')) {
      await screen('01-home', 'home/index', '发起抽签')
      await screen('02-create', 'create/index', '中签名额')
      const s = await screen('03-open', 'event/index?id=' + ids.open, '蓝晒工作坊')
      if (s.includes('我要报名')) {
        await (await page.$('.dock .btn')).tap()
        await wait(750)
        const ok = await page.getElementByXpath("//button[contains(.,'确认报名')]")
        if (ok) await ok.tap()
        else console.log('Confirm in the isolated WeChat simulator. No production account is used.')
        for (let i = 0; i < 90; i++) {
          await wait(500)
          if ((await (await page.$('.screen')).text()).includes('QX-030')) break
        }
        await wait(2050)
      }
      await screen('04-ticket', null, 'QX-030')
    }
    await screen('05-promoted', 'event/index?id=' + ids.draw, '已递补中签')
    await screen('06-verify', 'verify/index?id=' + ids.draw, '信标、原始排名与所附变更一致')
    await screen('07-mine', 'home/index?tab=2', '蓝晒工作坊')
    await screen('08-lab', 'lab/index', '公平实验室')
  }
  if (ids.rid && ids.slip) {
    await screen('09-independent', 'create/index?kind=live', '已核准的活动')
    const apply = await page.$('.line-link')
    await apply.tap()
    await wait(460)
    await screen('09-independent', null, '整理申请材料')
    await screen('10-live', 'quick/index?id=' + ids.rid, '前往登记处报名')
    const pick = async (selector) => {
      const item = await page.getElementByXpath(selector)
      assert(item, selector)
      return item
    }
    await (await pick("//button[contains(.,'导入查签凭条')]")).tap()
    await wait(800)
    const field = await pick('//textarea')
    await field.input(ids.slip)
    await wait(450)
    await (await pick("//button[contains(.,'在本机核对并保存')]")).tap()
    await wait(2300)
    await screen('11-signed-slip', null, '登记方签名已核对')
    await screen('12-with-slip', 'home/index?tab=2', '蓝晒课')
  }
  assert.deepEqual(faults, [])
  console.log('Native simulator QA passed: cloud bridge substituted only in disposable project.')
} finally {
  if (faults.length) console.log(faults.slice(0, 3))
  await m.disconnect()
}
