'use strict'
const $ = (id) => document.getElementById(id)
const set = (id, text) => ($(id).textContent = text)
const token = location.hash.slice(1) || sessionStorage.getItem('local-unlock')
if (location.hash) {
  sessionStorage.setItem('local-unlock', token)
  history.replaceState(null, '', '/')
}
const when = (ms) => new Date(ms + 28800000).toISOString().slice(0, 19).replace('T', ' ')
const build = (tag, text, cls) => {
  const el = document.createElement(tag)
  el.textContent = text
  if (cls) el.className = cls
  return el
}
const api = async (path, payload = {}) => {
  const res = await fetch('/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify(payload),
  })
  const body = await res.json()
  if (!res.ok) throw Error(body.error)
  return body
}
const download = (obj, name) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: 'application/json' }))
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 8000)
}
const readFile = async (file) => {
  if (!file?.size || file.size > 5 * 1024 * 1024) throw Error('请选择有效的 JSON 文件，最多 5 MiB')
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer())
}
let busy = false,
  card = null,
  review = null,
  done = null,
  idle
const refreshIdle = () => {
  clearTimeout(idle)
  if (card)
    idle = setTimeout(async () => {
      try {
        await api('lock')
      } finally {
        location.reload()
      }
    }, 590000)
}
const run = (fn) => async (e) => {
  e?.preventDefault()
  if (busy) return
  busy = true
  $('error').hidden = true
  const b = e?.submitter || (e?.currentTarget?.tagName === 'BUTTON' ? e.currentTarget : null)
  const old = b?.textContent
  if (b) {
    b.disabled = true
    b.textContent = '正在核对…'
  }
  try {
    await fn(e)
    refreshIdle()
  } catch (err) {
    set('error', err.message === 'Failed to fetch' ? '无法访问本机服务，请检查启动窗口。' : err.message)
    $('error').hidden = false
    $('error').scrollIntoView({ block: 'center' })
  } finally {
    if (b) {
      b.disabled = false
      b.textContent = old
    }
    busy = false
  }
}
function show(index) {
  ;['begin', 'import', 'review', 'complete'].forEach((id, i) => ($(id).hidden = i !== index))
  document.querySelectorAll('.progress span').forEach((el, i) => {
    el.className = i === index ? 'now' : i < index ? 'past' : ''
    if (i === index) el.setAttribute('aria-current', 'step')
    else el.removeAttribute('aria-current')
  })
  $('lock').hidden = index === 0
  set('protection', index ? '仅本机解锁' : '仅此设备')
  window.scrollTo(0, 0)
}
function welcome(c) {
  card = c
  set('holder', c.holder)
  set('role', '见证人 0' + c.role.slice(1))
  set('key', c.key)
  set('environment', c.env === 'live' ? '外部正式场专用 · 仍须核对机构授权' : '实网联调专用 · 不能签署正式场')
  $('live-files').hidden = c.env !== 'live'
  show(1)
}
run(async () => {
  const s = await api('status')
  set('tool', s.toolHash)
  if (s.env)
    for (const el of document.querySelectorAll('input[name=env]')) {
      el.checked = el.value === s.env
      el.defaultChecked = el.checked
      el.disabled = !el.checked
    }
  if (s.card) return welcome(s.card)
  show(0)
  $('init').hidden = s.exists
  $('unlock').hidden = !s.exists
  set('greeting', s.exists ? '解锁本机见证簿' : '创建本机见证簿')
  if (s.exists) set('intro', '口令只交给本机进程。离开时请锁定，会话空闲十分钟后自动锁定。')
})()
for (const id of ['init', 'unlock']) {
  $(id).onsubmit = run(async (e) => {
    const form = e.target,
      body = Object.fromEntries(new FormData(form))
    if (id === 'init' && body.password !== body.confirm) throw Error('两次口令不一致')
    delete body.confirm
    try {
      const s = await api(id, body)
      welcome(s.card)
    } finally {
      form.reset()
    }
  })
}
$('lock').onclick = run(async () => {
  await api('lock')
  location.reload()
})
$('card').onclick = () => download(card, card.role + '-public')
for (const action of ['dragenter', 'dragover', 'dragleave', 'drop'])
  $('drop').addEventListener(action, (e) => {
    e.preventDefault()
    $('drop').classList.toggle('dragging', ['dragenter', 'dragover'].includes(action))
    if (action === 'drop' && e.dataTransfer.files.length === 1)
      $('load').elements.packet.files = e.dataTransfer.files
  })
$('load').onsubmit = run(async (e) => {
  const form = Object.fromEntries(new FormData(e.target))
  const packet = await readFile(form.packet),
    approval = card.env === 'live' ? await readFile(form.approval) : undefined
  const { view: v, reviewId } = await api('review', { ...form, packet, approval })
  review = { view: v, reviewId }
  set('title', v.title)
  set('subtitle', v.rid + '　·　' + v.unit + '　·　' + v.site + '　·　' + v.purpose + '　·　' + v.eligibility)
  $('facts').replaceChildren(
    ...[
      ['有效报名', v.headcount + ' 人'],
      ['分配名额', v.seats + ' 席'],
      ['指定原轮', v.round],
      ['见证截止', when(v.bind).slice(11)],
    ].map(([k, val]) => {
      const div = build('div', '')
      div.append(build('span', k), build('b', val))
      return div
    })
  )
  set(
    'rebuild',
    v.issued +
      ' 张已发票，' +
      v.actions +
      ' 项受理，' +
      v.disputes +
      ' 项异议已复核。' +
      (v.mode === 'equal' ? '等权抽签。' : '按本系列参场记录重算补偿档位。')
  )
  $('tickets').replaceChildren(
    ...v.rates.map((row) => {
      const tr = build('tr', '')
      for (const cell of [row.ticketId, row.tier, row.fraction, Number((row.rate * 100).toFixed(5)) + '%'])
        tr.append(build('td', cell))
      return tr
    })
  )
  const facts = [
    ['封存承诺 C', v.C],
    ['受信配置 T', v.T],
    ['规则 G', v.G],
    ['名单 F', v.F],
    ['种子承诺 S', v.S],
    ['登记方', v.registry],
    ['公告簿', v.board],
    ['首次登记', when(v.registeredAt)],
    ['报名截止', when(v.close)],
    ['锁稿时间', when(v.lockedAt)],
    ['指定轮时间', when(v.targetAt)],
  ]
  $('digests').replaceChildren(
    build('p', '全部时间按北京时间显示。托管原文与初始承诺已核对。'),
    ...facts.flatMap(([k, x]) => [build('strong', k), build('div', x, 'code')])
  )
  set(
    'until',
    v.canSign
      ? '请在 ' + when(v.bind) + ' 前完成。该操作会永久锁定本机的签认对象。'
      : '当前不在可签认时间内，只能核对。'
  )
  $('checklist').replaceChildren(
    ...v.checklist.map((desc) => {
      const label = build('label', '', 'attest')
      const b = build('input', '')
      b.type = 'checkbox'
      b.required = true
      label.append(b, build('span', desc))
      return label
    })
  )
  $('sign').reset()
  $('sign-button').disabled = !v.canSign
  show(2)
})
$('retry').onclick = () => {
  review = null
  show(1)
}
$('sign').onsubmit = run(async (e) => {
  const checks = [...$('checklist').querySelectorAll('input')].map((b) => b.checked)
  const result = await api('sign', {
    reviewId: review.reviewId,
    checks,
    suffix: e.target.elements.suffix.value.trim(),
  })
  done = result
  set(
    'signed',
    result.rid +
      ' · ' +
      card.role +
      '　请交给 ' +
      review.view.board +
      '。单人签名还需公告簿接收并取得足够见证。'
  )
  set('signature', result.signature[1])
  set('send-result', '')
  $('send').hidden = false
  show(3)
})
$('download').onclick = () => download(done, done.rid + '-' + card.role + '-signed')
$('send').onclick = run(async () => {
  const result = await api('submit', { rid: done.rid, C: done.C })
  set(
    'send-result',
    result.postedAt
      ? '公告簿已签收完整名单 · ' + when(result.postedAt)
      : '公告簿已接收，目前有 ' + result.signers.length + ' / 4 份签名。'
  )
  $('send').hidden = true
})
$('done').onclick = () => {
  review = done = null
  $('load').reset()
  show(1)
}
$('escrow').onsubmit = run(async (e) => {
  const f = Object.fromEntries(new FormData(e.target))
  const reveal = await api('reveal', { rid: f.rid, beacon: await readFile(f.beacon) })
  download(reveal, 'reveal')
})
