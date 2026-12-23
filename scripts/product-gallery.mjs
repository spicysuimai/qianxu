/** Export original PNGs from the WeChat simulator. No screenshot is repainted. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
const out = resolve('docs/双模式'),
  dir = join(out, '微信截图')
mkdirSync(dir, { recursive: true })
const names = [
  ['01-home', '签厅', '按活动的重要程度，选择日常抽签或独立见证。'],
  ['02-create', '发起日常抽签', '填写名额和时间，选择等权或未中补偿。'],
  ['03-open', '查看邀请', '蓝晒工作坊已收到 29 份报名，点击报名可先看确认提示。'],
  ['04-ticket', '领取票根', '本次领取 QX-030。截止前撤回，再报名仍是同一个票号。'],
  ['04-share', '邀请与分享', '只分享活动入口。画面停在邀请面板，未向任何聊天发送消息。'],
  ['05-promoted', '候补递补', '换到羽毛球场次，原中签人放弃后，候补按原序递补。'],
  ['06-verify', '本机验签', '重放已存的 Quicknet 第 35041372 轮，核对原排名与变更。'],
  ['07-mine', '我的签', '同时查看正在报名和已经递补的日常活动。'],
  ['08-lab', '公平实验室', '用实验数据了解补偿与新人首轮机会。'],
  ['09-independent', '申请独立见证', '可先整理申请材料，待独立机构核准后再转发。'],
  ['10-live', '公示与登记', '本次特意保留超过两分钟未同步时的提示。本人登记需到独立登记处确认。'],
  ['11-signed-slip', '导入查签凭条', '本机核对登记签名，显示一笔已签认的历史操作。'],
  ['12-with-slip', '两类票据分开保存', '日常票根随账号找回。见证凭条只在导入过的设备上查阅。'],
]
const entries = names.map(([id, title, note], i) => {
  const from = resolve('.local/native-dual-hd', id + '.png'),
    num = String(i + 1).padStart(2, '0')
  const b = readFileSync(from)
  assert.equal(b.toString('hex', 0, 8), '89504e470d0a1a0a')
  const width = b.readUint32BE(16),
    height = b.readUint32BE(20)
  assert(width >= 960 && height >= 2000)
  const file = num + '-' + title + '.png'
  writeFileSync(join(dir, file), b)
  return { num, title, note, file, width, height, sha256: createHash('sha256').update(b).digest('hex') }
})
writeFileSync(
  join(out, '截图清单.json'),
  JSON.stringify(
    {
      source: '微信开发者工具模拟器',
      environment: '隔离账号与本地服务，非实机与已上线环境',
      version: '0.3.0',
      entries,
    },
    null,
    2
  )
)
const cards = (start, end) =>
  entries
    .slice(start, end)
    .map(
      (x) =>
        `<figure><a class="take" href="微信截图/${x.file}" aria-label="放大查看${x.title}"><img alt="${x.title}小程序截图" src="微信截图/${x.file}" width="${x.width}" height="${x.height}"></a><figcaption><small>${x.num}</small><h3>${x.title}</h3><p>${x.note}</p></figcaption></figure>`
    )
    .join('\n')
const layout = readFileSync('scripts/product-gallery.html', 'utf8')
const html = layout
  .replace('<!-- DAILY -->', cards(0, 5))
  .replace('<!-- RESULT -->', cards(5, 9))
  .replace('<!-- LIVE -->', cards(9))
assert.equal(html.match(/<figure>/g).length, entries.length)
writeFileSync(join(out, '界面预览.html'), html)
console.log(entries.length + ' 张微信原图和本地预览已导出。')
