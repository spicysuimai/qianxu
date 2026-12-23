import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { boardPage } from './board.mjs'
import { targetAt } from './proof-core.mjs'
import { check, Problem } from './store.mjs'

// No session handlers, scheduling or signing code here. This loopback reader
// can remain online after the application process exits. Same-machine demo only.
const stages = new Set(['open','sealed','drawn','closed','cancelled','failed'])
const parts = new Set(['trust','receipt','beacon','draw','reveal','changes'])
export function publishedFile(url,id,bundle) {
  const part = url.searchParams.get('part')
  const stage = url.searchParams.get('stage')
  check(!part || parts.has(part), 'BAD_FILE','仅支持指定的公开文件。',400)
  const value = part ? bundle[part] : bundle
  check(value,'NOT_PUBLISHED','该阶段尚无所需材料。',404)
  const name = part ? part+'.json' : id+'-'+(stage||'latest')+'.json'
  const download = url.searchParams.get('download') === '1'
  return {value,download:download && name}
}

function archiveEvent(bundle,stage) {
  const {receipt,round,sealHash,commitment,witnesses} = bundle
  const phase = stage==='change' ? 'drawn' : stage
  const messages = {
    open:'目前仅留存发布承诺。当前报名人数请以登记受理记录为准。',
    sealed:'已留存带三份签认的模拟封存原件，可带走并离线保存。',
    drawn:'已留存原始顺位，可在最新版凭证中核对已签认的递补记录。',
    closed:'该场已经结算，最新材料包含终态记录。',
    failed:'本场未能按时成立，停止凭证可下载。',
    cancelled:'本场已经取消，停止凭证可下载。'
  }
  return {
    id:receipt.R[0].toUpperCase(), title:JSON.parse(receipt.description)[0], phase,
    count:receipt.M?.length ?? null, seats:receipt.R[5], round, sealHash, commitment, witnesses,
    targetAt:targetAt(receipt.R[14]),
    timeline:[{detail:messages[phase]}]
  }
}

export async function startArchive({port=4320,dataDir=resolve(process.env.QX_HOME || '.local/demo')}={}) {
  const db = new DatabaseSync(join(dataDir,'qianxu.sqlite'),{readOnly:true})
  db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=3000;')
  try {
    const latest = db.prepare('SELECT json,stage FROM board WHERE id=? ORDER BY revision DESC LIMIT 1')
    const find = db.prepare('SELECT json,stage FROM board WHERE id=? AND stage=? LIMIT 1')
    const versions = db.prepare('SELECT revision,stage,at_ms AS at FROM board WHERE id=? ORDER BY revision')
    const server=createServer((req,res)=>{
      res.setHeader('Cache-Control','no-store')
      res.setHeader('X-Content-Type-Options','nosniff')
      res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'")
      try {
        check(/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(req.headers.host??''),'LOCAL_ONLY','仅支持本机。',403)
        check(req.method==='GET' || req.method==='HEAD','METHOD','公开存档只允许读取。',405)
        check(req.url.startsWith('/') && !req.url.startsWith('//'),'BAD_PATH','路径无效。',400)
        const url = new URL(req.url,'http://localhost')
        const route = /^\/(?:registry\/([A-Za-z0-9]{6})|api\/events\/([A-Za-z0-9]{6})\/proof)$/.exec(url.pathname)
        check(route,'NOT_FOUND','请访问 /registry/ 后接六位活动编号。',404)
        const id=(route[1]||route[2]).toUpperCase()
        const stage=route[2] && url.searchParams.get('stage')
        check(!stage || stages.has(stage),'BAD_STAGE','存档阶段不正确。',400)
        const doc = stage ? find.get(id,stage) : latest.get(id)
        check(doc,'NOT_FOUND','尚无这个场次或阶段的公开材料。',404)
        const bundle=JSON.parse(doc.json)
        if(route[1]){
          const page=boardPage(archiveEvent(bundle,doc.stage),versions.all(id))
          res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
          return res.end(page)
        }
        const {value,download}=publishedFile(url,id,bundle)
        if (download) res.setHeader('Content-Disposition','attachment; filename="'+download+'"')
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'})
        return res.end(JSON.stringify(value))
      } catch(error) {
        const known=error instanceof Problem
        res.writeHead(known ? error.status : 500,{'Content-Type':'text/plain; charset=utf-8'})
        res.end(known ? error.message : '存档暂时无法读取。')
      }
    })
    await new Promise((done,fail)=>{
      server.once('error',fail)
      server.listen(port,'127.0.0.1',()=>{server.off('error',fail); done()})
    })
    server.once('close',()=>db.close())
    return server
  } catch(error) {
    db.close()
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await startArchive()
  console.log('本机演示存档 · 只读 http://127.0.0.1:'+server.address().port+'/registry/INK005')
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close())
}
