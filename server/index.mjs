import { createServer } from 'node:http'
import { realpath, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { extname, join, relative, resolve, isAbsolute, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { App } from './actions.mjs'
import { Store, Problem, check, fields } from './store.mjs'
import { seedExamples } from './fixtures.mjs'
import * as localProof from './proof.mjs'
import * as allocationEngine from './allocation.mjs'
import { boardPage } from './board.mjs'
import { publishedFile } from './archive.mjs'
import { fieldReader } from './field-reader.mjs'

const hostNames = new Set(['127.0.0.1', '[::1]', 'localhost'])
const tamperKinds = new Set([
  'ticket',
  'tier',
  'seed',
  'seats',
  'order',
  'beacon',
  'witness',
  'time',
  'changes',
])
const defaults = fileURLToPath(new URL('../dist/build/h5', import.meta.url))
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.webmanifest': 'application/manifest+json',
}

function reply(res, data, status = 200, attachment) {
  if (attachment) res.setHeader('Content-Disposition', 'attachment; filename="' + attachment + '"')
  const bytes = Buffer.from(JSON.stringify(data))
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': bytes.length })
  res.end(bytes)
}

function localRequest(req, res) {
  res.setHeader('Cache-Control', 'no-store, private')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Vary', 'Origin')
  const host = req.headers.host ?? ''
  check(
    /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/i.test(host),
    'LOCAL_ONLY',
    '演示服务仅支持本机访问。',
    403
  )
  const origin = req.headers.origin
  if (origin) {
    let allowed = false
    try {
      const url = new URL(origin)
      allowed =
        url.origin === origin &&
        ['http:', 'https:'].includes(url.protocol) &&
        (hostNames.has(url.hostname) || origin === 'https://servicewechat.com')
    } catch {}
    check(allowed, 'ORIGIN', '请从本地演示页打开。', 403)
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Request-Id')
    res.setHeader('Access-Control-Max-Age', '600')
  }
}

async function bodyJSON(req, limit) {
  const type = req.headers['content-type']?.split(';')[0].trim()
  check(!type || type === 'application/json', 'BAD_TYPE', '请使用 JSON 格式提交。', 415)
  const parts = []
  let size = 0
  for await (const part of req) {
    size += part.length
    check(size <= limit, 'TOO_LARGE', '文件或请求过大。', 413)
    parts.push(part)
  }
  if (!size) return {}
  let value
  try {
    value = localProof.parseProofJSON(Buffer.concat(parts))
  } catch {
    throw new Problem(400, 'INVALID_JSON', '无法读取 JSON，请重新选择原始凭证。')
  }
  check(value && typeof value === 'object' && !Array.isArray(value), 'INVALID_JSON', '需要 JSON 对象。', 400)
  if (req.headers['x-request-id'] && !Object.hasOwn(value, 'requestId'))
    value.requestId = req.headers['x-request-id']
  return value
}

function contains(root, candidate) {
  const path = relative(root, candidate)
  return !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)
}

async function staticAsset(req, res, pathname, dir) {
  check(['GET', 'HEAD'].includes(req.method), 'METHOD', '页面只允许读取。', 405)
  let path
  try {
    path = decodeURIComponent(pathname)
  } catch {}
  check(
    path?.startsWith('/') && !/[\\:\0]/.test(path) && !path.split('/').some((p) => p.startsWith('.')),
    'NOT_FOUND',
    '找不到这个页面。',
    404
  )
  const root = await realpath(dir).catch(() => null)
  check(root, 'NO_BUILD', '本地服务运行中。请先构建 H5 页面。', 404)
  const name = path === '/' || !extname(path) ? 'index.html' : path.slice(1)
  const target = await realpath(join(root, name)).catch(() => null)
  const type = target && contentTypes[extname(target).toLowerCase()]
  check(type && contains(root, target), 'NOT_FOUND', '找不到这个资源。', 404)
  const info = await stat(target)
  check(info.isFile(), 'NOT_FOUND', '找不到这个资源。', 404)
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': 'no-cache' })
  if (req.method === 'HEAD') return res.end()
  const stream = createReadStream(target)
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

function verify(app, bundle) {
  try {
    return app.proof.verify(bundle)
  } catch {
    throw new Problem(400, 'BAD_PROOF', '文件格式、大小或协议版本不支持。')
  }
}

async function dispatch(app, dir, req, res) {
  localRequest(req, res)
  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    return res.end()
  }
  check(req.url.startsWith('/') && !req.url.startsWith('//'), 'BAD_PATH', '路径无效。', 400)
  const url = new URL(req.url, 'http://localhost')
  const path = url.pathname
  const read = req.method === 'GET' || req.method === 'HEAD'
  if (!path.startsWith('/api/') && !path.startsWith('/registry/')) return staticAsset(req, res, path, dir)
  check(read || req.method === 'POST', 'METHOD', '不支持的请求方式。', 405)
  const body = read ? null : await bodyJSON(req, path === '/api/verify' ? 2 * 1024 * 1024 : 16 * 1024)
  const now = app.clock()
  if (path === '/api/session' && !read) {
    fields(body, ['identity'])
    return reply(res, app.db.session(body.identity, now))
  }
  if (path === '/api/health' && read) return reply(res, { demo: true, ok: true, version: '0.2.0', now })
  if (path === '/api/quicknet' || path.startsWith('/api/quicknet/')) {
    const output = await app.publicReader.query(req, path, body)
    return reply(res, output.value, 200, output.download)
  }
  const actor = app.db.identity(req.headers.authorization, now)
  if (path === '/api/verify' && !read) {
    fields(body, ['bundle'])
    check(
      body.bundle && typeof body.bundle === 'object' && !Array.isArray(body.bundle),
      'BAD_PROOF',
      '请提交公开凭证包。',
      400
    )
    return reply(res, verify(app, body.bundle))
  }
  if (path === '/api/events' && !read) return reply(res, app.command(actor, null, 'publish', body), 201)
  if (path === '/api/notices/read' && !read) {
    check(actor !== 'guest', 'LOGIN_REQUIRED', '请选择演示身份。', 401)
    app.db.run('UPDATE notices SET seen=1 WHERE actor=?', actor)
    return reply(res, { notices: app.db.notices(actor) })
  }
  app.due(now)
  if (path === '/api/state' && read) return reply(res, app.state(actor, now))
  const route = /^\/(api\/events|registry)\/([a-zA-Z0-9]{6})(?:\/([a-zA-Z]+))?$/.exec(path)
  check(route, 'NOT_FOUND', '没有这个接口或场次，请检查活动编号。', 404)
  const id = route[2].toUpperCase(),
    action = route[3]
  if (route[1] === 'registry') {
    check(read && !action, 'NOT_FOUND', '登记簿页面只允许读取。', 404)
    const e = app.db.get(id)
    const page = boardPage(
      app.view(e, 'guest', now),
      app.db.all('SELECT revision,stage,at_ms AS at FROM board WHERE id=? ORDER BY revision', id)
    )
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    })
    return res.end(page)
  }
  if (!read) return reply(res, app.command(actor, id, action, body))
  const download = url.searchParams.get('download') === '1'
  if (!action) return reply(res, app.view(app.db.get(id), actor, now))
  if (action === 'receipt')
    return reply(res, app.receipt(id, actor), 200, download && id + '-private-receipt.json')
  if (action === 'verify' || action === 'proof') {
    const stage = url.searchParams.get('stage')
    check(
      !stage || ['open', 'sealed', 'drawn', 'closed', 'failed', 'cancelled'].includes(stage),
      'BAD_STAGE',
      '不存在该存档阶段。',
      400
    )
    const bundle = app.db.proof(id, stage)
    if (action === 'proof') {
      const file = publishedFile(url, id, bundle)
      return reply(res, file.value, 200, file.download)
    }
    const kind = url.searchParams.get('tamper')
    if (!kind) return reply(res, verify(app, bundle))
    check(tamperKinds.has(kind), 'BAD_EXPERIMENT', '未提供这种副本实验。', 400)
    check(bundle.draw, 'NOT_DRAWN', '开奖后才可以做副本实验。')
    return reply(res, verify(app, app.proof.tamperProof(bundle, kind)))
  }
  throw new Problem(404, 'NOT_FOUND', '没有这个接口。')
}

export async function start(options = {}) {
  const {
    port = 4318,
    host = '127.0.0.1',
    staticDir = defaults,
    dataDir = resolve(process.env.QX_HOME || '.local/demo'),
    allocation = allocationEngine,
    proof = localProof,
    clock = Date.now,
    fixtures = true,
    scheduler = true,
  } = options
  if (!['127.0.0.1', '::1', 'localhost'].includes(host))
    throw new Error('仅支持环回地址，不能将演示身份暴露给局域网。')
  if (dataDir !== ':memory:' && contains(resolve(staticDir), resolve(dataDir)))
    throw new Error('数据目录不能放在公开静态目录内。')
  const db = new Store(dataDir)
  try {
    const app = new App(db, proof, allocation, clock, fixtures ? seedExamples : null)
    app.publicReader = fieldReader({
      directory: options.trialDirectory,
      trustDir: options.trustDir,
      enableTrial: options.enableTrial ?? false,
    })
    app.due()
    const server = createServer(
      { maxHeaderSize: 16 * 1024, requestTimeout: 15_000, headersTimeout: 10_000 },
      (req, res) => {
        dispatch(app, staticDir, req, res).catch((error) => {
          if (res.headersSent || res.destroyed) {
            res.destroy()
            return
          }
          const known = error instanceof Problem
          if (!known)
            console.error(
              '[签序] 服务端错误',
              error.name,
              error.code ?? '',
              error.stack?.split('\n')[1]?.trim()
            )
          reply(
            res,
            {
              error: known
                ? { code: error.code, message: error.message }
                : { code: 'INTERNAL', message: '演示服务遇到异常。已保留原始记录，请刷新核对。' },
            },
            known ? error.status : 500
          )
        })
      }
    )
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(port, host, () => {
        server.off('error', reject)
        resolve()
      })
    })
    const timer =
      scheduler &&
      setInterval(() => {
        try {
          app.due()
        } catch (error) {
          console.error('[签序] 状态同步待重试', error.code ?? error.name)
        }
      }, 1000)
    if (timer) timer.unref()
    server.once('close', () => {
      if (timer) clearInterval(timer)
      db.close()
    })
    return server
  } catch (error) {
    db.close()
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await start({ port: Number(process.env.PORT ?? 4318) })
  console.log('签序 · 仅本地演示 http://127.0.0.1:' + server.address().port)
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close())
}
