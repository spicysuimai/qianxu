import {build} from 'esbuild'
import {mobileVerifier} from '../build-daily-mobile.mjs'
import {readFileSync,writeFileSync,copyFileSync,mkdirSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import assert from 'node:assert/strict'
import {buildFileUI} from '../build-file-ui.mjs'
import {webEngineSources} from '../build-file-engine.mjs'
const root=fileURLToPath(new URL('../../',import.meta.url))
const read=path=>readFileSync(join(root,path),'utf8').replace(/\r\n/g,'\n')
const web='scripts/remote/'
const {js,css:coreStyles}=await buildFileUI('.local/web-cloud/unbound/h5','webCloud')
const css=coreStyles+'\n'+read(web+'scan.css')
const boot=await build({entryPoints:[join(root,web+'browser.mjs')],bundle:true,minify:true,write:false,platform:'browser',format:'iife',target:'es2020',charset:'utf8',legalComments:'inline'})
const app=boot.outputFiles[0].text+'\n;if(window.__qxReady){\n'+js.replaceAll('uni_id_token','qx_web_active')+'\n}'
assert(app.includes('qx-scanner') && boot.outputFiles[0].text.includes('qxScan') && js.includes('qxScan'), 'The scanner must be present in both the browser adapter and the compiled page')
assert(app.includes('webCloud')&&app.includes('qx_web_active')&&app.includes('/api/draw'))
assert(!/fixtureCloud|fileDemo|127\.0\.0\.1:4318|wx[0-9a-f]{16}|QX_CAMPUS_APPID|-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(app))
const rev=createHash('sha256').update(app).update(css).digest('hex').slice(0,12)
const html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0,viewport-fit=cover"><meta name="theme-color" content="#075c56"><meta name="description" content="签序在线抽签。发起活动，分享邀请链接或二维码，报名后可核对公开结果和递补次序。"><title>签序 · 在线抽签</title><link rel="icon" href="/favicon.ico"><link rel="stylesheet" href="/app-'+rev+'.css"><script defer src="/app-'+rev+'.js"></script></head><body><div id="app"></div><noscript>请使用启用 JavaScript 的浏览器。</noscript></body></html>'
const notices=['vue','@vue/runtime-dom','@vue/runtime-core','@vue/shared','@vue/reactivity','vue-router','vue-i18n','@dcloudio/uni-h5','@dcloudio/uni-app','@dcloudio/uni-components','@dcloudio/uni-cloud','@noble/curves','@noble/hashes','qrcode-terminal','jsqr'].map(dep=>{
const file=['LICENSE','license.md','LICENSE.txt'].map(name=>'node_modules/'+dep+'/'+name).find(name=>existsSync(join(root,name)))
return file?dep+'\n'+read(file):dep}).join('\n\n')+'\n\n'+read('src/static/LUCIDE-LICENSE.txt')+'\nQR Code for JavaScript, copyright 2009 Kazuhiko Arase (MIT).\n'
const checkSource=(await mobileVerifier()).replace('export function proofReader','function proofReader')
const checkPage=read(web+'independent.html').replace('/*VERIFIER*/',()=>checkSource.replace(/<\\?\/script/gi,'<\\/script')).replace('/*CHECK*/',()=>read(web+'independent.js'))
assert(checkPage.includes('function proofReader(')&&!checkPage.includes('export function proofReader('))
const assets={checkPage,app,css,html,notices,rev,evidence:read('docs/双模式/见证复核.html'),logo:readFileSync(join(root,'src/static/mark.png')).toString('base64')}
const modules=webEngineSources()
modules.set('auth.mjs',read(web+'auth.mjs'))
modules.set('db.mjs',read(web+'db.mjs'))
modules.set('worker.mjs',read(web+'worker.mjs'))
modules.set('admission.mjs',read(web+'admission.mjs'))
modules.set('assets.mjs',Object.entries(assets).map(([k,v])=>'export const '+k+'='+JSON.stringify(v)).join(';\n'))
const paths=new Map([...modules].map(([name,v])=>[resolve(root,name),v]))
const output=await build({
  stdin:{contents:"export {default} from './worker.mjs'",resolveDir:root,loader:'js'},bundle:true,write:false,format:'esm',
  platform:'browser',target:'es2022',charset:'utf8',minify:true,legalComments:'inline',metafile:true,
  plugins:[{name:'remote-assembly',setup(ctx){
    ctx.onResolve({filter:/\.mjs$/},({path,resolveDir})=>{
      const file=resolve(resolveDir,path)
      if(paths.has(file))return {path:file,namespace:'app'}
    })
    ctx.onLoad({filter:/.*/,namespace:'app'},({path})=>({contents:paths.get(path),resolveDir:resolve(path,'..'),loader:'js'}))
  }}]})
assert.equal(Object.values(output.metafile.outputs)[0].imports.length,0)
const code=output.outputFiles[0].text
assert(code.includes('qx_daily_rooms')&&code.includes('api.drand.sh')&&code.includes('/api/draw'))
assert(!code.includes('fixtureCloud')&&!code.includes('CloudDouble')&&!code.includes('fileDemo'))
const target=join(root,'cloud-web')
mkdirSync(join(target,'drizzle'),{recursive:true})
mkdirSync(join(target,'worker'),{recursive:true})
for(const sql of ['0001_draw.sql','0002_limits.sql','0003_admission.sql','0004_auth.sql'])copyFileSync(join(root,web+sql),join(target,'drizzle',sql))
writeFileSync(join(target,'worker/index.js'),code)
console.log('H5',rev,'Worker',Buffer.byteLength(code),'gzip',gzipSync(code).length)

if(process.argv.includes('--pages')) {
  const dir=join(root,'dist','github-pages')
  mkdirSync(join(dir,'witness'),{recursive:true})
  mkdirSync(join(dir,'verify'),{recursive:true})
  writeFileSync(join(root,'dist','签序-独立复算台.html'),checkPage)
  const page=html.replaceAll('href="/','href="./').replaceAll('src="/','src="./')
    .replace('<head>','<head><meta name="referrer" content="no-referrer">')
  for(const [file,data] of Object.entries({
    'index.html':page, ['app-'+rev+'.js']:app, ['app-'+rev+'.css']:css, 'notices.txt':notices,
    'favicon.ico':Buffer.from(assets.logo,'base64'), 'witness/index.html':assets.evidence,'verify/index.html':checkPage, '.nojekyll':''
  })) writeFileSync(join(dir,file),data)
  console.log('Pages assets',rev)
}
