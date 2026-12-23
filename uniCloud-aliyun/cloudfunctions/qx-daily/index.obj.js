'use strict'
const service = require('./service')
const db = () => uniCloud.database()
async function user(ctx, optional = false) {
  const token = ctx.getUniIdToken()
  if (optional && !token) return null
  if (typeof token === 'string' && token) {
    const auth = require('uni-id-common').createInstance({ clientInfo: ctx.getClientInfo() })
    const state = await auth.checkToken(token, { autoRefresh: false })
    if (state && !state.errCode && state.uid) return { uid: state.uid }
  }
  throw Object.assign(Error('请重新微信登录。'), { kind: 'AUTH_REQUIRED' })
}
module.exports = {
  async _timing() {
    if (this.getClientInfo().source !== 'timing') return { errCode: 'FORBIDDEN', errMsg: '仅供定时任务执行' }
    return service.reply(() => service.due(db()))
  },
  async account() {
    return service.reply(async () => service.account(await user(this)))
  },
  async create(input) {
    return service.reply(async () => service.create(db(), await user(this), input))
  },
  async act(input) {
    return service.reply(async () => service.act(db(), await user(this), input))
  },
  async getRoom(id) {
    return service.reply(async () => service.getRoom(db(), await user(this, true), id))
  },
  async getProof(id) {
    return service.reply(async () => service.getProof(db(), id))
  },
  async mine(query) {
    return service.reply(async () => service.mine(db(), await user(this), query))
  },
}
