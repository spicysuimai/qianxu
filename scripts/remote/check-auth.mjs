// Compiled Worker, local SQLite. Verifies server-side scope, transactional registration and revocation.
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { handle, binding } from './preview.mjs'
const site = 'https://spicysuimai.github.io'
const rnd = () => randomBytes(32).toString('hex')
const browserA = rnd(),
  browserB = rnd()
const rpc = async (key, token, method, params, name = 'qx-auth') => {
  const headers = { Origin: site, 'Content-Type': 'application/json', 'X-Qianxu-Device': key }
  if (token) headers.Authorization = 'Bearer ' + token
  const res = await handle(
    new Request('https://qx.test/api/draw', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name, method, args: params ? [params] : [] }),
    })
  )
  assert.equal(res.headers.get('access-control-allow-origin'), site)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  return res.json()
}
const signup = { username: 'course_2026', credential: rnd() }
const normalized = async (task, errCode = 0) => {
  const x = await task
  assert.equal(x.errCode, errCode)
  return x
}
const q = (...args) => binding.sql.prepare(...args)
try {
  const same = await Promise.all([browserA, browserB].map((x) => rpc(x, null, 'register', signup)))
  assert.deepEqual(same.map((x) => String(x.errCode)).sort(), ['0', 'NAME_TAKEN'])
  const a = same.find((x) => x.errCode === 0).token
  assert(a && a.length === 64)
  assert.equal(q('SELECT count(*) AS n FROM qx_sessions').get().n, 1)
  assert(!JSON.stringify(q('SELECT * FROM qx_sessions').get()).includes(a))
  assert(!JSON.stringify(q('SELECT * FROM qx_accounts').get()).includes(signup.credential))
  await normalized(rpc(browserB, null, 'login', { ...signup, credential: rnd() }), 'DENIED')
  const b = (await normalized(rpc(browserB, null, 'login', signup))).token
  assert.notEqual(a, b)
  const get = (key, token, method = 'account', param) => rpc(key, token, method, param, 'qx-daily')
  const actor = async (key, token) => (await normalized(get(key, token))).scope
  const scope = await actor(browserA, a)
  assert(scope && scope === (await actor(browserB, b)))
  assert.notEqual(scope, await actor(browserA, null))
  const opt = {
    title: '账号隔离验证',
    mode: 'equal',
    cover: 'sea',
    period: 5,
    close: Date.now() + 300000,
    requestId: randomUUID(),
    seats: 1,
  }
  const { value } = await normalized(get(browserA, a, 'create', opt))
  const { id } = value
  const join = () => ({ requestId: randomUUID(), id, action: 'join', revision: 0 })
  assert((await get(browserB, b, 'act', join())).errCode)
  await normalized(get(browserA, null, 'act', join()))
  await normalized(rpc(browserA, a, 'logout'))
  await normalized(get(browserA, a), 'SESSION_EXPIRED')
  assert.equal(scope, await actor(browserB, b))
  q('UPDATE qx_sessions SET created=1, expires=2').run()
  await normalized(get(browserB, b), 'SESSION_EXPIRED')
  binding.failNext = /INSERT INTO qx_sessions/
  await normalized(
    rpc(browserA, null, 'register', { username: 'failed_user', credential: rnd() }),
    'RETRYABLE'
  )
  assert.equal(q('SELECT count(*) AS n FROM qx_accounts').get().n, 1)
  console.log(
    'PASS • unique registration, rollback, wrong password, private session digests, same account, guest isolation, logout, expiry and role checks'
  )
} finally {
  binding.sql.close()
}
