/** Disposable localhost QA for the two-mode client. No real WeChat accounts,
 * permanent storage, registry or production uniCloud configuration. */
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { resolve, join, extname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawn } from 'node:child_process'
import { CloudDouble } from '../tests/support/cloud.mjs'
import daily from '../uniCloud-aliyun/cloudfunctions/qx-daily/service.js'
const root = fileURLToPath(new URL('..', import.meta.url))
const read = (x) => readFileSync(resolve(root, x), 'utf8')
const local = '127.0.0.1'
const mime = {
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
}
function serveFolder(path, allow) {
  const base = resolve(root, path)
  const files = new Map()
  for (const name of readdirSync(base, { recursive: true })) {
    const url = '/' + name.replaceAll('\\', '/')
    if (allow(url) && mime[extname(name)]) files.set(url, readFileSync(join(base, name)))
  }
  return (url, res) => {
    const file = files.get(url)
    if (!file) return false
    res.setHeader('Content-Type', mime[extname(url)])
    res.end(file)
    return true
  }
}
function reply(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}
function html(res, value) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(value)
}
async function body(req) {
  const parts = []
  let n = 0
  for await (const b of req) {
    n += b.length
    if (n > 8192) throw Error('size')
    parts.push(b)
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'))
}
const frameClient = (token, main) =>
  '(' +
  function (session, parentURL) {
    // The H5 fixture build resolves this object instead of the uniCloud SDK.
    // Each origin is dedicated to a single synthetic user.
    localStorage.setItem('uni_id_token', session)
    window.fixtureCloud = {
      importObject: (name) =>
        new Proxy(
          {},
          {
            get:
              (_, method) =>
              async (...args) => {
                const response = await fetch('/__qa', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'X-Preview-Session': session },
                  body: JSON.stringify([name, method, args]),
                })
                if (!response.ok) throw Error('本机试用暂不可用')
                const r = await response.json()
                if (r.errCode) throw Object.assign(new Error(r.errMsg), { detail: r, code: r.errCode })
                if (method === 'create' && r.value?.role === 'host')
                  parent.postMessage({ room: r.value.id }, parentURL)
                return r
              },
          }
        ),
    }
    if (window === parent) {
      document.documentElement.style.borderTop = '4px solid #a3562b'
      document.title = '本机测试账号 · 签序'
      const note = document.createElement('a')
      note.href = parentURL
      note.textContent = '本机试用 · 返回双屏'
      note.style.cssText =
        'position:fixed;top:1px;left:50%;transform:translateX(-50%);padding:1px 10px;z-index:10000;color:#fff;background:#8a4831;border-radius:0 0 8px 8px;font:12px/18px sans-serif'
      addEventListener('DOMContentLoaded', () => document.body.append(note))
    }
  }.toString() +
  ')(' +
  JSON.stringify(token) +
  ',' +
  JSON.stringify(main) +
  ');'
const creating = (host, p, clock = Date.now) =>
  daily.create(
    host.db,
    host.user,
    {
      title: p.title,
      location: p.location || '',
      note: '本机试用，仅限测试账号',
      seats: 1,
      mode: 'equal',
      cover: p.cover || 'sea',
      period: 60,
      close: p.close,
      requestId: randomUUID(),
    },
    clock
  )
const act = (member, id, action = 'join', rev = 0, clock = Date.now) =>
  daily.act(member.db, member.user, { id, action, revision: rev, requestId: randomUUID() }, clock)

async function signedExample(host, members) {
  const sample = JSON.parse(read('tests/support/daily-round.json'))
  const target = 1692803367000 + (sample.round - 1) * 3000
  const early = () => target - 17 * 60000
  const { value: e } = await creating(
    host,
    { title: '周六羽毛球 · 双打练习', location: '风雨球馆 · 二号场', close: target - 120000 },
    early
  )
  for (const p of members) await act(p, e.id, 'join', 0, early)
  const at = () => target + 6
  const r = await daily.getRoom(host.db, host.user, e.id, at, async (n) => {
    if (n !== sample.round) throw Error('incorrect sample')
    return sample
  })
  const who = (t) => Number(t.slice(-3)) - 1
  await act(members[who(r.value.order[0])], e.id, 'release', 2, at)
  // Put the already promoted participant in the first preview frame.
  const first = who(r.value.order[1])
  ;[members[0], members[first]] = [members[first], members[0]]
  return e.id
}

export async function preview(port = 4329) {
  const dir = existsSync(resolve(root, 'preview-app/index.html'))
    ? 'preview-app'
    : '.local/campus-tests/unbound/h5'
  const client = read(dir + '/index.html')
  const assets = serveFolder(dir, (s) => s.startsWith('/static/') || s.startsWith('/assets/'))
  const photos = serveFolder(
    'docs/双模式',
    (s) => s.startsWith('/微信截图/') || s === '/界面预览.html' || s === '/截图清单.json'
  )
  const shell = read('scripts/product-preview.html')
  const db = new CloudDouble()
  const user = () => ({ db, user: { uid: randomUUID() }, token: randomUUID() })
  const host = user(),
    people = [user(), user(), user()]
  const example = await signedExample(host, people)
  const servers = [],
    secret = randomUUID()
  let rootURL = '',
    origins = [],
    timer,
    progressing = false,
    attempt = null
  const stop = async () => {
    clearInterval(timer)
    await Promise.all(
      servers.map(
        (s) =>
          new Promise((done) => {
            s.close(done)
            s.closeAllConnections()
          })
      )
    )
  }
  async function listen(port, person) {
    let origin = ''
    const s = createServer(async (req, res) => {
      try {
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        res.setHeader('Referrer-Policy', 'no-referrer')
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; base-uri 'none'; form-action 'none'; frame-src " +
            (person ? "'none'" : origins.join(' ') || "'none'") +
            '; frame-ancestors ' +
            (person ? rootURL : "'none'")
        )
        if ('http://' + req.headers.host !== origin) return reply(res, {}, 403)
        const path = decodeURIComponent((req.url || '/').split('?')[0])
        if (req.method === 'GET') {
          if (path === '/favicon.ico') {
            res.writeHead(204)
            return res.end()
          }
          if (person) {
            if (path === '/')
              return html(
                res,
                client.replace(
                  '</head>',
                  '<script>' + frameClient(person.token, rootURL) + '</script></head>'
                )
              )
            if (assets(path, res)) return
          } else {
            if (path === '/')
              return html(
                res,
                shell.replace('/*PREVIEW_CONFIG*/', JSON.stringify({ origins, example, secret }))
              )
            if (path === '/health')
              return reply(res, { name: 'qianxu-local-preview', version: '0.3.0', bound: false })
            if (path === '/witness') return html(res, read('docs/双模式/见证复核.html'))
            if (photos(path, res)) return
          }
        }
        if (
          req.method !== 'POST' ||
          req.headers.origin !== origin ||
          req.headers['x-preview-session'] !== (person?.token || secret) ||
          !/^application\/json\b/.test(req.headers['content-type'] || '')
        )
          return reply(res, {}, 403)
        if (!person && path === '/start') {
          // An active exercise can be opened again until the target round.
          if (!attempt || Date.now() >= attempt.until) {
            attempt = {
              until: Date.now() + 186000,
              promise: (async () => {
                const { value: e } = await creating(host, {
                  title: '星空夜谈 · 体验场',
                  location: '图书馆 · 露台',
                  cover: 'print',
                  close: Date.now() + 60000,
                })
                for (const p of people.slice(1)) await act(p, e.id)
                return { room: e.id, close: e.close, target: e.target }
              })(),
            }
          }
          return reply(res, await attempt.promise)
        }
        if (person && path === '/__qa') {
          const [name, method, args] = await body(req)
          if (!Array.isArray(args) || args.length > 2) return reply(res, {}, 400)
          const result = await daily.reply(async () => {
            const u = person.user
            if (name === 'qx-daily') {
              if (method === 'account') return daily.account(u)
              if (method === 'mine') return daily.mine(db, u, args[0])
              if (method === 'act') return daily.act(db, u, args[0])
              if (method === 'create') return daily.create(db, u, args[0])
              if (method === 'getRoom') return daily.getRoom(db, u, args[0])
              if (method === 'getProof') return daily.getProof(db, args[0])
            }
            if (name === 'qx-campus' && method === 'listPublic') return { rows: [], next: null }
            if (name === 'qx-campus')
              return { errCode: 'NOT_FOUND', errMsg: '试用环境未接入独立登记处，请使用核准机构的渠道。' }
            if (name === 'uni-id-co' && method === 'logout') return {}
            throw Error('unsupported operation')
          })
          return reply(res, result)
        }
        return reply(res, {}, 404)
      } catch {
        return reply(res, {}, 400)
      }
    })
    await new Promise((done, fail) => {
      s.once('error', fail)
      s.listen(port, local, done)
    })
    servers.push(s)
    origin = 'http://' + local + ':' + s.address().port
    return origin
  }
  try {
    rootURL = await listen(port)
    for (const u of [host, ...people]) origins.push(await listen(0, u))
    timer = setInterval(async () => {
      if (progressing) return
      progressing = true
      try {
        await daily.due(db)
      } catch {
        console.warn('本机试用将在下次检查时重试。')
      } finally {
        progressing = false
      }
    }, 4000)
    return { url: rootURL, stop }
  } catch (err) {
    await stop()
    throw err
  }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const open = (url) => {
    if (process.platform === 'win32' && process.argv.includes('--open')) {
      const child = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], {
        stdio: 'ignore',
        windowsHide: true,
      })
      child.on('error', () => console.log('浏览器打开 ' + url))
      child.unref()
    }
  }
  const port = Number(process.env.QX_PREVIEW_PORT || 4329)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('请设置有效的本机端口')
  try {
    const { url, stop } = await preview(port)
    console.log('签序 · 双模式本机试用 ' + url + '/')
    console.log('仅测试身份。退出服务后清空试用数据，不发布到微信。按 Ctrl+C 停止。')
    open(url)
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, async () => {
        await stop()
        process.exit(0)
      })
  } catch (e) {
    if (e.code !== 'EADDRINUSE') throw e
    const url = 'http://127.0.0.1:' + port
    const state = await fetch(url + '/health', { redirect: 'error', signal: AbortSignal.timeout(1100) })
      .then((r) => r.json())
      .catch(() => null)
    if (state?.name !== 'qianxu-local-preview' || state.version !== '0.3.0' || state.bound !== false)
      throw Error('端口已占用。请使用其他 QX_PREVIEW_PORT。')
    console.log('签序 · 本机试用已开启 ' + url)
    open(url)
  }
}
