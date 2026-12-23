'use strict'

// This object has no write path. It reads only administrator-imported,
// anonymous demo snapshots. Do not attach identity/session collections.
const table = 'qx-public-events'
const idOK = value => typeof value === 'string' && /^[A-Z0-9]{6}$/.test(value)
const fields = ['_id','demo','snapshot','title','location','cover','mode','seats','count',
  'phase','close','targetAt','settle','start','commitment','sealHash','witnesses','round']
const projection = Object.fromEntries(fields.map(key=>[key,true]))
const phases = ['open','review','sealed','drawn','closed','cancelled','failed']
const integer = value => Number.isSafeInteger(value) && value >= 0
const hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const text = (value,n) => typeof value === 'string' && value.length > 0 && [...value].length <= n

function publicCopy(row) {
  if (!row || row.demo !== true || !idOK(row._id) || !text(row.title,48) || !text(row.location,100) ||
    !['equal','care'].includes(row.mode) || !['fern','print','sea'].includes(row.cover) ||
    !phases.includes(row.phase) || !hash(row.commitment) || (row.sealHash !== null && !hash(row.sealHash)) ||
    ![row.seats,row.count,row.witnesses,row.round,row.snapshot,row.close,row.targetAt,row.settle,row.start].every(integer) ||
    row.seats < 1 || row.seats > 300 || row.count > 300 || ![0,3,4].includes(row.witnesses) ||
    !(row.close < row.targetAt && row.targetAt < row.settle && row.settle < row.start)) return null
  // Defense in depth if a database projection is omitted or misconfigured.
  return Object.fromEntries(fields.map(key => [key === '_id' ? 'id' : key, row[key]]))
}
const bad = { errCode:'INVALID_ARGUMENT', errMsg:'请核对页长、游标或活动编号。' }
const conflict = { errCode:'INVALID_MIRROR', errMsg:'公开快照不完整，已暂停返回数据。' }

module.exports = {
  async listPublic({after='',limit=20}={}) {
    if ((after !== '' && !idOK(after)) || !integer(limit) || limit < 1 || limit > 50) return bad
    const db = uniCloud.database()
    const where = after ? {demo:true,_id:db.command.gt(after)} : {demo:true}
    const {data} = await db.collection(table).where(where).field(projection).orderBy('_id','asc').limit(limit+1).get()
    const events = data.slice(0,limit).map(publicCopy)
    if (events.some(row=>!row)) return conflict
    return {errCode:0,demo:true,source:'snapshot',events,next:data.length>limit ? events[limit-1].id : null}
  },

  async getPublic(id) {
    if (!idOK(id)) return bad
    const {data} = await uniCloud.database().collection(table).where({_id:id,demo:true}).field(projection).limit(1).get()
    if (!data.length) return {errCode:'NOT_FOUND',errMsg:'暂无此场的公开快照。'}
    const event = publicCopy(data[0])
    return event && event.id===id ? {errCode:0,demo:true,source:'snapshot',event} : conflict
  }
}
