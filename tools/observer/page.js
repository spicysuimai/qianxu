'use strict'
const $ = (id) => document.getElementById(id)
const set = (id, content) => ($(id).textContent = content || '')
function el(tag, text = '', cls = '') {
  const e = document.createElement(tag)
  e.textContent = text
  if (cls) e.className = cls
  return e
}
const read = async (file) => {
  if (!file?.size || file.size > 6291456)
    throw Error('文件过大或为空。请导入体积不超过 6 MiB 的原始 JSON 材料。')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
}
const time = (t) => new Date(t + 28800000).toISOString().slice(0, 19).replace('T', ' ') + ' 北京时间'
function showError(msg) {
  set('error', msg)
  $('error').hidden = false
  $('error').scrollIntoView({ block: 'center' })
}
fetch('/version')
  .then((r) => r.json())
  .then(({ hash, sample }) => {
    set('manifest', hash)
    set('round', sample)
  })
  .catch(() => showError('请先启动本机复核工具'))
let busy = false
async function run(input) {
  if (busy) return
  busy = true
  const buttons = ['inspect', 'sample', 'minimal'].map($)
  buttons.forEach((b) => (b.disabled = true))
  $('error').hidden = true
  try {
    const data = await input()
    const response = await fetch('/inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-QX-Observer': '2' },
      body: JSON.stringify(data),
    })
    const report = await response.json()
    if (!response.ok) throw Error(report.error)
    render(report, data.trace)
  } catch (e) {
    showError(e.message === 'Failed to fetch' ? '请确认复核台仍在本机运行。' : e.message)
  } finally {
    buttons.forEach((b) => (b.disabled = false))
    busy = false
  }
}
for (const id of ['minimal', 'sample']) {
  $(id).onclick = () =>
    run(async () => {
      const r = await fetch('/sample')
      if (!r.ok) throw Error('示例文件缺失，请检查解压目录')
      const text = await r.text()
      if (id === 'sample') return { sources: { bundle: text }, trace: 'QX-017' }
      const demo = JSON.parse(text)
      return {
        sources: Object.fromEntries(['trust', 'receipt', 'beacon'].map((k) => [k, JSON.stringify(demo[k])])),
        trace: 'QX-017',
      }
    })
}
for (const name of ['dragenter', 'dragover', 'dragleave', 'drop'])
  $('drop').addEventListener(name, (e) => {
    e.preventDefault()
    $('drop').classList.toggle('dragging', ['dragenter', 'dragover'].includes(name))
    if (name === 'drop') {
      $('files').files = e.dataTransfer.files
      showFiles()
    }
  })
function showFiles() {
  set('selected', Array.from($('files').files, (f) => f.name).join('　'))
}
$('files').onchange = showFiles
$('check').onsubmit = (e) => {
  e.preventDefault()
  run(async () => {
    const list = [...$('files').files]
    if (!list.length || list.length > 6) throw Error('请选择一个整包，或最多六份原件')
    const sources = {},
      anchors = {}
    for (const f of list) {
      const key = f.name.match(/(?:^|[-_])(trust|receipt|beacon|reveal|draw|changes)\.json$/)?.[1] || 'bundle'
      if (Object.hasOwn(sources, key))
        throw Error('存在重复文件。分文件请保留原名，并检查是否选了两份相同类型的材料。')
      sources[key] = await read(f)
    }
    for (const key of ['rid', 'authorityKey', 'fingerprint']) anchors[key] = $(key).value.trim()
    if ($('approval').files.length) anchors.approval = await read($('approval').files[0])
    const reference = $('prior').files.length ? await read($('prior').files[0]) : undefined
    const optional = async (id) => ($(id).files.length ? read($(id).files[0]) : undefined)
    const personal = await optional('own')
    const projection = await optional('journal')
    const supplements = await optional('additional')
    return {
      sources,
      trace: $('ticket').value.trim().toUpperCase(),
      anchors,
      reference,
      personal,
      projection,
      supplements,
    }
  })
}
$('again').onclick = () => {
  $('report').hidden = true
  $('start').hidden = false
  window.scrollTo(0, 0)
  for (const k of ['own', 'journal', 'additional']) $(k).value = ''
  set('self', '')
  $('self').hidden = true
  $('export').onclick = null
}
function render(report, trace) {
  const r = report.replay || {},
    ch = report.changes || {},
    order = r.order || []
  const live = report.mode === 'live'
  const bad = [3, 4, 5].includes(report.code)
  $('verdict').className =
    'card' + (bad ? ' conflict' : report.code === 0 || report.code === 8 ? '' : ' incomplete')
  set(
    'type',
    report.beaconSource === 'quicknet'
      ? live
        ? '外部场材料 · Quicknet'
        : '实网联调 · Quicknet'
      : '本机模拟材料'
  )
  set('summary', report.summary)
  set('scope', [report.source, report.independence, report.toolNotice].filter(Boolean).join('。') + '。')
  set('address', report.rid)
  set('code', '退出码 ' + report.code)
  set('comparison', report.compared)
  set('secondary', report.supplementary?.join('。'))
  $('self').hidden = !report.personalCheck
  set('self', report.personalCheck)
  delete report.personalCheck
  $('own').value = ''
  $('digests').replaceChildren()
  for (const [k, v] of Object.entries({
    T: '受信配置',
    G: '登记规则',
    S: '种子承诺',
    F: '名单',
    C: '同稿封存',
    Z: '信标签名摘要',
    K: '抽取键',
    J: '全序',
  })) {
    if (!r[k]) continue
    $('digests').append(el('strong', v + ' ' + k), el('div', r[k], 'code'))
  }
  if (!$('digests').childElementCount) $('digests').append(el('p', '尚未取得可核对的指纹。'))
  $('steps').replaceChildren()
  for (const [i, [name, status]] of [
    [
      '登记与见证',
      r.witnesses?.length
        ? r.witnesses.join(' · ') + ' 同稿签认。完整签收于 ' + time(r.postedAt)
        : r.registeredAt
          ? '仅确认首次登记，封存未核实'
          : '未能核实',
    ],
    [
      '名单与档位',
      r.F
        ? report.count + ' 张有效票，' + report.seats + ' 席。按 ' + report.rule + ' 核对匿名档位。'
        : '待核对',
    ],
    ['随机信标与种子', r.Z ? '第 ' + r.round + ' 轮信标通过，' + report.reveal : '尚无通过核对的信标'],
    ['原始顺位', r.J ? report.claim + '。公分母 D = ' + r.D + '，起点 U = ' + r.U + '。' : '未取得原序'],
    [
      '所附权益进度',
      ch.error ||
        (ch.asOf
          ? ch.status + ' · 第 ' + ch.seq + ' 次变更，' + time(ch.asOf)
          : '无可核对进度。请另查独立公告簿最新记录。'),
    ],
  ].entries()) {
    const row = el('div', '', 'step'),
      body = el('div')
    body.append(el('b', name), el('p', status))
    row.append(el('span', String(i + 1).padStart(2, '0')), body)
    $('steps').append(row)
  }
  $('traceCard').hidden = !order.length
  $('find').replaceChildren()
  $('order').replaceChildren()
  if (order.length) {
    set('total', order.length + ' 份原始顺位')
    const outcome = (id) =>
      ch.seated
        ? ch.seated.includes(id)
          ? '持席'
          : ch.waiting.includes(id)
            ? '候补第 ' + (ch.waiting.indexOf(id) + 1) + ' 位'
            : '已放弃或退出'
        : '未核对'
    function find(id) {
      $('find').value = id
      const i = order.indexOf(id)
      for (const row of $('order').children)
        row.firstElementChild.classList.toggle('picked', row.dataset.id === id)
      if (i < 0) {
        $('trace').replaceChildren(el('b', '未在本场有效名单中找到 ' + id))
        return
      }
      const part = r.intervals.find((x) => x.ticketId === id)
      $('trace').replaceChildren(
        el('span', id + '　/　' + part.tier + ' 档　/　首轮 ' + part.fraction, 'mono'),
        el(
          'h2',
          '原始第 ' +
            (i + 1) +
            ' 位 · ' +
            (i < report.seats ? '中签' : '候补第 ' + (i + 1 - report.seats) + ' 位')
        ),
        el('p', '所附进度　' + outcome(id)),
        el(
          'p',
          '首次洗牌第 ' +
            (r.pool.indexOf(id) + 1) +
            ' 位，区间 [' +
            part.left +
            ', ' +
            part.right +
            ')，' +
            (part.point === null ? '没有命中点。' : '命中 ' + part.point + '。'),
          'hint'
        )
      )
    }
    for (const id of [...order].sort()) $('find').add(new Option(id, id))
    $('find').onchange = () => find($('find').value)
    order.forEach((id, index) => {
      const row = el('li'),
        b = el('button')
      row.dataset.id = id
      b.append(
        el('span', String(index + 1).padStart(2, '0') + '　' + id),
        el('span', index < report.seats ? '中签' : '候补'),
        el('span', outcome(id))
      )
      b.onclick = () => {
        find(id)
        $('find').focus()
      }
      row.append(b)
      $('order').append(row)
    })
    find(trace || order[0])
  }
  $('export').onclick = () => {
    const a = el('a')
    a.download = 'qianxu-replay-' + (report.rid || 'check') + '.json'
    a.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }))
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  }
  $('start').hidden = true
  $('report').hidden = false
  window.scrollTo(0, 0)
  $('verdict').focus({ preventScroll: true })
}
