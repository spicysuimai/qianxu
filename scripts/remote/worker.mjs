import { authenticate, authAction, expired } from './auth.mjs'
import daily from './service.mjs'
import { DrawDB } from './db.mjs'
import { enrolled, admission } from './admission.mjs'
import { checkPage, html, css, app, evidence, logo, notices, rev } from './assets.mjs'
const assets = new Map([
  ['/', [html, 'text/html; charset=utf-8']],
  ['/index.html', [html, 'text/html; charset=utf-8']],
  ['/app-' + rev + '.js', [app, 'text/javascript; charset=utf-8']],
  ['/app-' + rev + '.css', [css, 'text/css; charset=utf-8']],
  ['/verify/', [checkPage, 'text/html; charset=utf-8']],
  ['/verify/index.html', [checkPage, 'text/html; charset=utf-8']],
  ['/witness', [evidence, 'text/html; charset=utf-8']],
  ['/notices.txt', [notices, 'text/plain; charset=utf-8']],
])
const baseHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Cache-Control': 'no-store',
}
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { ...baseHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  })
const invalid = (message = '请检查请求并重试。', status = 400) =>
  json({ errCode: 'INVALID', errMsg: message }, status)
const failure = () => json({ errCode: 'RETRYABLE', errMsg: '暂时未收到云端确认，请稍后重试原操作。' }, 503)
const textEncoder = new TextEncoder()
async function digest(value) {
  const hash = await crypto.subtle.digest('SHA-256', textEncoder.encode(value))
  return Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('')
}
async function readBody(request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > 8192) throw Error()
  const reader = request.body.getReader(),
    bytes = new Uint8Array(8192)
  let n = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    if (n + value.length > bytes.length) {
      await reader.cancel()
      throw Error()
    }
    bytes.set(value, n)
    n += value.length
  }
  const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, n)))
  if (
    !data ||
    Object.keys(data).sort().join() !== 'args,method,name' ||
    !Array.isArray(data.args) ||
    data.args.length > 1
  )
    throw Error()
  return data
}
async function allowed(binding, uid, action, limit = action === 'create' ? 8 : 50) {
  const bucket = Math.floor(Date.now() / 60000)
  const id = await digest('qx-cloud-limit/v1/' + uid + '/' + action)
  const row = await binding
    .prepare(
      'INSERT INTO qx_throttle (actor, slot, qty) VALUES (?, ?, 1) ON CONFLICT(actor) DO UPDATE SET qty=CASE WHEN slot=excluded.slot THEN qty+1 ELSE 1 END, slot=excluded.slot RETURNING qty'
    )
    .bind(id, bucket)
    .first()
  return row && row.qty <= limit
}
// Only our published H5 origin may call the API across origins. Authentication
// uses guest capabilities or validated sessions. Never accept a user-supplied uid.
const pagesOrigin = 'https://spicysuimai.github.io'
async function webRequest(request, env, ctx, url) {
  const fromPages = request.headers.get('Origin') === pagesOrigin
  if (!fromPages)
    return request.method === 'POST' ? rpc(request, env, ctx, url) : invalid('不支持的来源。', 403)
  const cors = {
    'Access-Control-Allow-Origin': pagesOrigin,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Content-Type, X-Qianxu-Device, Authorization',
    'Access-Control-Max-Age': '3600',
  }
  if (request.method === 'OPTIONS') {
    if (request.headers.get('Access-Control-Request-Method') !== 'POST')
      return invalid('不支持的请求方式。', 405)
    return new Response(null, { status: 204, headers: { ...baseHeaders, ...cors } })
  }
  const response = await rpc(request, env, ctx, url).catch(() => failure())
  const headers = new Headers(response.headers)
  for (const [k, v] of Object.entries(cors)) headers.set(k, v)
  return new Response(response.body, { status: response.status, headers })
}
async function rpc(request, env, ctx, url) {
  const origin = request.headers.get('Origin')
  if (
    origin !== pagesOrigin &&
    ((origin && origin !== url.origin) ||
      (request.headers.has('Sec-Fetch-Site') && request.headers.get('Sec-Fetch-Site') !== 'same-origin'))
  )
    return invalid('请在本网站直接打开活动。', 403)
  const key = request.headers.get('X-Qianxu-Device')
  if (
    !/^[a-f0-9]{64}$/.test(key || '') ||
    !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')
  )
    return invalid('本机身份未就绪，请刷新页面。', 403)
  let data
  try {
    data = await readBody(request)
  } catch {
    return invalid()
  }
  const { name, method, args } = data
  const param = args[0]
  const authorization = request.headers.get('Authorization')
  const session = authorization ? await authenticate(env.DB, authorization) : null
  if (authorization !== null && !session && !(name === 'qx-auth' && method === 'logout'))
    return json(expired())
  if (name === 'qx-auth')
    return json(
      await authAction(env.DB, session, method, param, allowed, request.headers.get('cf-connecting-ip'), key)
    )
  if (name === 'qx-campus')
    return method === 'listPublic'
      ? json({ errCode: 0, rows: [], next: null })
      : json({ errCode: 'NOT_FOUND', errMsg: '尚无外部登记机构核准此场，请核对独立公告。' })
  if (
    name !== 'qx-daily' ||
    !['create', 'act', 'account', 'getRoom', 'getProof', 'mine', 'listCodes', 'claimCode'].includes(method)
  )
    return invalid()
  const db = new DrawDB(env.DB)
  // Never accept uid, actor, host, clock, seed or winner fields.
  const who = { web: true, uid: session?.uid ?? (await digest('qx-site-device/v1/' + key)) }
  if (
    ['create', 'act', 'listCodes', 'claimCode'].includes(method) &&
    !(await allowed(env.DB, who.uid, method))
  )
    return invalid('操作过于频繁，请稍等一分钟再试。', 429)
  const result = await daily.reply(async () => {
    if (method === 'getRoom') {
      const packet = await daily.getRoom(db, who, param)
      if (packet.value.gate)
        packet.value.authorized = !!(await enrolled(env.DB, packet.value.series, who.uid))
      return packet
    }
    if (method === 'listCodes' || method === 'claimCode') {
      const { value } = await daily.getRoom(db, who, param?.id)
      return admission(env.DB, value, who.uid, method, param)
    }
    if (method === 'getProof') return daily.getProof(db, param)
    if (method === 'account') return daily.account(who)
    if (method === 'create') return daily.create(db, who, param)
    if (method === 'act') {
      if (param?.action === 'join') {
        const { value } = await daily.getRoom(db, who, param.id)
        if (value.gate && !(await enrolled(env.DB, value.series, who.uid))) {
          return { errCode: 'FORBIDDEN', errMsg: '本场需要先绑定个人资格码。' }
        }
      }
      const packet = await daily.act(db, who, param)
      if (packet.value.gate)
        packet.value.authorized = !!(await enrolled(env.DB, packet.value.series, who.uid))
      return packet
    }
    if (method === 'mine') return daily.mine(db, who, param)
  })
  // Also make progress for other due rooms when visitors return. Never choose a different round.
  if (method === 'mine' && !param?.after && ctx?.waitUntil) ctx.waitUntil(daily.due(db).catch(() => {}))
  return json(result)
}
// The scheduler can only wake the fixed queue. It accepts no activity, seed,
// caller clock or outcome. A DB lease coalesces simultaneous wake-ups.
async function pulse(env) {
  const started = Date.now()
  const lease = await env.DB.prepare(
    "INSERT INTO qx_pulse (id,started,finished,status) VALUES (1,?,0,'running') ON CONFLICT(id) DO UPDATE SET started=excluded.started,status='running' WHERE qx_pulse.started <= ? RETURNING started"
  )
    .bind(started, started - 45000)
    .first()
  if (!lease) return json({ ok: true, coalesced: true })
  const stats = await daily.due(new DrawDB(env.DB))
  const finished = Date.now()
  await env.DB.prepare('UPDATE qx_pulse SET finished=?,status=? WHERE id=1 AND started=?')
    .bind(finished, stats.failed ? 'retry' : 'ok', started)
    .run()
  return json({ ok: !stats.failed, finished }, stats.failed ? 503 : 200)
}
export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(pulse(env))
  },
  async fetch(request, env, ctx) {
    const url = new URL(request.url),
      path = url.pathname
    try {
      if (['POST', 'OPTIONS'].includes(request.method) && path === '/api/draw')
        return await webRequest(request, env, ctx, url)
      if (request.method === 'POST' && path === '/api/pulse' && !request.headers.has('Origin') && !url.search)
        return await pulse(env)
      if (!['GET', 'HEAD'].includes(request.method)) return invalid('不支持的请求方式。', 405)
      if (path === '/api/status') {
        const timer = await env.DB.prepare('SELECT finished,status FROM qx_pulse WHERE id=1').first()
        return json({ app: 'qianxu-web', version: rev, online: true, timer })
      }
      if (/^\/api\/public\/D[A-F0-9]{16}$/.test(path)) {
        const id = path.split('/').pop()
        const r = await daily.reply(() => daily.getProof(new DrawDB(env.DB), id))
        if (r.errCode) return json(r, 409)
        return new Response(request.method === 'HEAD' ? null : r.text, {
          headers: {
            ...baseHeaders,
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="' + id + '-public.json"',
          },
        })
      }
      if (path === '/favicon.ico')
        return new Response(
          Uint8Array.from(atob(logo), (c) => c.charCodeAt(0)),
          { headers: { 'Content-Type': 'image/png' } }
        )
      const content = assets.get(path)
      if (!content) return invalid('未找到页面。', 404)
      const headers = { ...baseHeaders, 'Content-Type': content[1] }
      if (path.startsWith('/app-')) headers['Cache-Control'] = 'public, max-age=31536000, immutable'
      if (content[1].startsWith('text/html')) {
        if (path.startsWith('/verify/'))
          headers['Content-Security-Policy'] =
            "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
        else
          headers['Content-Security-Policy'] =
            "default-src 'none'; script-src 'self'" +
            (path === '/witness' ? " 'unsafe-inline'" : '') +
            "; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
      }
      return new Response(request.method === 'HEAD' ? null : content[0], { headers })
    } catch {
      return failure()
    }
  },
}
