// Admission is independent of ticket assignment. No name, raw transfer credential,
// or phone number is written to a roster. A series uses the same eligibility list.
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
const fail = (message, kind = 'FORBIDDEN') => {
  throw Object.assign(Error(message), { kind })
}
const keyBytes = new TextEncoder()
async function keyFor(binding, series, initialize) {
  if (initialize) {
    const value = hex(crypto.getRandomValues(new Uint8Array(32)))
    await binding
      .prepare('INSERT INTO qx_gate_series (series,master) VALUES (?,?) ON CONFLICT(series) DO NOTHING')
      .bind(series, value)
      .run()
  }
  const row = await binding.prepare('SELECT master FROM qx_gate_series WHERE series=?').bind(series).first()
  if (!row) fail('本场尚未签发资格码，请联系发起人。')
  return crypto.subtle.importKey(
    'raw',
    keyBytes.encode(row.master),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
}
async function makeCode(key, series, serial) {
  const sig = await crypto.subtle.sign('HMAC', key, keyBytes.encode('qx-gate/v1/' + series + '/' + serial))
  const tag = hex(sig).slice(0, 20).toUpperCase()
  return String(serial).padStart(3, '0') + '-' + tag.match(/.{5}/g).join('-')
}
export async function enrolled(binding, series, owner) {
  return await binding
    .prepare('SELECT serial FROM qx_gate_claim WHERE series=? AND owner=?')
    .bind(series, owner)
    .first()
}
export async function admission(binding, room, owner, method, args) {
  if (!room.gate || room.phase !== 'open' || Date.now() >= room.close)
    fail('当前场次不接受新的资格登记。', 'CLOSED')
  const series = room.series
  if (method === 'listCodes') {
    if (room.role !== 'host') fail('仅发起人可管理资格码。')
    const master = await keyFor(binding, series, true)
    const used = await binding
      .prepare('SELECT serial FROM qx_gate_claim WHERE series=? ORDER BY serial')
      .bind(series)
      .all()
    const issued = new Set(used.results.map((x) => x.serial))
    const rows = await Promise.all(
      Array.from({ length: room.gate }, async (_, i) => ({
        serial: i + 1,
        used: issued.has(i + 1),
        code: issued.has(i + 1) ? '' : await makeCode(master, series, i + 1),
      }))
    )
    return { rows }
  }
  if (room.role === 'host') fail('发起人不能使用本场资格码。')
  const code = typeof args?.code === 'string' ? args.code.toUpperCase().replace(/[\s-]/g, '') : ''
  const serial = Number(code.slice(0, 3))
  if (!/^\d{3}[A-F0-9]{20}$/.test(code) || serial < 1 || serial > room.gate)
    fail('请核对完整资格码和活动编号。', 'INVALID_CODE')
  const master = await keyFor(binding, series, false)
  if ((await makeCode(master, series, serial)).replaceAll('-', '') !== code)
    fail('请核对完整资格码和活动编号。', 'INVALID_CODE')
  const at = Date.now()
  if (at >= room.close) fail('报名已截止。', 'CLOSED')
  // Both uniqueness constraints are enforced in one insert, even across devices.
  await binding
    .prepare(
      'INSERT INTO qx_gate_claim (series,serial,owner,claimed_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING'
    )
    .bind(series, serial, owner, at)
    .run()
  const own = await enrolled(binding, series, owner)
  if (!own) fail('该码已绑定另一个身份。本人换机请使用身份恢复码。', 'USED')
  if (own.serial !== serial) fail('此身份已绑定本系列的另一张资格码。', 'USED')
  return { ok: true }
}
