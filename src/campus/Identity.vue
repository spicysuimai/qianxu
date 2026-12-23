<template>
  <view v-if="api && !member" class="identity-strip">
    <button class="link small-copy" @tap="openPanel">
      <QIcon name="shield-check" :size="17" />
      <text>我的身份与换机</text>
      <QIcon name="chevron-right" :size="16" />
    </button>
    <Sheet v-if="active" title="我的身份与换机" @close="close">
      <view class="identity-pad">
        <text class="caption">本机游客身份标识 · 不能用于登录</text>
        <text class="h2 mono">{{ marker }}</text>
        <text class="hint">仅用于找回游客的活动和票根，和签序账号相互独立。清除网站数据前请备份。</text>
        <view class="soft-area">
          <text class="item-title">备份当前身份</text>
          <text class="sub">恢复码等同于账号钥匙。请在私人设备上操作，勿投屏、发群或交给发起人。</text>
          <button v-if="!backup" class="link" @tap="showBackup">查看个人恢复码</button>
          <view v-else>
            <text class="secret mono" selectable>{{ backup }}</text>
            <view class="row spread">
              <button class="link" @tap="copy(backup)">复制恢复码</button>
              <button class="link muted" @tap="backup = ''">隐藏</button>
            </view>
          </view>
        </view>
        <text class="item-title field-line">在本机恢复另一个身份</text>
        <text class="hint"
          >请先备份当前身份。切换后重新打开本页可切回上一次身份。仅本人可用，勿在公共电脑上恢复。</text
        >
        <input
          class="field"
          password
          :value="other"
          maxlength="160"
          aria-label="个人恢复码"
          placeholder="粘贴 QX1 开头的个人恢复码"
          @input="enter"
        />
        <button class="btn wide daily-lead" :disabled="!other.trim()" @tap="restore">恢复身份并刷新</button>
        <button class="link" v-if="hasLast" @tap="undo">切回上一个身份</button>
        <text v-if="err" class="alert">{{ err }}</text>
      </view>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { ref } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import Sheet from '../components/Sheet.vue'
import QIcon from '../components/Icon.vue'
import { copy } from '../services/state'
type Identity = {
  backup: () => Promise<string>
  marker: () => Promise<string>
  restore: (s: string) => Promise<void>
  previous: () => boolean
  undo: () => void
}
const api: Identity | undefined = typeof window !== 'undefined' ? (window as any).qxIdentity : undefined
const member = typeof window !== 'undefined' && !!(window as any).qxAuth?.name
const active = ref(false),
  marker = ref(''),
  backup = ref(''),
  other = ref(''),
  err = ref(''),
  hasLast = ref(false)
function enter(e: any) {
  other.value = String(e.detail.value)
}
function close() {
  active.value = false
  backup.value = ''
  other.value = ''
  err.value = ''
}
onHide(close)
async function openPanel() {
  if (!api) return
  close()
  hasLast.value = api.previous()
  marker.value = (await api.marker()).toUpperCase()
  active.value = true
}
async function showBackup() {
  if (api) {
    const value = await api.backup()
    if (active.value) backup.value = value
  }
}
async function restore() {
  try {
    await api?.restore(other.value)
  } catch (e) {
    err.value = (e as Error).message
  }
}
function undo() {
  try {
    api?.undo()
  } catch (e) {
    err.value = (e as Error).message
  }
}
</script>
<style scoped>
.identity-strip {
  margin: 12rpx 0;
}
.identity-pad {
  width: 100%;
  min-width: 0;
}
.secret {
  display: block;
  word-break: break-all;
  overflow-wrap: anywhere;
  user-select: text;
  font-size: 0.88em;
  line-height: 1.6;
  margin: 18rpx 0;
}
</style>
