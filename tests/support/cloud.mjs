// Deliberately implements both shapes of doc().get(). All transaction operations
// must address one explicit ID. Only the outside object supports querying.
import assert from 'node:assert/strict'
const clone = structuredClone
export class CloudDouble {
  data = new Map()
  queue = Promise.resolve()
  fail = ''
  command = { gt: (value) => ({ gt: value }), lte: (value) => ({ lte: value }) }
  rows(table, map = this.data) {
    if (!map.has(table)) map.set(table, new Map())
    return map.get(table)
  }
  collection(name, map = this.data, inside = false) {
    assert(name.startsWith('qx-'))
    const rows = this.rows(name.slice(3), map)
    const check = () => {
      if (this.fail === name) {
        this.fail = ''
        throw Error('simulated transaction failure')
      }
    }
    const methods = {
      doc: (id) => ({
        get: async () => ({
          data: clone(inside ? rows.get(id) || null : rows.has(id) ? [rows.get(id)] : []),
        }),
        update: async (value) => {
          check()
          assert(inside && rows.has(id) && !value._id)
          Object.assign(rows.get(id), clone(value))
        },
      }),
      add: async (row) => {
        check()
        assert(inside && row._id && !rows.has(row._id))
        rows.set(row._id, clone(row))
      },
    }
    if (inside) return methods
    let found = [...rows.values()]
    return Object.assign(methods, {
      where: (query) => {
        found = found.filter((row) =>
          Object.entries(query).every(([field, val]) => {
            if (typeof val !== 'object') return row[field] === val
            if ('gt' in val) return row[field] > val.gt
            if ('lte' in val) return row[field] <= val.lte
            throw Error('unsupported query')
          })
        )
        return methods
      },
      orderBy: (field, order) => {
        assert.equal(order, 'asc')
        found.sort((a, b) => (a[field] === b[field] ? 0 : a[field] < b[field] ? -1 : 1))
        return methods
      },
      skip: (n) => {
        found = found.slice(n)
        return methods
      },
      limit: (max) => {
        found = found.slice(0, max)
        return methods
      },
      get: async () => ({ data: clone(found) }),
    })
  }
  async startTransaction() {
    let free
    const previous = this.queue
    this.queue = new Promise((resolve) => {
      free = resolve
    })
    await previous
    const work = clone(this.data)
    return {
      collection: (name) => this.collection(name, work, true),
      commit: async () => {
        this.data = work
        free()
      },
      rollback: async () => free(),
    }
  }
}
