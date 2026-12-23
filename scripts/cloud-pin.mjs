import { readFileSync, writeFileSync } from 'node:fs'
import { parseProofJSON } from '../server/parser.mjs'
import service from '../uniCloud-aliyun/cloudfunctions/qx-campus/projection.js'

const [source, out] = process.argv.slice(2)
if (!source?.endsWith('.pin.json') || !out?.endsWith('.jsonl'))
  throw Error('用法 node scripts/cloud-pin.mjs 已核准.pin.json 只读记录.jsonl')
const pin = parseProofJSON(readFileSync(source))
const row = { _id: pin.rid, pin: JSON.stringify(pin), nextAt: Date.now(), status: 'NEW', revision: 0 }
service.readPin(row)
writeFileSync(out, JSON.stringify(row) + '\n', { encoding: 'utf8', flag: 'wx' })
console.log('导出已核对的公开目录项。请在导入前通过站外渠道核实机构公钥与受信指纹。', pin.rid)
