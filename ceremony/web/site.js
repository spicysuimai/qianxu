'use strict'
// The registry and board pages live on two origins. No credential from the
// application is accepted here. A private code is retained only in page memory.
const $ = (id) => document.getElementById(id)
const [, prefix, rid] = location.pathname.split('/')
const page = $('content')
const label = {
  scheduled: '等待开放',
  open: '报名开放',
  review: '复核名单',
  signing: '等待见证',
  sealed: '已封存',
  waiting: '等待原轮',
  drawn: '已开奖',
  closed: '已结算',
  cancelled: '已取消',
  failed: '未成立',
  pending: '等待公告簿确认',
}
const personal = {
  joined: '已报名',
  withdrawn: '已撤回',
  won: '原始中签',
  promoted: '已递补中签',
  waiting: '等待递补',
  released: '已放弃',
  left: '已退出候补',
}
const actions = {
  join: '报名',
  withdraw: '撤回报名',
  dispute: '申请复核',
  release: '放弃席位',
  leave: '退出候补',
  cancel: '申请取消整场',
}
const prompts = {
  join: '本人确认资格与规则。报名不等于已经获席。公开名单会列出票号和档位，档位可能反映近期获席情况。',
  withdraw: '这张票将退出有效名单，截止前还可以恢复原票。',
  dispute: '登记方会查阅原受理记录并反馈，异议不能用于新增事后报名。',
  release: '放弃后由首位仍在等候的人递补，不能收回，原获席历史仍保留。',
  leave: '退出后本场不会再递补给你，不能收回。',
  cancel: '本场会在公告簿确认取消后结束，编号不会释放。',
}
let code = '',
  current = null,
  office = '',
  pending = null,
  busy = false,
  updated = 0,
  epoch = 0,
  polling = false,
  activity = Date.now(),
  lastSnapshot = ''
const time = (n) => (n ? new Date(n + 28800000).toISOString().slice(0, 19).replace('T', ' ') : '尚无记录')
const el = (tag, text = '', cls = '') => {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (cls) node.className = cls
  return node
}
function box(cls, ...children) {
  const div = el('div', '', cls)
  div.append(...children)
  return div
}
const note = (x) => el('p', x, 'hint')
const raw = (x) => el('div', x, 'code')
const line = (name, v) => box('line', el('span', name), el('strong', v))
function dl(name, data) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }))
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
function error(e) {
  $('error').hidden = false
  $('error').textContent =
    e.message === 'Failed to fetch' ? '连接中断。请重新查询同一场次，勿凭页面推定操作已经成功。' : e.message
  $('error').scrollIntoView({ block: 'center' })
}
const run = (fn) => async (event) => {
  event?.preventDefault()
  if (busy) return
  busy = true
  epoch++
  activity = Date.now()
  $('error').hidden = true
  const b = event?.submitter || event?.currentTarget
  if (b) b.disabled = true
  try {
    await fn(event)
  } catch (e) {
    error(e)
  } finally {
    busy = false
    if (b) b.disabled = false
  }
}
const button = (text, fn, cls = 'secondary') => {
  const b = el('button', text, cls)
  b.type = 'button'
  b.onclick = run(fn)
  return b
}
const link = (text, url, cls = 'secondary') => {
  const a = el('a', text, cls)
  a.href = url
  return a
}
async function api(path, body = null, auth = '') {
  const headers = auth ? { Authorization: 'Bearer ' + auth } : {}
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : null,
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.error)
  return result
}
function table(head, rows) {
  const tab = el('table'),
    tr = el('tr')
  head.forEach((h) => tr.append(el('th', h)))
  const th = el('thead')
  th.append(tr)
  tab.append(th)
  const body = el('tbody')
  rows.forEach((row) => {
    const r = el('tr')
    for (const cell of row) r.append(el('td', cell))
    body.append(r)
  })
  tab.append(body)
  return box('table-box', tab)
}
function metrics(kv) {
  return box('metrics', ...kv.map(([name, text]) => box('', el('span', name), el('b', text))))
}
function field(title, ...children) {
  const d = el('details', '', 'card')
  d.append(el('summary', title), ...children)
  return d
}
function headline(name, d) {
  const R = d.R
  return box(
    '',
    box('line', el('span', d.rid, 'mono'), el('span', label[d.status], 'ok')),
    el('h1', name),
    el(
      'p',
      (R[6] === 'care' ? '连续未中补偿' : '等权抽签') +
        '　·　活动时间 ' +
        time(R[16]) +
        '　·　' +
        (d.env === 'live' ? '外部场 · 需另行核实管理与密钥分离' : '实网联调 · 不发放真实权益')
    )
  )
}
function ticket(name, main, rows) {
  const image = box(
    'poster',
    box('foil', el('i', name), el('small', 'QIANXU　/　QUICKNET')),
    box('rosette', el('b', '签'))
  )
  return box('cover', image, box('pad', ...main), box('tear'), box('pad smallnote', ...rows))
}

async function list() {
  const events = await api('/events'),
    board = office === 'board'
  const deck = box('deck')
  for (const d of events.reverse()) {
    const item = link('', '/' + (board ? 'b' : 'r') + '/' + d.rid, 'card')
    const title = board ? JSON.parse(d.description)[0] : d.title
    item.append(
      el('span', label[d.status], 'flag'),
      el('h2', title),
      el('p', d.rid, 'mono'),
      line('报名截止', time(d.R[11])),
      line('预定信标', '第 ' + d.R[18] + ' 轮')
    )
    deck.append(item)
  }
  page.replaceChildren(
    el('div', '签序　/　独立入口', 'kicker'),
    el('h1', board ? '公开留档' : '本人受理'),
    el('p', events.length ? '选择已核准的资源，核对完整配置指纹。' : '暂未登记新的活动。'),
    deck
  )
}
async function publicBoard(valid = () => true) {
  const base = '/b/' + rid + '/'
  const { d, cert, vr } = await api(base + 'snapshot')
  if (!valid()) return
  current = d
  updated = Date.now()
  lastSnapshot = revision(d)
  const { R } = d
  const [title, site, unit, purpose, eligibility] = JSON.parse(d.description)
  const receipt = cert.receipt
  const audit = el('ol', '', 'steps')
  for (const k of vr.steps) {
    const li = el('li')
    li.append(
      box(
        'line',
        el('strong', k.title),
        el(
          'span',
          { pass: '一致', skipped: '未检查', missing: '待取得', fail: '冲突' }[k.status] || k.status,
          k.status === 'pass' ? 'ok' : ''
        )
      ),
      el('p', k.summary)
    )
    audit.append(li)
  }
  const paper = ticket(
    'Archive',
    [el('h2', '签收原件'), el('p', site + ' · ' + unit + ' · ' + purpose), note(eligibility)],
    [
      line('首次登记', time(receipt.opened[0][3])),
      line('异议截止', time(R[12])),
      line('见证截止', time(R[13])),
      line('首次完整签收', time(d.postedAt)),
      line('目标信标', time(d.targetAt)),
      line('递补截止', time(R[15])),
    ]
  )
  const source = box(
    'card',
    el('div', '独立核对', 'kicker'),
    el('h2', '凭证与顺序'),
    audit,
    note(vr.independence || '请独立确认身份与密钥控制关系。')
  )
  if (d.status === 'waiting')
    source.append(note('原轮信标暂未取得。仅会重试该轮，支持从其他渠道补入同一轮的公开签名。'))
  if (d.status === 'failed') source.append(note('未按时完成签收，本场不会开奖或更换目标轮。'))
  if (d.extra.length) source.append(note('补充见证 ' + d.extra.join('、') + '。首次签收原件保持不变。'))
  const evidence = box(
    'card',
    el('h2', '取得原始文件'),
    note('先保存受信配置和完整签收原件。信标到达后可以在另一台电脑上重建应有排名。')
  )
  const downloads = box('choices')
  for (const [part, text, ready] of [
    ['trust', '受信配置', true],
    ['receipt', '当前凭证', true],
    ['sealed', '封存原件', d.postedAt],
    ['body', '签收正文 B', d.postedAt],
    ['projection', '匿名受理记录', d.lock],
    ['supplements', '补充签名', d.extra.length],
    ['beacon', '原轮信标', cert.beacon],
    ['reveal', '揭示文件', cert.reveal],
    ['draw', '排名公示', cert.draw],
    ['changes', '权益变更', cert.changes],
    ['heads', '历次进度', cert.changes],
    ['summary', '公示进度', true],
    ['bundle', '下载整包', true],
  ]) {
    if (ready)
      downloads.append(link(text, base + part + '?download=1', part === 'bundle' ? 'primary' : 'secondary'))
  }
  evidence.append(downloads, el('p', '受信配置指纹 T'), raw(d.T), note('请与开放前另行取得的指纹比对。'))
  const first = box('', paper, evidence)
  const second = box('', source)
  if (!d.postedAt && d.lock)
    second.append(
      box(
        'card',
        el('h2', '见证签认中'),
        el('p', '已收到 ' + d.signers.length + ' 份签名。未完成整份原件的按时签收前，不视为已封存。'),
        raw(d.C)
      )
    )
  if (vr.replay?.intervals) {
    const byId = new Map(vr.replay.intervals.map((x) => [x.ticketId, x]))
    const order = vr.replay.order || vr.order
    const state = vr.changes
    const rows = order.map((id, i) => [
      i + 1,
      id,
      byId.get(id).tier,
      byId.get(id).fraction,
      state.status !== 'pass'
        ? '待核对'
        : state.seated.includes(id)
          ? '持席'
          : state.waiting.includes(id)
            ? '候补 ' + (state.waiting.indexOf(id) + 1)
            : '已退出',
    ])
    const results = box(
      'card',
      el('h2', '原始顺位与当前席位'),
      note(state.summary),
      table(['原位', '签号', '档位', '首轮机会', '权益'], rows)
    )
    if (state.events?.length)
      results.append(
        el('h3', '变更记录'),
        table(
          ['序号', '签号', '动作', '递补'],
          state.events.map((e) => [
            e.seq,
            e.ticketId,
            e.action === 'leave' ? '退出' : '放弃',
            e.promotedId || '无',
          ])
        )
      )
    second.append(results)
  } else if (receipt.M) second.append(box('card', el('h2', '封存名单'), table(['票号', '档位'], receipt.M)))
  const codes = [
    ['种子承诺 S', d.S],
    ['封存承诺 C', d.C],
    ['签名摘要 Z', vr.replay?.Z],
    ['抽取键 K', vr.replay?.K],
    ['全序摘要 J', vr.replay?.J],
  ]
  second.append(
    field('核对登记与信标摘要', ...codes.filter(([, v]) => v).flatMap(([k, v]) => [el('p', k), raw(v)]))
  )
  const importFile = (title, help, action) => {
    const input = el('input')
    input.type = 'file'
    input.accept = '.json'
    const text = note(help)
    const buttonNode = button('核对并提交', async () => {
      const file = input.files[0]
      if (!file || file.size > 1048576) throw Error('请选择原始 JSON 文件，最多 1 MiB')
      const bytes = await file.arrayBuffer()
      const response = await fetch('/submit/' + rid + '/' + action, {
        body: bytes,
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'error',
      })
      if (!response.ok) throw Error((await response.json()).error)
      await refresh()
    })
    return field(title, text, input, buttonNode)
  }
  if (d.status === 'signing' || (d.status === 'sealed' && d.now <= R[13]))
    first.append(importFile('导入独立见证签名', '仅接受对当前稿件的有效签认。', 'witness'))
  if (d.status === 'waiting')
    first.append(importFile('补交指定轮原件', '只能导入本场已锁定轮次的 Quicknet 签名。', 'beacon'))
  if (cert.beacon && !cert.reveal)
    first.append(importFile('补交托管揭示文件', '见证端可在验明原轮后提交。', 'disclose'))
  page.replaceChildren(
    headline(title, d),
    metrics([
      ['原轮信标', d.round],
      ['已签见证', d.signers.length + d.extra.length + ' / 4'],
      ['有效报名', d.count ?? '待确定'],
      ['名额', R[5]],
    ]),
    box('pair swap', first, second)
  )
}
function unlock() {
  const form = el('form'),
    label = el('label', '个人资格凭据')
  const k = el('input')
  k.autocomplete = 'off'
  k.type = 'password'
  k.required = true
  k.maxLength = 64
  k.placeholder = '请使用登记方发给本人的凭据'
  label.append(k)
  const submit = el('button', '查看并确认本人身份　→', 'primary')
  form.append(label, submit)
  form.onsubmit = run(async () => {
    const token = k.value.trim()
    const data = await api('/r/' + rid + '/personal', null, token)
    code = token
    k.value = ''
    renderRegistry(data)
  })
  return box(
    'card',
    el('div', '登记方直接受理', 'kicker'),
    el('h2', '办理本人事项'),
    el('p', '请核对浏览器地址与独立通知一致。在此输入的凭据仅交给登记方。'),
    form
  )
}
function clearIdentity() {
  epoch++
  code = ''
  pending = null
  current = null
  lastSnapshot = ''
  $('confirm').close()
  $('action-body').replaceChildren()
  page.replaceChildren()
}
function logout() {
  clearIdentity()
  return refresh()
}
function renderRegistry(d) {
  current = d
  updated = Date.now()
  lastSnapshot = revision(d)
  const base = '/r/' + rid + '/',
    p = d.personal,
    R = d.R
  let headlineText = p
    ? p.status === 'waiting'
      ? d.status === 'closed'
        ? '未获席位'
        : '候补第 ' + p.wait + ' 位'
      : personal[p.status]
    : label[d.status]
  if (['failed', 'cancelled'].includes(d.status)) headlineText = label[d.status]
  const title = box(
    'line',
    el('h2', headlineText),
    el('span', p?.id || (d.role === 'host' && '发起人') || '公开信息', 'stamp')
  )
  const main = [
    title,
    el('p', d.site + ' · ' + d.eligibility),
    note('以独立受理时间为准。最终名单将公开匿名票号与档位。'),
  ]
  if (p?.rank) main.push(line('原始名次', '第 ' + p.rank + ' 位'))
  if (p?.tier) main.push(line('本票档位', p.tier))
  if (p?.chance) {
    const c = p.chance
    const difference = Math.abs(c.deltaPp)
    main.push(line('封存首轮机会', c.fraction + ' · ' + Number((100 * p.probability).toFixed(5)) + '%'))
    const compared =
      difference === 0
        ? '保持等权'
        : (c.deltaPp < 0 ? '少 ' : '多 ') +
          (difference < 0.00001 ? '不足 0.00001' : Number(difference.toFixed(5))) +
          ' 个百分点'
    main.push(line('与等权 ' + c.equal + ' 相比', compared))
  }
  const clock = el('strong')
  const until = R[d.status === 'open' ? 11 : d.status === 'review' ? 12 : d.status === 'drawn' ? 15 : 14]
  clock.id = 'countdown'
  clock.dataset.until = until
  const rows = [line('报名截止', time(R[11])), line('预定信标轮', R[18]), line('递补截止', time(R[15]))]
  if (['open', 'review', 'drawn', 'sealed'].includes(d.status))
    rows.unshift(box('line', el('span', '距下一时间节点'), clock))
  const first = box('', ticket('Registry', main, rows))
  const second = box('')
  const sandbox = d.env === 'demo' && d.guest === true && location.hostname === '127.0.0.1'
  if (!code && sandbox) {
    second.append(
      box(
        'card',
        el('div', '本机体验', 'kicker'),
        el('h2', '用体验身份参与'),
        el('p', '另有 30 份合成报名。你可以亲自报名、保存回执和办理递补。体验身份仅在本机本次联调期间有效。'),
        button(
          '进入体验身份',
          async () => {
            const result = await api(base + 'guest', {})
            const info = await api(base + 'personal', null, result.code)
            code = result.code
            renderRegistry(info)
          },
          'primary'
        )
      )
    )
  } else if (!code) second.append(unlock())
  else {
    const item = box('card', box('line', el('h2', '本人受理'), button('退出身份', logout, 'plain')))
    item.append(
      note(
        sandbox
          ? '当前为本机体验身份。每次办理都需要再次确认。'
          : '每次办理均需重新确认。个人凭据不保存到浏览器，请勿在投屏状态下操作。'
      )
    )
    if (d.cancelPending) item.append(note('取消申请尚未获得公告簿签收，活动仍按原规则进行。'))
    if (!d.actions?.length) item.append(el('p', '当前没有可办理的动作。'))
    for (const a of d.actions) {
      const btn = button(
        p?.status === 'withdrawn' && a === 'join' ? '恢复原票报名' : actions[a],
        () => ask(a),
        a === 'join' ? 'primary' : a === 'dispute' ? 'secondary' : 'secondary danger'
      )
      item.append(btn)
    }
    if (p)
      item.append(
        button('保存本人回执', async () => dl(rid + '-private', await api(base + 'receipt', null, code)))
      )
    if (p?.slip && d.env === 'live') {
      const status = note('只含场次、票号、报名或撤回记录及登记方签名。不能办理放弃或兑付。请勿转发。')
      item.append(
        button(
          '复制小程序查签凭条',
          async () => {
            try {
              await navigator.clipboard.writeText(p.slip)
              status.textContent = '已复制。回到签序对应的独立见证场，点「导入查签凭条」。'
            } catch {
              const manual = el('textarea')
              manual.value = p.slip
              manual.readOnly = true
              manual.setAttribute('aria-label', '请手动复制查签凭条')
              status.replaceChildren(manual)
              manual.focus()
              manual.select()
            }
          },
          'secondary'
        ),
        status
      )
    }
    if (d.pending) item.append(note('登记已受理，当前尚有变更等待公告簿确认。'))
    second.append(item)
    if (p) {
      const history = field(
        '本人历史与分档依据',
        el(
          'p',
          '本系列参场 ' + p.history.length + ' 次，正常分支 ' + p.regular + '，稀缺分支 ' + p.scarce + '。'
        ),
        note('只供本人核对。历史包含初次获席和递补获席，放弃不抹去记录。')
      )
      if (p.chance?.misses != null) history.append(line('连续未获席', p.chance.misses + ' 场'))
      if (p.chance?.window) {
        const w = p.chance.window
        history.append(
          line('近窗 · 半窗', w.length + ' 场 · ' + w.half + ' 场'),
          line('窗口内已获席', w.won + ' 次'),
          note('按每次入池时的等权机会累加。只查看已结算的本人参场，缺席不计。累计值 B 如下。'),
          raw(w.opportunity)
        )
      }
      if (p.history.length)
        history.append(
          table(
            ['次序', '名额', '有效人数', '获席'],
            p.history.map((row, i) => [i + 1, row.seats, row.n, row.won ? '是' : '否'])
          )
        )
      second.append(history)
      if (p.appeals.length)
        second.append(
          box(
            'card',
            el('h2', '异议受理记录'),
            ...p.appeals.map((e) =>
              line(
                '序号 ' + e.index + ' · ' + time(e.at),
                { pending: '待处理', confirmed: '已核实', corrected: '已更正' }[e.resolution]
              )
            )
          )
        )
      if (p.notices.length)
        second.append(
          box('card', el('h2', '本人通知'), ...p.notices.map((v) => line(time(v.at), personal[v.state])))
        )
    }
  }
  if (d.roster)
    second.append(
      box('card', el('h2', d.posted ? '封存名单' : '截止核对名单'), table(['票号', '档位'], d.roster))
    )
  first.append(
    box(
      'card',
      el('h2', '外部证据'),
      link('前往独立公告簿　↗', d.reportUrl),
      el('p', '受信配置指纹 T'),
      raw(d.T),
      note('请按完整指纹比对，不要只核对短码。')
    )
  )
  if (d.status === 'signing' && d.now >= R[12]) {
    first.append(
      field(
        '为见证人提供加密包',
        note('仅预定角色可解密。若尚未完成唯一稿件登记，请稍后刷新。'),
        box('choices', ...[1, 2, 3, 4].map((i) => link('见证人 0' + i, base + 'packet-w' + i)))
      )
    )
  }
  page.replaceChildren(
    headline(d.title, d),
    metrics([
      ['有效报名', d.count + ' 人'],
      ['名额', R[5] + ' 席'],
      ['已发票号', d.issued],
      ['本人状态', d.role === 'host' ? '发起人' : p?.active ? '已登记' : code ? '未持票' : '未登录'],
    ]),
    box('pair swap', first, second)
  )
  tick()
}
function tick() {
  const c = $('countdown')
  if (!c || !current) return
  const n = Math.ceil((Number(c.dataset.until) - current.now - Math.max(0, Date.now() - updated)) / 1000)
  c.textContent =
    n <= 0
      ? '请刷新核对'
      : Math.floor(n / 3600) +
        ':' +
        String(Math.floor(n / 60) % 60).padStart(2, '0') +
        ':' +
        String(n % 60).padStart(2, '0')
}
setInterval(tick, 1000)
async function ask(action) {
  const body = $('action-body')
  $('action-title').textContent = actions[action]
  $('action-text').textContent = prompts[action]
  body.replaceChildren(el('strong', current.title), note(rid + ' · ' + (current.personal?.id || '当前资格')))
  const needs = ['dispute', 'cancel'].includes(action)
  const reason = el('textarea')
  reason.maxLength = 200
  reason.placeholder = '说明原因，请勿填写个人隐私'
  if (needs) {
    reason.required = true
    body.append(reason)
  }
  const key = el('input')
  key.type = 'password'
  key.required = true
  key.maxLength = 64
  key.autocomplete = 'off'
  key.placeholder = '再次输入个人资格凭据'
  const l = el('label', '向登记方确认本人操作')
  l.append(key)
  if (current.env === 'demo' && current.guest && location.hostname === '127.0.0.1') {
    key.value = code
    l.hidden = true
    body.append(l, note('仅为本机体验，点击确认后由登记处直接受理。'))
  } else body.append(l)
  const status = el('p', '', 'hint')
  status.setAttribute('role', 'alert')
  body.append(status)
  $('yes').textContent = '确认' + actions[action]
  const challenge = needs ? null : await api('/r/' + rid + '/challenge', { action, note: '' }, code)
  if (challenge) body.insertBefore(note('确认有效至 ' + time(challenge.expires)), l)
  pending = { key, action, challenge, reason, status }
  $('confirm').showModal()
  if (!l.hidden) key.focus()
}
$('dismiss').onclick = () => $('confirm').close()
$('confirm').addEventListener('close', () => {
  pending = null
  $('action-body').replaceChildren()
})
$('accept').onsubmit = run(async () => {
  const m = pending
  if (!m) return
  try {
    if (m.key.value.trim() !== code) throw Error('资格凭据不一致，请重新核对。')
    if (!m.challenge)
      m.challenge = await api('/r/' + rid + '/challenge', { action: m.action, note: m.reason.value }, code)
    m.reason.readOnly = true
    const result = await api('/r/' + rid + '/confirm', { nonce: m.challenge.nonce }, code)
    $('confirm').close()
    pending = null
    await refresh()
    page.prepend(
      box(
        'notice success',
        el(
          'strong',
          result.pending ? '独立登记方已受理，待公告簿确认' : '已受理 · ' + actions[result.action]
        ),
        note(time(result.at) + '　' + result.ticket)
      )
    )
  } catch (e) {
    m.status.textContent =
      e.message === 'Failed to fetch' ? '确认状态未知，请先查询原回执或重试原操作。' : e.message
  }
})
async function refresh() {
  if (!office) {
    const info = await api('/health')
    office = info.role
    if (rid && prefix !== (office === 'board' ? 'b' : 'r')) throw Error('服务角色错误，请核对独立渠道地址')
    $('office').textContent = office === 'board' ? '独立公告簿' : '独立登记处'
    $('env').textContent = info.env === 'live' ? '外部场' : '实网联调'
    document.title = '签序 · ' + $('office').textContent
  }
  if (!rid) return list()
  if (office === 'board') return publicBoard()
  renderRegistry(await api('/r/' + rid + (code ? '/personal' : '/public'), null, code))
}
// Poll only read-only state, and never redraw while a user is entering a
// credential, submitting an action or comparing a disclosure.
function revision({ now, ...rest }) {
  return JSON.stringify(rest)
}
function occupied() {
  const active = document.activeElement
  return (
    document.hidden ||
    busy ||
    pending ||
    $('confirm').open ||
    !!page.querySelector('details[open]') ||
    Array.from(page.querySelectorAll('input')).some((i) => i.value) ||
    active?.matches('textarea,input,select') ||
    active?.matches('button:focus-visible') ||
    !!window.getSelection()?.toString()
  )
}
async function poll() {
  if (!rid || !office || !current || polling || occupied()) return
  if (['closed', 'failed', 'cancelled'].includes(current.status) && !current.pending) return
  const id = epoch
  const valid = () => id === epoch && !occupied()
  polling = true
  try {
    const board = office === 'board'
    const data = await api(
      board ? '/b/' + rid + '/summary' : '/r/' + rid + (code ? '/personal' : '/public'),
      null,
      board ? '' : code
    )
    if (!valid()) return
    if (revision(data) !== lastSnapshot) {
      if (board) await publicBoard(valid)
      else renderRegistry(data)
    } else {
      current = data
      updated = Date.now()
      tick()
    }
    if (valid()) $('sync').hidden = true
  } catch {
    if (valid()) $('sync').hidden = false
  } finally {
    polling = false
  }
}
for (const name of ['keydown', 'pointerdown', 'touchstart'])
  document.addEventListener(name, () => (activity = Date.now()), { passive: true })
setInterval(() => {
  if (code && Date.now() - activity >= 600000 && !busy) {
    void run(logout)()
    return
  }
  void poll()
}, 3200)
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void poll()
})
window.addEventListener('pagehide', clearIdentity)
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload()
})
$('refresh').onclick = run(refresh)
run(refresh)()
