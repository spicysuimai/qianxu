import { DatabaseSync } from 'node:sqlite'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'

// Generates a new local file only. It never uploads snapshots or embeds proof
// bundles, active user records, event seeds, session tokens or private history.
export function snapshot(dataDir, output, now=Date.now()) {
  const db = new DatabaseSync(join(dataDir,'qianxu.sqlite'),{readOnly:true})
  try {
    const names = ['title','location','cover','mode','seats','count','phase','close','targetAt',
      'settle','start','commitment','sealHash','witnesses','round']
    const rows = db.prepare('SELECT id,json FROM events ORDER BY id').all().map(row=>{
      const item = JSON.parse(row.json)
      const selected = Object.fromEntries(names.map(name=>[name,item[name]]))
      if (Object.values(selected).some(x=>!['string','number'].includes(typeof x) && x!==null)) {
        throw new Error('拒绝导出异常字段 ' + row.id)
      }
      return {_id:row.id,demo:true,snapshot:now,...selected}
    })
    writeFileSync(output,rows.map(row=>JSON.stringify(row)+'\n').join(''),{flag:'wx',mode:0o600})
    return rows.length
  } finally { db.close() }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const output = process.argv[2]
  if (!output) throw new Error('请指定一个新的本地 JSONL 文件名。')
  const dir = resolve(process.env.QX_HOME || '.local/demo')
  console.log('已导出 '+snapshot(dir,resolve(output))+' 条演示快照。没有上传。')
}
