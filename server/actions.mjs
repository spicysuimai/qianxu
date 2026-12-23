import { Registry } from './registry.mjs'
import { check, digest, fields, isPerson, PEOPLE, str } from './store.mjs'

const allowed = new Map([
  ['advance',['expectedPhase']], ['join',[]], ['withdraw',['expectedStatus','expectedTicketId']],
  ['fill',['count']], ['cancel',['reason']], ['dispute',['reason']],
  ['release',['expectedStatus','expectedTicketId']], ['leave',['expectedStatus','expectedTicketId']],
  ['demoRelease',['expectedPhase']]
])
const activePhase = new Set(['open','review','sealed','drawn'])
const controls = (e,actor) => actor === 'host' && actor === e.owner
const nowIn = (e, now) => Math.max(now + e.offset, e.lastAt)
const publicKeys = [
  'id','title','location','description','cover','series','mode','seats','open','close','review','bind',
  'plan','targetAt','settle','start','phase','count','round','commitment','sealHash','witnesses','cancellation'
]
const select = (obj, keys) => Object.fromEntries(keys.map(k => [k,obj[k]]))
function ticketSummary(e,record) {
  if (!record) return null
  const my = select(record,['ticketId','tier','status','rank','receipt','joinedAt','probability','candidates'])
  const i = e.waiting.indexOf(my.ticketId)
  my.wait = i < 0 ? null : i+1
  my.misses = record.history.length - 1 - record.history.findLastIndex(h=>h.won)
  my.firstTime = !record.history.length
  my.everWon = record.everWon
  return my
}

export class App extends Registry {
  actions(e, actor, record) {
    if (actor === 'guest') return []
    const result = []
    const mine = record?.status
    if (e.phase === 'open') {
      if (isPerson(actor)) {
        if (mine === 'joined') result.push('withdraw')
        else if (mine === 'withdrawn' || e.issued < 300) result.push('join')
      }
      if (controls(e,actor)) {
        result.push('cancel')
        if (e.issued < 300) result.push('fill')
      }
    }
    if (record) result.push('dispute')
    if (e.phase === 'drawn' && !e.settlementPending) {
      if (mine === 'waiting') result.push('leave')
      else if (mine === 'won' || mine === 'promoted') result.push('release')
      if (this.simulatedHolder(e)) result.push('demoRelease')
    }
    if (activePhase.has(e.phase)) result.push('advance')
    return result
  }

  simulatedHolder(e) {
    const sim = new Map(this.db.entries(e.id).filter(x => x.actor.startsWith('sim-')).map(x => [x.ticketId,x]))
    const id = e.order.find(t => sim.has(t) && e.holders.includes(t))
    return id ? sim.get(id) : null
  }

  view(e, actor, now, detail = true) {
    const entry = this.db.entry(e.id,actor)
    const state = {
      ...select(e,publicKeys), host:PEOPLE[e.owner].name, demo:true, capacity:300, issued:e.issued,
      canManage:controls(e,actor), mine:!!entry, my:ticketSummary(e,entry), now:nowIn(e,now),
      version:e.revision, settlementPending:!!e.settlementPending, rule:'focus8-v3', algorithm:'order3', protocol:2
    }
    if (detail) Object.assign(state,{
      ...select(e,['roster','order','holders','waiting','changes','timeline']),
      seed:['drawn','closed'].includes(e.phase) ? e.seed : null,
      disputes:this.db.all(`SELECT receipt AS id, 'resolved' AS status, at_ms AS at, reason, answer
        FROM objections WHERE id=? AND actor=? ORDER BY rowid DESC`,e.id,actor),
      actions:this.actions(e, actor,entry),
      reviewRoster:e.phase==='review' ? this.provisional(e) : [],
      reviewNote:e.phase==='review' ? '仅供复核，尚未完成模拟见证。请按回执核对票号与档位。' : null
    })
    return state
  }

  state(actor,now) {
    const list = this.db.all('SELECT json FROM events ORDER BY rowid').map(row=>JSON.parse(row.json))
    // Keep curated order intact while surfacing newly published activities first.
    const recent = list.filter(e=>!e.fixture).reverse()
    const events = recent.concat(list.filter(e=>e.fixture)).map(e=>this.view(e,actor,now,false))
    return {user:PEOPLE[actor],events,notices:this.db.notices(actor),now,demo:true}
  }

  receipt(id,actor) {
    const e = this.db.get(id)
    const entry = this.db.entry(id,actor)
    check(entry,'NOT_JOINED','当前身份没有该场的个人回执。',404)
    const actions = this.db.all('SELECT seq,action,at_ms AS at,receipt FROM journal WHERE id=? AND ticket=? ORDER BY seq',id,entry.ticketId)
    const seatActions = e.changes.filter(c=>c.ticketId===entry.ticketId || c.promoted===entry.ticketId)
    return {
      demo:true, id, title:e.title, series:e.series, mode:e.mode, hist:e.hist, rule:'focus8-v3',seatActions,
      ...ticketSummary(e,entry), history:entry.history, actions, settled:e.phase==='closed' && entry.status!=='withdrawn'
    }
  }

  perform(e, actor, action, body, now) {
    check(allowed.has(action),'NOT_FOUND','没有这个操作。',404)
    fields(body,allowed.get(action))
    const at = nowIn(e,now)
    const entry = this.db.entry(e.id,actor)
    if (body.expectedPhase !== undefined) check(body.expectedPhase === e.phase, 'STATE_CHANGED','场次已更新，请重新确认。')
    if (body.expectedStatus !== undefined) check(body.expectedStatus === entry?.status,'STATE_CHANGED','票根状态已变，请重新确认。')
    if (body.expectedTicketId !== undefined) check(body.expectedTicketId === entry?.ticketId, 'STATE_CHANGED','票号与当前身份不符。')
    if (action === 'cancel' || action === 'fill') {
      check(controls(e,actor),'FORBIDDEN','只有活动主办方可以操作。',403)
      check(e.phase === 'open','CLOSED','报名截止后不能再操作。')
    }
    switch (action) {
      case 'join': case 'withdraw':
        check(isPerson(actor),'FORBIDDEN','活动主办方不能参加本场抽签。',403)
        this.enroll(e,actor,action,at)
        break
      case 'fill':
        this.fill(e,body.count,at)
        break
      case 'cancel': {
        const reason = str(body.reason,'取消原因',120)
        e.phase = 'cancelled'
        e.cancellation = reason
        const cancelled = this.proof.recordCancellation(this.credentials(e),this.db.proof(e.id),{at,reason})
        this.db.post(e,'cancelled',at,cancelled)
        e.timeline.push({at,title:'活动已取消',detail:reason})
        for (const x of this.db.entries(e.id)) {
          if (x.status === 'joined') this.db.notify(e,x.actor,at,'活动已取消',e.title + ' · ' + reason)
        }
        break
      }
      case 'dispute':
        this.objection(e,actor,body.reason,at)
        break
      case 'leave': case 'release':
        check(entry,'NOT_JOINED','当前身份没有可操作的票。',403)
        this.changeSeat(e,entry,action,at)
        break
      case 'demoRelease': {
        const holder = this.simulatedHolder(e)
        check(holder,'NO_SIMULANT','当前没有可模拟放弃的合成参与者。')
        this.changeSeat(e,holder,'release',at)
        break
      }
      case 'advance':
        this.advance(e,now)
        break
    }
    e.lastAt = Math.max(e.lastAt,at)
    this.db.save(e)
  }

  command(actor, id, action, body) {
    check(actor !== 'guest','LOGIN_REQUIRED','请选择演示身份后继续。',401)
    const now = this.clock()
    this.due(now)
    const {requestId} = body
    if (requestId !== undefined) check(typeof requestId==='string' && /^[a-zA-Z0-9_-]{1,96}$/.test(requestId),
      'BAD_REQUEST_ID','请求编号不正确。',400)
    const payload = digest([id,action,Object.keys(body).sort().map(k => [k,body[k]])])
    return this.db.atomic(() => {
      if (requestId) {
        const prior = this.db.one('SELECT * FROM commands WHERE actor=? AND request_id=?',actor,requestId)
        if (prior) {
          check(prior.payload_hash === payload,'REQUEST_CONFLICT','同一请求号的内容不一致，请核对原回执。')
          return this.view(this.db.get(prior.event_id),actor,now)
        }
      }
      let e
      if (id) {
        e = this.db.get(id)
        this.perform(e,actor,action,body,now)
      } else {
        check(actor === 'host','FORBIDDEN','请切换到活动主办方后再发布。',403)
        e = this.publish(body,now)
      }
      if (requestId) this.db.run('INSERT INTO commands VALUES (?,?,?,?)',actor,requestId,payload,e.id)
      return this.view(e,actor,now)
    })
  }
}
