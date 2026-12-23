/** Local QA uses a separate, transient SQLite database with the production Worker. */
import {SqliteD1} from './check-db.mjs'
import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import worker from '../../cloud-web/worker/index.js'
export const binding=new SqliteD1()
binding.sql.exec(readFileSync(new URL('0002_limits.sql',import.meta.url),'utf8'))
binding.sql.exec(readFileSync(new URL('0003_admission.sql',import.meta.url),'utf8'))
binding.sql.exec(readFileSync(new URL('0004_auth.sql',import.meta.url),'utf8'))
const prepare=binding.prepare.bind(binding)
binding.prepare=(query)=>{ const q=prepare(query);return {...q,first:()=>q.bind().first()} }
const handle=(request)=>worker.fetch(request,{DB:binding},{waitUntil:task=>task.catch(()=>{})})
const server=createServer(async(req,res)=>{
  try{
    const url='http://127.0.0.1:'+server.address().port
    if(req.headers.host!==new URL(url).host)throw Error('Invalid host')
    const init={method:req.method,headers:req.headers}
    if(req.method==='POST'){init.body=req;init.duplex='half'}
    const response=await handle(new Request(new URL(req.url,url), init))
    res.writeHead(response.status,Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  }catch{res.writeHead(400);res.end()}
})
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  server.listen(4332,'127.0.0.1',()=>console.log('QA only · 4332'))
}
export {server,handle}
