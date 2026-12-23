import { scanInvite } from './scan.mjs'
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js'
import level from 'qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel.js'
const key = 'qx-web:browser:v1'
const base = new URL('./', location.href)
const api =
  location.origin === 'https://spicysuimai.github.io'
    ? 'https://qianxu-draw.satinyfjord.chatgpt.site/api/draw'
    : '/api/draw'
const randomKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, '0')).join('')
const valid = (s) => /^[a-f0-9]{64}$/.test(s || '')
function identity() {
  let secret = localStorage.getItem(key)
  if (!valid(secret)) {
    secret = randomKey()
    localStorage.setItem(key, secret)
  }
  if (localStorage.getItem(key) !== secret) throw Error('浏览器未启用本地存储')
  return secret
}
function blocked() {
  const root = document.getElementById('app')
  const box = document.createElement('div')
  box.textContent = '请允许浏览器保存本站数据，再刷新页面。报名凭据只保存在当前浏览器，请勿清除。'
  box.style.cssText = 'margin:10vh auto;max-width:420px;padding:24px;color:#094f4b;font:17px/1.8 sans-serif'
  root.replaceChildren(box)
}
try {
  const secret = identity()
  const sessionKey = 'qx:account:v1'
  let current
  try {
    current = JSON.parse(localStorage.getItem(sessionKey))
  } catch {}
  if (
    !current ||
    !valid(current.token) ||
    !/^[a-z0-9_]{4,24}$/.test(current.username) ||
    !Number.isSafeInteger(current.expires) ||
    current.expires <= Date.now()
  ) {
    localStorage.removeItem(sessionKey)
    current = null
  }
  const unchanged = () =>
    localStorage.getItem(key) === secret &&
    localStorage.getItem(sessionKey) === (current ? JSON.stringify(current) : null)
  const headers = () => ({
    'Content-Type': 'application/json',
    'X-Qianxu-Device': secret,
    ...(current ? { Authorization: 'Bearer ' + current.token } : {}),
  })
  function invalidate() {
    if (unchanged()) localStorage.removeItem(sessionKey)
    location.reload()
  }
  async function auth(method, user = '', password = '') {
    if (!unchanged()) throw Error('身份已切换，请刷新重试。')
    const username = user.trim().toLowerCase()
    const args = []
    if (method !== 'logout') {
      if (current) throw Error('请先退出当前账号。')
      if (!/^[a-z0-9_]{4,24}$/.test(username)) throw Error('用户名须为 4–24 位英文字母、数字或下划线。')
      if (password.length < 10 || password.length > 64) throw Error('密码长度应为 10–64 位。')
      const enc = new TextEncoder()
      const pw = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
      const bytes = await crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: enc.encode('qx-browser-login/v1/' + username),
          iterations: 600000,
          hash: 'SHA-256',
        },
        pw,
        256
      )
      const credential = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
      args.push({ username, credential })
    }
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), 20000)
    let result
    try {
      const res = await fetch(api, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        headers: headers(),
        body: JSON.stringify({ name: 'qx-auth', method, args }),
        signal: ctrl.signal,
      })
      result = await res.json()
    } catch {
      if (method === 'logout') return invalidate()
      throw Error('暂时无法确认，请检查网络后再试。若刚注册，可尝试直接登录。')
    } finally {
      clearTimeout(timer)
    }
    if (!unchanged()) throw Error('身份已变更，请刷新。')
    if (method === 'logout') return invalidate()
    if (result.errCode !== 0) throw Error(result.errMsg || '登录服务暂时不可用，请稍后再试。')
    if (!valid(result.token) || result.username !== username || !Number.isSafeInteger(result.expires))
      throw Error('未能确认登录，请重试。')
    localStorage.setItem(
      sessionKey,
      JSON.stringify({ username, token: result.token, expires: result.expires })
    )
    location.reload()
  }
  window.qxAuth = Object.freeze({
    name: current?.username || '',
    register: (u, p) => auth('register', u, p),
    login: (u, p) => auth('login', u, p),
    logout: () => auth('logout'),
  })
  // The app uses this marker only to detect profile changes. The device capability
  // never appears in a shared path, QR code, exported record or error.
  localStorage.setItem(
    'qx_web_active',
    current ? 'account-' + current.username : 'browser-' + secret.slice(0, 10)
  )
  addEventListener('storage', (event) => {
    if ((event.key === null || event.key === key || event.key === sessionKey) && !unchanged())
      location.reload()
  })
  // Only an explicit user action in the private identity panel reveals a backup.
  // Transfer credentials are never placed on the clipboard automatically or sent via URL.
  const previous = key + ':last'
  const fingerprint = async (id) =>
    Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('qx-restore/v1/' + id))),
      (x) => x.toString(16).padStart(2, '0')
    )
      .join('')
      .slice(0, 10)
  const encode = async (id) =>
    'QX1-' +
    (id + (await fingerprint(id)))
      .toUpperCase()
      .match(/.{1,8}/g)
      .join('-')
  function replace(next) {
    if (localStorage.getItem(key) !== secret || !valid(next)) throw Error('身份已变化，请刷新页面。')
    if (next === secret) throw Error('当前已经是这个身份。')
    localStorage.setItem(previous, secret)
    localStorage.setItem(key, next)
    location.reload()
  }
  if (!current)
    window.qxIdentity = {
      marker: () => fingerprint(secret),
      backup: () => encode(secret),
      restore: async (text) => {
        const token = text.toLowerCase().replace(/[\s-]/g, '')
        const id = token.slice(3, 67)
        if (!/^qx1[a-f0-9]{74}$/.test(token) || token.slice(67) !== (await fingerprint(id)))
          throw Error('恢复码不完整或校验失败，请从原设备重新复制。')
        replace(id)
      },
      previous: () => valid(localStorage.getItem(previous)),
      undo: () => replace(localStorage.getItem(previous)),
    }
  window.webCloud = {
    importObject(name) {
      return new Proxy(
        {},
        {
          get(_, method) {
            if (typeof method !== 'string' || method === 'then') return undefined
            return async (...args) => {
              if (!unchanged()) throw Error('身份已变更，请刷新页面')
              const controller = new AbortController()
              const timer = setTimeout(() => controller.abort(), 25000)
              try {
                const response = await fetch(api, {
                  method: 'POST',
                  credentials: 'omit',
                  redirect: 'error',
                  cache: 'no-store',
                  headers: headers(),
                  body: JSON.stringify({ name, method, args }),
                  signal: controller.signal,
                })
                const r = await response.json()
                if (!unchanged()) throw Error('身份已变更，请刷新页面')
                if (!r || !Object.hasOwn(r, 'errCode')) throw Error('服务暂不可用')
                if (current && r.errCode === 'SESSION_EXPIRED') invalidate()
                return r
              } finally {
                clearTimeout(timer)
              }
            }
          },
        }
      )
    },
  }
  let qrId = '',
    qrURL = ''
  window.qxQR = (id) => {
    if (!/^D[A-F0-9]{16}$/.test(id)) return ''
    if (id === qrId) return qrURL
    const qr = new QRCode(0, level.M)
    qr.addData(base.href + '#/pages/event/index?id=' + id)
    qr.make()
    const n = qr.getModuleCount(),
      size = n + 8
    let d = ''
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += 'M' + (x + 4) + ' ' + (y + 4) + 'h1v1h-1z'
    qrId = id
    qrURL =
      'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          size * 6 +
          '" height="' +
          size * 6 +
          '" viewBox="0 0 ' +
          size +
          ' ' +
          size +
          '" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="' +
          d +
          '" fill="#092e2c"/></svg>'
      )
    return qrURL
  }
  window.qxScan = scanInvite
  window.__qxReady = true
} catch {
  blocked()
}
