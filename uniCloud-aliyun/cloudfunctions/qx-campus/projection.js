'use strict'
// uniCloud owns only public, replayable snapshots and application intents.
// The board and registry do not accept platform authentication or calls from this module.
const { createHash } = require('node:crypto')
const { get } = require('node:https')
const { lookup } = require('node:dns')
const { BlockList } = require('node:net')
const { assertPin, authenticatedProjection, entry, extendsPublic, supplements } = require('./proof.cjs')

const ridOK = (x) => typeof x === 'string' && /^live-[a-f0-9]{24}$/.test(x)
const reqOK = (x) => typeof x === 'string' && /^[a-zA-Z0-9_-]{12,64}$/.test(x)
const eq = (x, y) => JSON.stringify(x) === JSON.stringify(y)
const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex')
const ok = (body) => ({ errCode: 0, ...body })
const messages = {
  NOT_FOUND: '未找到站外公示。请核对活动编号。',
  INVALID_ARGUMENT: '请核对编号、页长和请求参数。',
  AUTH_REQUIRED: '请先登录。登记口令只在独立登记处使用。',
  FORBIDDEN: '当前账号没有该权限。',
  REQUEST_CONFLICT: '同一请求号已经用于其他操作。',
  STATE_CHANGED: '公示已更新，请刷新后再次核对。',
  PENDING: '公告簿尚未确认，请在独立渠道核对。',
  CLOSED: '不在可受理时段，请到登记处核实。',
  INCOMPLETE: '该文件暂未取得。',
  INTEGRITY_HOLD: '记录冲突，保留上次证据，请核实公告簿。',
  RETRYABLE: '暂时无法更新。请先查询原请求再重试。',
}
const fail = (code) => {
  throw Object.assign(Error(code), { publicCode: code })
}
const ensure = (yes, code = 'INVALID_ARGUMENT') => {
  if (!yes) fail(code)
}
const reply = async (work) => {
  try {
    return ok(await work())
  } catch (e) {
    const errCode = Object.hasOwn(messages, e?.publicCode) ? e.publicCode : 'RETRYABLE'
    return { errCode, errMsg: messages[errCode] }
  }
}
const fields = (o, names) =>
  ensure(o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).every((k) => names.includes(k)))
const proof = (fn) => {
  try {
    return fn()
  } catch {
    fail('INTEGRITY_HOLD')
  }
}
function canonical(text, limit = 1500000) {
  return proof(() => {
    ensure(typeof text === 'string' && Buffer.byteLength(text) <= limit)
    const data = JSON.parse(text)
    // Round-trip also rejects duplicate keys, invalid numbers, BOM and non-canonical bytes.
    ensure(JSON.stringify(data) === text)
    return data
  })
}
function readPin(row) {
  return proof(() => {
    const pin = canonical(row.pin, 32768)
    fields(pin, ['trust', 'rid', 'open', 'fingerprint', 'authorityKey', 'approval'])
    ensure(ridOK(row._id) && pin.rid === row._id && assertPin(pin))
    return pin
  })
}
const one = async (db, table, id) => {
  const { data } = await db
    .collection('qx-' + table)
    .doc(id)
    .get()
  return (Array.isArray(data) ? data[0] : data) || null
}
async function atomic(db, fn) {
  const tx = await db.startTransaction()
  try {
    const value = await fn(tx)
    await tx.commit()
    return value
  } catch (e) {
    try {
      await tx.rollback()
    } catch {}
    throw e
  }
}
const add = (tx, table, value) => tx.collection('qx-' + table).add(value)
const update = (tx, table, id, value) =>
  tx
    .collection('qx-' + table)
    .doc(id)
    .update(value)
const keyOf = (rid, digest) => hash([rid, digest])
function currentFrom(raw, pin) {
  const { bundle, supplemental } = canonical(raw)
  return proof(() => {
    ensure(Object.values(bundle).every((v) => v && typeof v === 'object' && !Array.isArray(v)))
    ensure(bundle.trust.env === 'live' && eq(pin.trust, bundle.trust))
    const report = authenticatedProjection(bundle, pin)
    ensure(supplemental && typeof supplemental === 'object' && !Array.isArray(supplemental))
    supplements(bundle, supplemental)
    ensure(eq({ bundle, supplemental }, JSON.parse(raw)))
    return { bundle, supplemental, report }
  })
}
async function snapshot(db, row, pin) {
  const file = await one(db, 'evidence', keyOf(row._id, row.digest))
  ensure(file && file.rid === row._id && hash(file.data) === row.digest, 'INTEGRITY_HOLD')
  return currentFrom(file.data, pin)
}
// Only approved HTTPS origins, exact paths, direct connections and public IPs.
// No redirects, cookies, Authorization, query strings or user-supplied hostnames.
const forbidden = new BlockList()
for (const [range, mask] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
])
  forbidden.addSubnet(range, mask)
function boardFile(pin, part) {
  const url = new URL(pin.trust.origins.board + '/b/' + pin.rid + '/' + part)
  ensure(
    ['bundle', 'supplements'].includes(part) &&
      url.protocol === 'https:' &&
      !url.port &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/.test(url.hostname),
    'INTEGRITY_HOLD'
  )
  return new Promise((resolve, reject) => {
    const request = get(
      url,
      {
        agent: false,
        family: 4,
        lookup: (name, opts, callback) =>
          lookup(name, { family: 4 }, (err, address, family) => {
            if (err || !address || forbidden.check(address)) return callback(Error('origin unavailable'))
            callback(null, address, family)
          }),
        signal: AbortSignal.timeout(4500),
        headers: { accept: 'application/json' },
      },
      (res) => {
        if (res.statusCode !== 200 || !/^application\/json(?:;|$)/i.test(res.headers['content-type'] || '')) {
          res.destroy()
          return reject(Error('archive unavailable'))
        }
        let size = 0
        const chunks = []
        res
          .on('error', reject)
          .on('data', (chunk) => {
            size += chunk.length
            if (size > 1400000) {
              res.destroy()
              reject(Error('body limit'))
            } else chunks.push(chunk)
          })
          .on('end', () => {
            try {
              const data = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
                Buffer.concat(chunks)
              )
              resolve(canonical(data))
            } catch {
              reject(Object.assign(Error('invalid archive'), { publicCode: 'INTEGRITY_HOLD' }))
            }
          })
      }
    )
    request.on('error', reject)
  })
}
// One transaction writes a snapshot, the current pointer and the scheduling result.
// Crypto, DNS and network are never run while holding a database transaction.
async function synchronize(db, pinned, at = Date.now(), fetchFile = boardFile) {
  const rid = pinned._id
  let stage = 'RETRYABLE'
  const old = await one(db, 'heads', rid)
  try {
    const pin = readPin(pinned)
    const saved = old ? await snapshot(db, old, pin) : null
    const bundle = await fetchFile(pin, 'bundle')
    const supplemental = bundle?.receipt?.C ? await fetchFile(pin, 'supplements') : {}
    const data = JSON.stringify({ bundle, supplemental })
    const { report } = currentFrom(data, pin)
    if (saved)
      proof(() => {
        extendsPublic(saved.bundle, bundle)
        for (const [role, value] of Object.entries(saved.supplemental)) ensure(eq(value, supplemental[role]))
      })
    const digest = hash(data)
    const changed = old?.digest !== digest
    const revision = (old?.revision || 0) + Number(changed)
    const final = !!bundle.receipt.stop || !!(report.changes.final && bundle.reveal && bundle.draw)
    const head = { digest, revision, at, seq: report.changes.seq, final }
    return await atomic(db, async (tx) => {
      const source = await one(tx, 'pins', rid)
      const previous = await one(tx, 'heads', rid)
      if (
        !source ||
        source.pin !== pinned.pin ||
        source.revision !== pinned.revision ||
        previous?.digest !== old?.digest ||
        previous?.at !== old?.at ||
        previous?.at > at
      )
        return 'SUPERSEDED'
      if (changed)
        await add(tx, 'evidence', {
          _id: keyOf(rid, digest),
          rid,
          revision,
          at,
          data,
          previous: old?.digest || '',
        })
      if (old) await update(tx, 'heads', rid, head)
      else await add(tx, 'heads', { _id: rid, ...head })
      await update(tx, 'pins', rid, {
        revision: pinned.revision + 1,
        nextAt: at + (final ? 86400000 : 45000),
        status: 'READY',
      })
      return changed ? 'UPDATED' : 'SAME'
    })
  } catch (e) {
    if (e.publicCode === 'INTEGRITY_HOLD') stage = 'INTEGRITY_HOLD'
    return atomic(db, async (tx) => {
      const source = await one(tx, 'pins', rid)
      if (!source || source.pin !== pinned.pin || source.revision !== pinned.revision) return 'SUPERSEDED'
      const change = source.status !== stage
      // Never downgrade a conflict to a network failure.
      if (source.status === 'INTEGRITY_HOLD') stage = 'INTEGRITY_HOLD'
      if (change && source.status !== stage)
        await add(tx, 'audit', {
          _id: hash([rid, source.revision, stage]),
          rid,
          at,
          stage,
          revision: source.revision,
        })
      await update(tx, 'pins', rid, { revision: source.revision + 1, nextAt: at + 55000, status: stage })
      return stage
    })
  }
}
async function syncDue(db, clock = Date.now, fetchFile = boardFile) {
  const begin = clock()
  const stats = {}
  // Bounded batches. Unprocessed rows stay due and have priority on the next invocation.
  for (let block = 0; block < 8 && clock() - begin < 36000; block++) {
    const { data } = await db
      .collection('qx-pins')
      .where({ nextAt: db.command.lte(begin) })
      .orderBy('nextAt', 'asc')
      .limit(4)
      .get()
    await Promise.all(
      data.map(async (row) => {
        const key = await synchronize(db, row, clock(), fetchFile).catch(() => 'RETRYABLE')
        stats[key] = (stats[key] || 0) + 1
      })
    )
    if (data.length < 4) break
  }
  return { stats }
}
async function lookupPin(db, rid) {
  ensure(ridOK(rid))
  const source = await one(db, 'pins', rid)
  ensure(source, 'NOT_FOUND')
  return { source, pin: readPin(source) }
}
async function listPublic(db, query = {}) {
  fields(query, ['after', 'limit'])
  const { after = '', limit = 20 } = query
  ensure((after === '' || ridOK(after)) && Number.isInteger(limit) && limit >= 1 && limit <= 40)
  const where = after ? { _id: db.command.gt(after) } : {}
  const { data } = await db
    .collection('qx-pins')
    .where(where)
    .orderBy('_id', 'asc')
    .limit(limit + 1)
    .get()
  const rows = data.slice(0, limit).map((row) => {
    const { rid, open } = readPin(row)
    return { rid, open, via: 'external', running: false }
  })
  return { rows, canStart: false, next: data.length > limit ? rows[rows.length - 1].rid : null }
}
async function getPublic(db, rid) {
  const { pin, source } = await lookupPin(db, rid)
  const head = await one(db, 'heads', rid)
  const warning =
    source.status === 'INTEGRITY_HOLD'
      ? '证据冲突，已暂停更新。请直接核对公告簿。'
      : source.status !== 'READY' || !head
        ? '暂时取不到最新公示，请在独立渠道核实。'
        : !head.final && Date.now() - head.at > 150000
          ? '公示已超过两分钟未同步，当前进度请看公告簿。'
          : ''
  if (!head)
    return {
      value: {
        rid,
        status: 'unavailable',
        open: pin.open,
        env: 'live',
        via: 'external',
        now: Date.now(),
        revision: 0,
        running: false,
        links: {
          registry: pin.trust.origins.registry + '/r/' + rid,
          board: pin.trust.origins.board + '/b/' + rid,
        },
        T: pin.fingerprint,
        warning,
      },
    }
  const data = await snapshot(db, head, pin)
  return {
    value: {
      ...entry({ ...data, via: 'external', live: true, at: head.at, warning }),
      revision: head.revision,
      registryKey:pin.trust.keys.registry,
    },
  }
}
async function getFile(db, rid, file) {
  ensure(
    ['bundle', 'partial', 'supplements', 'trust', 'receipt', 'beacon', 'reveal', 'draw', 'changes'].includes(
      file
    )
  )
  const { pin } = await lookupPin(db, rid)
  const head = await one(db, 'heads', rid)
  ensure(head, 'INCOMPLETE')
  const { bundle: b, supplemental } = await snapshot(db, head, pin)
  const value =
    file === 'bundle'
      ? b
      : file === 'partial'
        ? b.beacon && { trust: b.trust, receipt: b.receipt, beacon: b.beacon }
        : file === 'supplements'
          ? Object.keys(supplemental).length
            ? supplemental
            : null
          : b[file]
  ensure(value, 'INCOMPLETE')
  // A string survives cloud serialization without a key-order change.
  return { text: JSON.stringify(value), revision: head.revision }
}
const actionList = ['publish', 'cancel', 'join', 'withdraw', 'release', 'leaveWaitlist', 'appeal']
const publicIntent = (row) => ({
  rid: row.rid,
  requestId: row.requestId,
  action: row.action,
  revision: row.revision,
  at: row.at,
  status: 'PENDING',
  instruction: '请到独立登记处确认并保存回执，应用不代办、不推断是否成功。',
})
function actorOf(session) {
  ensure(
    session &&
      !session.errCode &&
      typeof session.uid === 'string' &&
      session.uid.length >= 1 &&
      session.uid.length <= 160,
    'AUTH_REQUIRED'
  )
  return hash(['qx/actor/2', session.uid])
}
async function intent(db, session, action, input, clock = Date.now) {
  const actor = actorOf(session)
  fields(input, ['rid', 'revision', 'requestId'])
  const { rid, requestId, revision } = input
  ensure(
    ridOK(rid) &&
      reqOK(requestId) &&
      Number.isSafeInteger(revision) &&
      revision >= 0 &&
      actionList.includes(action)
  )
  const host = action === 'publish' || action === 'cancel'
  ensure(!host || (Array.isArray(session.role) && session.role.includes('qx-host')), 'FORBIDDEN')
  const _id = hash([actor, requestId])
  const digest = hash([rid, action, revision])
  const value = (item, pin) => {
    ensure(item.actor === actor && item.digest === digest, 'REQUEST_CONFLICT')
    return { ...publicIntent(item), registry: pin.trust.origins.registry + '/r/' + rid }
  }
  const { pin, source } = await lookupPin(db, rid)
  const original = await one(db, 'commands', _id)
  if (original) return value(original, pin)
  const head = await one(db, 'heads', rid)
  ensure((head?.revision || 0) === revision, 'STATE_CHANGED')
  ensure(source.status !== 'INTEGRITY_HOLD', 'INTEGRITY_HOLD')
  const record = head ? await snapshot(db, head, pin) : null
  const valid = (now) => {
    if (action === 'publish') return !head && now < pin.open
    if (!record || record.bundle.receipt.stop || head.final) return false
    const R = record.bundle.receipt.R
    if (action === 'appeal') return now >= R[11] && now < R[12]
    if (['release', 'leaveWaitlist'].includes(action))
      return (
        !!record.report.replay.J &&
        record.report.changes.status === 'pass' &&
        now >= record.report.replay.targetAt &&
        now < R[15]
      )
    return now >= R[10] && now < R[11]
  }
  try {
    return await atomic(db, async (tx) => {
      const repeated = await one(tx, 'commands', _id)
      if (repeated) return value(repeated, pin)
      const latest = await one(tx, 'heads', rid)
      const check = await one(tx, 'pins', rid)
      ensure(
        check?.pin === source.pin &&
          check.status !== 'INTEGRITY_HOLD' &&
          latest?.digest === head?.digest &&
          (latest?.revision || 0) === revision,
        'STATE_CHANGED'
      )
      const at = clock()
      ensure(valid(at), 'CLOSED')
      const item = { _id, actor, requestId, rid, digest, action, revision, at }
      await add(tx, 'commands', item)
      const notice = hash([actor, rid])
      const existing = await one(tx, 'notices', notice)
      if (existing) await update(tx, 'notices', notice, { requestId, at })
      else await add(tx, 'notices', { _id: notice, actor, rid, requestId, at })
      return value(item, pin)
    })
  } catch (e) {
    if (e.publicCode) throw e
    // A simultaneous request or a lost commit reply must not create a second notice.
    const committed = await one(db, 'commands', _id)
    if (committed) return value(committed, pin)
    throw e
  }
}
async function getCommand(db, session, key) {
  const actor = actorOf(session)
  ensure(reqOK(key))
  const row = await one(db, 'commands', hash([actor, key]))
  ensure(row && row.actor === actor, 'NOT_FOUND')
  const { pin } = await lookupPin(db, row.rid)
  return { ...publicIntent(row), registry: pin.trust.origins.registry + '/r/' + row.rid }
}
async function personal(db, session, notices, query = {}) {
  const actor = actorOf(session)
  fields(query, ['after', 'limit'])
  const { after = '', limit = 10 } = query
  ensure(
    (after === '' || (typeof after === 'string' && /^[a-f0-9]{64}$/.test(after))) &&
      Number.isInteger(limit) &&
      limit >= 1 &&
      limit <= 20
  )
  const selector = after ? { actor, _id: db.command.gt(after) } : { actor }
  const table = notices ? 'qx-notices' : 'qx-commands'
  const { data } = await db
    .collection(table)
    .where(selector)
    .orderBy('_id', 'asc')
    .limit(limit + 1)
    .get()
  const rows = await Promise.all(
    data.slice(0, limit).map(async (row) => {
      ensure(row.actor === actor, 'FORBIDDEN')
      if (!notices) return publicIntent(row)
      const head = await one(db, 'heads', row.rid)
      const revision = head?.revision || 0
      return {
        rid: row.rid,
        requestId: row.requestId,
        revision,
        seq: head?.seq || 0,
        at: head?.at || row.at,
        id: hash([row.rid, revision]),
        final: !!head?.final,
        message: head?.final
          ? '已公示终态，请向独立登记处核对本人状态。'
          : '请在独立登记处查看本人回执。应用内提醒不能证明报名或获席。',
      }
    })
  )
  return { rows, next: data.length > limit ? data[limit - 1]._id : null }
}
module.exports = {
  reply,
  fail,
  readPin,
  canonical,
  currentFrom,
  synchronize,
  syncDue,
  listPublic,
  getPublic,
  getFile,
  intent,
  getCommand,
  personal,
  actionList,
}
