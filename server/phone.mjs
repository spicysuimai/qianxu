/**
 * Opt-in local device debugging. Never serve files, reuse the persistent app
 * DB or forward to a caller-selected network destination. HTTP is plaintext.
 */
import { createServer, request } from 'node:http'
import { isIPv4 } from 'node:net'
import { networkInterfaces } from 'node:os'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'
import { start } from './index.mjs'

const eventPath =
  /^\/api\/events\/[A-Za-z0-9]{6}(?:\/(?:receipt|proof|verify|join|withdraw|release|leave|cancel|dispute|advance|fill|demoRelease))?$/
const quickPath =
  /^\/api\/quicknet(?:\/(?:try|live)-[a-f0-9]{24}(?:\/(?:bundle|trust|receipt|beacon|reveal|draw|changes|partial|supplements))?)?$/
const fixedPaths = new Set([
  '/api/state',
  '/api/session',
  '/api/events',
  '/api/notices/read',
  '/api/verify',
  '/api/health',
])
const queryKeys = new Set(['download', 'tamper', 'part', 'stage'])
const hostOnly = '127.0.0.1'

function privateV4(value) {
  if (typeof value !== 'string' || !isIPv4(value)) return false
  const [a, b] = value.split('.').map(Number)
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

function subnet(address, mask) {
  const bytes = mask.split('.').map(Number)
  return address
    .split('.')
    .map((item, i) => Number(item) & bytes[i])
    .join('.')
}

function interfaceMask(ip) {
  if (!privateV4(ip)) throw new Error('请明确指定本机已配置的私网 IPv4 地址。')
  const nic = Object.values(networkInterfaces())
    .flat()
    .find(
      (info) =>
        info && !info.internal && info.family === 'IPv4' && info.address === ip && isIPv4(info.netmask)
    )
  if (!nic || nic.netmask === '0.0.0.0') throw new Error('没有与此私网地址匹配的本机网卡。')
  return nic.netmask
}

function refuse(res, status, code, message) {
  if (res.headersSent || res.destroyed) return
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', Connection: 'close' })
  res.end(JSON.stringify({ error: { code, message } }))
}

function permitted(path) {
  if (!path || path.length > 512 || path.includes('#')) return false
  const [name, params, extra] = path.split('?')
  if (extra !== undefined || (!fixedPaths.has(name) && !eventPath.test(name) && !quickPath.test(name)))
    return false
  const keys = new URLSearchParams(params)
  return [...keys].every(([key, value]) => queryKeys.has(key) && /^[a-z0-9]{1,24}$/.test(value))
}

function closeServer(server) {
  if (!server.listening) return Promise.resolve()
  return new Promise((resolve) => {
    server.close(resolve)
    server.closeAllConnections()
  })
}

function gate(options) {
  const { ip, mask, loopback, key, localPort, expired } = options
  const network = subnet(ip, mask)
  return function route(req, res) {
    res.setHeader('Cache-Control', 'no-store, private')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const peer = req.socket.remoteAddress
    const authority = ip + ':' + req.socket.localPort
    const onNetwork = loopback ? peer === hostOnly : privateV4(peer) && subnet(peer, mask) === network
    const origin = req.headers.origin
    // Never set Access-Control-Allow-Origin. The debug app uses native wx.request.
    if (
      !onNetwork ||
      req.headers.host !== authority ||
      (origin && origin !== 'http://' + authority && origin !== 'https://servicewechat.com')
    ) {
      return refuse(res, 403, 'PHONE_ORIGIN', '只接受同一隔离网段的设备调试请求。')
    }
    if (expired()) return refuse(res, 410, 'PHONE_EXPIRED', '本次配对已到期。')
    const supplied = req.headers['x-qx-pair']
    if (
      typeof supplied !== 'string' ||
      !/^[a-zA-Z0-9_-]{32}$/.test(supplied) ||
      !timingSafeEqual(key, Buffer.from(supplied))
    ) {
      return refuse(res, 401, 'PHONE_PAIR', '调试设备尚未配对或口令无效。')
    }
    if (
      !['GET', 'POST', 'HEAD'].includes(req.method) ||
      !permitted(req.url) ||
      (req.method === 'POST' && req.url.startsWith('/api/quicknet'))
    ) {
      return refuse(res, 404, 'PHONE_ROUTE', '此入口只提供演示接口。')
    }
    // Only the credential for this in-memory simulation may reach its own
    // loopback service. The pairing secret is never sent to that service.
    const headers = { 'x-qx-relay': '1' }
    for (const name of ['authorization', 'content-type', 'x-request-id']) {
      if (req.headers[name] !== undefined) headers[name] = req.headers[name]
    }
    const upstream = request(
      {
        host: hostOnly,
        port: localPort,
        agent: false,
        method: req.method,
        path: req.url,
        headers,
        timeout: 12_000,
      },
      (response) => {
        if (expired()) {
          response.destroy()
          return refuse(res, 410, 'PHONE_EXPIRED', '本次配对已到期。')
        }
        res.writeHead(response.statusCode, { 'Content-Type': 'application/json; charset=utf-8' })
        response.on('error', () => res.destroy())
        response.pipe(res)
      }
    )
    upstream.on('timeout', () => upstream.destroy())
    upstream.on('error', () => refuse(res, 502, 'PHONE_UNAVAILABLE', '临时调试服务不可用。'))
    req.on('error', () => upstream.destroy())
    res.on('close', () => upstream.destroy())
    req.pipe(upstream)
  }
}

// Pass only 127.0.0.1:0 for isolated tests. No caller-provided backend address,
// pair, fixtures or data directory is accepted.
export async function startPhone({ ip, port = 4321, minutes = 20, now = Date.now } = {}) {
  const loopback = ip === hostOnly && port === 0
  if (!loopback && (!Number.isInteger(port) || port < 1024 || port > 65535))
    throw new Error('调试端口须在 1024–65535 之间。')
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 30) throw new Error('有效期须为 1 至 30 分钟。')
  const mask = loopback ? '255.255.255.255' : interfaceMask(ip)
  const local = await start({ dataDir: ':memory:', host: hostOnly, port: 0 })
  const key = Buffer.from(randomBytes(24).toString('base64url'))
  const ttl = minutes * 60_000
  const expiresAt = now() + ttl
  const monotonicLimit = performance.now() + ttl
  const expired = () => now() >= expiresAt || performance.now() >= monotonicLimit
  const server = createServer(
    { maxHeaderSize: 16 * 1024, requestTimeout: 15_000, headersTimeout: 10_000 },
    gate({ ip, mask, loopback, key, localPort: local.address().port, expired })
  )
  server.maxConnections = 32
  server.on('connect', (_req, socket) => socket.destroy())
  server.on('upgrade', (_req, socket) => socket.destroy())
  server.on('clientError', (_error, socket) => socket.destroy())
  try {
    await new Promise((done, reject) => {
      server.once('error', reject)
      server.listen({ host: ip, port, exclusive: true }, () => {
        server.off('error', reject)
        done()
      })
    })
  } catch (error) {
    key.fill(0)
    await closeServer(local)
    throw error
  }
  let closing
  const close = () => {
    if (!closing) {
      clearTimeout(timer)
      key.fill(0)
      closing = Promise.all([closeServer(server), closeServer(local)]).then(() => undefined)
    }
    return closing
  }
  const timer = setTimeout(close, ttl)
  server.once('close', close)
  return { origin: 'http://' + ip + ':' + server.address().port, pair: key.toString(), expiresAt, close }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: { ip: { type: 'string' }, port: { type: 'string' }, minutes: { type: 'string' } },
  })
  if (values.ip === hostOnly || !values.ip)
    throw new Error('用法 node server/phone.mjs --ip 本机私网IPv4 [--port 4321] [--minutes 20]')
  const app = await startPhone({
    ip: values.ip,
    port: Number(values.port ?? 4321),
    minutes: Number(values.minutes ?? 20),
  })
  console.log('仅供隔离可信网络临时调试 · HTTP 明文 · 独立内存库')
  console.log('VITE_DEMO_ORIGIN=' + app.origin)
  console.log('本次配对口令（请勿转发或录屏） ' + app.pair)
  console.log('失效时间 ' + new Date(app.expiresAt).toLocaleString('zh-CN') + '，可用 Ctrl+C 提前结束。')
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, app.close)
}
