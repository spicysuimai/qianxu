<template>
  <view v-if="!prefs.project" class="q-campus">
    <button class="line-link" @tap="show">
      <QIcon name="wallet" /><text class="grow">我的办理记录</text> <text class="caption">独立登记处确认</text
      ><QIcon name="chevron-right" />
    </button>
    <Sheet v-if="visible" title="我的办理记录" @close="close">
      <view class="copy">
        <text class="hint"
          >应用仅记录意向。报名、申诉、撤回与放弃都需要你在独立登记处再次确认。是否生效请以登记处回执为准。</text
        >
        <text v-if="err" class="alert">{{ err }}</text>
        <text v-if="pending" class="caption">正在查询本人的办理记录…</text>
        <view v-else-if="!account">
          <!-- #ifdef MP-WEIXIN -->
          <button class="btn wide" @tap="login">微信登录</button>
          <!-- #endif -->
          <!-- #ifdef H5 -->
          <text class="hint">请使用已登录的校园网页或微信小程序。也可直接前往登记处。</text>
          <button class="link" @tap="show">重新检查登录状态</button>
          <!-- #endif -->
        </view>
        <view v-else>
          <view class="row spread gap wraprow">
            <text class="state-tag">{{ account.host ? '发起人' : '已登录' }}</text>
            <button class="link" @tap="logout">退出登录</button>
          </view>
          <text class="h2">本场办理</text>
          <text v-if="!choices.length" class="hint"
            >当前没有可新增的意向，仍可在登记处核对本人回执和权益。</text
          >
          <button v-for="k in choices" :key="k" class="line-link" @tap="prepare(k)">
            <text class="grow">{{ names[k] }}</text>
            <text class="caption">记录意向</text><QIcon name="chevron-right" />
          </button>
          <view v-if="draft" class="q-detail">
            <text class="item-title">{{ names[draft.action] }} · 待确认</text>
            <text class="caption mono">{{ draft.requestId }}</text>
            <text class="hint">仅在应用内留一条本人可查的记录。不会向登记处发送身份信息。</text>
            <button class="btn wide" @tap="submit">
              {{ draft.sent ? '查询原请求并重试' : '确认记录意向' }}
            </button>
            <button class="link" @tap="draft = undefined">取消</button>
          </view>
          <view v-if="saved" class="q-detail">
            <text class="item-title">{{ names[saved.action] }} · 已记下意向</text>
            <text class="hint">{{ saved.instruction }}</text>
            <button class="link" @tap="copy(saved.requestId)">复制查询号<QIcon name="copy" /></button>
          </view>
        </view>
        <button v-if="item.links" class="btn secondary wide" @tap="emit('visit', item.links.registry)">
          前往独立登记处<QIcon name="external-link" />
        </button>
        <view v-if="account && !pending">
          <text class="h2">我关注的公示</text>
          <text class="hint" v-if="!notices.length">记录一笔意向后，可在这里找回这场公示。</text>
          <button v-for="notice in notices" :key="notice.rid" class="line-link" @tap="choose(notice.rid)">
            <view class="grow">
              <text class="caption mono">{{ short(notice.rid) }} · {{ notice.seq }} 笔权益变更</text>
              <text class="sub">{{ notice.message }}</text> </view
            ><QIcon name="chevron-right" />
          </button>
          <button v-if="next" class="link" @tap="more">查看更多</button>
          <text v-if="mine.length" class="h2">本人意向</text>
          <view v-for="row in mine" :key="row.requestId">
            <button class="line-link" @tap="lookup(row)">
              <view class="grow"
                ><text class="item-title">{{ names[row.action] }} · {{ stamp(row.at) }}</text>
                <text class="caption mono">{{ short(row.rid) }}</text></view
              >
              <text class="caption">查原请求</text>
            </button>
            <text v-if="selected?.requestId === row.requestId" class="hint" selectable
              >{{ selected.requestId }}　{{ selected.instruction }}</text
            >
          </view>
          <button v-if="moreMine" class="link" @tap="additional">查看更多意向</button>
        </view>
      </view>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { onHide, onUnload } from '@dcloudio/uni-app'
import { CampusError, campusCall, campusLogin, campusLogout, sessionToken } from '../services/campus'
import { stamp, short } from '../services/format'
import { copy, requestKey, prefs, reason, msg } from '../services/state'
import Sheet from './Sheet.vue'
import QIcon from './Icon.vue'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
const props = defineProps<{
  item: {
    rid: string
    revision?: number
    status: string
    open?: number
    settle?: number
    links?: { registry: string }
  }
  now: number
}>()
const emit = defineEmits(['visit', 'select'])
const names = {
  join: '本人报名',
  withdraw: '撤回报名',
  appeal: '提交异议',
  release: '放弃席位',
  leaveWaitlist: '退出候补',
  cancel: '申请取消活动',
  publish: '申请发布',
}
type Action = keyof typeof names
type Intent = {
  action: Action
  rid: string
  at: number
  requestId: string
  instruction: string
  registry: string
}
type Notice = { rid: string; seq: number; message: string }
type Notes = { rows: Notice[]; next: string | null }
const visible = ref(false),
  pending = ref(false),
  err = ref(''),
  account = ref<{ host: boolean }>()
const moreMine = ref(''),
  mine = ref<Intent[]>([]),
  notices = ref<Notice[]>([]),
  next = ref(''),
  selected = ref<Intent>(),
  saved = ref<Intent>()
const draft = ref<{ action: Action; requestId: string; rid: string; revision: number; sent: boolean }>()
const choices = computed(() => {
  const a: Action[] = []
  const { status, open, settle } = props.item
  if (status === 'open') a.push('join', 'withdraw')
  if (status === 'review') a.push('appeal')
  if (status === 'drawn' && settle && props.now < settle) a.push('release', 'leaveWaitlist')
  if (account.value?.host) {
    if (status === 'open') a.push('cancel')
    if (status === 'unavailable' && open && props.now < open) a.push('publish')
  }
  return a
})
let generation = 0
function clear() {
  account.value = undefined
  selected.value = undefined
  saved.value = undefined
  draft.value = undefined
  notices.value = []
  mine.value = []
  next.value = ''
  moreMine.value = ''
}
function close() {
  generation++
  clear()
  err.value = ''
  pending.value = false
  visible.value = false
}
watch(() => props.item.rid, close)
onHide(close)
onUnload(close)
async function guard(work: (valid: () => boolean) => Promise<void>) {
  if (pending.value) return
  err.value = ''
  pending.value = true
  const id = ++generation,
    token = sessionToken()
  const valid = () => id === generation && token === sessionToken() && visible.value
  try {
    await work(valid)
  } catch (e) {
    if (id === generation) {
      if (e instanceof CampusError && e.code === 'AUTH_REQUIRED') clear()
      err.value = reason(e)
    }
  } finally {
    if (id === generation) {
      if (!valid()) close()
      pending.value = false
    }
  }
}
async function load(valid: () => boolean) {
  const [user, news, activity] = await Promise.all([
    campusCall<{ host: boolean }>('account'),
    campusCall<Notes>('getNotices'),
    campusCall<{ rows: Intent[]; next: string | null }>('getMine', { limit: 20 }),
  ])
  if (!valid()) return
  account.value = user
  notices.value = news.rows
  next.value = news.next || ''
  moreMine.value = activity.next || ''
  mine.value = activity.rows.sort((a, b) => b.at - a.at)
}
function show() {
  close()
  visible.value = true
  if (sessionToken()) void guard(load)
}
async function login() {
  const id = ++generation
  pending.value = true
  try {
    await campusLogin()
    if (id === generation) show()
  } catch (e) {
    if (id === generation) err.value = reason(e)
  } finally {
    if (id === generation) pending.value = false
  }
}
async function logout() {
  close()
  try {
    await campusLogout()
  } catch {
    msg('本机已退出，远端会话请在校园账号中核对。')
  }
}
function prepare(action: Action) {
  saved.value = undefined
  err.value = ''
  draft.value = {
    action,
    rid: props.item.rid,
    revision: props.item.revision ?? 0,
    requestId: requestKey(),
    sent: false,
  }
}
function submit() {
  void guard(async (valid) => {
    const d = draft.value
    if (!d) return
    const { requestId, rid, revision, action } = d
    let value: Intent | undefined
    if (d.sent)
      try {
        value = await campusCall<Intent>('getCommand', requestId)
      } catch (e) {
        if (!(e instanceof CampusError && e.code === 'NOT_FOUND')) throw e
      }
    if (!valid()) return
    if (!value) {
      d.sent = true
      value = await campusCall<Intent>(action, { requestId, rid, revision })
    }
    if (!valid()) return
    if (value.rid !== rid || value.action !== action || value.requestId !== requestId)
      throw Error('原请求与本次内容冲突。')
    saved.value = value
    draft.value = undefined
    await load(valid)
  })
}
function lookup(row: Intent) {
  void guard(async (valid) => {
    const info = await campusCall<Intent>('getCommand', row.requestId)
    if (valid()) selected.value = info
  })
}
function more() {
  void guard(async (valid) => {
    const news = await campusCall<Notes>('getNotices', { after: next.value })
    if (valid()) {
      notices.value.push(...news.rows)
      next.value = news.next || ''
    }
  })
}
function additional() {
  void guard(async (valid) => {
    const activity = await campusCall<{ rows: Intent[]; next: string | null }>('getMine', {
      after: moreMine.value,
      limit: 20,
    })
    if (valid()) {
      mine.value.push(...activity.rows)
      moreMine.value = activity.next || ''
    }
  })
}
function choose(rid: string) {
  close()
  if (rid !== props.item.rid) emit('select', rid)
}
</script>
