<template>
  <view v-if="enabled && room.gate" class="box pad daily-lead">
    <view class="row gap spread wraprow">
      <text class="item-title">一人一码 · {{ room.gate }} 份资格</text>
      <text v-if="room.authorized" class="state-tag">资格已绑定</text>
    </view>
    <view v-if="room.role === 'host'">
      <text class="hint">由你核对人员并私下分发，每人一份。未绑定的码可被持有人领取，请勿在群里公开。</text>
      <button v-if="room.phase === 'open'" class="link" :disabled="busy" @tap="manage">管理资格码</button>
      <Sheet v-if="open" title="资格码管理" @close="hide">
        <text class="sub">{{ used }} / {{ rows.length }} 已绑定 · 同系列沿用。绑定后还需点击报名。</text>
        <text class="hint">请避免投屏。下载的文件不包含已绑定的码。资格码无需对方提供个人恢复码。</text>
        <view class="row spread gap">
          <button class="link" @tap="manage" :disabled="busy">刷新状态</button>
          <button class="link" @tap="download" :disabled="used === rows.length">下载可用码</button>
        </view>
        <view class="gate-row" v-for="row in rows" :key="row.serial">
          <text class="caption">#{{ row.serial }}</text>
          <text v-if="row.used" class="grow sub">已绑定</text>
          <text v-else selectable class="mono grow gate-code">{{ row.code }}</text>
          <button v-if="!row.used" class="link" @tap="copy(row.code)">复制</button>
        </view>
        <text v-if="error" class="alert">{{ error }}</text>
      </Sheet>
    </view>
    <view v-else-if="!room.authorized && room.phase === 'open'">
      <text class="sub"
        >请向发起人领取专属资格码，每码只绑定一个身份。已在其他设备绑定，请登录原账号或恢复原游客身份。</text
      >
      <input
        class="field"
        v-model="code"
        :password="true"
        maxlength="45"
        placeholder="粘贴发起人私发的资格码"
        aria-label="本场资格码"
      />
      <button class="btn wide daily-lead" @tap="claim" :disabled="busy || !code.trim()">
        {{ busy ? '核对中…' : '绑定资格码' }}
      </button>
      <Identity />
    </view>
    <text v-else-if="room.authorized" class="hint">{{
      room.my ? '同一身份只保留一张票。' : '资格已确认，点击报名后才会获得票号。'
    }}</text>
    <text v-else class="hint">本系列仅接受持码报名。请使用原报名身份查签。</text>
    <text v-if="error && !open" class="alert">{{ error }}</text>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import { daily, type Room } from '../services/daily'
import { copy, reason, msg } from '../services/state'
import Sheet from '../components/Sheet.vue'
import Identity from './Identity.vue'
type Item = { serial: number; code: string; used: boolean }
const props = defineProps<{ room: Room }>()
const emit = defineEmits(['change'])
const enabled = typeof window !== 'undefined' && !!((window as any).qxIdentity || (window as any).qxAuth)
const code = ref(''),
  error = ref(''),
  busy = ref(false),
  open = ref(false),
  rows = ref<Item[]>([])
const used = computed(() => rows.value.filter((r) => r.used).length)
let seq = 0
function hide() {
  seq++
  open.value = false
  rows.value = []
  code.value = ''
  error.value = ''
  busy.value = false
}
onHide(hide)
async function manage() {
  if (busy.value) return
  const n = ++seq
  busy.value = true
  error.value = ''
  try {
    const r = await daily<{ rows: Item[] }>('listCodes', { id: props.room.id })
    if (n === seq) {
      rows.value = r.rows
      open.value = true
    }
  } catch (e) {
    if (n === seq) error.value = reason(e)
  } finally {
    if (n === seq) busy.value = false
  }
}
async function claim() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await daily('claimCode', { id: props.room.id, code: code.value })
    code.value = ''
    emit('change')
    msg('已绑定，请继续报名')
  } catch (e) {
    error.value = reason(e)
  } finally {
    busy.value = false
  }
}
function download() {
  // #ifdef H5
  const csv = [
    '序号,个人资格码',
    ...rows.value.filter((r) => !r.used).map((r) => r.serial + ',' + r.code),
  ].join('\r\n')
  const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = '签序-' + props.room.id + '-私密资格码.csv'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  // #endif
}
</script>
<style scoped>
.gate-row {
  display: flex;
  align-items: center;
  gap: 14rpx;
  border-top: 1px solid var(--line);
  padding: 10rpx 0;
}
.gate-code {
  font-size: 0.86em;
  word-break: break-all;
  user-select: text;
  line-height: 1.45;
}
</style>
