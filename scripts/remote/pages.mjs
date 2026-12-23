/** Browser-only presentation overrides. Apply to the disposable build tree,
 * after copying the real campus pages. Never rewrite the WeChat source tree.
 */
import assert from 'node:assert/strict'
import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export function prepareWeb(dir) {
  const root = realpathSync(join(dir, 'src'))
  assert.notEqual(root, realpathSync(fileURLToPath(new URL('../../src', import.meta.url))))
  function patch(target, pairs) {
    const path = join(root, target.includes('/') ? target : 'pages/' + target + '/index.vue')
    let text = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
    for (const [pattern, replacement] of pairs) {
      const changed = text.replace(pattern, replacement)
      assert.notEqual(changed, text, 'Web template mismatch in ' + target + ' for ' + pattern)
      text = changed
    }
    if (!target.includes('/')) text = text.replace(/<QIcon name="(?:arrow-right|chevron-right)"[^>]*\/>/g, '')
    writeFileSync(path, text)
  }
  patch('components/Bar.vue', [['账号与显示', '身份与显示']])
  patch('services/campus.ts', [
    [/登录状态发生变化，请刷新后重试。/g, '浏览器身份发生变化，请刷新后重试。'],
    [
      '请先在已接入的校园登录页登录，或通过微信小程序使用。',
      '浏览器身份失效，请允许本站保存数据后刷新页面。',
    ],
  ])
  patch('services/daily.ts', [
    ['分享卡上的活动编号不完整，请重新打开原分享。', '活动编号不完整，请重新打开邀请链接。'],
    ['请重新登录后再试。', '浏览器身份不可用，请刷新后重试。'],
  ])
  patch('services/state.ts', [
    [
      "return location.origin + location.pathname + '#' + sharePath(id)",
      "return /^D[A-F0-9]{16}$/.test(id) ? location.origin + location.pathname.replace(/index[.]html$/, '') + '#' + sharePath(id) : ''",
    ],
  ])
  patch('home', [
    ['微信邀请', '扫码报名'],
    [
      '填好名额和时间，发到群里就能报名。截止后按约定轮次开奖。',
      '设置名额，分享链接或二维码。报名截止后，用预先约定的公开随机数开奖。',
    ],
    ['平台登记', '按浏览器登记'],
    ['重要名额由独立机构登记，至少 3 位见证人签认。', '尚未接入登记机构。可整理申请或查看见证演练。'],
    ['收到同学的分享卡？', '浏览器身份尚未建立'],
    [
      '从微信聊天点开分享卡就能看活动。登录后，这里会留下你发起和参加过的抽签。',
      '请允许本站保存数据，再刷新页面。收到邀请仍可直接查看公开活动。',
    ],
    ['登录查看我的活动', '重试'],
    ['从分享卡复制活动编号。查公开结果无需登录。', '粘贴活动编号，即可核对公开结果。'],
    ['查看见证公示', '了解独立见证'],
    ['找回我的票根', '未能读取浏览器身份'],
    ['用报名时的微信账号登录，查看日常抽签记录。', '请在报名时使用的浏览器中打开，并允许本站保存数据。'],
    ['微信登录', '重试'],
    ['查找见证活动与凭条', '了解见证流程'],
    ['这里还没有相关的日常抽签', '在此浏览器发起或报名后，活动会显示在这里。'],
    ['账号与显示', '身份与显示'],
    [
      /<button class="line-link" @tap="signed \? logout\(\) : signin\(\)">[\s\S]*?<\/button>/,
      '<view class="web-identity"><text class="item-title">当前使用匿名浏览器身份</text><text class="sub daily-lead">同一浏览器身份每场一票。更换设备、浏览器，清除网站数据或关闭无痕窗口后，无法找回原票和活动管理权。</text></view>',
    ],
    [
      '使用账号区分报名人，不读取通讯录或群成员。日常活动的分享卡和编号均可转发，知晓编号的人可以查看活动及匿名结果。请勿在活动描述中填写敏感信息。',
      '持有链接或编号即可查看活动及匿名结果。网页版无法核实真实身份，换用浏览器可能重复报名。请勿填写个人隐私信息。',
    ],
    [
      '<text v-if="issue" class="alert">{{ issue }}</text>\n    </view>\n    <view class="mobile-nav nav"',
      '<text v-if="signed && !prefs.project && prefs.tab !== 1" class="hint web-footnote">凭当前浏览器识别身份。换设备、换浏览器或清除网站数据后，无法找回原来的票根和管理权。</text>\n      <text v-if="issue" class="alert">{{ issue }}</text>\n    </view>\n    <view class="mobile-nav nav"',
    ],
    ['import { campusLogout, sessionToken }', 'import { sessionToken }'],
    [/async function logout\(\)[\s\S]*?\nfunction enter\(/, 'function enter('],
    ['useRefresh(refresh, 35000)', 'useRefresh(refresh, 15000)'],
  ])
  patch('create', [
    ['收到邀请，直接打开对应场次', '本网站暂未接入独立登记机构'],
    [
      '报名和放弃须由本人在独立登记处确认。四人中至少三人按时签认同一名单，才能按预定轮次开奖。',
      '正式见证须由独立登记处核实资格，并由四人中至少三位按时签认同一份名单。演练使用历史记录，不发放真实席位。',
    ],
    [
      /<view class="search"[\s\S]*?@tap="visit">进入<\/button><\/view\s*>/,
      '<button class="btn daily-lead wide" @tap="witnessDemo"><QIcon name="shield-check" color="#ffffff" />查看见证演练</button>',
    ],
    [
      '领取正式编号后，从这里核对原始规则并转发。没有独立登记时不能发放见证票。',
      '此处仅整理申请材料，不会代为提交或发布。',
    ],
    [
      /<view class="row spread group-head"[\s\S]*?<button class="link" v-if="after" @tap="loadMore">查看更多场次<\/button>\s*<\/view>/,
      '',
    ],
    ["await browse('', n)", 'items.value = []'],
    [
      'function visit() {',
      "function witnessDemo() { window.open(new URL('witness', location.href).href, '_blank', 'noopener,noreferrer') }\nfunction visit() {",
    ],
    ['const periods = [', "const periods = [\n  { name: '1 分钟', n: 1 },"],
    [
      'close.value = Math.ceil((Date.now() + 60000 * n) / 60000) * 60000',
      'close.value = n === 1 ? Date.now() + 60000 : Math.ceil((Date.now() + 60000 * n) / 60000) * 60000',
    ],
    [
      '  live.value = value\n',
      '  live.value = value\n  if (value && selected.value === 1) choosePeriod(1440)\n',
    ],
    ['v-for="p in periods"', 'v-for="p in (live ? periods.slice(1) : periods)"'],
    [
      '<DateTimeField :value="close" @change="customClose" />',
      '<text v-if="selected === 1" class="sub">从预览时起 60 秒后截止。确认发布后，请尽快分享二维码或链接。</text><DateTimeField v-else :value="close" @change="customClose" />',
    ],
    [
      '<text class="sub">预定开奖　{{ stamp(plan.target, \'sec\') }}</text',
      '<text class="sub">{{ selected === 1 ? "截止约 2 分钟后开奖" : "预定开奖　" + stamp(plan.target, "sec") }}</text',
    ],
    [
      '截止约两分钟后，取 Quicknet 第 {{ plan.round }} 轮。信标延迟时等待同一轮。',
      '{{ selected === 1 ? "预览时确定 Quicknet 轮次。信标延迟时等待同一轮。" : "截止约两分钟后，取 Quicknet 第 " + plan.round + " 轮。信标延迟时等待同一轮。" }}',
    ],
    [
      "function preview() {\n  issue.value = ''",
      "function preview() {\n  issue.value = ''\n  if (!live.value && selected.value === 1) choosePeriod(1)",
    ],
    [
      '      const draft = { form: form(), requestId: newRequest() }',
      "      if (selected.value === 1 && close.value - Date.now() < 35000) {\n        choosePeriod(1)\n        issue.value = '确认时间较长，已重新预留 60 秒。请核对新的截止时间和开奖轮次，再确认发布。'\n        return\n      }\n      const draft = { form: form(), requestId: newRequest() }",
    ],
    [
      '任何拿到分享卡的人都能转发。日常场仅按微信登录账号去重，资格和名单由平台管理，不含独立见证。',
      '链接可以转发。同一浏览器身份每场一票，无法核实是否同一人。更换浏览器或清除网站数据后，无法找回管理权。',
    ],
    [
      '日常场由平台负责登记，未经过独立见证。发布后规则锁定，发起人不能报名、指定中签者或重抽。',
      '平台按浏览器身份登记，未经独立见证。发布后规则锁定，发起人不能以当前身份报名、指定中签者或重抽。',
    ],
    ['账号已变化，请重新核对活动。', '浏览器身份已变化，请重新核对活动。'],
  ])
  patch('event', [
    ['报名成功，关闭微信后仍会按时处理。', '报名成功。请用此浏览器回来查签，关闭网页不影响开奖。'],
    ['把活动分享给同学。发起人不参与本场抽签。', '点「分享活动」，让同学扫码或打开链接报名。'],
    ['已报名？微信登录找回票根', '重试读取浏览器身份'],
    ['登录查看我的签', '重试读取身份'],
    ['每个微信登录账号仅一票。', '同一浏览器身份每场一票，无法核实真实身份。'],
    [
      '一个账号只领一张票。报名截止前可撤回或恢复，再次报名沿用原票。',
      '同一浏览器身份每场一票。截止前撤回再报名可恢复原票。请保留此浏览器的网站数据，换设备、换浏览器或退出无痕模式后无法找回票根。',
    ],
    [
      '          : 17500',
      "          : e.phase === 'open' || e.phase === 'sealed' || e.phase === 'drawn' ? 6000 : 30000",
    ],
    [
      '<view v-if="notice" class="alert">',
      '<view v-if="event.phase === \'open\'" class="web-ticker row spread gap wraprow"><text class="sub">距报名截止</text><text class="mono">{{ timeLeft(event.close, now) }}</text></view>\n        <view v-if="notice" class="alert">',
    ],
    [
      '<text class="hint">分享只含活动入口。持有编号的人都可以转发，分享卡不包含你的票根和核销码。</text>',
      '<view class="web-invite"><image v-if="event" class="web-invite-qr" :src="qrInvite(event.id)" mode="aspectFit" aria-label="活动邀请二维码" /><text class="item-title">{{ event.phase === \'open\' ? \'扫码报名\' : \'扫码查看活动\' }}</text><text class="caption">{{ event.seats }} 个名额 · {{ event.count }} 人报名</text></view><text class="hint">链接和二维码可转发，只包含公开活动编号。请在常用浏览器中打开。</text><text class="web-url" selectable>{{ shareLink(event.id) }}</text>',
    ],
    [
      'function again() {',
      "const codes = new Map<string, string>()\nfunction qrInvite(id: string) {\n  if (!/^D[A-F0-9]{16}$/.test(id)) return ''\n  if (!codes.has(id)) codes.set(id, (window as any).qxQR(id))\n  return codes.get(id) || ''\n}\nfunction timeLeft(close: number, now: number) {\n  const left = Math.ceil((close - now) / 1000)\n  if (left <= 0) return '名单封存中'\n  const pad = (v: number) => String(v).padStart(2, '0')\n  return (left >= 86400 ? Math.floor(left / 86400) + ' 天 ' : '') + [Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60].map(pad).join(':')\n}\nfunction again() {",
    ],
  ])
  patch('verify', [['转发分享卡只会打开活动。', '转发公开链接只会打开活动。']])
  patch('quick', [['从原分享卡重新进入', '从原邀请链接重新进入']])
  // The real stylesheet is imported by build-campus after the base theme.
  const styles = join(root, 'styles', 'real.css')
  writeFileSync(styles, readFileSync(styles, 'utf8') + '\n' + webStyle)
}

const webStyle = `
.web-identity {
  padding: 15px 18px;
  border-radius: 14px;
  background: var(--mint);
}
.web-footnote {margin: 14px 3px 0}
.web-invite {
  display:flex; flex-direction:column; align-items:center;
  margin: 13px auto 0; padding: 14px;
  border: 1px solid var(--line); border-radius: 18px;
  background: linear-gradient(150deg,#fafcf6,#e9f3ec);
}
.web-invite-qr {
  flex-shrink:0; display:block;
  width:min(252px, 64vw, 34vh);height:min(252px, 64vw, 34vh);
  min-width:160px; min-height:160px;
  background:white; border-radius:12px; padding:5px; margin-bottom:10px
}
.web-url {
  display:block; word-break:break-all; font: .8em/1.45 var(--numeral);
  color:var(--teal); user-select:text; -webkit-user-select:text;
  margin-top:8px
}
.web-ticker {
  color:var(--teal); background:var(--mint); border-radius:15px;
  padding: 12px var(--pad); margin: 14px 0;
}
.web-ticker .mono {font-size:1.08em; font-weight:700; letter-spacing:.045em}
.screen .sheet[aria-label="邀请与分享"] .sheet-scroll {
  max-height:79vh;
  max-height:79dvh;
}
.qx-real .real-presets .chip {flex:1 0 auto; min-width:4.6em}
.qx-real.detail {padding-bottom:calc(108px + var(--edge))}
.qx-real.detail.large {padding-bottom:calc(168px + var(--edge))}
.qx-real .bar .brand {gap:10px}
@media (min-width:680px){
  body,uni-page-body {
    background-color:#e8efe9;
    background-image:radial-gradient(ellipse at 15% 10%,#f3f4e9 0,transparent 43%),radial-gradient(ellipse at 88% 69%,#dbeae5 0,transparent 46%);
    background-attachment:fixed;
  }
  .screen {
    --gutter:30px; --pad:24px;
    width:100%; max-width:604px; margin:0 auto; min-height:100vh;
    background:#f8f7f1; box-shadow:0 0 0 1px #3459410b, 0 18px 78px #183f3721;
  }
  .screen .bar-inner {min-height:74px}
  .screen .bar {border-bottom:1px solid #dfe6dd;background:#fbfaf6}
  .screen .bar-title {max-width:48%}
  .screen .brand {font-size:1.54em}
  .screen .wrap.narrow {padding-top:14px}
  .screen .heading {margin:0 0 13px; min-height:46px}
  .screen .heading .h1 {font-size:1.56em}
  .screen .mobile-nav, .screen .dock {width:100%;max-width:604px;margin:0 auto}
  .screen .dock {box-shadow:0 -8px 25px #21362907}
  .screen .sheet-scroll {max-height:76vh}
  .screen .feature .plate {padding-bottom:39.5%}
  .screen .feature .plate-letter .italic {font-size:39px}
  .screen .ticket-main {padding-top:21px;padding-bottom:21px}
  .screen .ticket-foot {padding-top:16px;padding-bottom:16px}
  .screen .wide-nav {gap:0}
  .screen .wide-nav button {padding:0 13px; gap:6px; font-size:.93em}
  .screen.large .wide-nav {display:none}
  .screen.large .mobile-nav {display:flex}
  .screen.large {padding-bottom:155px}
  .screen .mobile-nav button {min-width:0}
}
@media(max-width:359px) {
  .qx-real .real-presets .chip {padding:8px 9px;min-width:4em}
}
@media(max-width:480px) {
  .web-invite {padding:10px; margin-top:10px}
  .web-invite-qr {
    width:min(220px,60vw,29vh);
    height:min(220px,60vw,29vh);
  }
}
`
