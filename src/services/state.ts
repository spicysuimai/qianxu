import { computed, reactive, ref } from 'vue'
import type { Draw, User, Identity, Snapshot, Notice } from './types'
import { onShow, onHide, onUnload, onPullDownRefresh } from '@dcloudio/uni-app'
// #ifdef MP-WEIXIN
declare const wx: {
  env: { USER_DATA_PATH: string }
  shareFileMessage?: (o: { filePath: string; fail: () => void }) => void
}
// #endif
const guest: User = { id: 'guest', name: '访客', role: 'guest' }
const read = (k: string) => uni.getStorageSync('qx3:' + k)
export function keep(k: string, v: unknown) {
  uni.setStorageSync('qx3:' + k, v)
}
export const prefs = reactive({
  scale: Number(read('scale')) || 1,
  reduce: !!read('reduce'),
  project: !!read('project'),
  top: 0,
  tab: 0,
})
export const styleKey = computed(() =>
  [prefs.reduce ? 'reduce' : '', prefs.scale > 1 ? 'large' : '', prefs.scale === 2 ? 'extra' : ''].join(' ')
)
export const styleVars = computed(() => '--scale:' + prefs.scale + ';--safe:' + prefs.top + 'px')
export function initWindow() {
  // #ifdef MP-WEIXIN
  const box = uni.getMenuButtonBoundingClientRect()
  prefs.top = box.bottom + 5
  // #endif
}
export function setting(k: 'reduce' | 'project' | 'scale', v: boolean | number) {
  if (k === 'scale') prefs.scale = Number(v)
  else prefs[k] = !!v
  keep(k, v)
}
export const app = reactive({
  user: guest,
  events: [] as Draw[],
  notices: [] as Notice[],
  ready: false,
  synced: 0,
  error: '',
  epoch: 0,
})
let token = String(read('session') || '')
let origin = ''
const debugHeaders: Record<string, string> = {}
// #ifdef MP-WEIXIN
if (import.meta.env.VITE_QX_CLOUD !== '1') {
  origin = import.meta.env.VITE_DEMO_ORIGIN || 'http://127.0.0.1:4318'
  if (import.meta.env.VITE_DEMO_PAIR) debugHeaders['X-QX-Pair'] = import.meta.env.VITE_DEMO_PAIR
}
// #endif
export const msg = (title: string) => uni.showToast({ title, icon: 'none', duration: 1900 })
export const copy = (data: string) =>
  uni.setClipboardData({ data, fail: () => msg('无法复制，请长按选择文字') })
export const requestKey = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
export const reason = (e: unknown) => (e instanceof Error ? e.message : '更新失败，请稍后重试')
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message)
  }
}
export function api<T>(path: string, body?: object) {
  if (import.meta.env.VITE_QX_CLOUD === '1')
    return Promise.reject<T>(new ApiError('NO_SIMULATION', '校园版未启用本机演示。'))
  const epoch = app.epoch
  return new Promise<T>((resolve, reject) =>
    uni.request({
      url: origin + '/api/' + path,
      method: body ? 'POST' : 'GET',
      data: body as any,
      timeout: 12500,
      header: { ...debugHeaders, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      success(r) {
        if (epoch !== app.epoch) return reject(new ApiError('STALE', '身份已切换，请重新查看'))
        const val = r.data as any
        if (r.statusCode === 401 && val?.error?.code === 'UNAUTHORIZED') {
          token = ''
          keep('session', '')
          app.epoch++
          Object.assign(app, { user: guest, events: [], notices: [], ready: false, synced: 0 })
          if (!body) {
            msg('演示会话过期，已切回访客')
            api<T>(path).then(resolve, reject)
            return
          }
        }
        if (r.statusCode < 200 || r.statusCode >= 300 || typeof val !== 'object' || !val) {
          reject(new ApiError(val?.error?.code || 'BAD', val?.error?.message || '暂时无法取得有效数据'))
        } else resolve(val)
      },
      fail() {
        reject(new ApiError('NETWORK', '暂时无法连接登记服务，请检查网络后重新核对'))
      },
    })
  )
}
export async function login(id: Identity) {
  const { token: t, user } = await api<{ token: string; user: User }>('session', { identity: id })
  app.epoch++
  app.events = []
  app.notices = []
  app.ready = false
  app.user = user
  app.synced = 0
  token = t || ''
  keep('session', token)
  keep('known', true)
}
let init: Promise<void> | undefined
export async function ensureSession() {
  if (!read('known')) {
    if (!init)
      init = login('student').finally(() => {
        init = undefined
      })
    await init
  }
}
let seq = 0
export async function reload() {
  const n = ++seq
  try {
    await ensureSession()
    const r = await api<Snapshot>('state')
    if (n !== seq) return
    Object.assign(app, {
      events: r.events,
      notices: r.notices,
      user: r.user,
      ready: true,
      error: '',
      synced: Date.now(),
    })
  } catch (e) {
    if (n !== seq) return
    if (e instanceof ApiError && e.code === 'STALE') return
    app.error = reason(e)
    throw e
  }
}
export function useRefresh(refresh: () => Promise<void>, interval = 18000) {
  const slow = ref(false),
    busy = ref(false),
    err = ref('')
  let timer: ReturnType<typeof setInterval> | undefined,
    active = 0
  async function update() {
    const id = ++active
    busy.value = true
    const delay = setTimeout(() => {
      if (id === active) slow.value = true
    }, 5000)
    try {
      await refresh()
      if (id === active) err.value = ''
    } catch (e) {
      if (id === active) err.value = reason(e)
    } finally {
      clearTimeout(delay)
      if (id === active) {
        slow.value = false
        busy.value = false
      }
    }
  }
  function stop() {
    clearInterval(timer)
  }
  // pages.json enables the native gesture only for home, ticket and verification.
  // Always end the indicator, including a failed fetch or a cancelled navigation.
  onPullDownRefresh(async () => {
    try {
      if (!busy.value) await update()
    } finally {
      uni.stopPullDownRefresh()
    }
  })
  onShow(() => {
    stop()
    void update()
    if (interval)
      timer = setInterval(() => {
        if (!busy.value) void update()
      }, interval)
  })
  onHide(stop)
  onUnload(() => {
    stop()
    active++
  })
  return { err, slow, busy, update }
}
export const nav = (p: string, id = '', extra = '') => {
  const path = '/pages/' + p + '/index' + (id ? '?id=' + encodeURIComponent(id) : '') + extra
  if (getCurrentPages().length >= 8) uni.redirectTo({ url: path })
  else uni.navigateTo({ url: path })
}
export function home(tab = 0) {
  prefs.tab = tab
  if (getCurrentPages().length > 1 && getCurrentPages()[0].route === 'pages/home/index')
    uni.navigateBack({ delta: getCurrentPages().length - 1 })
  else uni.reLaunch({ url: '/pages/home/index?tab=' + tab })
}
export function back() {
  if (getCurrentPages().length > 1) uni.navigateBack()
  else home()
}
export function sharePath(id: string) {
  return '/pages/event/index?id=' + encodeURIComponent(id)
}
export function shareLink(id: string) {
  // #ifdef H5
  return location.origin + location.pathname + '#' + sharePath(id)
  // #endif
  // #ifdef MP-WEIXIN
  return id
  // #endif
}
export function save(data: unknown, name: string, privateFile = false) {
  const str = typeof data === 'string' ? data : JSON.stringify(data, null, 2)
  // #ifdef H5
  const url = URL.createObjectURL(new Blob([str], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  // #endif
  // #ifdef MP-WEIXIN
  const wxApi = wx
  const filePath = wxApi.env.USER_DATA_PATH + '/' + name + '.json'
  uni.getFileSystemManager().writeFile({
    filePath,
    data: str,
    encoding: 'utf8',
    success: () => {
      if (privateFile || !wxApi.shareFileMessage) {
        uni.showModal({
          title: '已保存至小程序本地目录',
          content: filePath + '。清理小程序数据会移除此文件。',
          showCancel: false,
        })
      } else wxApi.shareFileMessage({ filePath, fail: () => msg('未分享，公开文件已保存在本机') })
    },
    fail: () => msg('文件保存失败，请检查存储空间'),
  })
  // #endif
}
