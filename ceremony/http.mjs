import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { check, isId, encode } from '../server/proof-core.mjs'
import { parseProofJSON } from '../server/parser.mjs'
import { isOrigin } from './chain.mjs'
import { timingSafeEqual } from 'node:crypto'

export function constant(a, b) {
  return (
    typeof a === 'string' &&
    typeof b === 'string' &&
    a.length > 0 &&
    Buffer.byteLength(a) === Buffer.byteLength(b) &&
    timingSafeEqual(Buffer.from(a), Buffer.from(b))
  )
}
export function publicHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, private')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; script-src 'self'; style-src 'self'; worker-src 'none'; object-src 'none'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
  )
}
export const send = (res, data, status = 200, name) => {
  if (res.headersSent) return
  if (name) {
    check(/^[a-z0-9-]{1,140}\.json$/.test(name), '文件名不合规')
    res.setHeader('Content-Disposition', 'attachment; filename="' + name + '"')
  }
  const content = encode(data)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': content.length,
  })
  res.end(content)
}
export function asset(res, name) {
  const files = {
    'site.css': 'text/css',
    'site.js': 'text/javascript',
    'index.html': 'text/html',
    'witness.html': 'text/html',
    'witness.js': 'text/javascript',
    'fern.jpg': 'image/jpeg',
    'mark.png': 'image/png',
  }
  check(Object.hasOwn(files, name), '未知静态资源')
  const src = name.endsWith('.png') || name.endsWith('.jpg') ? '../src/static/' : './web/'
  const data = readFileSync(new URL(src + name, import.meta.url))
  res.writeHead(200, { 'Content-Type': files[name] + '; charset=utf-8', 'Content-Length': data.length })
  res.end(data)
}
async function read(req, limit) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', '只接受 JSON 请求')
  check(!(Number(req.headers['content-length']) > limit), '请求过大')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    check(size <= limit, '请求过大')
    chunks.push(chunk)
  }
  try {
    return parseProofJSON(Buffer.concat(chunks))
  } catch {
    throw Error('输入必须是严格的 UTF-8 JSON，禁止重复字段和越界数字')
  }
}

export async function listen({ port = 0, origin, endpoint, limit = 1024 * 1024 }) {
  check(!origin || isOrigin(origin), '服务来源错误')
  let expected = origin
  const srv = createServer(
    { maxHeaderSize: 8192, headersTimeout: 10000, requestTimeout: 15000 },
    async (req, res) => {
      publicHeaders(res)
      try {
        // The office is always loopback-only. A TLS reverse proxy must preserve
        // the exact approved Host. No authority is derived from X-Forwarded-*.
        check(req.headers.host === new URL(expected).host, '请从已经登记的独立地址进入', 403)
        const readOnly = req.method === 'GET'
        check(readOnly || req.method === 'POST', '不允许的方法', 405)
        if (req.headers.origin && req.headers.origin !== expected) check(false, '禁止跨源请求', 403)
        if (!readOnly)
          check(
            !req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin',
            '拒绝跨站操作',
            403
          )
        check(req.url.startsWith('/') && !req.url.startsWith('//') && req.url.length <= 320, '路径无效')
        const u = new URL(req.url, expected)
        check(u.origin === expected, '路径来源无效')
        const body = readOnly ? null : await read(req, limit)
        const auth = req.headers.authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
        const result = await endpoint({
          path: u.pathname,
          url: u,
          body,
          auth,
          req,
          res,
          readOnly,
          origin: expected,
        })
        if (!res.headersSent) send(res, result ?? {})
      } catch (e) {
        if (res.headersSent || res.destroyed) {
          res.destroy()
          return
        }
        const status = [403, 404, 405, 409, 413, 429, 503].includes(e.code)
          ? e.code
          : e.code === 2
            ? 404
            : 400
        const privateError = e instanceof TypeError || e instanceof SyntaxError || typeof e.code === 'string'
        send(
          res,
          {
            error: privateError
              ? '请求格式错误或证据不完整，请查看受信端记录'
              : String(e.message || '材料无法核验').slice(0, 320),
          },
          status
        )
      }
    }
  )
  await new Promise((yes, no) => {
    srv.once('error', no)
    srv.listen(port, '127.0.0.1', () => {
      srv.off('error', no)
      yes()
    })
  })
  expected = origin || 'http://127.0.0.1:' + srv.address().port
  return {
    srv,
    origin: expected,
    close: () =>
      new Promise((resolve) => {
        srv.close(resolve)
        srv.closeAllConnections()
      }),
  }
}

export async function exchange(origin, path, body, { timeout = 8000, token, limit = 6 * 1024 * 1024 } = {}) {
  check(
    isOrigin(origin) && /^\/[a-zA-Z0-9\/-]+$/.test(path) && !path.includes('//'),
    '拒绝未知来源或不合规路径'
  )
  const headers = { Accept: 'application/json' }
  if (body) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = 'Bearer ' + token
  const res = await fetch(origin + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    body: body && JSON.stringify(body),
    headers,
    signal: AbortSignal.timeout(timeout),
  })
  check(res.headers.get('content-type')?.includes('application/json'), '对方未提供 JSON')
  const chunks = []
  let size = 0
  for await (const c of res.body) {
    size += c.length
    check(size <= limit, '对方返回资料过大')
    chunks.push(c)
  }
  const info = parseProofJSON(Buffer.concat(chunks))
  check(res.ok, typeof info.error === 'string' ? info.error : '外部服务尚不可用', res.status)
  return info
}
export function boardLink(origin) {
  const api = { archive: (rid, part) => exchange(origin, '/b/' + rid + '/' + part) }
  for (const action of [
    'register',
    'reserve',
    'statusNonce',
    'witness',
    'stop',
    'disclose',
    'progress',
    'beacon',
  ]) {
    api[action] = (rid, body) => {
      check(isId(rid), '资源编号不符')
      return exchange(origin, '/submit/' + rid + '/' + action, body)
    }
  }
  return api
}
