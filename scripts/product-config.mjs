import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
/** Only client-side uniCloud metadata belongs in a mini program bundle.
 * Keep server credentials and the classroom AppID outside the Vite process. */
export function readSpace(env) {
  const bad = () => {
    throw Error('请仅配置一个阿里云空间，使用 HBuilderX 的客户端配置。')
  }
  let providers
  try {
    const rows = [env.UNI_CLOUD_PROVIDER, env.UNI_CLOUD_SPACES]
      .filter(Boolean)
      .map((value) => JSON.parse(value))
    if (rows.some((list) => !Array.isArray(list))) bad()
    const chosen = rows.filter((list) => list.length > 0)
    if (!chosen.length || chosen.some((list) => list.length !== 1)) bad()
    providers = chosen.map((list) => {
      const v = list[0]
      const provider = v.provider || 'aliyun'
      const spaceId = v.spaceId || v.id
      const clientSecret = v.clientSecret
      if (
        provider !== 'aliyun' ||
        ![spaceId, clientSecret].every((x) => typeof x === 'string' && x.trim().length > 0)
      )
        bad()
      const value = { provider, spaceId, clientSecret }
      for (const [key, raw] of [
        ['endpoint', v.endpoint || v.apiEndpoint],
        ['failoverEndpoint', v.failoverEndpoint],
        ['spaceName', v.spaceName || v.name],
      ]) {
        if (!raw) continue
        if (typeof raw !== 'string') bad()
        if (key !== 'spaceName') {
          const url = new URL(raw.includes('://') ? raw : 'https://' + raw)
          if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) bad()
        }
        value[key] = raw
      }
      return value
    })
    const first = providers[0]
    for (const other of providers.slice(1)) {
      for (const key of ['spaceId', 'clientSecret', 'endpoint', 'failoverEndpoint']) {
        if (other[key] && first[key] && first[key] !== other[key]) bad()
        if (!first[key] && other[key]) first[key] = other[key]
      }
    }
    return first
  } catch {
    bad()
  }
}
export const validWx = (env) =>
  /^wx[0-9a-f]{16}$/.test(env.QX_CAMPUS_APPID || '') && env.QX_CAMPUS_APPID !== env.QX_TEST_APPID
export const validDcloud = (env) => /^__UNI__[a-zA-Z0-9_-]{4,40}$/.test(env.QX_DCLOUD_APPID || '')

export function validApplication(env, root = '.') {
  if (!validWx(env) || !validDcloud(env)) return false
  const demo = resolve(root, '.local/test-appid')
  return !existsSync(demo) || readFileSync(demo, 'utf8').trim() !== env.QX_CAMPUS_APPID
}
export function bindingMarker(env) {
  return createHash('sha256')
    .update(JSON.stringify([env.QX_CAMPUS_APPID, env.QX_DCLOUD_APPID, readSpace(env)]))
    .digest('hex')
}
// DCloud package.json keeps seven fields. Aliyun's console drops the final year field.
export function cloudReady(root = '.') {
  const read = (file) => JSON.parse(readFileSync(resolve(root, 'uniCloud-aliyun', file), 'utf8'))
  const checkTable = (name) => {
    const p = 'database/qx-' + name
    const { permission } = read(p + '.schema.json')
    const keys = read(p + '.index.json')
    return (
      ['create', 'read', 'count', 'update', 'delete'].every((k) => permission[k] === false) &&
      Array.isArray(keys) &&
      keys.length > 0
    )
  }
  const timer = (name) => {
    const app = read('cloudfunctions/' + name + '/package.json')
    const cfg = app['cloudfunction-config']
    const jobs = cfg.triggers
    return (
      app.main === 'index.obj.js' &&
      app.type === 'commonjs' &&
      ['Nodejs18', 'Nodejs20'].includes(cfg.runtime) &&
      Array.isArray(jobs) &&
      jobs.length === 1 &&
      jobs[0].type === 'timer' &&
      jobs[0].config === '0 * * * * * *' &&
      cfg.timeout >= 45 &&
      cfg.memorySize >= 256
    )
  }
  const check = (fn) => {
    try {
      return !!fn()
    } catch {
      return false
    }
  }
  return {
    daily: check(() => ['rooms', 'ops', 'mine', 'trails'].every((k) => checkTable('daily-' + k))),
    campus: check(() => ['pins', 'heads', 'evidence', 'commands', 'notices', 'audit'].every(checkTable)),
    timers: check(() => ['qx-campus', 'qx-daily'].every(timer)),
  }
}
