// Browser credentials are password-equivalent. They must only be sent over TLS.
// Persist an independently salted password verifier and a digest of each opaque session.
const encoder = new TextEncoder()
const hex = (array) => Array.from(new Uint8Array(array), (b) => b.toString(16).padStart(2, '0')).join('')
const random = (n) => hex(crypto.getRandomValues(new Uint8Array(n)))
const digest = async (text) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
const lifetime = 7 * 86400 * 1000
const fail = (errCode, errMsg) => ({ errCode, errMsg })
export const expired = () => fail('SESSION_EXPIRED', '登录已失效，请重新登录。')
async function verifier(password, salt) {
  const k = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  return hex(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: encoder.encode('qx-account/v1/' + salt), iterations: 100000, hash: 'SHA-256' },
      k,
      256
    )
  )
}
async function matches(a, b) {
  // WebCrypto comparison also works on the local test server.
  const key = await crypto.subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
  const tag = await crypto.subtle.sign('HMAC', key, encoder.encode(a))
  return crypto.subtle.verify('HMAC', key, tag, encoder.encode(b))
}
export async function authenticate(db, authorization) {
  const token = /^Bearer ([a-f0-9]{64})$/.exec(authorization || '')?.[1]
  if (!token) return null
  const hash = await digest('qx-session/v1/' + token)
  const account = await db
    .prepare(
      'SELECT s.uid, a.username, s.expires FROM qx_sessions s JOIN qx_accounts a ON a.uid=s.uid WHERE s.token_digest=? AND s.revoked=0 AND s.expires>? AND a.disabled=0'
    )
    .bind(hash, Date.now())
    .first()
  return account ? { ...account, hash } : null
}
export async function authAction(db, session, method, param, allowed, ip, guest) {
  const now = Date.now()
  if (method === 'logout') {
    if (session)
      await db
        .prepare('UPDATE qx_sessions SET revoked=? WHERE token_digest=? AND revoked=0')
        .bind(now, session.hash)
        .run()
    return { errCode: 0 }
  }
  if (method === 'current')
    return session ? { errCode: 0, username: session.username, expires: session.expires } : expired()
  if (
    session ||
    !['register', 'login'].includes(method) ||
    typeof param?.username !== 'string' ||
    typeof param?.credential !== 'string' ||
    Object.keys(param).sort().join() !== 'credential,username' ||
    !/^[a-z0-9_]{4,24}$/.test(param.username) ||
    !/^[a-f0-9]{64}$/.test(param.credential)
  ) {
    return fail('INVALID', '请输入有效的用户名和密码。')
  }
  const { username, credential } = param
  if (
    !(await allowed(db, 'auth-device/' + guest, 'auth', 10)) ||
    (ip && !(await allowed(db, 'auth-ip/' + ip, 'auth', 120))) ||
    !(await allowed(db, 'auth-name/' + username, 'auth', 10))
  )
    return fail('RATE_LIMIT', '尝试次数过多，请在一分钟后重试。')
  const registering = method === 'register'
  let user = registering
    ? null
    : await db
        .prepare('SELECT uid, salt, verifier, disabled FROM qx_accounts WHERE username=?')
        .bind(username)
        .first()
  const salt = user?.salt || random(16)
  const value = await verifier(credential, salt)
  const token = random(32)
  const tokenHash = await digest('qx-session/v1/' + token)
  const expires = now + lifetime
  const start = (uid) =>
    db
      .prepare('INSERT INTO qx_sessions (token_digest,uid,created,expires) VALUES (?,?,?,?)')
      .bind(tokenHash, uid, now, expires)
  if (registering) {
    const uid = random(32)
    try {
      await db.batch([
        db
          .prepare('INSERT INTO qx_accounts (uid,username,salt,verifier,created) VALUES (?,?,?,?,?)')
          .bind(uid, username, salt, value, now),
        start(uid),
      ])
    } catch (error) {
      if (await db.prepare('SELECT 1 AS found FROM qx_accounts WHERE username=?').bind(username).first())
        return fail('NAME_TAKEN', '这个用户名已注册，请登录或换一个名称。')
      throw error
    }
  } else {
    if (!(await matches(value, user?.verifier || '0'.repeat(64))) || !user || user.disabled)
      return fail('DENIED', '用户名或密码不正确。')
    await start(user.uid).run()
  }
  return { errCode: 0, username, expires, token }
}
