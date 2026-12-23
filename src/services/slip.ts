import { proofReader } from './mobile-reader'
import { accountScope, liveId } from './daily'
import { sessionToken } from './campus'
export type LocalSlip = {
  id: string
  ticket: string
  at: number
  serial: number
  title: string
  act: 'join' | 'withdraw'
  raw: string
}
export type Anchor = {
  rid: string
  T: string
  registryKey?: string
  open: number
  close: number
  title: string
}
export function checkSlip(text: string, pin: Anchor): LocalSlip {
  const raw = text.trim()
  const reject = () => Error('凭条、场次或登记方签名不符。请从本场登记处重新复制。')
  if (!liveId(pin.rid) || raw.length > 600 || !raw.startsWith('QXS2.') || !pin.registryKey) throw reject()
  let data: any
  try {
    data = JSON.parse(raw.slice(5))
  } catch {
    throw reject()
  }
  if (!Array.isArray(data) || data.length !== 2 || 'QXS2.' + JSON.stringify(data) !== raw) throw reject()
  const [m, p] = data
  if (
    !Array.isArray(m) ||
    m.length !== 7 ||
    m[0] !== 'qx/slip/2' ||
    m[1] !== pin.rid ||
    m[2] !== pin.T ||
    typeof m[3] !== 'string' ||
    !/^QX-\d{3}$/.test(m[3]) ||
    m[3] < 'QX-001' ||
    m[3] > 'QX-300' ||
    !Number.isSafeInteger(m[4]) ||
    m[4] < 1 ||
    !Number.isSafeInteger(m[5]) ||
    m[5] < pin.open ||
    m[5] >= pin.close ||
    !['join', 'withdraw'].includes(m[6]) ||
    !Array.isArray(p) ||
    p.length !== 2 ||
    p[0] !== 'registry' ||
    !/^[a-f0-9]{128}$/.test(p[1])
  )
    throw reject()
  const api = proofReader()
  if (!api.checkEd(pin.registryKey, api.utf8(JSON.stringify(['qx/sign/2', 'registry', 'registry', m])), p[1]))
    throw reject()
  return { id: m[1], ticket: m[3], at: m[5], serial: m[4], act: m[6], raw, title: pin.title }
}
const storage = async () => 'qx:mobile:slip:' + (await accountScope())
const rows = (k: string): LocalSlip[] => {
  const items = uni.getStorageSync(k)
  return Array.isArray(items)
    ? items.filter((r) => r && typeof r.id === 'string' && liveId(r.id) && typeof r.raw === 'string')
    : []
}
export async function mySlips() {
  return sessionToken() ? rows(await storage()) : []
}
export async function saveSlip(s: LocalSlip) {
  const k = await storage(),
    list = rows(k),
    old = list.find((v) => v.id === s.id)
  if (
    old &&
    (old.ticket !== s.ticket || old.serial > s.serial || (old.serial === s.serial && old.raw !== s.raw))
  )
    throw Error('当前设备已有更晚的记录或另一张票，已保留原件。')
  uni.setStorageSync(k, [s, ...list.filter((r) => r.id !== s.id)])
}
export async function forgetSlip(id: string) {
  const k = await storage()
  uni.setStorageSync(
    k,
    rows(k).filter((r) => r.id !== id)
  )
}
