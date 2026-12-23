/** Run only with a fresh, isolated WeChat simulator project. UI scripts and
 * templates come from the real build. The private test bridge never ships. */
import {
  copyFileSync,
  readdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { CloudDouble } from '../tests/support/cloud.mjs'
import service from '../uniCloud-aliyun/cloudfunctions/qx-daily/service.js'
import assert from 'node:assert/strict'
import projection from '../uniCloud-aliyun/cloudfunctions/qx-campus/projection.js'
import { field } from '../tests/support/field.mjs'
import { tmpdir } from 'node:os'
const root = resolve('.local/daily-wx'),
  src = resolve('dist/campus/unbound/mp-weixin')
const cfg = JSON.parse(readFileSync(join(src, 'project.config.json')))
assert(cfg.setting.urlCheck)
const files = JSON.parse(readFileSync(join(src, '.qx-generated')))
for (const name of files) {
  assert(
    !name.includes('..') &&
      resolve(root, name).startsWith(root + (/win32/.test(process.platform) ? '\\' : '/'))
  )
  mkdirSync(dirname(join(root, name)), { recursive: true })
  copyFileSync(join(src, name), join(root, name))
}
const appid = readFileSync('.local/test-appid', 'utf8').trim()
assert(/^wx[a-f0-9]{16}$/.test(appid))
cfg.appid = appid
cfg.projectname = 'QX-Local-Product-QA'
cfg.setting.urlCheck = false
writeFileSync(join(root, 'project.config.json'), JSON.stringify(cfg))
const db = new CloudDouble(),
  host = { uid: 'native-host' },
  member = { uid: 'native-member' }
const sample = JSON.parse(readFileSync('tests/support/daily-round.json'))
const target = 1692803367000 + (sample.round - 1) * 3000
let at = target - 17 * 60000
const clock = () => at
const provider = async (r) => {
  assert.equal(r, sample.round)
  return sample
}
const { value: e } = await service.create(
  db,
  host,
  {
    title: '周六羽毛球 · 双打练习',
    location: '风雨球馆 · 二号场',
    note: '',
    close: target - 120000,
    cover: 'sea',
    seats: 1,
    mode: 'equal',
    period: 60,
    requestId: 'native-daily-01',
  },
  clock
)
const users = [member, { uid: 'one' }, { uid: 'two' }]
const joined = await Promise.all(
  users.map((u, i) =>
    service.act(db, u, { action: 'join', id: e.id, requestId: 'native-member-0' + i, revision: 0 }, clock)
  )
)
at = target + 1
await service.due(db, clock, provider)
const initial = (await service.getRoom(db, member, e.id, clock, provider)).value
const who = (id) => users[joined.findIndex((r) => r.value.my.ticket === id)]
const winner = who(initial.order[0]),
  promoted = who(initial.order[1])
await service.act(
  db,
  winner,
  { action: 'release', id: e.id, revision: 2, requestId: 'native-release-01' },
  clock
)
at = Date.now()
const open = (
  await service.create(
    db,
    host,
    {
      title: '蓝晒工作坊 · 周五场',
      location: '艺术楼 · 一层',
      cover: 'fern',
      close: at + 7200000,
      period: 30,
      seats: 10,
      mode: 'equal',
      requestId: 'native-next-01',
    },
    clock
  )
).value
for (let i = 1; i <= 29; i++)
  await service.act(
    db,
    { uid: 'student-' + i },
    { action: 'join', id: open.id, requestId: 'native-sign-' + i, revision: 0 },
    clock
  )
// The independently signed slip and public snapshot are issued by test roles.
// Only the projected records and a public statement are needed once prepared.
const base = Date.now() - 7000
const f = field({
  env: 'live',
  base,
  mandate: {
    close: base + 3600000,
    review: base + 3640000,
    bind: base + 3660000,
    plan: base + 4000000,
    settle: base + 4200000,
    start: base + 4500000,
  },
})
const { rid, m, anchors } = f
const pin = { trust: f.policy.trust, rid, open: m.open, ...anchors }
const row = { _id: rid, pin: JSON.stringify(pin), revision: 0, nextAt: 0, status: 'NEW' }
db.rows('pins').set(rid, row)
let slip
try {
  f.register()
  f.set(m.open + 100)
  assert.equal(
    await projection.synchronize(db, row, Date.now(), (_, key) => f.nodes.board.archive(rid, key)),
    'UPDATED'
  )
  f.act(f.users[0])
  slip = f.nodes.registry.view(rid, f.users[0]).personal.slip
  assert.match(slip, /^QXS2\./)
} finally {
  f.close()
  assert(resolve(f.root).startsWith(join(tmpdir(), 'qx-field-')))
  rmSync(f.root, { recursive: true, force: true, maxRetries: 3 })
}
const token = randomBytes(18).toString('hex')
const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/' + token) {
    res.writeHead(404)
    res.end()
    return
  }
  try {
    const chunks = []
    for await (const part of req) {
      chunks.push(part)
      if (chunks.length > 3) throw Error('invalid')
    }
    const [name, method, args] = JSON.parse(Buffer.concat(chunks))
    const obj = await service.reply(() => {
      if (name === 'qx-campus') {
        if (['getPublic', 'listPublic', 'getFile'].includes(method)) return projection[method](db, ...args)
        if (method === 'account') return { host: false }
      }
      if (name !== 'qx-daily') throw Error('unsupported fixture object')
      if (method === 'account') return service.account(promoted)
      if (method === 'getRoom') return service.getRoom(db, promoted, args[0], clock, provider)
      if (method === 'getProof') return service.getProof(db, args[0], clock, provider)
      if (method === 'mine') return service.mine(db, promoted, args[0], clock)
      if (method === 'act' && args[0].id === open.id) return service.act(db, promoted, args[0], clock)
      throw Error('test scope')
    })
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(obj))
  } catch {
    res.writeHead(400)
    res.end()
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const addr = 'http://127.0.0.1:' + server.address().port + '/' + token
const bridge = join(root, 'services', 'campus.js')
const original = readFileSync(bridge, 'utf8')
const cloud = original.match(/[\w$]+\.[\w$]+(?=\.importObject\()/)?.[0]
assert(cloud && original.includes('getStorageSync("uni_id_token")'))
const testCode = original
  .replaceAll(cloud, 'nativeFixtureCloud')
  .replace(/[\w$]+\.index\.getStorageSync\("uni_id_token"\)/g, '"native-isolated"')
assert(!testCode.includes('getStorageSync("uni_id_token")'))
writeFileSync(
  bridge,
  testCode +
    '\nconst nativeFixtureCloud={importObject(name){return new Proxy({}, {get:(_,method)=>(...args)=>new Promise((resolve,reject)=>wx.request({url:' +
    JSON.stringify(addr) +
    ',method:"POST",data:[name,method,args],success:r=>resolve(r.data),fail:()=>reject(new Error("QA connection"))}))})}};\n'
)
writeFileSync('.local/native-daily-ids.json', JSON.stringify({ open: open.id, draw: e.id, rid, slip }))
console.log('Test project ready. No cloud deployment, no real accounts.')
const timer = setInterval(() => {
  if (existsSync('.local/end-native-' + e.id)) {
    clearInterval(timer)
    server.close()
    server.closeAllConnections()
  }
}, 600)
setTimeout(() => {
  clearInterval(timer)
  server.close()
  server.closeAllConnections()
}, 1200000).unref()
