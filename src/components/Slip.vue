<template>
  <view class="box pad real-slips" v-if="!prefs.project">
    <view class="row spread wraprow gap"
      ><text class="h2">查签凭条</text
      ><button class="link" @tap="show = true">导入查签凭条<QIcon name="file-up" :size="17" /></button
    ></view>
    <view v-if="slip">
      <text class="mono real-number">{{ slip.ticket }}</text>
      <text class="sub">登记方签名已核对 · {{ slip.act === 'join' ? '办理报名' : '办理撤回' }}</text>
      <text class="caption">{{ stamp(slip.at, 'sec') }}</text>
      <text class="hint">{{ state }}</text>
      <view class="row spread gap wraprow"
        ><button v-if="included" class="link" @tap="emit('pick', slip.ticket)">在名单中定位</button
        ><button class="link muted" @tap="remove">移除本机凭条</button></view
      >
    </view>
    <text class="sub" v-else
      >在登记处确认后，复制“小程序查签凭条”回到这里。只在本机验签，不粘贴资格口令。</text
    >
    <text v-if="warning && !show" class="alert">{{ warning }}</text>
    <Sheet v-if="show" title="导入查签凭条" ok="在本机核对并保存" :busy="busy" @close="close" @ok="receive">
      <text class="sub"
        >粘贴以 QXS2.
        开头的凭条。微信登录用于区分本机账号。凭条不会上传，不具备身份认证、报名或领席效力。</text
      >
      <textarea
        class="field area daily-lead"
        :value="raw"
        maxlength="600"
        placeholder="QXS2.…"
        aria-label="查签凭条"
        @input="input"
      />
      <text v-if="warning" class="alert">{{ warning }}</text>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import QIcon from './Icon.vue'
import Sheet from './Sheet.vue'
import { stamp } from '../services/format'
import { prefs, reason, msg } from '../services/state'
import { sessionToken } from '../services/campus'
import { ensureAccount } from '../services/daily'
import { mySlips, checkSlip, forgetSlip, saveSlip, type LocalSlip, type Anchor } from '../services/slip'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
const props = defineProps<{
  event: Anchor & {
    status: string
    roster: [string, string][]
    report?: { order: string[]; changes?: { seated: string[]; waiting: string[]; status: string } }
  }
}>()
const emit = defineEmits(['pick'])
const slip = ref<LocalSlip>(),
  raw = ref(''),
  warning = ref(''),
  busy = ref(false),
  show = ref(false)
const included = computed(() => props.event.roster.some((row) => row[0] === slip.value?.ticket))
const state = computed(() => {
  const s = slip.value,
    d = props.event
  if (!s) return ''
  if (['cancelled', 'failed'].includes(d.status)) return '该场已取消或未成立。'
  if (!['drawn', 'closed', 'sealed', 'waiting'].includes(d.status))
    return '这是一笔已签名的历史记录。最新报名状态请以独立登记处为准。'
  if (!included.value)
    return s.act === 'withdraw'
      ? '封存名单未包含这张票。'
      : '未在封存名单找到此票。请核对后续撤回记录并联系登记方。'
  if (s.act === 'withdraw') return '封存名单包含此票，请核对是否有更晚的恢复报名凭条。'
  const index = d.report?.order?.indexOf(s.ticket) ?? -1
  if (index < 0) return '已在本场封存名单找到这张票。'
  const c = d.report?.changes
  return (
    '原始第 ' +
    (index + 1) +
    ' 位 · ' +
    (c?.status !== 'pass'
      ? '尚未核对当前权益'
      : c.seated.includes(s.ticket)
        ? '公示时持席'
        : c.waiting.includes(s.ticket)
          ? d.status === 'closed'
            ? '未获席位'
            : '候补第 ' + (c.waiting.indexOf(s.ticket) + 1) + ' 位'
          : '已不在持席及候补中')
  )
})
function input(e: any) {
  raw.value = e.detail.value
}
function close() {
  show.value = false
  warning.value = ''
  raw.value = ''
}
const tick = ref(0)
const changed = () => {
  slip.value = undefined
  tick.value++
}
uni.$on('qx-session-change', changed)
onUnmounted(() => uni.$off('qx-session-change', changed))
watch(
  () => [props.event.rid, String(tick.value)],
  async ([id]) => {
    slip.value = undefined
    if (!sessionToken() || prefs.project) return
    try {
      const saved = (await mySlips()).find((s) => s.id === id)
      if (saved && props.event.rid === id) slip.value = checkSlip(saved.raw, props.event)
    } catch (e) {
      warning.value = reason(e)
    }
  },
  { immediate: true }
)
async function receive() {
  if (busy.value) return
  busy.value = true
  try {
    const s = checkSlip(raw.value, props.event)
    await ensureAccount()
    if (!show.value || prefs.project || props.event.rid !== s.id) return
    await saveSlip(s)
    slip.value = s
    close()
    msg('登记方签名已核对')
  } catch (e) {
    warning.value = reason(e)
  } finally {
    busy.value = false
  }
}
async function remove() {
  try {
    await forgetSlip(props.event.rid)
    slip.value = undefined
    msg('本机凭条已移除，报名不变')
  } catch (e) {
    warning.value = reason(e)
  }
}
</script>
