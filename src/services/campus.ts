// Only used by the separate campus build. No demo token is sent to uniCloud.
// No campus credential ever crosses the independent registry boundary.
export const campusEnabled = import.meta.env.VITE_QX_CLOUD === '1'
type Result = { errCode?: number | string; errMsg?: string }
type Remote = Record<string, (...args: unknown[]) => Promise<Result & Record<string, unknown>>>
declare const uniCloud: { importObject: (name: string, settings: { customUI: boolean }) => Remote }
export class CampusError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(message)
  }
}
function remote(name = 'qx-campus') {
  if (!campusEnabled || typeof uniCloud === 'undefined' || !uniCloud.importObject)
    throw new CampusError('NO_SPACE', '云空间未配置，请从独立登记渠道查看。')
  return uniCloud.importObject(name, { customUI: true })
}
export async function campusCall<T>(method: string, ...args: unknown[]): Promise<T> {
  return cloudCall<T>('qx-campus', method, ...args)
}
export async function cloudCall<T>(
  object: 'qx-campus' | 'qx-daily',
  method: string,
  ...args: unknown[]
): Promise<T> {
  const before = sessionToken()
  try {
    const data = await remote(object)[method](...args)
    if (before !== sessionToken()) throw new CampusError('STALE_ACCOUNT', '登录状态发生变化，请刷新后重试。')
    if (data?.errCode !== 0) throw new CampusError(String(data?.errCode), data?.errMsg || '云端暂时不可用')
    return data as T
  } catch (error) {
    if (before !== sessionToken()) throw new CampusError('STALE_ACCOUNT', '登录状态发生变化，请刷新后重试。')
    // The official SDK rejects nonzero errCode, while other transports may resolve it.
    const detail = (error as { detail?: Result })?.detail
    const known = [
      'INVALID',
      'AUTH_REQUIRED',
      'FORBIDDEN',
      'CONFLICT',
      'NOT_FOUND',
      'INVALID_CODE',
      'STALE',
      'USED',
      'CLOSED',
      'FULL',
      'RETRYABLE',
      'INVALID_ARGUMENT',
      'REQUEST_CONFLICT',
      'STATE_CHANGED',
      'PENDING',
      'INCOMPLETE',
      'INTEGRITY_HOLD',
    ]
    const e =
      error instanceof CampusError
        ? error
        : detail && known.includes(String(detail.errCode))
          ? new CampusError(String(detail.errCode), detail.errMsg || '暂时无法办理。')
          : new CampusError('NETWORK', '未收到完整回复，请稍后再查。')
    if (e.code === 'AUTH_REQUIRED' && before && before === sessionToken()) {
      uni.removeStorageSync('uni_id_token')
      uni.removeStorageSync('uni_id_token_expired')
      uni.$emit('qx-session-change')
    }
    throw e
  }
}
export type PublicRow = { rid: string; via: 'external'; open: number }
export async function publicFeed<T>(path: string): Promise<T> {
  const [, rid, part] = path.split('/')
  if (!rid) {
    const rows: PublicRow[] = []
    let after = ''
    // The list is small. Keep following the server cursor, including page 2.
    do {
      const page = await campusCall<{ rows: PublicRow[]; next: string | null }>('listPublic', {
        after,
        limit: 40,
      })
      if (page.next && page.next <= after) throw Error('公示页码冲突，请稍后重试。')
      rows.push(...page.rows)
      after = page.next || ''
    } while (after)
    rows.sort((a, b) => b.open - a.open)
    return { rows, canStart: false } as T
  }
  if (!/^live-[a-f0-9]{24}$/.test(rid)) throw Error('仅可打开已核准的站外场次。')
  if (!part) return (await campusCall<{ value: T }>('getPublic', rid)).value
  const { text } = await campusCall<{ text: string }>('getFile', rid, part)
  const file = JSON.parse(text)
  if (JSON.stringify(file) !== text) throw Error('公开文件传输不完整，请在公告簿重新下载。')
  return file as T
}
export const sessionToken = () => String(uni.getStorageSync('uni_id_token') || '')
export async function campusLogin() {
  // #ifdef MP-WEIXIN
  const { code } = await new Promise<{ code: string }>((resolve, reject) => {
    uni.login({
      provider: 'weixin',
      success: (v) => resolve({ code: v.code }),
      fail: () => reject(Error('微信登录未完成。')),
    })
  })
  const data = await remote('uni-id-co').loginByWeixin({ code })
  if (data.errCode || !sessionToken()) throw Error('登录未完成，请检查校园账号服务配置。')
  uni.$emit('qx-session-change')
  // #endif
  // #ifdef H5
  if (!sessionToken()) throw Error('请先在已接入的校园登录页登录，或通过微信小程序使用。')
  // #endif
}
export async function campusLogout() {
  try {
    await remote('uni-id-co').logout()
  } finally {
    uni.removeStorageSync('uni_id_token')
    uni.removeStorageSync('uni_id_token_expired')
    uni.$emit('qx-session-change')
  }
}
