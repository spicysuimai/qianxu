import { check, digest, fields, int, MINUTE, HOUR, DAY, randomId, str } from './store.mjs'

export const CAPACITY = 300
const FUTURE = 366 * DAY
const nextAt = {open:'close', review:'review', sealed:'targetAt', drawn:'settle'}
const active = x => x.status !== 'withdrawn'
const select = (src, keys) => Object.fromEntries(keys.map(k => [k, src[k]]))
const ticket = n => 'QX-' + String(n).padStart(3,'0')
const demoActor = n => 'sim-' + n
const nowIn = (e, now) => Math.max(now + e.offset, e.lastAt)
function log(e, at, title, detail) {
  e.timeline.push({at, title, detail})
  e.lastAt = Math.max(e.lastAt, at)
}

function schedule(body, at, proof) {
  const close = int(body.close ?? at + HOUR, '报名截止时间', 0, at + FUTURE)
  const review = close + MINUTE, bind = close + 2 * MINUTE
  check(close > at, 'INVALID_CLOSE', '报名截止时间须晚于当前时间。', 400)
  const plan = int(body.plan ?? close + 3 * MINUTE, '计划开奖时间', 0, at + FUTURE)
  check(plan > bind && proof.targetAt(plan) >= bind + 30_000, 'INVALID_PLAN', '开奖前需预留两分钟审核和至少 30 秒公示时间。', 400)
  const targetAt = proof.targetAt(plan)
  const suggestedSettle = body.start ? Math.min(targetAt + HOUR, body.start - MINUTE) : targetAt + HOUR
  const settle = int(body.settle ?? suggestedSettle, '递补截止时间', 0, at + FUTURE)
  const start = int(body.start ?? settle + HOUR, '活动开始时间', 0, at + FUTURE)
  check(targetAt < settle && settle < start, 'INVALID_SETTLE', '请将递补截止设在预定轮次之后、活动开始之前。', 400)
  return {open:at, close, review, bind, plan, targetAt, settle, start}
}

export class Registry {
  constructor(store, proof, allocation, clock, seed) {
    this.db = store
    this.proof = proof
    this.allocation = allocation
    this.clock = clock
    store.atomic(() => {
      this.keys = store.meta('keys', () => proof.createDemoKeys())
      if (seed) store.meta('seed-v1', () => {
        seed(this, clock())
        return true
      })
    })
  }

  credentials(e) {
    return { ...select(e, ['id','title','location','description','series','mode','seats','open','close','review',
      'bind','plan','settle','start','seed','hist']), keys:this.keys }
  }

  publish(body, now, fixture = {}) {
    fields(body,['title','location','description','cover','seats','mode','close','start','settle','plan','simulants','series'])
    const { cover = 'fern', mode = 'equal' } = body
    check(['fern','print','sea'].includes(cover), 'INVALID_COVER', '请选择已有封面。', 400)
    check(['equal','care'].includes(mode), 'INVALID_MODE', '请选择等权或未中补偿。', 400)
    const id = fixture.id ?? randomId(3).toUpperCase()
    const series = body.series ?? 'demo-' + id.toLowerCase()
    if (body.series !== undefined) {
      check(typeof series === 'string' && /^[a-z0-9-]{1,64}$/.test(series), 'INVALID_SERIES', '请从已发布系列中选择。', 400)
      const prev = this.db.one('SELECT json FROM events WHERE series=? ORDER BY rowid DESC LIMIT 1', series)
      check(prev, 'INVALID_SERIES', '这个系列没有可核对的历史。', 400)
      const prior = JSON.parse(prev.json)
      check(['closed','failed','cancelled'].includes(prior.phase), 'SERIES_BUSY', '该系列的前一场还未完成结算。')
      check(mode === prior.mode, 'MODE_LOCKED', '同系列的分配模式已固定。')
    }
    const title = str(body.title,'活动名称',48)
    const location = str(body.location,'地点',100)
    const description = str(body.description ?? '', '说明', 2000, 0)
    const seats = int(body.seats,'名额',1,CAPACITY)
    const times = schedule(body,now,this.proof)
    const initial = int(body.simulants ?? 0,'模拟人数',0,CAPACITY-2)
    // A new ID alone cannot republish the same room and slot, even after cancellation.
    check(!this.db.one(`SELECT 1 FROM events WHERE json_extract(json,'$.location')=?
      AND json_extract(json,'$.start')=?`, location, times.start),
      'RESOURCE_USED','同一地点和开始时间的演示场已登记，不能重复分配。')
    if (fixture.history) fixture.history(this.db, series)
    const salt = randomId(32)
    const hist = digest([salt,this.db.all('SELECT * FROM history WHERE series=? ORDER BY rowid', series)])
    const e = {
      id, series, owner:'host', title, location, description, seats, mode, cover, ...times,
      phase:'open', offset:0, lastAt:now, sequence:0, count:0, issued:0, simCount:0, revision:0,
      cancellation:null, changes:[], timeline:[], roster:[], order:[], holders:[], waiting:[],
      seed:this.proof.newSeed(), hist, salt
    }
    const bundle = this.proof.publish(this.credentials(e))
    Object.assign(e, select(bundle, ['round','commitment','sealHash','witnesses']))
    this.db.save(e)
    this.db.post(e,'open',now,bundle)
    log(e,now,'规则已登记', '已锁定 ' + seats + ' 个名额、种子承诺和第 ' + e.round + ' 轮演示信标。')
    if (initial) this.fill(e,initial,now)
    this.db.save(e)
    return e
  }

  candidates(e, history) {
    const params = {history,mode:e.mode}
    const regular = this.allocation.tierFor({...params,n:3,seats:1})
    const scarce = this.allocation.tierFor({...params,n:10,seats:1})
    return {regular, scarce}
  }

  enroll(e, actor, action, at) {
    check(e.phase === 'open' && at < e.close, 'CLOSED', '本场报名已停止，不能再修改。')
    const previous = this.db.entry(e.id,actor)
    if (action === 'join' && previous && active(previous)) return
    if (action === 'withdraw') {
      check(previous && active(previous), 'NOT_JOINED', '没有可撤回的有效报名。')
    }
    if (!previous) check(e.issued < CAPACITY, 'CAPACITY', '本场 300 个票号已全部发出。')
    const joining = action === 'join'
    const history = previous?.history ?? this.db.history(e.series,actor)
    const entry = {
      actor, ticketId: previous?.ticketId ?? ticket(++e.issued), history,
      candidates: previous?.candidates ?? this.candidates(e, history),
      joinedAt: joining ? at : previous.joinedAt, receipt:randomId(),
      status:joining ? 'joined' : 'withdrawn', rank:null, tier:null, probability:null, everWon:false
    }
    e.count += joining ? 1 : -1
    this.db.put(e.id,entry)
    this.db.run('INSERT INTO journal VALUES (?,?,?,?,?,?)', e.id, ++e.sequence, entry.ticketId, action, at, entry.receipt)
    this.db.notify(e,actor,at,joining ? '报名已受理' : '已撤回报名',e.title + ' · ' + entry.ticketId)
  }

  fill(e, count, at) {
    int(count,'新增人数',1,CAPACITY)
    check(e.issued + count <= CAPACITY,'CAPACITY','剩余可用票号为 ' + (CAPACITY - e.issued) + ' 张。')
    for (let i = 0; i < count; i++) this.enroll(e,demoActor(++e.simCount),'join',at)
  }

  objection(e,actor,reason,at) {
    const entry = this.db.entry(e.id,actor)
    check(entry,'NOT_JOINED','需要本人报名回执。')
    const receipt = randomId()
    const last = this.db.one('SELECT * FROM journal WHERE id=? AND ticket=? ORDER BY seq DESC LIMIT 1',e.id,entry.ticketId)
    check(last && last.receipt === entry.receipt, 'JOURNAL_CONFLICT', '登记记录与回执不一致，请保留现有凭证。')
    // Only attest what this local, automatic comparison actually checked.
    const answer = '演示登记簿核对了 ' + entry.ticketId + ' 的第 ' + last.seq + ' 号记录，最近一次'
      + (last.action === 'join' ? '报名' : '撤回') + '与回执相符。其余意见已留存，未作人工裁决。'
    this.db.run('INSERT INTO objections VALUES (?,?,?,?,?,?)',receipt,e.id,actor,at,str(reason,'异议说明',300),answer)
    this.db.notify(e,actor,at,'异议已登记',answer)
  }

  provisional(e) {
    const branch = e.seats*10 <= e.count ? 'scarce' : 'regular'
    return this.db.entries(e.id).filter(active).map(({ticketId,candidates}) =>
      ({ticketId,tier:candidates[branch],probability:null}))
  }

  // The material supplied to proof.seal is rebuilt from the journal. Caller-supplied
  // names, personal probabilities, ranks and client clocks never enter the envelope.
  seal(e,at) {
    const rows = this.db.entries(e.id)
    const journal = this.db.all('SELECT * FROM journal WHERE id=? ORDER BY seq', e.id)
    const last = new Map()
    for (const [i, row] of journal.entries()) {
      check(row.seq === i + 1 && row.at_ms >= e.open && row.at_ms < e.close,
        'JOURNAL_CONFLICT','报名受理序号或时间冲突。')
      last.set(row.ticket, row)
    }
    check(rows.length === last.size && rows.filter(active).length === e.count && journal.length === e.sequence,
      'JOURNAL_CONFLICT','受理人数与报名记录不符。')
    const historyRows = this.db.all('SELECT * FROM history WHERE series=? ORDER BY rowid',e.series)
    const currentHist = digest(e.salt ? [e.salt,historyRows] : historyRows)
    check(currentHist === e.hist,
      'HISTORY_CONFLICT','历史版本已发生变化，封存暂停。')
    const tickets = []
    for (const entry of rows) {
      const row = last.get(entry.ticketId)
      check(row && row.receipt === entry.receipt && (row.action === 'join') === active(entry),
        'JOURNAL_CONFLICT','票号与有效受理记录不符。')
      if (!active(entry)) continue
      const history = this.db.history(e.series,entry.actor)
      const tier = this.allocation.tierFor({ history, mode:e.mode, n:e.count, seats:e.seats })
      const expected = e.seats*10 <= e.count ? entry.candidates.scarce : entry.candidates.regular
      check(tier === expected && digest(history) === digest(entry.history), 'TIER_CONFLICT','本人档位与历史版本不一致。')
      tickets.push({ticketId:entry.ticketId, tier})
    }
    const values = tickets.length ? this.allocation.probabilities({tickets,seats:e.seats,mode:e.mode}) : {}
    e.roster = tickets.map(t => ({...t, probability:values[t.ticketId]}))
    check(e.roster.every(t => Number.isFinite(t.probability) && t.probability >= 0 && t.probability <= 1)
      && Math.abs(e.roster.reduce((s,t) => s+t.probability,0) - Math.min(e.count,e.seats)) < 1e-9,
      'INVALID_ALLOCATION','未能核对分配总额。')
    for (const entry of rows.filter(active)) {
      Object.assign(entry, e.roster.find(t => t.ticketId === entry.ticketId))
      this.db.put(e.id,entry)
    }
    const resolved = this.db.all('SELECT receipt,at_ms FROM objections WHERE id=? ORDER BY rowid', e.id)
    const bundle = this.proof.seal(this.credentials(e), this.db.proof(e.id), tickets, {
      postedAt:at, lastEntrySeq:e.sequence, journalDigest:digest(journal), resolvedDigest:digest(resolved), witnesses:3
    })
    e.phase = 'sealed'
    e.sealHash = bundle.sealHash
    e.witnesses = bundle.witnesses
    this.db.post(e,'sealed',at,bundle)
    log(e,at,'模拟见证已封存',e.count + ' 张匿名票已核对，三位模拟见证人签认同一份名单。')
  }

  draw(e,at) {
    const bundle = this.proof.draw(this.credentials(e),this.db.proof(e.id),{at})
    check(bundle.order.length === e.count && new Set(bundle.order).size === e.count,'ORDER_CONFLICT','原始顺序不完整。')
    e.phase = 'drawn'
    e.order = bundle.order
    e.holders = e.order.slice(0,e.seats)
    e.waiting = e.order.slice(e.seats)
    for (const person of this.db.entries(e.id).filter(active)) {
      person.rank = e.order.indexOf(person.ticketId) + 1
      check(person.rank > 0,'ORDER_CONFLICT','原始顺序缺票。')
      person.everWon = person.rank <= e.seats
      person.status = person.everWon ? 'won' : 'waiting'
      this.db.put(e.id,person)
      this.db.notify(e,person.actor,at,person.everWon ? '已中签' : '进入候补',
        e.title + ' · ' + (person.everWon ? '已获得席位' : '候补第 ' + (person.rank-e.seats) + ' 位'))
    }
    this.db.post(e,'drawn',at,bundle)
    log(e,at,'排序已生成', e.count ? '首轮获席 ' + e.holders.length + ' 人，候补 ' + e.waiting.length + ' 人。' : '无人报名，保留空结果。')
  }

  changeSeat(e, entry, action, at) {
    check(e.phase === 'drawn' && at < e.settle,'CLOSED','递补期已结束或尚未开始。')
    const released = action === 'release'
    const current = released ? e.holders : e.waiting
    const i = current.indexOf(entry.ticketId)
    check(i >= 0,'STATE_CHANGED','席位状态已变更，请刷新并重新确认。')
    const bundle = this.proof.appendChange(this.credentials(e),this.db.proof(e.id), {at, action,ticketId:entry.ticketId})
    current.splice(i,1)
    const promoted = released ? e.waiting.shift() ?? null : null
    const signed = bundle.changes.events.at(-1)[0]
    check(signed[8] === (promoted ?? ''),'PROMOTION_CONFLICT','独立变更与当前顺序不符。')
    entry.status = released ? 'released' : 'left'
    this.db.put(e.id,entry)
    this.db.notify(e,entry.actor,at,released ? '已放弃席位' : '已退出候补',e.title)
    if (promoted) {
      e.holders.push(promoted)
      const next = this.db.entries(e.id).find(t => t.ticketId === promoted)
      check(next?.status === 'waiting','STATE_CHANGED','候补名单待复核。')
      next.status = 'promoted'
      next.everWon = true
      this.db.put(e.id,next)
      this.db.notify(e,next.actor,at,'已递补中签',e.title + ' · ' + promoted)
    }
    e.changes.push({ at, action, ticketId:entry.ticketId, promoted })
    this.db.post(e,'change',at,bundle)
    log(e,at,released ? '席位变更' : '退出候补',entry.ticketId + (released ? ' 放弃席位' : ' 退出候补') + (promoted ? '，' + promoted + ' 递补。' : '。'))
  }

  finish(e,at) {
    const bundle = this.proof.finalize(this.credentials(e),this.db.proof(e.id),{at})
    const report = this.proof.verify(bundle)
    check(report.ok && report.changes?.final && digest(report.changes.seated) === digest(e.holders)
      && digest(report.changes.waiting) === digest(e.waiting), 'FINAL_CONFLICT','公开变更记录与席位不符，暂缓结算。')
    const received = new Set([...report.order.slice(0,e.seats),...report.changes.events.map(x=>x.promotedId).filter(Boolean)])
    const participants = this.db.entries(e.id).filter(active)
    check(participants.length === report.order.length && digest(report.order)===digest(e.order) &&
      participants.every(x=>report.order[x.rank-1]===x.ticketId && received.has(x.ticketId)===x.everWon),
      'HISTORY_CONFLICT','原始排名或获席经历与核对结果不符。')
    for (const entry of participants) this.db.settle(e,entry)
    e.settlementPending = false
    e.phase = 'closed'
    this.db.post(e,'closed',at,bundle)
    log(e,at,'已关闭并结算','保留原始排名和每次递补，已按曾经获席记录更新系列历史。')
  }

  tick(e, timestamp) {
    const at = nowIn(e,timestamp)
    while (!e.settlementPending && nextAt[e.phase] && at >= e[nextAt[e.phase]]) {
      switch (e.phase) {
        case 'open':
          e.phase = 'review'
          log(e,e.close,'报名截止', '共有 ' + e.count + ' 人有效报名，进入登记核对期。')
          break
        case 'review':
          if (at > e.bind) {
            e.phase = 'failed'
            const failed = this.proof.recordFailure(this.credentials(e),this.db.proof(e.id),{at})
            this.db.post(e,'failed',at,failed)
            log(e,at,'本场未成立','未在期限内完成模拟见证，禁止补签或重新开奖。')
          } else this.seal(e,at)
          break
        case 'sealed':
          this.draw(e,at)
          if (at >= e.settle) {
            e.settlementPending = true
            log(e,at,'原轮迟到，等待核对','已还原原始顺序。递补窗口已过，禁止补办。下一次演示推进将核对权益后结算。')
          }
          break
        case 'drawn': this.finish(e,at); break
      }
    }
    this.db.save(e)
  }

  due(now = this.clock()) {
    for (const row of this.db.all('SELECT id FROM events WHERE due IS NOT NULL AND due<=?',now)) {
      this.db.atomic(() => this.tick(this.db.get(row.id),now))
    }
  }

  advance(e, now) {
    check(nextAt[e.phase],'TERMINAL','已到达最后阶段，无法再次快进。')
    if (e.settlementPending) {
      // Explicit demo review, with no opportunity to select a holder or backdate a change.
      this.finish(e,nowIn(e,now))
      return
    }
    e.offset = e[nextAt[e.phase]] - now
    this.tick(e,now)
  }
}
