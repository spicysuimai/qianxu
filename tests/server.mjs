import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { start } from '../server/index.mjs'

const INITIAL = Date.parse('2026-12-23T08:00:00.000Z')
const sample = { title:'草木的印记',location:'芙蓉湖',seats:10 }
const at = (id,action) => '/api/events/' + id + (action ? '/'+action : '')
const keys = ['student','peer','host','guest']
async function app(t,options={}) {
  let now = INITIAL, server, url
  const launch = async () => {
    server = await start({ port:0, clock:()=>now, scheduler:false, fixtures:false, dataDir:':memory:', ...options })
    url = 'http://127.0.0.1:'+server.address().port
  }
  const stop = async () => {
    if (!server?.listening) return
    const closed = once(server,'close')
    server.close()
    await closed
  }
  await launch()
  t.after(stop)
  const tokens = {}
  const send = async (path,actor,body,expected) => {
    const resp = await fetch(url + path, {
      method:body===undefined?'GET':'POST',
      headers:{...(actor?{Authorization:'Bearer '+tokens[actor]}:{}),'content-type':'application/json'},
      body:JSON.stringify(body)
    })
    const json = await resp.json()
    if (expected) assert.equal(resp.status,expected,JSON.stringify(json).slice(0,400))
    else assert.ok(resp.ok,resp.status+' '+JSON.stringify(json).slice(0,500))
    return json
  }
  for (const identity of keys) {
    const session = await send('/api/session',null,{identity})
    assert.equal(session.user.id,identity)
    tokens[identity]=session.token
  }
  const api = {
    send,tokens,launch,stop, get url(){return url},
    travel(ms) {now+=ms},
    read(id,actor) {return send(at(id),actor)},
    post(id,action,actor='student',data={},status){return send(at(id,action),actor,data,status)},
    create(patch={},actor='host',status){return send('/api/events',actor,{...sample,...patch},status)},
    async forward(id,steps=3) {
      let result
      for (let i=0;i<steps;i++) result=await api.post(id,'advance')
      return result
    }
  }
  return api
}

async function temporary(t) {
  const dir = await mkdtemp(join(tmpdir(),'qianxu-test-'))
  t.after(()=>rm(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100}))
  return dir
}

test('预置场次、角色隔离与匿名下载', async t=>{
  const a=await app(t,{fixtures:true})
  const session=await a.send('/api/state','student')
  assert.equal(session.demo,true)
  assert.equal(session.events[0].id,'BLUE01')
  assert.equal(session.events[0].count,29)
  assert.equal(session.events[0].seats,10)
  assert.ok(session.events.filter(e=>e.phase==='drawn' && e.mine).length>=2)
  assert.equal(session.events.find(e=>e.id==='LEAF04').witnesses,3)
  const guest=await a.send('/api/state')
  assert.ok(guest.events.every(e=>!e.my && !e.mine && !e.canManage))
  assert.deepEqual(guest.notices,[])
  const receipt=await a.send(at('INK005','receipt'),'student')
  assert.equal(receipt.ticketId,'QX-017')
  for (const user of ['host','peer',undefined]) {
    const event=await a.read('INK005',user)
    assert.equal(event.my,null)
    assert.equal(JSON.stringify(event).includes(receipt.receipt),false)
    await a.send(at('INK005','receipt'),user,undefined,404)
  }
  const board=await fetch(a.url+'/registry/ink005')
  assert.match(board.headers.get('content-security-policy'),/default-src 'none'/)
  const html=await board.text()
  assert.match(html,/模拟见证/)
  assert.match(html,/stage=sealed/)
  assert.equal(html.includes(receipt.receipt),false)
  const early=await a.send(at('BLUE01','proof'))
  const sealed=await a.send(at('LEAF04','proof'))
  assert.equal(early.reveal,undefined)
  assert.equal(sealed.beacon,undefined)
  assert.equal(sealed.reveal,undefined)
  for (const id of ['INK005','WAVE06','BOOK07']) {
    const file=await fetch(a.url+at(id,'proof')+'?download=1')
    assert.match(file.headers.get('content-disposition'),/attachment/)
    const content=await file.text()
    assert.doesNotMatch(content,/student|peer|session|candidates|privateKey|BEGIN PRIVATE KEY|history/)
    const report=await a.send('/api/verify',null,{bundle:JSON.parse(content)})
    assert.equal(report.ok,true)
    assert.equal(report.certified,false)
    assert.equal(report.code,8)
  }
  const read=await a.send('/api/notices/read','student',{})
  assert.ok(read.notices.length && read.notices.every(n=>n.read))
})

test('T01–T03、T04 · 并发幂等，一次封存，断网凭证，隔离改动副本',async t=>{
  const a=await app(t,{fixtures:true})
  const id='BLUE01'
  const joins=await Promise.all(['join_1','join_2','join_3','join_3'].map(requestId=>
    a.post(id,'join','student',{requestId})))
  assert.ok(joins.every(e=>e.count===30 && e.my.ticketId==='QX-030'))
  assert.equal(new Set(joins.map(e=>e.my.receipt)).size,1)
  const conflict=await a.post(id,'withdraw','student',{requestId:'join_3'},409)
  assert.equal(conflict.error.code,'REQUEST_CONFLICT')
  const review=await a.post(id,'advance','student',{expectedPhase:'open',requestId:'go'})
  assert.equal(review.phase,'review')
  assert.equal(review.reviewRoster.length,30)
  assert.equal(review.reviewRoster.every(x=>x.probability===null),true)
  assert.ok(review.reviewNote.includes('仅供复核'))
  assert.deepEqual(review.roster,[])
  await a.post(id,'join','peer',{},409)
  const second=await a.post(id,'advance','student',{expectedPhase:'open',requestId:'go'})
  assert.equal(second.phase,'review')
  await a.post(id,'advance','student',{expectedPhase:'open'},409)
  const sealed=await a.post(id,'advance')
  assert.equal(sealed.phase,'sealed')
  assert.deepEqual(sealed.reviewRoster,[])
  assert.deepEqual(sealed.roster.map(x=>({...x,probability:null})),review.reviewRoster)
  assert.equal(sealed.witnesses,3)
  assert.equal(sealed.seed,null)
  assert.equal(sealed.my.probability,1/3)
  const envelope=await a.send(at(id,'proof'))
  assert.equal(envelope.receipt.M.length,30)
  const draw=await a.post(id,'advance')
  assert.equal(draw.holders.length,10)
  assert.equal(draw.waiting.length,20)
  assert.deepEqual(draw.holders.concat(draw.waiting),draw.order)
  assert.equal(new Set(draw.order).size,30)
  const published=await a.send(at(id,'proof'))
  assert.deepEqual(draw.order,published.order)
  assert.deepEqual(envelope,await a.send(at(id,'proof')+'?stage=sealed'))
  for (const kind of ['ticket','seed','order','tier','seats','time','beacon','witness']) {
    const report=await a.send(at(id,'verify')+'?tamper='+kind)
    assert.equal(report.ok,false,kind)
  }
  assert.deepEqual(published,await a.send(at(id,'proof')))
  assert.equal((await a.send(at(id,'verify'))).ok,true)
  assert.equal((await a.post(id,'join','student',{requestId:'join_1'})).my.rank,draw.my.rank)
  assert.equal((await a.read('WOOD02')).phase,'open')
})

test('T05 · 五人十席、等额、空场均有可核验的完整结果',async t=>{
  const a=await app(t)
  for (const count of [5,10,0]) {
    const {id}=await a.create({simulants:count,location:'教室'+count})
    const e=await a.forward(id)
    assert.equal(e.order.length,count)
    assert.equal(e.holders.length,count)
    assert.equal(e.waiting.length,0)
    assert.equal(e.roster.every(x=>x.probability===1),true)
    assert.equal((await a.post(id,'advance')).phase,'closed')
    const report=await a.send(at(id,'verify'))
    assert.equal(report.changes.final,true)
    assert.equal(report.ok,true)
  }
})

test('T06 · 截止前 1 ms 撤回，恰好截止禁止新动作，截止后可查原回执',async t=>{
  const a=await app(t)
  const {id}=await a.create({close:INITIAL+5000})
  await a.post(id,'join','student')
  await a.post(id,'join','peer')
  a.travel(4999)
  const receipt=await a.post(id,'withdraw','student',{requestId:'before'})
  assert.equal(receipt.my.status,'withdrawn')
  a.travel(1)
  await a.post(id,'withdraw','peer',{},409)
  await a.post(id,'cancel','host',{reason:'已过期'},409)
  a.travel(1)
  await a.post(id,'join','student',{},409)
  assert.equal((await a.post(id,'withdraw','student',{requestId:'before'})).my.receipt,receipt.my.receipt)
  const sealed=await a.post(id,'advance')
  assert.deepEqual(sealed.roster.map(x=>x.ticketId),['QX-002'])
  assert.equal(sealed.my.tier,null)
})

test('撤回再报名保留原号，300 号耗尽后只允许原身份恢复，异议仅本人可见',async t=>{
  const a=await app(t)
  const {id}=await a.create({simulants:298})
  const joined=await a.post(id,'join')
  await a.post(id,'withdraw')
  await a.post(id,'fill','host',{count:1})
  await a.post(id,'join','peer',{},409)
  const rejoin=await a.post(id,'join')
  assert.equal(rejoin.my.ticketId,joined.my.ticketId)
  assert.notEqual(rejoin.my.receipt,joined.my.receipt)
  const issue=await a.post(id,'dispute','student',{reason:'核对匿名票',requestId:'issue'})
  assert.equal(issue.disputes.length,1)
  assert.equal((await a.read(id,'host')).disputes.length,0)
  const result=await a.forward(id)
  assert.equal(result.order.length,300)
  assert.equal(result.roster.length,300)
  assert.equal((await a.send(at(id,'verify'))).ok,true)
})

test('两个真实演示身份放弃与顺延，原始排名不变，退出旧请求不能替代放弃',async t=>{
  const a=await app(t)
  const {id}=await a.create({seats:1,mode:'care'})
  await a.post(id,'join')
  await a.post(id,'join','peer')
  const e=await a.forward(id)
  const holder=e.my.status==='won'?'student':'peer'
  const waiting=holder==='student'?'peer':'student'
  await a.post(id,'release','host',{},403)
  const next=await a.post(id,'release',holder,{expectedStatus:'won',requestId:'release'})
  assert.equal(next.changes.length,1)
  assert.equal(next.changes[0].promoted,e.order[1])
  assert.deepEqual(next.order,e.order)
  assert.deepEqual(next.holders,[e.order[1]])
  assert.equal((await a.read(id,waiting)).my.status,'promoted')
  await a.post(id,'leave',waiting,{expectedStatus:'waiting'},409)
  await a.post(id,'leave',waiting,{},409)
  assert.equal((await a.post(id,'release',holder,{expectedStatus:'won',requestId:'release'})).changes.length,1)
  const empty=await a.post(id,'release',waiting)
  assert.equal(empty.holders.length,0)
  const closed=await a.post(id,'advance')
  assert.equal(closed.phase,'closed')
  await a.post(id,'advance','student',{},409)
  const verify=await a.send(at(id,'verify'))
  assert.deepEqual(verify.changes.seated,[])
  assert.equal(verify.changes.final,true)
  a.travel(1)
  const nextEvent=await a.create({series:e.series,mode:'care'})
  for (const who of ['student','peer']) {
    const join=await a.post(nextEvent.id,'join',who)
    assert.equal(join.my.misses,0)
    assert.equal(join.my.firstTime,false)
  }
})

test('主动退出候补不参与顺延，合成人不可被指定，历史仅结算一次',async t=>{
  const a=await app(t)
  const {id,series}=await a.create({seats:1})
  await a.post(id,'join')
  await a.post(id,'join','peer')
  const initial=await a.forward(id)
  const waiter=initial.my.status==='waiting'?'student':'peer'
  const winner=waiter==='student'?'peer':'student'
  await a.post(id,'leave',waiter)
  const vacant=await a.post(id,'release',winner)
  assert.deepEqual(vacant.holders,[])
  assert.deepEqual(vacant.waiting,[])
  await a.post(id,'advance','student',{requestId:'close'})
  await a.post(id,'advance','student',{requestId:'close'})
  a.travel(1)
  const trial=await a.create({series,simulants:5,seats:1})
  const user=await a.post(trial.id,'join',waiter)
  assert.equal(user.my.misses,1)
  const sample=await a.create({location:'花房',simulants:12,seats:4})
  const draw=await a.forward(sample.id)
  await a.post(sample.id,'demoRelease','host',{ticketId:draw.holders[1]},400)
  const changed=await a.post(sample.id,'demoRelease')
  assert.equal(changed.changes[0].ticketId,draw.holders[0])
  assert.equal(changed.changes[0].promoted,draw.waiting[0])
  assert.deepEqual(changed.order,draw.order)
})

test('主办权限、规则锁定、取消后资源不重开、同系列结算互斥',async t=>{
  const a=await app(t)
  await a.create({},'student',403)
  await a.create({seats:0},'host',400)
  await a.create({close:INITIAL},'host',400)
  await a.create({seats:2,mode:'live'},'host',400)
  await a.create({seed:'xxx'},'host',400)
  await a.create({phase:'drawn'},'host',400)
  await a.create({close:INITIAL+1000,plan:INITIAL+122000},'host',400)
  const e=await a.create({requestId:'publish'})
  assert.equal((await a.create({requestId:'publish'})).id,e.id)
  await a.create({location:'别处',series:e.series},'host',409)
  await a.post(e.id,'join','host',{},403)
  await a.post(e.id,'join','guest',{},401)
  await a.post(e.id,'join','student',{tier:'L6'},400)
  await a.post(e.id,'join','student')
  await a.post(e.id,'cancel','student',{reason:'越权'},403)
  await a.post(e.id,'cancel','host',{reason:''},400)
  const canceled=await a.post(e.id,'cancel','host',{reason:'场地维修'})
  assert.equal(canceled.phase,'cancelled')
  assert.equal((await a.send(at(e.id,'verify'))).code,7)
  assert.equal((await a.read(e.id,'student')).cancellation,'场地维修')
  await a.create({},'host',409)
  await a.create({location:'别处',series:e.series,mode:'care'},'host',409)
  await a.post(e.id,'advance','student',{},409)
})

test('SQLite 重启恢复原票、凭证、会话、请求和后续权益，逾期禁止补签',async t=>{
  const dataDir=await temporary(t)
  const a=await app(t,{dataDir})
  const event=await a.create({simulants:15,requestId:'a'})
  await a.post(event.id,'join','student',{requestId:'b'})
  await a.forward(event.id,2)
  const early=await a.send(at(event.id,'proof'))
  await a.stop()
  await a.launch()
  assert.deepEqual(await a.send(at(event.id,'proof')),early)
  assert.equal((await a.post(event.id,'join','student',{requestId:'b'})).my.status,'joined')
  const result=await a.post(event.id,'advance')
  await a.stop()
  await a.launch()
  assert.deepEqual((await a.read(event.id)).order,result.order)
  const future=await a.create({location:'鲁迅广场'})
  await a.stop()
  a.travel(2*60*60*1000)
  await a.launch()
  assert.equal((await a.read(future.id)).phase,'failed')
  assert.equal((await a.send(at(future.id,'verify'))).code,7)
  await a.post(future.id,'advance','host',{},409)
  await a.stop()
  const db = new DatabaseSync(join(dataDir,'qianxu.sqlite'))
  try {
    assert.throws(()=>db.exec('DELETE FROM board'),/immutable board/)
    assert.throws(()=>db.exec('UPDATE board SET at_ms=0'),/immutable board/)
  } finally { db.close() }
})

test('边界输入、跨域、只读静态资源与重复键校验',async t=>{
  const dir=await temporary(t)
  await mkdir(join(dir,'public'))
  await writeFile(join(dir,'public','index.html'),'ok')
  await writeFile(join(dir,'private.json'),'secret')
  const a=await app(t,{staticDir:join(dir,'public')})
  assert.equal(await (await fetch(a.url+'/')).text(),'ok')
  assert.equal((await fetch(a.url+'/%2e%2e/private.json')).status,404)
  assert.equal((await fetch(a.url+'/api/state',{headers:{origin:'https://other.example'}})).status,403)
  for (const origin of ['http://127.0.0.1:5186','https://servicewechat.com']) {
    const cors=await fetch(a.url+'/api/session',{method:'OPTIONS',headers:{origin}})
    assert.equal(cors.status,204)
    assert.equal(cors.headers.get('Access-Control-Allow-Origin'),origin)
  }
  const bad='{"bundle":{},"bu\\u006edle":{}}'
  assert.equal((await fetch(a.url+'/api/verify',{method:'POST',headers:{'content-type':'application/json'},body:bad})).status,400)
  assert.equal((await fetch(a.url+'/api/state',{headers:{Authorization:'Bearer bogus'}})).status,401)
  await a.send('/api/session',null,{identity:'constructor'},400)
  await assert.rejects(start({host:'0.0.0.0'}),/环回/)
  await assert.rejects(start({staticDir:dir,dataDir:join(dir,'private')}),/静态目录/)
})

test('见证时间包含上界，晚 1 ms 不成立。迟到的原轮只还原顺序，核对前不结算',async t=>{
  const a=await app(t)
  const e=await a.create({close:INITIAL+1000,simulants:5})
  const late=await a.create({close:INITIAL+999,location:'小剧场'})
  a.travel(e.bind-INITIAL)
  const certified=await a.read(e.id)
  assert.equal(certified.phase,'sealed')
  const cancelled=await a.read(late.id)
  assert.equal(cancelled.phase,'failed')
  assert.equal((await a.send(at(late.id,'verify'))).code,7)
  a.travel(e.settle-e.bind+10)
  const delayed=await a.read(e.id,'student')
  assert.equal(delayed.phase,'drawn')
  assert.equal(delayed.settlementPending,true)
  assert.equal(delayed.order.length,5)
  assert.deepEqual(delayed.actions,['advance'])
  await a.post(e.id,'demoRelease','student',{},409)
  await a.create({series:e.series,location:'新一场'},'host',409)
  const final=await a.post(e.id,'advance','student',{expectedPhase:'drawn'})
  assert.equal(final.phase,'closed')
  assert.equal(final.settlementPending,false)
  assert.deepEqual(final.order,delayed.order)
  assert.deepEqual(final.changes,[])
})

test('单一承诺在并发推进和重复操作下仅产生一次开奖，并发放弃按序递补',async t=>{
  const a=await app(t)
  const e=await a.create({simulants:20,seats:4,mode:'care'})
  const sealed=await a.forward(e.id,2)
  const posts=Array.from({length:6},(_,i)=>a.post(e.id,'advance','peer',{expectedPhase:'sealed',requestId:'same_draw'}))
  const results=await Promise.all(posts)
  for (const result of results) {
    assert.equal(result.phase,'drawn')
    assert.deepEqual(result.order,results[0].order)
    assert.equal(result.sealHash,sealed.sealHash)
  }
  const first=await a.post(e.id,'demoRelease','student',{requestId:'change-a'})
  const more=await Promise.all([a.post(e.id,'demoRelease','student',{requestId:'change-a'}),
    a.post(e.id,'demoRelease','student',{requestId:'change-b'})])
  assert.equal(first.changes.length,1)
  assert.ok(more.every(x=>x.changes.length<=2))
  const after=await a.read(e.id)
  assert.equal(after.changes.length,2)
  assert.equal(after.changes[0].promoted,results[0].waiting[0])
  assert.equal(after.changes[1].promoted,results[0].waiting[1])
  assert.equal(new Set(after.holders).size,4)
  const final=await a.post(e.id,'advance')
  assert.deepEqual(final.order,after.order)
  assert.equal((await a.send(at(e.id,'verify'))).changes.final,true)
})

test('补偿场按最终人数取 10% 分支，分档依据仅本人可查，原始概率可复核',async t=>{
  const a=await app(t,{fixtures:true})
  const id='WOOD02'
  const student=await a.post(id,'join')
  assert.equal(student.my.misses,4)
  assert.equal(student.my.tier,null)
  assert.equal(student.my.probability,null)
  assert.equal(student.my.candidates.regular,'L4')
  const peer=await a.post(id,'join','peer')
  assert.deepEqual(peer.my.candidates,{regular:'L2',scarce:'S'})
  assert.equal(peer.count,25)
  const filled=await a.post(id,'fill','host',{count:35})
  assert.equal(filled.seats*10,filled.count)
  assert.equal(filled.my,null)
  const review=await a.forward(id,1)
  assert.equal(review.reviewRoster.find(x=>x.ticketId===peer.my.ticketId).tier,'S')
  const sealed=await a.forward(id,1)
  const other=await a.read(id,'peer')
  assert.equal(sealed.my.tier,'L4')
  assert.equal(other.my.tier,'S')
  assert.equal(other.my.misses,2)
  assert.equal(other.my.probability>=0.076 && other.my.probability<=0.1,true)
  assert.ok(sealed.my.probability>0.1)
  assert.ok(Math.abs(sealed.roster.reduce((s,x)=>s+x.probability,0)-6)<1e-10)
  const issued=await a.send(at(id,'proof'))
  assert.doesNotMatch(JSON.stringify(issued),/private|history|candidates|misses|firstTime|actor/)
  assert.equal(issued.receipt.M.length,60)
  const draw=await a.forward(id,1)
  const report=await a.send(at(id,'verify'))
  assert.equal(report.ok,true)
  assert.deepEqual(report.order,draw.order)
  for (const interval of report.replay.intervals) {
    const [num,den]=interval.fraction.split('/').map(Number)
    assert.equal(num/den,draw.roster.find(t=>t.ticketId===interval.ticketId).probability)
  }
})
