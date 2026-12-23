/** Text and virtual-time controls for the isolated, single HTML rehearsal only. */
import {readFileSync, writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'
export function prepareRehearsal(dir) {
  assert(dir.includes('campus-'))
  function patch(page, pairs) {
    const path = join(dir, 'src/pages', page, 'index.vue')
    let value = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
    for (const [from,to] of pairs) {
      const next = value.replace(from,to)
      assert.notEqual(next,value, 'Offline page mismatch: ' + page + ' ' + from)
      value = next
    }
    writeFileSync(path,value)
  }
  patch('home', [
    ['微信邀请','本机邀请'],
    ['填好名额和时间，发到群里就能报名。截止后按约定轮次开奖。','填好名额，切换同学报名。封存名单后，用已保存的信标演示开奖。'],
    ['平台登记','离线演示'],
    ['公开随机数','历史信标'],
    [/<button class="line-link" @tap="signed \? logout\(\) : signin\(\)">[\s\S]*?<\/button>/,
      '<text class="sub">当前使用本机演示身份。可在演示控制中切换同学，演示数据仅用于本页。</text>'],
    ['使用账号区分报名人，不读取通讯录或群成员。日常活动的分享卡和编号均可转发，知晓编号的人可以查看活动及匿名结果。请勿在活动描述中填写敏感信息。','这是本机离线体验。没有连接微信，不会向其他人发送消息。请勿在活动描述中填写敏感信息。'],
  ])
  patch('create',[
    ['报名截止 · 北京时间',"{{ live ? '报名截止 · 北京时间' : '演示时长 · 手动推进' }}"],
    ['<DateTimeField :value="close"','<DateTimeField v-if="live" :value="close"'],
    ['预定开奖　{{ stamp(plan.target, \'sec\') }}','演示开奖　{{ stamp(plan.target, \'sec\') }}'],
    ['截止约两分钟后，取 Quicknet 第 {{ plan.round }} 轮。信标延迟时等待同一轮。','已保存 Quicknet 第 {{ plan.round }} 轮的历史签名。发布后手动截止、开奖，无需等待。'],
    ['任何拿到分享卡的人都能转发。日常场仅按微信登录账号去重，资格和名单由平台管理，不含独立见证。','时间对应已保存的历史信标。请切换本机身份报名，模拟结果不用于实际发放。'],
    ['日常场由平台负责登记，未经过独立见证。发布后规则锁定，发起人不能报名、指定中签者或重抽。','本机演示不连接微信，发起人不可参加自己的抽签。发布后可在演示控制中切换同学。'],
    ['明天此时','24 小时'],
    ['  close.value = Math.ceil((Date.now() + 60000 * n) / 60000) * 60000',
      '  close.value = live.value ? Math.ceil((Date.now() + 60000 * n) / 60000) * 60000 : window.fileDemo.close(n, prev.value)'],
    ['  live.value = value\n','  live.value = value\n  choosePeriod(value ? 1440 : 15)\n'],
    ['else if (close.value < Date.now() + 30000 || close.value > Date.now() + 90 * 86400000)', 'else if (live.value && (close.value < Date.now() + 30000 || close.value > Date.now() + 90 * 86400000))'],
    ['    close: close.value,','    close: close.value,\n    ...(!live.value ? { rehearsalMinutes: selected.value } : {}),']
  ])
  patch('event',[
    ['把活动分享给同学。发起人不参与本场抽签。','在演示控制中切换同学报名，发起人不参与本场抽签。'],
    ['分享只含活动入口。持有编号的人都可以转发，分享卡不包含你的票根和核销码。','切换同学即可在本页打开这场活动。编号仅在本次离线演示中有效，不能发送微信邀请。'],
    ['<button class="btn wide daily-lead" @tap="copy(shareLink(event.id) || event.id)">复制邀请链接</button>','<button class="btn wide daily-lead" @tap="inviteOffline">切换同学报名</button>'],
    ['function again() {','function inviteOffline() { window.fileDemo.invite() }\nfunction again() {'],
    ["'距预定开奖约 ' + Math.ceil((event.target - now) / 1000) + ' 秒。'", "'可先留存名单，再点演示控制中的「模拟开奖」。'"],
    ['    now.value = e.now + Math.max(0, Date.now() - synced.value)','    now.value = e.now'],
    ['>报名截止</text>', '>模拟截止</text>'],
    ['>预定开奖</text>', '>模拟开奖</text>'],
  ])
  patch('verify', [
    ['日常场由平台管理身份、名单和变更，未经独立见证。复算只核对所提供的材料。','本机离线演示使用已公布的历史信标。复算仅检查材料一致性，不能证明现场随机性或外部见证。'],
    ["save(data, id + '-' + stage + '-' + suffix)", "save(data, 'DEMO-' + id + '-' + stage + '-' + suffix)"],
  ])
}
