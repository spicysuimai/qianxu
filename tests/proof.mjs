import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import * as p from '../server/proof.mjs'
import { inspect } from '../tools/verify/verify.mjs'
import { parseStrict } from '../tools/verify/reader.mjs'
import { verifyQuicknet } from '../tools/verify/quicknet.mjs'
import { allocate as reference } from '../tools/verify/order.mjs'

const plan=1798020600000
const directory=fileURLToPath(new URL('../tools/verify/fixtures/',import.meta.url))
const cli=fileURLToPath(new URL('../tools/verify/verify.mjs',import.meta.url))
const load=name=>parseStrict(readFileSync(join(directory,name+'.json')))
const digest=text=>createHash('sha256').update(text).digest('hex')
function fixture(tiers=['N','R','L4'],seats=2){
  const keys=p.createDemoKeys()
  const event={id:'DEMO07',series:'a',mode:'care',seats,open:plan-50000,close:plan-44000,review:plan-40500,
    bind:plan-30000,plan,settle:plan+40000,start:plan+60000,seed:p.newSeed(),keys}
  const tickets=tiers.map((tier,i)=>({ticketId:'QX-'+String(i+1).padStart(3,'0'),tier}))
  const open=p.publish(event), seal=p.seal(event,open,tickets,{postedAt:event.bind})
  return {event,tickets,open,seal}
}
const both=(bundle,code)=>{
  for(const check of [p.verify,inspect]){
    const result=check(bundle)
    assert.equal(result.code,code,check.name+' · '+result.summary)
    assert.equal(result.certified,false)
    assert.equal(result.ok,code===8)
  }
}
function run(...args){
  const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',windowsHide:true})
  assert.ifError(result.error)
  assert.ok(!result.stderr,result.stderr)
  const body=JSON.parse(result.stdout)
  assert.equal(result.status,body.code)
  return body
}

test('模拟签收隔离，发布与封存材料无种子原文和角色私钥',()=>{
  const {event,open,seal}=fixture()
  both(open,2)
  both(seal,6)
  for(const bundle of [open,seal]){
    const text=JSON.stringify(bundle)
    for(const secret of [event.seed,...Object.values(event.keys)]) assert(!text.includes(secret))
    assert.equal(bundle.trust.env,'demo')
  }
  const live=structuredClone(seal)
  live.trust.env='live'
  both(live,4)
  assert.equal(p.roundFor(plan),35072412)
  assert.equal(p.roundFor(plan+1),35072413)
  assert.equal(p.targetAt(plan+1),plan+3000)
  assert.throws(()=>p.publish({...event,bind:event.bind+1}))
  assert.throws(()=>p.draw(event,seal,{at:plan-1}))
  assert.throws(()=>p.draw({...event,seed:p.newSeed()},seal))
})

test('拒绝晚签、少签、重复、越权档位、先行改稿、名单越界及多次封存',()=>{
  const {event,open,seal,tickets}=fixture()
  for(const options of [{postedAt:event.review-1},{postedAt:event.bind+1},{witnesses:2},{lastEntrySeq:1}])
    assert.throws(()=>p.seal(event,open,tickets,options))
  assert.throws(()=>p.seal(event,seal,tickets))
  assert.throws(()=>p.seal({...event,seats:1},open,tickets))
  for(const tier of ['E','M','S','P','L0','L7','N '])
    assert.throws(()=>p.seal(event,open,[{ticketId:'QX-001',tier}]))
  for(const ticketId of ['QX-000','QX-301','QX-001','QX-1','QX-001 '])
    assert.throws(()=>p.seal(event,open,tickets.concat({ticketId,tier:'N'})))
  for(const change of [
    b=>{ b.receipt.witnesses[2]=b.receipt.witnesses[0] },
    b=>{ b.receipt.posted[0][3]++ },
    b=>{ b.receipt.opened[0][3]++ },
    b=>{ b.receipt.M[0][1]='R' },
    b=>{ b.receipt.accepted[1]='0'.repeat(128) },
    b=>{ b.receipt.P[3]='0'.repeat(64) },
    b=>{ b.receipt.registry[0]='board' },
    b=>{ b.trust.keys.w1=b.trust.keys.w2 },
    b=>{ b.receipt.description='replaced' },
    b=>{ b.receipt.R[5]=99 }
  ]){
    const copy=structuredClone(seal)
    change(copy)
    both(copy,3)
  }
})

test('签收终止证明区分逾期、取消与未收到后续材料',()=>{
  const {event,open,seal,tickets}=fixture()
  const failed=p.recordFailure(event,open,{at:event.bind+1})
  const cancelled=p.recordCancellation(event,open,{at:event.close-1,reason:'取消事由'})
  both(failed,7)
  both(cancelled,7)
  assert.throws(()=>p.recordCancellation(event,open,{at:event.close,reason:'test'}))
  assert.throws(()=>p.recordFailure(event,open,{at:event.bind}))
  assert.throws(()=>p.recordFailure(event,seal,{at:event.bind+1}))
  assert.throws(()=>p.seal(event,cancelled,tickets))
  failed.receipt.stop[0][4]++
  both(failed,3)
})

test('延迟签收、第四签和多次读取均不构成重抽变量',()=>{
  const {event,open,seal,tickets}=fixture()
  const earlier=p.seal(event,open,[...tickets].reverse(),{postedAt:event.review,witnesses:4})
  const a=p.draw(event,seal), b=p.draw(event,earlier,{at:plan+1234})
  both(a,8)
  both(b,8)
  assert.equal(a.sealHash,b.sealHash)
  assert.deepEqual(a.order,b.order)
  assert.equal(p.verify(a).replay.K,inspect(b).replay.K)
  assert.throws(()=>p.draw(event,a))
  assert.throws(()=>p.finalize(event,a,{at:event.settle-1}))
})

test('历史样例逐摘要、洗牌、精确区间、落点、顺位及递补交叉核对',()=>{
  for(const [name,expected] of Object.entries(load('expected'))){
    const bytes=readFileSync(join(directory,name+'.json'))
    assert.equal(digest(bytes),expected.sha256)
    const bundle=parseStrict(bytes)
    both(bundle,8)
    const server=p.verify(bundle), offline=inspect(bundle)
    for(const key of ['G','S','F','C','Z','K','D','U','J','order']){
      assert.deepEqual(server.replay[key],expected[key],name+' '+key)
      assert.deepEqual(offline.replay[key],expected[key],name+' '+key)
    }
    for(const key of ['pool','intervals','points','swaps','rejects'])
      assert.deepEqual(server.replay[key],offline.replay[key],name+' '+key)
    for(const key of ['seq','asOf','final','seated','waiting'])
      assert.deepEqual(server.changes[key],offline.changes[key],name+' '+key)
  }
})

test('独立算法复核三人手算及稀缺场 R、M、S、P 的精确概率',()=>{
  const {tickets}=fixture()
  const r=reference({tickets,seats:2,mode:'care',key:'a'.repeat(64)})
  assert.equal(r.D,'75')
  assert.deepEqual(Object.fromEntries(r.intervals.map(i=>[i.tier,i.width])),{N:'50',R:'47',L4:'53'})
  const {intervals}=inspect(load('rare')).replay
  assert.deepEqual(Object.fromEntries(intervals.map(i=>[i.tier,i.fraction])),
    {N:'1/10',R:'19/250',M:'19/250',S:'19/250',P:'1/10',L6:'43/250'})
})

test('九类副本实验保留应有顺序及原件，链或见证冲突不生成排名',()=>{
  const source=load('care'), original=JSON.stringify(source)
  for(const kind of ['ticket','tier','order','seats','seed','witness','beacon','time','changes']){
    const x=p.tamperProof(source,kind)
    both(x,kind==='changes'?5:3)
    const report=p.verify(x)
    assert.equal(report.steps.length,4)
    assert.deepEqual(report.order,['beacon','time','witness'].includes(kind)?[]:source.order)
    assert.equal(JSON.stringify(source),original)
  }
  const copy=structuredClone(source)
  copy.order.reverse()
  both(copy,3)
  assert.throws(()=>p.tamperProof(source,'unknown'))
})

test('未揭示或缺平台只显示部分结论，缺信标时停止重建',()=>{
  const source=load('care')
  for(const name of ['reveal','draw','changes','beacon','receipt','trust']){
    const copy=structuredClone(source)
    delete copy[name]
    both(copy,name==='changes'?8:name==='beacon'?6:2)
    if(name==='draw' || name==='reveal')assert.deepEqual(p.verify(copy).order,source.order)
  }
  const wrong=structuredClone(source)
  wrong.beacon.round++
  both(wrong,3)
})

test('退出、放弃、递补与终态逐笔核对，拒绝重复、过期、旧身份和缺尾',()=>{
  const {event,seal}=fixture(['N','L3','L4','R'],1)
  const initial=p.draw(event,seal)
  const [winner,first,second,last]=initial.order, authRef=p.newSeed()
  const one=p.appendChange(event,initial,{at:plan+1,action:'leave',ticketId:first,authRef})
  const two=p.appendChange(event,one,{at:plan+2,action:'release',ticketId:winner})
  const three=p.appendChange(event,two,{at:plan+2,action:'release',ticketId:second})
  const final=p.finalize(event,three)
  both(final,8)
  assert.deepEqual(p.verify(final).changes.seated,[last])
  assert.deepEqual(inspect(final).changes.waiting,[])
  assert.equal(inspect(two).changes.final,false)
  assert.throws(()=>p.appendChange(event,two,{at:plan+3,action:'leave',ticketId:second}))
  for(const args of [{authRef},{at:plan},{at:event.settle},{ticketId:winner},{action:'unknown'}])
    assert.throws(()=>p.appendChange(event,two,{at:plan+3,action:'release',ticketId:second,...args}))
  for(const change of [
    c=>c.events.pop(),
    c=>{c.events[1][0][8]=last},
    c=>{c.head[0][6]=0},
    c=>{c.events[1][0][9]=authRef}
  ]){
    const bad=structuredClone(final)
    change(bad.changes)
    both(bad,5)
    assert.deepEqual(p.verify(bad).order,initial.order)
  }
})

test('离线 CLI 支持六份原件、独立信任指纹、场次与票号，还原与拒绝状态码',t=>{
  const bundle=load('care')
  const base=mkdtempSync(join(tmpdir(),'qx-proof-'))
  t.after(()=>rmSync(base,{recursive:true,force:true}))
  const args=[]
  for(const name of ['trust','receipt','beacon','reveal','draw','changes']){
    const path=join(base,name+'.json')
    writeFileSync(path,JSON.stringify(bundle[name]))
    args.push('--'+name,path)
  }
  const pin=digest(JSON.stringify(bundle.trust))
  const full=run(...args,'--trace','QX-017','--fingerprint',pin,'--rid','DEMO-CARE')
  assert.equal(full.code,8)
  assert.equal(full.trace.rank,bundle.order.indexOf('QX-017')+1)
  assert.equal(run(...args.slice(0,6)).code,2)
  assert.equal(run(...args.slice(0,4)).code,6)
  assert.equal(run(...args,'--fingerprint','0'.repeat(64)).code,3)
  assert.equal(run(...args,'--rid','other').code,4)
  assert.equal(run(...args,'--witnessed').code,4)
  assert.equal(run('--bundle',join(directory,'care.json')).code,8)
  writeFileSync(args[1],JSON.stringify(bundle.trust)+'\n')
  assert.equal(run(...args).code,3)
})

test('两套独立 JSON 入口拒绝重复键、混淆转义、BOM、浮点数和非法字节',()=>{
  const valid=Buffer.from(JSON.stringify({bundle:load('rare'),text:'text": { \\" }'}))
  assert.deepEqual(p.parseProofJSON(valid),parseStrict(valid))
  for(const bad of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','{"a":{"b":4,"b":5}}',
    '[1.0]','[1e0]','[-0]','[-1]','[9007199254740993]','\ufeff{}',Buffer.from([0xff,0x10])]){
    for(const parser of [p.parseProofJSON,parseStrict])assert.throws(()=>parser(Buffer.from(bad)))
  }
})

test('仅互操作核对 Quicknet 历史相邻两轮，拒绝移植、改值与异链',()=>{
  const a=load('quicknet-1000'), b=load('quicknet-1001')
  assert.equal(verifyQuicknet(1000,a).Z,a.randomness)
  assert.equal(verifyQuicknet(1001,{round:1001,signature:b.signature}).Z,b.randomness)
  for(const bad of [b,{...a,signature:b.signature},{...a,randomness:b.randomness},
    {...a,signature:a.signature.toUpperCase()},{...a,chainHash:'a'.repeat(64)}])
    assert.throws(()=>verifyQuicknet(1000,bad))
})
