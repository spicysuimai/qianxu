import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { existsSync, chmodSync } from 'node:fs'
import { check, hash } from '../server/proof-core.mjs'

/** Each office has its own database. All state changes are synchronous and
 * transactional, with no network operation inside a SQLite write transaction. */
export class Books {
  constructor(dir, card, { init = false } = {}) {
    const file = join(dir, 'office.sqlite')
    check(
      init !== existsSync(file),
      init ? '该目录已经有登记簿' : '找不到原登记簿，停止签发。请从独立留档恢复并核对'
    )
    this.db = new DatabaseSync(file, { enableDoubleQuotedStringLiterals: false, allowExtension: false })
    try {
      if (init && process.platform !== 'win32') chmodSync(file, 0o600)
      this.db.exec(
        'PRAGMA busy_timeout=4000;PRAGMA journal_mode=WAL;PRAGMA synchronous=FULL;PRAGMA trusted_schema=OFF;'
      )
      if (init) {
        this.db.exec('CREATE TABLE book (k TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;')
        this.add('owner', hash(card))
        this.add('lastAt', 0)
      }
      check(this.get('owner') === hash(card) && this.has('lastAt'), '登记簿与所持密钥不匹配')
    } catch (e) {
      this.db.close()
      throw e
    }
  }
  has(k) {
    return this.db.prepare('SELECT 1 FROM book WHERE k=?').get(k) !== undefined
  }
  get(k) {
    const v = this.db.prepare('SELECT value FROM book WHERE k=?').get(k)
    return v ? JSON.parse(v.value) : null
  }
  all(prefix) {
    return this.db
      .prepare('SELECT value FROM book WHERE substr(k,1,length(?))=? ORDER BY k')
      .all(prefix, prefix)
      .map((r) => JSON.parse(r.value))
  }
  add(k, v) {
    this.db.prepare('INSERT INTO book (k,value) VALUES (?,?)').run(k, JSON.stringify(v))
    return v
  }
  set(k, v) {
    this.db
      .prepare('INSERT INTO book (k,value) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET value=excluded.value')
      .run(k, JSON.stringify(v))
    return v
  }
  drop(k) {
    this.db.prepare('DELETE FROM book WHERE k=?').run(k)
  }
  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const out = fn()
      check(!out?.then, '写事务内禁止等待异步结果')
      this.db.exec('COMMIT')
      return out
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  write(clock, fn) {
    return this.tx(() => {
      const now = clock()
      check(Number.isSafeInteger(now) && now >= this.get('lastAt'), '本机时钟回退，暂停，需与受信时钟核对')
      this.set('lastAt', now)
      return fn(now)
    })
  }
  close() {
    this.db.close()
  }
}
