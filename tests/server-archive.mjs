import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { start } from '../server/index.mjs'
import { startArchive } from '../server/archive.mjs'
import { verify } from '../server/proof.mjs'
import { createHash } from 'node:crypto'

async function stop(server) {
  if (!server.listening) return
  const done=once(server,'close')
  server.close()
  await done
}

test('主服务离线后只读公告簿可提供事前快照、六份原件与同一排名',async t=>{
  const dataDir=await mkdtemp(join(tmpdir(),'qx-archive-'))
  let server, registry
  t.after(async()=>{
    if (registry) await stop(registry)
    if (server) await stop(server)
    await rm(dataDir,{recursive:true,force:true,maxRetries:5,retryDelay:100})
  })
  server=await start({port:0,dataDir})
  registry=await startArchive({port:0,dataDir})
  const base='http://127.0.0.1:'+server.address().port
  const outside='http://127.0.0.1:'+registry.address().port
  const id='BLUE01'
  const proof='/api/events/'+id+'/proof'
  const sealed=proof+'?stage=sealed'
  const session=await fetch(base+'/api/session',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({identity:'student'})}).then(r=>r.json())
  const advance=async()=>await fetch(base+'/api/events/'+id+'/advance',
    {method:'POST',headers:{authorization:'Bearer '+session.token}}).then(r=>r.json())
  assert.equal((await fetch(outside+proof+'?part=reveal')).status,404)
  assert.equal((await advance()).phase,'review')
  assert.equal((await advance()).phase,'sealed')
  const original=await fetch(outside+sealed).then(r=>r.text())
  const premature=JSON.parse(original)
  assert.equal(premature.reveal,undefined)
  assert.equal(premature.beacon,undefined)
  assert.equal(premature.witnesses,3)
  const draw=await advance()
  const same=await fetch(base+proof).then(r=>r.text())
  await stop(server)
  const page=await fetch(outside+'/registry/'+id).then(r=>r.text())
  assert.match(page,/蓝晒工作坊/)
  assert.match(page,/同一台演示电脑/)
  assert.match(page,/changes.json/)
  assert.equal(await fetch(outside+sealed).then(r=>r.text()),original)
  const latest=await fetch(outside+proof).then(r=>r.text())
  assert.equal(same,latest)
  const parsed=JSON.parse(latest)
  assert.deepEqual(parsed.order,draw.order)
  assert.equal(verify(parsed).ok,true)
  for (const part of ['trust','receipt','beacon','reveal','draw','changes']) {
    const file=await fetch(outside+proof+'?download=1&part='+part)
    assert.equal(file.headers.get('content-disposition'),'attachment; filename="'+part+'.json"')
    const raw=await file.text()
    assert.equal(raw,JSON.stringify(parsed[part]))
    if (part==='trust') assert.equal(createHash('sha256').update(raw).digest('hex'),parsed.receipt.R[4])
  }
  for (const part of ['keys','private','seed','__proto__']) {
    assert.equal((await fetch(outside+proof+'?part='+part)).status,400)
  }
  assert.equal((await fetch(outside+'/api/state')).status,404)
  assert.equal((await fetch(outside+'/api/events/'+id+'/receipt')).status,404)
  assert.equal((await fetch(outside+proof,{method:'POST'})).status,405)
})
