/**
 * Run from the repository with Node 24+. No account, deployment or network access.
 * --built additionally requires the unbound mp-weixin and H5 artifacts.
 * The local uni-id-common adapter tests how both cloud objects use a verifier
 * result. It never issues or validates an actual uni-id token.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { compileFunction } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { transformSync } from 'esbuild'
import { CloudDouble } from '../tests/support/cloud.mjs'
import { cloudReady } from './product-config.mjs'

const root = new URL('../', import.meta.url)
const text = (path) => readFileSync(new URL(path, root), 'utf8')
const json = (path) => JSON.parse(text(path))
const dbPath = (name) => 'uniCloud-aliyun/database/qx-' + name
const dailyTables = ['daily-rooms', 'daily-mine', 'daily-ops', 'daily-trails']

test('U1 | 10 private schemas, lookup indexes and compound uniqueness', () => {
  assert.deepEqual(cloudReady(fileURLToPath(root)), { daily: true, campus: true, timers: true })
  const paths = {
    'daily-rooms': ['due'],
    'daily-mine': ['actor _id'],
    'daily-ops': ['room'],
    'daily-trails': ['room'],
    pins: ['nextAt'],
    heads: ['final at'],
    evidence: ['!rid revision'],
    commands: ['!actor requestId', 'actor _id'],
    notices: ['!actor rid', 'actor _id'],
    audit: ['rid at'],
  }
  for (const [name, need] of Object.entries(paths)) {
    const schema = json(dbPath(name) + '.schema.json')
    assert.equal(schema.bsonType, 'object')
    assert(schema.required.length > 0)
    for (const key of schema.required) assert(schema.properties[key]?.bsonType, name + '.' + key)
    const keys = json(dbPath(name) + '.index.json').map(({ MgoKeySchema: index }) => {
      const fields = index.MgoIndexKeys.map(({ Name, Direction }) => {
        assert(schema.properties[Name], name + '.' + Name)
        assert.equal(Direction, '1')
        return Name
      })
      return (index.MgoIsUnique ? '!' : '') + fields.join(' ')
    })
    for (const pair of need) assert(keys.includes(pair), name + ' missing ' + pair)
  }
})

// Exercise the actual CommonJS methods with per-test, local dependencies.
// No test adapters are installed in node_modules or assigned to globalThis.
function harness() {
  const db = new CloudDouble()
  const calls = []
  const context = (token) => ({
    getClientInfo: () => ({ source: 'client', uniPlatform: 'mp-weixin' }),
    getUniIdToken: () => token,
  })
  const idCommon = {
    createInstance({ clientInfo }) {
      return {
        async checkToken(token, options) {
          calls.push({ token, clientInfo, options })
          if (token === 'expired') return { errCode: 'uni-id-token-expired', uid: 'ignored' }
          if (token === 'missing-user') return { errCode: 0 }
          if (token === 'owner') return { uid: 'creator', role: ['qx-host'] }
          if (token === 'second-device') return { uid: 'participant-1' }
          if (/^student-\d+$/.test(token)) return { uid: 'participant-' + token.slice(8), role: [] }
          return null
        },
      }
    },
  }
  function load(name) {
    const path = 'uniCloud-aliyun/cloudfunctions/' + name + '/index.obj.js'
    const entry = new URL(path, root)
    const require = createRequire(entry)
    const module = { exports: {} }
    const init = compileFunction(text(path), ['module', 'require', 'uniCloud'], {
      filename: fileURLToPath(entry),
    })
    init(module, (id) => (id === 'uni-id-common' ? idCommon : require(id)), { database: () => db })
    return (token, method, ...args) => module.exports[method].call(context(token), ...args)
  }
  let serial = 0
  const daily = load('qx-daily')
  const campus = load('qx-campus')
  const next = () => 'course-check-' + ++serial
  const create = (extra = {}) =>
    daily('owner', 'create', {
      title: '课程活动',
      seats: 1,
      cover: 'fern',
      mode: 'care',
      close: Date.now() + 3600000,
      period: 5,
      requestId: next(),
      ...extra,
    })
  const act = (token, id, extra = {}) =>
    daily(token, 'act', {
      id,
      action: 'join',
      revision: 0,
      requestId: next(),
      ...extra,
    })
  return { db, calls, daily, campus, create, act, next }
}

test('U3 | both cloud entry points check the token and use server-supplied roles', async () => {
  const { calls, daily, campus, next } = harness()
  for (const invoke of [daily, campus]) {
    assert.equal((await invoke('', '_timing')).errCode, 'FORBIDDEN')
    for (const token of ['', 'unknown', 'expired', 'missing-user']) {
      const before = calls.length
      assert.equal((await invoke(token, 'account')).errCode, 'AUTH_REQUIRED')
      if (token) {
        assert.equal(calls.length, before + 1)
        assert.deepEqual(calls.at(-1), {
          token,
          clientInfo: { source: 'client', uniPlatform: 'mp-weixin' },
          options: { autoRefresh: false },
        })
      }
    }
  }
  assert.equal((await daily('', 'create', {})).errCode, 'AUTH_REQUIRED')
  assert.equal((await daily('expired', 'mine')).errCode, 'AUTH_REQUIRED')
  assert.equal((await campus('', 'getMine')).errCode, 'AUTH_REQUIRED')
  assert.equal((await campus('student-1', 'account')).host, false)
  assert.equal((await campus('owner', 'account')).host, true)
  const input = { rid: 'live-' + 'a'.repeat(24), requestId: next(), revision: 0 }
  assert.equal((await campus('student-1', 'publish', input)).errCode, 'FORBIDDEN')
  assert.equal((await campus('owner', 'publish', input)).errCode, 'NOT_FOUND')
  assert.equal(
    (await campus('student-1', 'publish', { ...input, role: ['qx-host'] })).errCode,
    'INVALID_ARGUMENT'
  )
})

test('U3 | a stale reply cannot remove the next account, a real session error clears both local keys', async () => {
  // Exercise the actual TS wrapper, including resolved errors and SDK rejections.
  // The API values below are local fixtures, unrelated to a cloud provider.
  const { code } = transformSync(text('src/services/campus.ts'), {
    loader: 'ts',
    format: 'cjs',
    platform: 'node',
    define: { 'import.meta.env.VITE_QX_CLOUD': '"1"' },
  })
  const storage = new Map()
  const events = []
  const save = (marker) => {
    storage.set('uni_id_token', marker)
    storage.set('uni_id_token_expired', 1000000)
  }
  const uni = {
    getStorageSync: (key) => storage.get(key),
    removeStorageSync: (key) => storage.delete(key),
    $emit: (event) => events.push(event),
  }
  let pending
  const sdk = {
    importObject: (name, { customUI }) => {
      assert(customUI)
      if (name === 'uni-id-co')
        return {
          logout: async () => {
            throw Error('offline')
          },
        }
      assert.equal(name, 'qx-daily')
      return { mine: () => pending }
    },
  }
  const module = { exports: {} }
  compileFunction(code, ['module', 'uni', 'uniCloud'])(module, uni, sdk)
  const { cloudCall, campusLogout, sessionToken } = module.exports
  const mine = () => cloudCall('qx-daily', 'mine')
  const expired = { errCode: 'AUTH_REQUIRED', errMsg: '会话已过期' }
  for (const response of [{ errCode: 0, rows: [] }, expired]) {
    save('first')
    pending = Promise.resolve(response)
    const previous = mine()
    save('second')
    await assert.rejects(previous, { code: 'STALE_ACCOUNT' })
    assert.equal(sessionToken(), 'second')
    assert.equal(storage.size, 2)
    assert.equal(events.length, 0)
  }
  for (const reject of [true, false]) {
    save('current')
    pending = reject ? Promise.reject({ detail: expired }) : Promise.resolve(expired)
    await assert.rejects(mine(), { code: 'AUTH_REQUIRED' })
    assert.equal(storage.size, 0)
  }
  save('current')
  await assert.rejects(campusLogout(), /offline/)
  assert.equal(storage.size, 0)
  assert.deepEqual(events, Array(3).fill('qx-session-change'))
})

test('U2 | server-side form checks, anonymous projection and owner-only cancellation', async () => {
  const { db, daily, create, act } = harness()
  for (const extra of [{ title: '  ' }, { seats: '1' }, { uid: 'ignored' }, { role: 'host' }]) {
    assert.equal((await create(extra)).errCode, 'INVALID')
  }
  assert.equal(db.rows('daily-rooms').size, 0)
  const result = await create()
  assert.equal(result.errCode, 0)
  const id = result.value.id
  assert.equal((await act('student-1', id, { uid: 'ignored' })).errCode, 'INVALID')
  const receipt = (await act('student-1', id)).value.my.receipt
  assert(receipt)
  const visitor = await daily('', 'getRoom', id)
  assert.equal(visitor.errCode, 0)
  assert.equal(visitor.value.my, null)
  assert(!JSON.stringify(visitor).includes(receipt))
  assert.equal(visitor.value.seed, undefined)
  assert.equal((await daily('expired', 'getRoom', id)).errCode, 'AUTH_REQUIRED')
  const cancel = { action: 'cancel', reason: '场地调整' }
  assert.equal((await act('student-1', id, cancel)).errCode, 'FORBIDDEN')
  assert.equal((await act('owner', id, cancel)).value.phase, 'cancelled')
  assert.equal((await act('student-2', id)).errCode, 'CLOSED')
  assert.equal((await daily('second-device', 'mine')).rows[0].phase, 'cancelled')
})

// A narrow test for emitted daily rows, not an emulation of the DB Schema engine.
function validateRows(db) {
  for (const name of dailyTables) {
    const { properties, required } = json(dbPath(name) + '.schema.json')
    assert(db.rows(name).size > 0)
    for (const row of db.rows(name).values()) {
      for (const key of required) assert(Object.hasOwn(row, key), name + '.' + key)
      for (const [key, value] of Object.entries(row)) {
        const rule = properties[key]
        assert(rule, name + '.' + key)
        if (rule.bsonType === 'string') {
          assert.equal(typeof value, 'string')
          if (rule.pattern) assert.match(value, new RegExp(rule.pattern))
          if (rule.maxLength) assert(value.length <= rule.maxLength)
        } else {
          assert(['long', 'int'].includes(rule.bsonType) && Number.isSafeInteger(value))
          if (rule.minimum != null) assert(value >= rule.minimum)
          if (rule.maximum != null) assert(value <= rule.maximum)
        }
      }
    }
  }
}
test('U3.4 | retry, rollback, two devices and one revision across all four daily tables', async () => {
  const { db, daily, create, act, next } = harness()
  const { id } = (await create()).value
  const snapshot = () => structuredClone(dailyTables.map((table) => db.rows(table)))
  const before = snapshot()
  for (const table of ['daily-mine', 'daily-rooms', 'daily-ops']) {
    db.fail = 'qx-' + table
    assert.equal((await act('student-1', id)).errCode, 'RETRYABLE')
    assert.deepEqual(snapshot(), before, 'partial write after failure in ' + table)
  }
  const requestId = next()
  const retries = await Promise.all(
    Array.from({ length: 12 }, (_, i) => act(i % 2 ? 'student-1' : 'second-device', id, { requestId }))
  )
  assert(retries.every((reply) => reply.errCode === 0 && reply.value.my.ticket === 'QX-001'))
  assert.equal(retries.filter((reply) => !reply.replayed).length, 1)
  const many = await Promise.all(Array.from({ length: 11 }, (_, i) => act('student-' + (i + 2), id)))
  assert(many.every((reply) => reply.errCode === 0))
  assert.equal(new Set(many.map((reply) => reply.value.my.ticket)).size, 11)
  assert.equal((await daily('', 'getRoom', id)).value.count, 12)
  assert.deepEqual(
    dailyTables.map((table) => db.rows(table).size),
    [1, 13, 13, 12]
  )
  validateRows(db)
  const changes = await Promise.all(
    ['student-1', 'second-device'].map((who) => act(who, id, { action: 'withdraw', revision: 1 }))
  )
  assert.deepEqual(changes.map((row) => row.errCode).sort(), [0, 'STALE'])
  assert.equal((await daily('', 'getRoom', id)).value.count, 11)
})

test('U3.4 | paged personal index joins the right rooms and rejects a mismatched record', async () => {
  const { db, daily, create, act } = harness()
  const one = (await create({ title: '第一场' })).value.id
  const two = (await create({ title: '第二场' })).value.id
  const three = (await create({ title: '第三场' })).value.id
  for (const id of [one, two]) assert.equal((await act('student-1', id)).errCode, 0)
  assert.equal((await daily('student-2', 'mine')).rows.length, 0)
  assert.equal((await daily('student-2', 'mine', { uid: 'participant-1' })).errCode, 'INVALID')
  const first = await daily('student-1', 'mine', { limit: 1 })
  assert(first.next)
  const second = await daily('second-device', 'mine', { limit: 1, after: first.next })
  assert.equal(second.next, null)
  const joined = [...first.rows, ...second.rows]
  assert.deepEqual(new Set(joined.map((r) => r.title)), new Set(['第一场', '第二场']))
  assert(joined.every((r) => r.role === 'player' && r.my.ticket && !r.my.receipt && !r.my.pass))
  // Simulate a stale index in this in-memory fixture. A foreign key alone is
  // insufficient authority to read a room as a participant.
  const records = [...db.rows('daily-mine').values()]
  const owner = records.find((r) => r.room === three).actor
  records.find((r) => r.actor !== owner).room = three
  assert.equal((await daily('student-1', 'mine')).errCode, 'FORBIDDEN')
})

const build = 'dist/campus/unbound/'
const built = existsSync(new URL(build, root))
test(
  'Project | six unbound pages, native refresh and no public H5 account adapter',
  {
    skip: !built && !process.argv.includes('--built') && 'Run npm run build:campus and pass --built',
  },
  () => {
    const mp = build + 'mp-weixin/'
    assert.equal(json(mp + 'project.config.json').appid, 'touristappid')
    const names = ['home', 'event', 'create', 'verify', 'lab', 'quick']
    assert.deepEqual(
      json(mp + 'app.json').pages,
      names.map((name) => 'pages/' + name + '/index')
    )
    for (const name of ['home', 'event', 'verify']) {
      assert.equal(json(mp + 'pages/' + name + '/index.json').enablePullDownRefresh, true)
    }
    for (const platform of ['mp-weixin', 'h5']) {
      const dir = build + platform + '/'
      const js = json(dir + '.qx-generated')
        .filter((f) => f.endsWith('.js'))
        .map((f) => text(dir + f))
        .join('\n')
      assert(js.includes('qx-daily') && js.includes('qx-campus'))
      assert(!/fixtureCloud|window\.webCloud|注册签序账号|qx-check-only/.test(js))
      if (platform === 'mp-weixin') assert(js.includes('uni_id_token') && js.includes('loginByWeixin'))
    }
  }
)
