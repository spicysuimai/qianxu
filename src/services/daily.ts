import { campusLogin, cloudCall, sessionToken, CampusError } from './campus'
import { nav, reason, requestKey } from './state'
import type { Cover } from './types'
export type Stage = 'open' | 'sealed' | 'drawn' | 'closed' | 'cancelled'
export type Choice = 'equal' | 'care'
export type Action = 'join' | 'withdraw' | 'release' | 'leave' | 'cancel' | 'redeem'
export type Form = {
  gate?: number
  title: string
  location: string
  note: string
  cover: Cover
  mode: Choice
  seats: number
  close: number
  period: number
  prev: string
}
type Ticket = {
  ticket: string
  status: 'joined' | 'withdrawn' | 'won' | 'promoted' | 'released' | 'waiting' | 'left'
  revision: number
  used: number
  at: number
  rank: number
  wait: number
  receipt: string
  rate: number | null
  misses: number
  tier: string
  pass: string
}
export type Room = {
  gate?: number
  authorized?: boolean
  protocol: 'daily-v1' | 'daily-v2'
  plannedSettle: number
  sealedAt: number
  seedCommit: string
  rosterHash: string
  seed?: string
  kind: 'daily'
  certified: false
  id: string
  title: string
  location: string
  note: string
  cover: Cover
  seats: number
  count: number
  issued: number
  mode: Choice
  series: string
  prev: string
  next: string
  phase: Stage
  role: 'visitor' | 'player' | 'host'
  close: number
  target: number
  settle: number
  now: number
  open: number
  reason: string
  rules: string
  seal: string
  orderHash: string
  round: number
  updated: number
  drawnAt: number
  version: number
  my: Ticket | null
  roster: { id: string; tier: string; probability: number }[]
  changes: { at: number; ticketId: string; promoted: string | null; action: 'leave' | 'release' }[]
  holders: string[]
  waiting: string[]
  checked: { ticket: string; at: number }[]
  order: string[]
  beacon: { round: number; chainHash: string; signature: string } | null
}
type Packet = { value: Room; replayed?: boolean }
export type Mine = { rows: Room[]; next: string | null }
export const dailyId = (id: string) => /^D[A-F0-9]{16}$/.test(id)
export const liveId = (id: string) => /^live-[a-f0-9]{24}$/.test(id)
export const stageText = (r: Room) =>
  ({
    open: '报名中',
    sealed: r.now >= r.target ? '等待原轮信标' : '名单已封存',
    drawn: '已开奖',
    closed: '已结束',
    cancelled: '已取消',
  })[r.phase]
export const modeText = (m: Choice) => (m === 'care' ? '未中补偿' : '等权抽签')
export function label(r: Room) {
  const t = r.my
  if (r.phase === 'cancelled' || !t) return stageText(r)
  if (t.used) return '已核销'
  return {
    joined: r.phase === 'open' ? '已报名' : stageText(r),
    withdrawn: '已撤回',
    won: '已中签',
    promoted: '已递补中签',
    released: '已放弃',
    waiting: r.phase === 'closed' ? '未获席位' : '候补第 ' + t.wait + ' 位',
    left: '已退出候补',
  }[t.status]
}
export function reach(value: string, verify = false) {
  const v = value.trim()
  if (liveId(v)) nav('quick', v)
  else if (dailyId(v.toUpperCase())) nav(verify ? 'verify' : 'event', v.toUpperCase())
  else throw Error('请填写完整的日常活动编号或以 live- 开头的见证编号。')
}
export const daily = <T>(method: string, ...args: unknown[]) => cloudCall<T>('qx-daily', method, ...args)
export async function room(id: string) {
  if (!dailyId(id)) throw Error('分享卡上的活动编号不完整，请重新打开原分享。')
  const r = (await daily<Packet>('getRoom', id)).value
  if (r.id !== id || r.kind !== 'daily' || r.certified !== false)
    throw Error('场次或保障方式不匹配，已暂停展示。')
  return r
}
export async function ensureAccount() {
  if (sessionToken()) return
  try {
    await campusLogin()
  } catch (e) {
    throw Error(reason(e))
  }
  if (!sessionToken()) throw Error('请重新登录后再试。')
}
export function roomShare(r?: Room) {
  return r
    ? {
        title: '【日常抽签】' + r.title + ' · ' + r.seats + ' 个名额',
        path: '/pages/event/index?id=' + r.id,
        imageUrl: '/static/' + r.cover + '.jpg',
      }
    : { title: '签序 · 发起一场抽签', path: '/pages/home/index', imageUrl: '/static/fern.jpg' }
}
export function stageTarget(close: number) {
  const base = 1692803367000
  const offset = Math.ceil((close + 120000 - base) / 3000)
  return { round: 1 + offset, target: base + offset * 3000 }
}
export const newRequest = () => requestKey() + '-' + requestKey()
export const retryable = (e: unknown) => e instanceof CampusError && ['RETRYABLE', 'NETWORK'].includes(e.code)
export function privacyPause() {
  return '当前为投屏模式，已隐藏本人票根与报名操作。'
}
export function pendingText(e: unknown) {
  return retryable(e) ? '尚未确认是否成功。请用原请求重试，系统会先查原记录。' : reason(e)
}

export async function accountScope() {
  return (await daily<{ scope: string }>('account')).scope
}
