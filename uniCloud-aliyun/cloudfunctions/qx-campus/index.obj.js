'use strict'
const service = require('./projection')
const db = () => uniCloud.database()
async function session(ctx) {
  const token = ctx.getUniIdToken()
  if (typeof token !== 'string' || !token) service.fail('AUTH_REQUIRED')
  const auth = require('uni-id-common').createInstance({ clientInfo: ctx.getClientInfo() })
  const state = await auth.checkToken(token, { autoRefresh: false })
  if (!state || state.errCode || !state.uid) service.fail('AUTH_REQUIRED')
  return { uid: state.uid, role: state.role || [] }
}
const run = service.reply
module.exports = {
  async _timing() {
    if (this.getClientInfo().source !== 'timing') return { errCode: 'FORBIDDEN', errMsg: '仅供定时触发' }
    return run(() => service.syncDue(db()))
  },
  async listPublic(query) {
    return run(() => service.listPublic(db(), query))
  },
  async getPublic(rid) {
    return run(() => service.getPublic(db(), rid))
  },
  async getFile(rid, name) {
    return run(() => service.getFile(db(), rid, name))
  },
  async getReceipt(rid) {
    return run(() => service.getFile(db(), rid, 'receipt'))
  },
  async getBeacon(rid) {
    return run(() => service.getFile(db(), rid, 'beacon'))
  },
  async getDraw(rid) {
    return run(() => service.getFile(db(), rid, 'draw'))
  },
  async getChanges(rid) {
    return run(() => service.getFile(db(), rid, 'changes'))
  },
  async getCommand(key) {
    return run(async () => service.getCommand(db(), await session(this), key))
  },
  async getMine(query) {
    return run(async () => service.personal(db(), await session(this), false, query))
  },
  async getNotices(query) {
    return run(async () => service.personal(db(), await session(this), true, query))
  },
  async account() {
    return run(async () => ({ host: (await session(this)).role.includes('qx-host') }))
  },
}
for (const action of service.actionList)
  module.exports[action] = async function (input) {
    return run(async () => service.intent(db(), await session(this), action, input))
  }
