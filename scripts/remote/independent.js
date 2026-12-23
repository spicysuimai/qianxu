/* global proofReader */
const ui = (id) => document.getElementById(id)
let material = null,
  earlier = null,
  generation = 0
const statusLine = (headline, detail, bad = false) => {
  ui('out').hidden = false
  ui('status').textContent = headline
  ui('status').className = bad ? 'bad' : ''
  ui('message').textContent = detail
}
function clearResult() {
  generation++
  material = null
  earlier = null
  ui('details').replaceChildren()
  ui('out').hidden = true
  ui('trial').hidden = true
  ui('reply').textContent = ''
  ui('verify').disabled = false
}
function add(key, value) {
  const name = document.createElement('dt'),
    text = document.createElement('dd')
  name.textContent = key
  text.textContent = String(value)
  ui('details').append(name, text)
}
async function read(file) {
  if (!file || file.size > 1024 * 1024) throw Error('请使用大小不超过 1 MB 的公开 JSON 文件。')
  const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  const obj = JSON.parse(text)
  if (JSON.stringify(obj) !== text.trim()) throw Error('文件格式已变化，请选取未经编辑的直接导出文件。')
  if (obj.kind !== 'daily' || obj.certified !== false) throw Error('此工具只接受日常抽签导出的材料。')
  return obj
}
ui('verify').onclick = async () => {
  clearResult()
  const n = generation
  const a = ui('prior').files[0],
    b = ui('result').files[0]
  if (!b) return statusLine('还缺一份材料', '请在第二栏选择开奖后导出的公开结果。', true)
  ui('verify').disabled = true
  statusLine('正在核对…', '正在验证公开信标和排名。')
  try {
    const [original, record] = await Promise.all([a ? read(a) : null, read(b)])
    if (n !== generation) return
    if (original?.beacon) throw Error('第一栏要选择开奖前留存的名单。')
    if (!record.beacon) throw Error('第二栏需要已开奖的公开结果。')
    const proof = proofReader().replay(record, original)
    material = record
    earlier = original
    statusLine(
      original ? '复算通过，事前名单一致' : '复算通过，仅限材料内部一致性',
      original
        ? '已比对留存承诺，信标签名、全部名次和所附递补记录均一致。'
        : '未选择事前副本，不能确认名单与开奖前公告相同。'
    )
    add('活动', record.title + ' · ' + record.id)
    add('报名 / 名额', record.roster.length + ' 人 / ' + record.seats + ' 席')
    add(
      '核验协议',
      record.protocol === 'daily-v2' ? '种子揭示与预定信标双重核验' : '历史场 · 名单摘要与预定信标'
    )
    add('信标轮次', 'Quicknet ' + proof.round)
    add('原中签者', proof.order.slice(0, record.seats).join('、') || '无')
    add('当前持席', proof.holders.join('、') || '无')
    add('当前候补', proof.waiting.join('、') || '无')
    add('封存承诺', proof.seal)
    ui('trial').hidden = false
    ui('seed').hidden = !record.seed
    ui('roster').hidden = !record.roster.length
  } catch (e) {
    if (n === generation) statusLine('核验未通过', e.message || '文件损坏或与当前活动不符。', true)
  } finally {
    if (n === generation) {
      ui('verify').disabled = false
      ui('out').scrollIntoView({ block: 'nearest' })
    }
  }
}
function trial(field) {
  if (!material) return
  const altered = JSON.parse(JSON.stringify(material))
  if (field === 'seed') altered.seed = (altered.seed[0] === '0' ? '1' : '0') + altered.seed.slice(1)
  else altered.roster.pop()
  try {
    proofReader().replay(altered, earlier)
    ui('reply').textContent = '未检出变化，请停止使用本次核验结果。'
  } catch (e) {
    ui('reply').textContent = '已拒绝篡改副本 · ' + e.message
  }
}
ui('seed').onclick = () => trial('seed')
ui('roster').onclick = () => trial('roster')
ui('result').onchange = clearResult
ui('prior').onchange = clearResult
ui('clear').onclick = () => {
  ui('result').value = ''
  ui('prior').value = ''
  clearResult()
}
if (location.protocol === 'file:') ui('download').textContent = '当前正在使用离线版'
