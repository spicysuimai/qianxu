/** D1 adapter limited to qx-daily/service.js. All SQL identifiers come from
 * this file, all values are bound. No runtime DDL or interactive transaction.
 */
const roomId = /^D[A-F0-9]{16}$/
const digest = /^[0-9a-f]{64}$/
const cursor = /^[0-9]{16}[0-9a-f]{32}$/
const rooms = 'qx_daily_rooms'
const mine = 'qx_daily_mine'
const trails = 'qx_daily_trails'
const schema = new Map([
  ['qx-daily-rooms', { table: rooms, key: roomId, fields: ['due', 'data'] }],
  ['qx-daily-ops', { table: 'qx_daily_ops', key: digest, fields: ['room', 'fingerprint', 'at'] }],
  ['qx-daily-mine', { table: mine, key: cursor, fields: ['actor', 'room'] }],
  ['qx-daily-trails', { table: trails, key: digest, fields: ['room', 'history', 'misses'] }],
])
function requireValue(ok) {
  if (!ok) throw new Error('Invalid daily storage operation')
}
function lookup(name) {
  const meta = schema.get(name)
  requireValue(meta)
  return meta
}
const time = (t) => Number.isSafeInteger(t) && t >= 0 && t <= 8640000000000000
const matches = (pattern, text) => typeof text === 'string' && pattern.test(text)
function shape(row, keys) {
  requireValue(
    row &&
      Object.getPrototypeOf(row) === Object.prototype &&
      Object.keys(row).length === keys.length &&
      keys.every((k) => Object.hasOwn(row, k))
  )
}
function validate(meta, id, values) {
  requireValue(matches(meta.key, id))
  shape(values, meta.fields)
  if (meta.table === rooms) {
    requireValue(time(values.due) && typeof values.data === 'string' && values.data.length <= 700000)
    const event = JSON.parse(values.data)
    requireValue(event.id === id && event.due === values.due && ['daily-v1','daily-v2'].includes(event.protocol))
    return
  }
  requireValue(matches(roomId, values.room))
  if (meta.table === mine) requireValue(matches(digest, values.actor))
  else if (meta.table === trails) {
    requireValue(
      Number.isSafeInteger(values.misses) &&
        values.misses >= 0 &&
        typeof values.history === 'string' &&
        values.history.length <= 12000
    )
    const entries = JSON.parse(values.history)
    requireValue(Array.isArray(entries) && entries.length <= 100)
  } else requireValue(time(values.at) && matches(digest, values.fingerprint))
}
const conflict = () => Object.assign(new Error('Daily transaction conflict'), { code: 112 })
async function execute(work) {
  try {
    return await work()
  } catch (error) {
    // D1 may wrap a SQLite error in .cause. Never reflect driver messages,
    // bound data or database identifiers to the caller.
    const details = [error?.message, error?.cause?.message, error?.cause?.cause?.message].join(' ')
    if (/qx_daily_conflict|UNIQUE constraint failed: qx_daily_|SQLITE_BUSY|database is locked/i.test(details))
      throw conflict()
    throw new Error('Daily storage unavailable')
  }
}
async function read(db, meta, id, reads) {
  requireValue(matches(meta.key, id))
  const columns = 'SELECT _id, ' + meta.fields.join(', ')
  let sql = columns + ', rev FROM ' + meta.table + ' WHERE _id = ?'
  const args = []
  // Observe preceding reads in the same SQLite snapshot as this query.
  // Otherwise a concurrent commit between looking up an idempotency key and
  // reading a room can look like a genuine STALE ticket to the service,
  // which would bail out before the final batch had a chance to retry.
  if (reads?.size) {
    const snapshot = conditions(reads)
    sql =
      columns +
      ', CASE WHEN (' +
      snapshot.predicate +
      ') THEN rev ELSE -1 END AS rev ' +
      'FROM (SELECT 1) LEFT JOIN ' +
      meta.table +
      ' ON _id = ?'
    args.push(...snapshot.args)
  }
  const raw = await execute(() =>
    db
      .prepare(sql)
      .bind(...args, id)
      .first()
  )
  if (raw?.rev === -1) throw conflict()
  if (raw == null || (raw.rev === null && raw._id === null)) return { rev: 0, data: null }
  const { rev, _id, ...values } = raw
  requireValue(_id === id && Number.isSafeInteger(rev) && rev > 0)
  validate(meta, id, values)
  return { rev, data: { _id, ...values } }
}

// The two allowed query forms intentionally do not return room payloads.
const GT = Symbol('gt'),
  LTE = Symbol('lte')
const command = Object.freeze({
  gt: (value) => Object.freeze({ op: GT, value }),
  lte: (value) => Object.freeze({ op: LTE, value }),
})
function query(db, table, filters) {
  let sql, args, field, cap
  if (table === rooms) {
    shape(filters, ['due'])
    requireValue(filters.due?.op === LTE && time(filters.due.value))
    sql = 'SELECT _id FROM qx_daily_rooms WHERE due <= ? ORDER BY due, _id'
    args = [filters.due.value]
    field = 'due'
    cap = 6
  } else {
    requireValue(table === mine)
    const after = Object.hasOwn(filters, '_id')
    shape(filters, after ? ['actor', '_id'] : ['actor'])
    requireValue(matches(digest, filters.actor))
    sql = 'SELECT _id, actor, room FROM qx_daily_mine WHERE actor = ?'
    args = [filters.actor]
    if (after) {
      requireValue(filters._id?.op === GT && matches(cursor, filters._id.value))
      sql += ' AND _id > ?'
      args.push(filters._id.value)
    }
    sql += ' ORDER BY _id'
    field = '_id'
    cap = 21
  }
  function limited(skip) {
    return {
      limit(n) {
        requireValue(Number.isInteger(n) && n > 0 && n <= cap)
        return {
          async get() {
            const result = await execute(() =>
              db
                .prepare(sql + ' LIMIT ? OFFSET ?')
                .bind(...args, n, skip)
                .all()
            )
            requireValue(
              result?.success !== false && Array.isArray(result?.results) && result.results.length <= n
            )
            const data = result.results.map((row) => {
              if (table === rooms) {
                requireValue(matches(roomId, row._id))
                return { _id: row._id }
              }
              requireValue(row.actor === args[0] && matches(cursor, row._id) && matches(roomId, row.room))
              return { _id: row._id, actor: row.actor, room: row.room }
            })
            return { data }
          },
        }
      },
    }
  }
  return {
    orderBy(key, direction) {
      requireValue(key === field && direction === 'asc')
      return {
        ...limited(0),
        skip(n) {
          requireValue(table === rooms && Number.isInteger(n) && n >= 0 && n <= 48)
          return limited(n)
        },
      }
    },
  }
}

// Optimistic read set. A version of zero means the document was absent.
// The first statement of the atomic batch inserts nothing on success.
// A stale snapshot attempts a NULL insert into the always-empty NOT NULL
// guard, forcing SQLite to abort the entire batch before any write.
function conditions(reads) {
  const checks = [],
    args = []
  for (const { meta, id, rev } of reads.values()) {
    if (rev) {
      checks.push('EXISTS (SELECT 1 FROM ' + meta.table + ' WHERE _id = ? AND rev = ?)')
      args.push(id, rev)
    } else {
      checks.push('NOT EXISTS (SELECT 1 FROM ' + meta.table + ' WHERE _id = ?)')
      args.push(id)
    }
  }
  return { predicate: checks.join(' AND '), args }
}
function guard(db, reads) {
  const { predicate, args } = conditions(reads)
  return db
    .prepare('INSERT INTO qx_daily_conflict(expected) SELECT NULL WHERE NOT (' + predicate + ')')
    .bind(...args)
}
function write(db, { meta, id, data, insert }) {
  const values = meta.fields.map((k) => data[k])
  if (insert) {
    const sql =
      'INSERT INTO ' +
      meta.table +
      ' (_id, ' +
      meta.fields.join(', ') +
      ') VALUES (?, ' +
      values.map(() => '?').join(', ') +
      ')'
    return db.prepare(sql).bind(id, ...values)
  }
  const sql =
    'UPDATE ' +
    meta.table +
    ' SET ' +
    meta.fields.map((k) => k + ' = ?').join(', ') +
    ', rev = rev + 1 WHERE _id = ?'
  return db.prepare(sql).bind(...values, id)
}
function transaction(db) {
  const reads = new Map(),
    writes = new Map()
  let state = 'open'
  const active = () => requireValue(state === 'open')
  async function apply(fn) {
    active()
    state = 'busy'
    try {
      const result = await fn()
      requireValue(state === 'busy')
      state = 'open'
      return result
    } catch (error) {
      state = 'failed'
      throw error
    }
  }
  function stage(meta, id, data, insert) {
    validate(meta, id, data)
    const key = meta.table + ':' + id
    const prior = reads.get(key)
    if (insert) {
      if (writes.has(key) || prior?.rev) throw conflict()
    } else {
      requireValue(meta.table === rooms || meta.table === trails)
      requireValue(prior?.rev > 0 && !writes.has(key))
    }
    requireValue(writes.size < 8)
    writes.set(key, { meta, id, data: { ...data }, insert })
  }
  return {
    collection(name) {
      active()
      const meta = lookup(name)
      return {
        add: (row) =>
          apply(() => {
            shape(row, ['_id', ...meta.fields])
            const { _id, ...data } = row
            stage(meta, _id, data, true)
          }),
        doc(id) {
          requireValue(matches(meta.key, id))
          const key = meta.table + ':' + id
          return {
            get: () =>
              apply(async () => {
                const staged = writes.get(key)
                if (staged) return { data: { _id: id, ...staged.data } }
                if (!reads.has(key)) {
                  requireValue(reads.size < 12)
                  reads.set(key, { meta, id, ...(await read(db, meta, id, reads)) })
                }
                const { data } = reads.get(key)
                return { data: data ? { ...data } : null }
              }),
            update: (data) => apply(() => stage(meta, id, data, false)),
          }
        },
      }
    },
    async rollback() {
      requireValue(state !== 'committed' && state !== 'committing')
      state = 'rolledback'
      reads.clear()
      writes.clear()
    },
    async commit() {
      active()
      state = 'committing'
      try {
        const statements = []
        if (reads.size) statements.push(guard(db, reads))
        for (const row of writes.values()) statements.push(write(db, row))
        if (statements.length)
          await execute(async () => {
            const results = await db.batch(statements)
            requireValue(Array.isArray(results) && results.length === statements.length)
            for (const result of results)
              if (!result?.success) throw Error(result?.error || 'D1 batch failed')
          })
        state = 'committed'
        reads.clear()
        writes.clear()
      } catch (e) {
        state = 'failed'
        throw e
      }
    },
  }
}

export class DrawDB {
  #db
  constructor(binding) {
    requireValue(typeof binding?.prepare === 'function' && typeof binding?.batch === 'function')
    this.#db = binding
  }
  get command() {
    return command
  }
  collection(name) {
    const meta = lookup(name)
    return {
      doc: (id) => ({ get: async () => ({ data: (await read(this.#db, meta, id)).data }) }),
      where: (filters) => query(this.#db, meta.table, filters),
    }
  }
  async startTransaction() {
    return transaction(this.#db)
  }
}
