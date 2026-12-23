import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import mirror from '../uniCloud-aliyun/cloudfunctions/qx-public/index.obj.js'
import { start } from '../server/index.mjs'
import { snapshot } from '../server/export.mjs'

function stub(rows){
  return { database(){return {
    command:{gt: after=>({after})},
    collection(name){
      assert.equal(name,'qx-public-events')
      let data = rows.slice()
      return {
        where(filter){
          assert.equal(filter.demo,true)
          data=data.filter(r=>r.demo===true && (
            !filter._id || (filter._id.after ? r._id > filter._id.after : filter._id===r._id)))
          return this
        },
        field(projection) {
          assert.equal(projection._id,true)
          assert.equal(projection.seed,undefined)
          return this // A second whitelist must also work without database projection.
        },
        orderBy(key,direction){
          assert.equal(key,'_id')
          assert.equal(direction,'asc')
          data.sort((a,b)=>a._id < b._id ? -1 : 1)
          return this
        },
        limit(count){data=data.slice(0,count);return this},
        async get(){return {data}}
      }
    }
  }}}
}

test('云端模板只有匿名只读方法，客户端不能直接对集合执行操作',async ()=>{
  const schema = JSON.parse(await readFile(new URL('../uniCloud-aliyun/database/qx-public-events.schema.json',import.meta.url),'utf8'))
  assert.deepEqual(schema.permission,{read:false,count:false,update:false,create:false,delete:false})
  assert.deepEqual(Object.keys(mirror).sort(),['getPublic','listPublic'])
  assert.deepEqual(schema.properties.demo.enum,[true])
  for (const field of ['receipt','entry','user','my','history','seed','token','keys']) {
    assert.equal(schema.properties[field],undefined)
  }
})

test('只读 SQLite 快照、分页、异常隐藏、身份隔离与禁止覆盖',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'qx-snapshot-'))
  t.after(async()=>{delete globalThis.uniCloud; await rm(dir,{recursive:true,force:true,maxRetries:5})})
  const server=await start({dataDir:dir,port:0})
  try {
    const out=join(dir,'demo.jsonl')
    assert.equal(snapshot(dir,out),8)
    const content=await readFile(out,'utf8')
    assert.doesNotMatch(content,/session|history|receipt|student|peer|seed|private|keys|QX-/)
    assert.throws(()=>snapshot(dir,out),{code:'EEXIST'})
    const rows=content.trim().split('\n').map(line=>JSON.parse(line))
    rows[0].seed='REDACTED'
    rows[0].user={id:'PRIVATE'}
    rows.push({...rows[1],_id:'ZZZ123',demo:false})
    globalThis.uniCloud=stub(rows)
    const all=[]
    let cursor=''
    do {
      const result=await mirror.listPublic({after:cursor,limit:3})
      assert.equal(result.errCode,0)
      assert.ok(result.events.every(x=>x.demo))
      assert.doesNotMatch(JSON.stringify(result),/REDACTED|PRIVATE|ZZZ123/)
      all.push(...result.events)
      cursor=result.next
    } while (cursor)
    assert.equal(all.length,8)
    assert.equal(new Set(all.map(x=>x.id)).size,8)
    const {event}=await mirror.getPublic('BLUE01')
    assert.equal(event.count,29)
    assert.equal(event.user,undefined)
    assert.equal(event.seed,undefined)
    assert.equal((await mirror.getPublic('ZZZ123')).errCode,'NOT_FOUND')
    assert.equal((await mirror.listPublic({limit:51})).errCode,'INVALID_ARGUMENT')
    assert.equal((await mirror.getPublic({})).errCode,'INVALID_ARGUMENT')
    rows[0].location={secret:'no'}
    assert.equal((await mirror.listPublic()).errCode,'INVALID_MIRROR')
  } finally {
    const drain=once(server,'close')
    server.close()
    await drain
  }
})
