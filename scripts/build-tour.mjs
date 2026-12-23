// Use only approved WeChat DevTools screens. The private receipt dialog is intentionally absent.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strict as assert } from 'node:assert'
const root = fileURLToPath(new URL('../', import.meta.url))
const dest = resolve(root, 'dist/签序-小程序演示.html')
const assets = resolve(root, '.local/native-product')
const chapters = ['发起活动', '报名领票', '核对名单', '中签递补', '投屏公示']
// Each crop uses [top, bottom] in % of the original, with the whole screen displayed alongside.
const steps = [
  [
    0,
    '01-home',
    '签厅里，发起一场活动',
    '学校摄影社想办一场夜谈，教室只剩 10 个座位。负责人从签厅右上角发起活动。',
    '选票面',
    17.8,
    26.85,
  ],
  [
    0,
    '02-create',
    '给夜谈选一张海岸票面',
    '填好活动名和地点，票面就会显示摄影夜谈的名称和开场时间。草稿可以稍后继续。',
    '设置名额',
    26.9,
    53.2,
  ],
  [
    0,
    '03-rules',
    '设好 10 个席位',
    '这场采用等权抽签。为了演示多人报名，先加入 29 位模拟同学。',
    '预览活动',
    26.5,
    44.9,
  ],
  [
    0,
    '04-preview',
    '发布前，最后核对一遍',
    '地点是嘉庚楼 102，12 月 23 日下午两点截止，三点开奖。发布后锁定名额和规则。',
    '确认发布',
    47.5,
    67.6,
  ],
  [
    0,
    '05-share',
    '把公开活动发给同学',
    '分享页提供活动卡片和编号 EA04A8。拿到编号的同学可以直接查找这场活动。',
    '切到同学视角',
    59.2,
    70.1,
  ],
  [
    1,
    '06-event',
    '还有机会报名吗？',
    '已有 29 人报名，名额只有 10 个。报名期内都可以参加，手速不决定中签。',
    '确认报名',
    54,
    72.3,
  ],
  [
    1,
    '07-confirm',
    '核对身份，确认是本人',
    '再看一眼场次和报名身份，每人只能持有一张有效票。报名成功后会收到私人回执。',
    '领取票根',
    50,
    65.6,
  ],
  [
    1,
    '08-joined',
    '我拿到了 30 号票',
    '票根上写着「已报名」。QX-030 是我在这场活动的票号，中签结果要等开奖。',
    '试试撤回',
    50.4,
    66.4,
  ],
  [
    1,
    '09-withdraw',
    '临时有事，可以先撤回',
    '截止前确认撤回，票就会退出有效名单。计划又有变化，原票仍可恢复。',
    '查看撤回结果',
    55.8,
    72.4,
  ],
  [
    1,
    '09-rejoin',
    '恢复报名，还是这张票',
    '点「恢复原票报名」后再次确认，票号仍是 QX-030，不会多占一次机会。',
    '回到我的签',
    50.5,
    66.5,
  ],
  [
    1,
    '10-mine',
    '参加过的活动，集中查',
    '在「我参与的」里找到摄影夜谈。小铃铛上有红点，提示有新的站内通知。',
    '打开通知',
    46.95,
    57.8,
  ],
  [
    1,
    '11-notices',
    '撤回和恢复，都有记录',
    '从下往上看，依次是报名、撤回和再次报名。点通知就能回到同一场活动。',
    '等名单封存',
    34.7,
    71.45,
  ],
  [
    2,
    '14-sealed',
    '30 人报名，名单已封存',
    '30 张有效票已经封存，每张票的首轮机会都是三分之一。',
    '打开封存名单',
    50.4,
    65,
  ],
  [
    2,
    '14-roster',
    '怎么找到自己的票？',
    '对照公开的匿名票号，可以输入编号查找，也可以点「定位我的票」。',
    '定位我的票',
    34,
    49,
  ],
  [
    2,
    '14-found',
    '找到了，QX-030 在名单里',
    '这张票显示等权抽签，机会为 33.3333%。名字和私人回执都没有出现在表格里。',
    '查看开奖结果',
    78.8,
    94.8,
  ],
  [
    3,
    '15-ticket',
    '30 号票，开奖排第 6',
    '票根上的深绿色标记指向我的位置。前 10 名中签，第 11 名是第一候补。',
    '展开原始顺位',
    50.3,
    75.3,
  ],
  [
    3,
    '15-cutoff',
    '第 10 名和第 11 名',
    'QX-010 占最后一个席位，QX-001 正在候补。只要有人放弃，下一位就能补上。',
    '演示放弃席位',
    74.3,
    90.4,
  ],
  [
    3,
    '16-confirm',
    '中签后去不了，怎么办？',
    '从票根点「放弃我的席位」，小程序会再次提醒。确认后无法撤销，原始排名会保留。',
    '查看递补记录',
    55.8,
    72.4,
  ],
  [
    3,
    '16-log',
    '第一个候补接上空位',
    'QX-030 放弃了席位，QX-001 自动递补。变更记录写明了两张票和发生时间。',
    '对照原始顺位',
    64.5,
    85.9,
  ],
  [
    3,
    '16-order',
    '名次没变，状态变了',
    '第 11 名从「候补 1」变为「已递补」，第 12 名成为新的第一候补。',
    '查看验签',
    82.5,
    90.6,
  ],
  [
    3,
    '17-verify',
    '想复核？从票根进验签',
    '这场演示核对了全部 30 个原始位置。点「逐票回放」还可以查某一张票原来排第几。',
    '回放 1 号票',
    29.2,
    56.3,
  ],
  [
    3,
    '17-replay',
    '为什么是 1 号票递补？',
    '回放 QX-001，它最初排第 11 位，恰好是第一候补。递补记录里能查到它现在已持席。',
    '打开投屏设置',
    22.8,
    43.1,
  ],
  [
    4,
    '19-font',
    '投到大屏，先藏好隐私',
    '打开「投屏隐藏私人信息」，再把字号调到 150%。个人票根、私人通知和回执都会隐藏。',
    '查看我的签',
    64.2,
    88.3,
  ],
  [
    4,
    '19-large',
    '我的签已切到投屏模式',
    '这时打开个人页，旁观者看不到我参加过哪些活动。公开的场次仍能查看。',
    '展示公共结果',
    27,
    41.8,
  ],
  [
    4,
    '19-public',
    '一个空位也没浪费',
    '30 人参加，10 人持席，19 人候补，1 人放弃。在公开页就能看到变更后的结果。',
    '从签厅重新开始',
    56.7,
    71.2,
  ],
]
if (!existsSync(assets)) {
  assert(existsSync(dest), '请在拍摄工作区重建。离线成品含完整实拍原图，放映不依赖工作区。')
  console.log('保留已打包的实拍演示')
} else {
  const png = (path) => 'data:image/png;base64,' + readFileSync(path).toString('base64')
  const frames = steps.map(([group, stem, title, body, action, top, bottom]) => {
    const file = resolve(assets, stem + '.png')
    const bytes = readFileSync(file)
    assert.equal(bytes.readUInt32BE(16), 991, stem)
    assert.equal(bytes.readUInt32BE(20), 2144, stem)
    assert(0 < top && bottom <= 100 && bottom > top && chapters[group])
    return { group, stem, title, body, action, top, bottom, image: png(file) }
  })
  const out = readFileSync(resolve(root, 'scripts/tour.template.html'), 'utf8')
    .replace('__MARK__', () => png(resolve(root, 'src/static/mark.png')))
    .replace(
      '__SEA__',
      () => 'data:image/jpeg;base64,' + readFileSync(resolve(root, 'src/static/sea.jpg')).toString('base64')
    )
    .replace('__DATA__', () => JSON.stringify({ chapters, frames }).replaceAll('<', '\\u003c'))
  mkdirSync(resolve(root, 'dist'), { recursive: true })
  writeFileSync(dest, out)
  console.log(steps.length, '张微信开发者工具画面已打包，文件大小', Buffer.byteLength(out))
}
