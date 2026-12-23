import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'

export const MINUTE = 60_000
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR
export const PEOPLE = Object.freeze({
  student: { id: 'student', role: 'student', name: '林知夏' },
  peer: { id: 'peer', role: 'student', name: '许澄' },
  host: { id: 'host', role: 'host', name: '山海手作社' },
  guest: { id: 'guest', role: 'guest', name: '访客' },
})
export const randomId = (bytes = 16) => randomBytes(bytes).toString('hex')
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const isPerson = actor => actor === 'student' || actor === 'peer'

export class Problem extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export function check(valid, code, message, status = 409) {
  if (!valid) throw new Problem(status, code, message)
}

export function fields(body, names) {
  const allowed = new Set([...names, 'requestId'])
  check(Object.keys(body).every(k => allowed.has(k)), 'UNKNOWN_FIELD', '请求中有不允许指定的字段，请刷新后重试。', 400)
}

export function str(value, label, max, min = 1) {
  const valid = typeof value === 'string' && !/[\x00-\x08\x0B\x0C\x0E-\x1F\x7f]/u.test(value)
  const len = valid ? [...value.trim()].length : -1
  check(len >= min && len <= max, 'INVALID_TEXT', label + '应为 ' + min + ' 至 ' + max + ' 个字。', 400)
  return value.trim()
}

export function int(value, label, min, max) {
  check(Number.isSafeInteger(value) && value >= min && value <= max,
    'INVALID_NUMBER', label + '应为 ' + min + ' 至 ' + max + ' 的整数。', 400)
  return value
}

// The board stores successive snapshots. Published evidence can never be overwritten by a later stage.
const schema = `
CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, json TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, actor TEXT NOT NULL, expires INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, series TEXT NOT NULL, phase TEXT NOT NULL,
  due INTEGER, json TEXT NOT NULL CHECK(json_valid(json))
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS active_series ON events(series)
  WHERE phase NOT IN ('cancelled','failed','closed');
CREATE INDEX IF NOT EXISTS event_due ON events(due);
CREATE TABLE IF NOT EXISTS board (
  id TEXT NOT NULL REFERENCES events(id), revision INTEGER NOT NULL, stage TEXT NOT NULL,
  at_ms INTEGER NOT NULL, json TEXT NOT NULL CHECK(json_valid(json)), PRIMARY KEY (id,revision)
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS once_per_stage ON board(id,stage) WHERE stage!='change';
CREATE TRIGGER IF NOT EXISTS board_read_only BEFORE UPDATE ON board BEGIN
  SELECT RAISE(ABORT,'immutable board'); END;
CREATE TRIGGER IF NOT EXISTS board_keep BEFORE DELETE ON board BEGIN
  SELECT RAISE(ABORT,'immutable board'); END;
CREATE TABLE IF NOT EXISTS entries (
  id TEXT NOT NULL REFERENCES events(id), actor TEXT NOT NULL, ticket TEXT NOT NULL,
  json TEXT NOT NULL CHECK(json_valid(json)), PRIMARY KEY(id,actor), UNIQUE(id,ticket)
) STRICT;
CREATE TABLE IF NOT EXISTS history (
  series TEXT NOT NULL, actor TEXT NOT NULL, source TEXT NOT NULL, n INTEGER NOT NULL,
  seats INTEGER NOT NULL, won INTEGER NOT NULL CHECK(won IN (0,1)),
  UNIQUE(series,actor,source)
) STRICT;
CREATE TABLE IF NOT EXISTS journal (
  id TEXT NOT NULL REFERENCES events(id), seq INTEGER NOT NULL, ticket TEXT NOT NULL,
  action TEXT NOT NULL, at_ms INTEGER NOT NULL, receipt TEXT NOT NULL UNIQUE, PRIMARY KEY(id,seq)
) STRICT;
CREATE TABLE IF NOT EXISTS objections (
  receipt TEXT PRIMARY KEY, id TEXT NOT NULL REFERENCES events(id), actor TEXT NOT NULL,
  at_ms INTEGER NOT NULL, reason TEXT NOT NULL, answer TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS notices (
  notice TEXT PRIMARY KEY, actor TEXT NOT NULL, id TEXT NOT NULL REFERENCES events(id),
  title TEXT NOT NULL, detail TEXT NOT NULL, at_ms INTEGER NOT NULL, seen INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS notice_owner ON notices(actor);
CREATE TABLE IF NOT EXISTS commands (
  actor TEXT NOT NULL, request_id TEXT NOT NULL, payload_hash TEXT NOT NULL,
  event_id TEXT NOT NULL REFERENCES events(id), PRIMARY KEY(actor,request_id)
) STRICT;
`

export class Store {
  constructor(dir) {
    if (dir !== ':memory:') mkdirSync(dir, { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'qianxu.sqlite'))
    this.stmts = new Map()
    this.db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;')
    this.atomic(() => this.db.exec(schema))
  }

  stmt(sql) {
    if (!this.stmts.has(sql)) this.stmts.set(sql, this.db.prepare(sql))
    return this.stmts.get(sql)
  }

  run(sql, ...args) { return this.stmt(sql).run(...args) }
  one(sql, ...args) { return this.stmt(sql).get(...args) }
  all(sql, ...args) { return this.stmt(sql).all(...args) }
  atomic(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  // Bearer tokens stay with the client. Stored hashes cannot be used directly as credentials.
  session(identity, now) {
    check(typeof identity === 'string' && Object.hasOwn(PEOPLE, identity), 'BAD_IDENTITY', '请选择已有的演示身份。', 400)
    const token = randomId(32)
    this.run('DELETE FROM sessions WHERE expires<=?', now)
    this.run('INSERT INTO sessions VALUES (?,?,?)', digest(token), identity, now + DAY * 7)
    return { user: PEOPLE[identity], token }
  }

  identity(header, now) {
    if (!header) return 'guest'
    const match = /^Bearer ([0-9a-f]{64})$/i.exec(header)
    const session = match && this.one('SELECT actor FROM sessions WHERE token_hash=? AND expires>?', digest(match[1]), now)
    check(session, 'UNAUTHORIZED', '演示会话已过期，请重新选择身份。', 401)
    return session.actor
  }

  meta(name, init) {
    const row = this.one('SELECT json FROM meta WHERE name=?', name)
    if (row) return JSON.parse(row.json)
    const value = init()
    this.run('INSERT INTO meta VALUES (?,?)', name, JSON.stringify(value))
    return value
  }

  get(id) {
    const row = this.one('SELECT json FROM events WHERE id=?', id)
    check(row, 'NOT_FOUND', '没有查到这个场次，请检查六位活动编号。', 404)
    return JSON.parse(row.json)
  }

  save(e) {
    const dueAt = e.settlementPending ? null : ({open:e.close, review:e.review, sealed:e.targetAt, drawn:e.settle})[e.phase]
    this.run(`INSERT INTO events VALUES (?,?,?,?,?) ON CONFLICT(id)
      DO UPDATE SET phase=excluded.phase, due=excluded.due, json=excluded.json`,
      e.id, e.series, e.phase, dueAt ? dueAt - e.offset : null, JSON.stringify(e))
  }

  post(e, stage, at, bundle) {
    e.revision++
    this.run('INSERT INTO board VALUES (?,?,?,?,?)', e.id, e.revision, stage, at, JSON.stringify(bundle))
  }

  proof(id, stage) {
    const row = stage
      ? this.one('SELECT json FROM board WHERE id=? AND stage=?', id, stage)
      : this.one('SELECT json FROM board WHERE id=? ORDER BY revision DESC LIMIT 1', id)
    check(row, 'NO_PROOF', '该阶段还没有可下载的凭证。', 404)
    return JSON.parse(row.json)
  }

  entries(id) {
    return this.all('SELECT json FROM entries WHERE id=? ORDER BY ticket', id).map(x => JSON.parse(x.json))
  }

  entry(id, actor) {
    const row = this.one('SELECT json FROM entries WHERE id=? AND actor=?', id, actor)
    return row ? JSON.parse(row.json) : null
  }

  put(id, entry) {
    this.run(`INSERT INTO entries VALUES (?,?,?,?) ON CONFLICT(id,actor)
      DO UPDATE SET json=excluded.json`, id, entry.actor, entry.ticketId, JSON.stringify(entry))
  }

  history(series, actor) {
    return this.all('SELECT seats,n,won FROM history WHERE series=? AND actor=? ORDER BY rowid', series, actor)
      .map(row => ({ ...row, won:Boolean(row.won) }))
  }

  settle(e, entry, source = e.id) {
    this.run('INSERT INTO history VALUES (?,?,?,?,?,?)',
      e.series, entry.actor, source, e.count, e.seats, Number(entry.everWon))
  }

  notify(e, actor, at, title, detail) {
    if (isPerson(actor) || actor === 'host') {
      this.run('INSERT INTO notices VALUES (?,?,?,?,?,?,0)', randomId(10), actor, e.id, title, detail, at)
    }
  }

  notices(actor) {
    return this.all(`SELECT notice AS id, id AS eventId, title, detail, at_ms AS at, seen AS read
      FROM notices WHERE actor=? ORDER BY rowid DESC LIMIT 100`, actor).map(x => ({ ...x, read:Boolean(x.read) }))
  }

  close() { this.db.close() }
}
