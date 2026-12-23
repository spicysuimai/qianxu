import test from 'node:test'
import assert from 'node:assert/strict'
import { startPhone } from '../server/phone.mjs'

// Every successful bind in these tests is restricted to an ephemeral loopback port.
async function launch(t, now=Date.now) {
  const phone=await startPhone({ip:'127.0.0.1',port:0,minutes:2,now})
  t.after(()=>phone.close())
  return phone
}

function send(phone,path,options={}) {
  const {body,token,pair=phone.pair,extra={}}=options
  const headers={ 'Content-Type':'application/json', ...extra }
  if (pair) headers['X-QX-Pair']=pair
  if (token) headers.Authorization='Bearer '+token
  return fetch(phone.origin+path,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined})
}

test('真机调试入口拒绝未指定、通配、公网地址及超期配置',async()=>{
  for (const ip of [undefined,'0.0.0.0','::','localhost','127.0.0.1','8.8.8.8','172.32.0.1','169.254.1.1']) {
    await assert.rejects(startPhone({ip}),/私网 IPv4/)
  }
  await assert.rejects(startPhone({ip:'127.0.0.1',port:0,minutes:0}),/有效期/)
  await assert.rejects(startPhone({ip:'127.0.0.1',port:0,minutes:31}),/有效期/)
  await assert.rejects(startPhone({ip:'127.0.0.1',port:80}),/调试端口/)
})

test('未配对不返回会话令牌，禁止跨站、静态资源、参数传密和任意路径',async t=>{
  const a=await launch(t)
  for (const pair of [null,'wrong',a.pair.slice(0,31)+(a.pair.at(-1)==='A'?'B':'A')]) {
    const res=await send(a,'/api/session',{pair,body:{identity:'student'}})
    assert.equal(res.status,401)
    const raw=await res.text()
    assert.equal(raw.includes(a.pair),false)
    assert.equal(raw.includes('token'),false)
    assert.equal(res.headers.get('access-control-allow-origin'),null)
  }
  const origin=await send(a,'/api/session',{extra:{Origin:'https://foreign.example'},body:{identity:'host'}})
  assert.equal(origin.status,403)
  assert.equal((await send(a,'/api/state?pair='+a.pair,{pair:null})).status,401)
  for (const path of ['/','/index.html','/registry/BLUE01','/api/other','/api/state?proxy=1','/api/state?pair='+a.pair]) {
    assert.equal((await send(a,path)).status,404)
  }
  const res=await send(a,'/api/state',{extra:{origin:'https://servicewechat.com'}})
  assert.equal(res.status,200)
  assert.equal((await res.json()).user.id,'guest')
  assert.equal(res.headers.get('access-control-allow-origin'),null)
  assert.equal(res.headers.get('X-QX-Pair'),null)
})

test('两次调试使用各自随机口令和空白演示库，令牌、报名与凭证不互通',async t=>{
  const a=await launch(t), b=await launch(t)
  assert.notEqual(a.pair,b.pair)
  assert.equal((await send(b,'/api/session',{pair:a.pair,body:{identity:'student'}})).status,401)
  const session=await send(a,'/api/session',{body:{identity:'student'}})
  const {token}=await session.json()
  assert.ok(token)
  assert.equal((await send(b,'/api/state',{token})).status,401)
  assert.equal((await send(a,'/api/events/BLUE01/join',{token,pair:null,body:{}})).status,401)
  assert.equal((await send(a,'/api/events/BLUE01',{token}).then(r=>r.json())).count,29)
  const joined=await send(a,'/api/events/BLUE01/join',{token,body:{requestId:'once'}}).then(r=>r.json())
  assert.equal(joined.my.ticketId,'QX-030')
  const other=await send(b,'/api/events/BLUE01').then(r=>r.json())
  assert.equal(other.count,29)
  assert.notEqual(joined.commitment,other.commitment)
  const proof=await send(a,'/api/events/INK005/proof').then(r=>r.json())
  assert.equal(JSON.stringify(proof).includes(a.pair),false)
  assert.equal((await send(a,'/api/verify',{body:{bundle:proof}}).then(r=>r.json())).ok,true)
  assert.equal((await send(a,'/api/events/INK005/verify?tamper=ticket').then(r=>r.json())).ok,false)
  await a.close()
  await assert.rejects(send(a,'/api/state'))
})

test('到期瞬间拒绝已配对请求，过期不能领取新令牌',async t=>{
  let now=1700000000000
  const a=await launch(t,()=>now)
  now=a.expiresAt-1
  assert.equal((await send(a,'/api/state')).status,200)
  now++
  const res=await send(a,'/api/session',{body:{identity:'host'}})
  assert.equal(res.status,410)
  assert.equal((await res.json()).token,undefined)
})
