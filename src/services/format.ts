import type { Draw, Cover } from './types'
export const covers: Record<Cover, string[]> = {
  fern: ['Cyanotype', 'BOTANICAL STUDY', '蓝晒'],
  print: ['Ex Libris', 'WOODBLOCK PRINT', '木刻'],
  sea: ['Soundings', 'FIELD RECORDINGS', '海岸'],
}
export const pad = (n: number) => ('0' + n).slice(-2)
export function stamp(t: number, kind: 'time' | 'date' | 'full' | 'short' | 'ymd' | 'sec' = 'full') {
  if (!t) return '待确认'
  const d = new Date(t + 8 * 3600000),
    month = d.getUTCMonth() + 1,
    day = d.getUTCDate(),
    hh = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes())
  const md = month + '月' + day + '日'
  if (kind === 'date') return md
  if (kind === 'ymd') return d.getUTCFullYear() + '-' + pad(month) + '-' + pad(day)
  if (kind === 'time') return hh
  if (kind === 'short') return pad(month) + '.' + pad(day)
  return md + ' ' + hh + (kind === 'sec' ? ':' + pad(d.getUTCSeconds()) : '')
}
export const pct = (n: number | null, d = 2) => (n == null ? '待计算' : Number((100 * n).toFixed(d)) + '%')
export const short = (s?: string | null) =>
  s && s.length > 18 ? s.slice(0, 8) + '…' + s.slice(-8) : s || '待公布'
export const method = (e: Draw) => (e.mode === 'care' ? '未中补偿' : '等权抽签')
export const phase = (e: Draw) =>
  ({
    open: '报名中',
    review: '名单复核',
    sealed: '已封存',
    drawn: '已开奖',
    closed: '已结束',
    cancelled: '已取消',
    failed: '未成立',
  })[e.phase]
export const tierName = (k: string | null) =>
  (
    ({
      E: '等权抽签',
      N: '首次参与',
      R: '上次获席',
      S: '近期获席',
      M: '近期多次获席',
      P: '机会保持等权',
      L1: '未中一次',
      L2: '补偿申请 2 分',
      L3: '补偿申请 5 分',
      L4: '补偿申请 12 分',
      L5: '补偿申请 24 分',
      L6: '补偿申请 36 分',
    }) as Record<string, string>
  )[k || ''] || '截止后核定'
export const active = (e: Draw) => e.my && e.my.status !== 'withdrawn'
export function result(e: Draw) {
  if (['cancelled', 'failed'].includes(e.phase)) return phase(e)
  const a = e.my
  if (!a) return phase(e)
  return {
    joined: e.phase === 'open' ? '已报名' : phase(e),
    withdrawn: '已撤回',
    won: '已中签',
    promoted: '已递补中签',
    released: '已放弃',
    left: '已退出候补',
    waiting: e.phase === 'closed' ? '未获席位' : '候补第 ' + a.wait + ' 位',
  }[a.status]
}
export const idOf = (q?: Record<string, unknown>) =>
  String(q?.id || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 64)
