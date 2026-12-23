export type User = {
  id: 'student' | 'peer' | 'host' | 'guest'
  name: string
  role: 'student' | 'host' | 'guest'
}
export type Draw = {
  id: string
  title: string
  cover: 'fern' | 'print' | 'sea'
  location: string
  description: string
  host: string
  mode: 'equal' | 'care'
  series: string
  seats: number
  count: number
  capacity: 300
  issued: number
  version: number
  phase: 'open' | 'review' | 'sealed' | 'drawn' | 'closed' | 'cancelled' | 'failed'
  open: number
  close: number
  review: number
  bind: number
  plan: number
  targetAt: number
  settle: number
  start: number
  now: number
  round: number
  commitment: string
  sealHash: string | null
  witnesses: number
  demo: true
  mine: boolean
  canManage: boolean
  my: null | {
    ticketId: string
    tier: string | null
    status: 'joined' | 'withdrawn' | 'won' | 'waiting' | 'promoted' | 'released' | 'left'
    rank: number | null
    wait: number | null
    receipt: string
    joinedAt: number
    probability: number | null
    misses: number
    firstTime: boolean
    candidates: { regular: string; scarce: string }
  }
  // 以下只在详情与写动作返回，票号 QX-001 起，排名和候补序号从 1 起。概率是 0 到 1 的比值
  reviewRoster: { ticketId: string; tier: string; probability: null }[]
  reviewNote: string | null
  roster: { ticketId: string; tier: string; probability: number | null }[] // 封存前为空
  order: string[]
  holders: string[]
  waiting: string[] // 原始全序、当前席位、当前候补
  changes: { at: number; action: 'release' | 'leave'; ticketId: string; promoted: string | null }[]
  timeline: { at: number; title: string; detail: string }[]
  disputes: {
    id: string
    status: 'pending' | 'resolved'
    at: number
    reason: string
    answer: string | null
  }[] // 仅本人
  cancellation: string | null
  seed: string | null // 原文仅开奖后
  actions: string[] // 本身份此时可用的动作名
}
export type Notice = { id: string; eventId: string; title: string; detail: string; at: number; read: boolean }
export type Create = {
  title: string
  location: string
  description?: string
  cover?: 'fern' | 'print' | 'sea'
  seats: number
  mode?: 'equal' | 'care'
  requestId?: string
  close?: number
  start?: number
  settle?: number
  plan?: number
  simulants?: number // 默认 0，0–298
}
export type Verify = {
  ok: boolean
  summary: string
  code: number
  steps: {
    title: string
    status: string
    summary: string
    details: { label: string; value: string | number }[]
  }[]
  replay?: {
    intervals: {
      ticketId: string
      tier: string
      fraction: string
      left: string
      right: string
      width: string
      point: string | null
    }[]
    pool: string[]
    points: string[]
    K: string
    G: string
    F: string
    S: string
    C: string
    U: string
    D: string
    J: string
    round: number
  }
  order: string[]
  changes?: { status: string; summary: string; asOf: number; seq: number; final: boolean }
}

export type Identity = User['id']
export type Snapshot = { events: Draw[]; notices: Notice[]; user: User; now: number }
export type Cover = Draw['cover']
