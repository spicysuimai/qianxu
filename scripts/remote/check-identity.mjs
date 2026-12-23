/** Run after npm run build:web. Tests the compiled Worker with SQLite and isolated clients. */
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { handle, binding } from './preview.mjs'
const base = 'https://qx.test'
const keys = Array.from({ length: 6 }, () => randomBytes(32).toString('hex'))
const request = async (person, method, param) => {
  const res = await handle(
    new Request(base + '/api/draw', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Qianxu-Device': keys[person],
        Origin: base,
      },
      body: JSON.stringify({ name: 'qx-daily', method, args: [param] }),
    })
  )
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const out = await res.json()
  if (out.errCode === 'RETRYABLE') throw Error('Unexpected service failure during ' + method)
  return out
}
const expectError = async (task, kind) => {
  const x = await task
  assert.equal(x.errCode, kind)
}
const ok = async (p) => {
  const x = await p
  assert.equal(x.errCode, 0, x.errMsg)
  return x
}
const create = (gate) =>
  request(0, 'create', {
    title: '资格验证',
    cover: 'fern',
    mode: 'equal',
    seats: 2,
    period: 5,
    close: Date.now() + 300000,
    gate,
    requestId: randomUUID(),
  })
try {
  await expectError(create(301), 'INVALID')
  await expectError(create(1), 'INVALID')
  const { value } = await ok(create(3))
  const { id } = value
  assert.equal(value.gate, 3)
  assert.equal(value.protocol, 'daily-v2')
  assert(!value.seed && value.seedCommit)
  const codeList = (p) => request(p, 'listCodes', { id })
  const claim = (p, code) => request(p, 'claimCode', { id, code })
  const join = (p) => request(p, 'act', { id, action: 'join', revision: 0, requestId: randomUUID() })
  const room = async (p) => (await ok(request(p, 'getRoom', id))).value
  const { rows } = await ok(codeList(0))
  assert.equal(rows.length, 3)
  assert.equal(new Set(rows.map((x) => x.code)).size, 3)
  const [a, b, c] = rows.map((x) => x.code)
  await expectError(claim(0, a), 'FORBIDDEN')
  await expectError(codeList(4), 'FORBIDDEN')
  await expectError(claim(4, '000-invalid'), 'INVALID_CODE')
  await expectError(join(1), 'FORBIDDEN')
  const pair = await Promise.all([claim(1, a), claim(2, a)])
  assert.deepEqual(pair.map((x) => String(x.errCode)).sort(), ['0', 'USED'])
  const winner = pair[0].errCode === 0 ? 1 : 2,
    other = 3 - winner
  await ok(claim(winner, a))
  await expectError(claim(winner, b), 'USED')
  await expectError(join(other), 'FORBIDDEN')
  assert((await room(winner)).authorized)
  await ok(join(winner))
  await expectError(join(winner), 'STALE')
  const ticket = (await room(winner)).my.ticket
  assert.equal(ticket, 'QX-001')
  keys[5] = keys[winner]
  assert.equal((await room(5)).my.ticket, ticket)
  await expectError(join(5), 'STALE')
  await ok(claim(3, b))
  await ok(join(3))
  const x = await room(other)
  assert(!x.my && !x.authorized && x.count === 2 && x.issued === 2)
  assert(!JSON.stringify(x).includes(a))
  const codes = (await ok(codeList(0))).rows
  assert(codes[0].used && !codes[0].code && codes[1].used && codes[2].code === c)
  const second = (await ok(create(3))).value.id
  await ok(request(0, 'listCodes', { id: second }))
  await expectError(request(other, 'claimCode', { id: second, code: c }), 'INVALID_CODE')
  assert.equal((await handle(new Request(base + '/api/public/' + id))).status, 409)
  const tick = async () => (await handle(new Request(base + '/api/pulse', { method: 'POST' }))).json()
  const run = await tick()
  assert(run.ok && run.finished)
  assert((await tick()).coalesced)
  const status = await (await handle(new Request(base + '/api/status'))).json()
  assert.equal(status.timer.finished, run.finished)
  assert.equal(
    (
      await handle(
        new Request(base + '/api/pulse', { method: 'POST', headers: { Origin: 'https://other.example' } })
      )
    ).status,
    405
  )
  assert.equal(
    (
      await handle(
        new Request(base + '/api/draw', { method: 'OPTIONS', headers: { Origin: 'https://other.example' } })
      )
    ).status,
    403
  )
  console.log(
    'PASS • code limits, host isolation, one-use race, cross-device identity, replays, privacy, series separation, timer and CORS'
  )
} finally {
  binding.sql.close()
}
