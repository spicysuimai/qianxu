<template>
  <view v-if="auth" class="access">
    <view class="access-bar row spread gap wraprow">
      <view class="access-name grow">
        <text class="item-title">{{ auth.name || '游客模式' }}</text>
        <text class="caption">{{ auth.name ? '退出后返回原游客身份' : '登录后可跨设备查签' }}</text>
      </view>
      <button v-if="auth.name" class="link" :disabled="busy" @tap="logout">
        {{ busy ? '退出中…' : '退出登录' }}
      </button>
      <button v-else class="btn access-open" @tap="open">
        <QIcon name="user-round" :size="17" color="#fff" />登录 / 注册
      </button>
    </view>
    <text v-if="!active && error" class="alert" role="alert">{{ error }}</text>
    <Sheet
      v-if="active"
      :title="registering ? '注册签序账号' : '登录签序账号'"
      :ok="registering ? '注册并登录' : '登录'"
      :busy="busy"
      @ok="submit"
      @close="close"
    >
      <view class="access-form">
        <view class="row spread gap wraprow">
          <text class="sub">{{ registering ? '已有签序账号？' : '第一次使用？' }}</text>
          <button class="link" :disabled="busy" @tap="changeMode">
            {{ registering ? '返回登录' : '注册账号' }}
          </button>
        </view>
        <text class="sub access-intro">
          {{
            registering
              ? '注册会新建独立云账号。游客活动和票根不会合并，退出后可回到原游客身份。'
              : '在其他设备登录同一账号，就能查看账号下的活动和票根。游客记录单独保留。'
          }}
        </text>
        <text class="access-label">用户名</text>
        <input
          class="field"
          aria-label="用户名"
          v-model="username"
          :disabled="busy"
          maxlength="48"
          autocomplete="username"
          autocapitalize="none"
          placeholder="4–24 位字母、数字或下划线"
          @input="error = ''"
        />
        <text class="access-label">密码</text>
        <input
          class="field"
          aria-label="密码"
          :password="true"
          v-model="password"
          :disabled="busy"
          :autocomplete="registering ? 'new-password' : 'current-password'"
          maxlength="128"
          placeholder="10–64 位，勿用常用密码"
          @input="error = ''"
          @confirm="!registering && submit()"
        />
        <view v-if="registering">
          <text class="access-label">确认密码</text>
          <input
            class="field"
            aria-label="确认密码"
            :password="true"
            v-model="repeat"
            :disabled="busy"
            autocomplete="new-password"
            maxlength="128"
            placeholder="请再次输入密码"
            @input="error = ''"
            @confirm="submit"
          />
        </view>
        <text class="hint">课程项目，请勿使用学校或其他网站的真实密码。公共电脑用后请退出登录。</text>
        <text v-if="error" class="alert" role="alert">{{ error }}</text>
      </view>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { ref } from 'vue'
import { onHide } from '@dcloudio/uni-app'
import Sheet from '../components/Sheet.vue'
import QIcon from '../components/Icon.vue'

interface Auth {
  name: string
  login: (username: string, password: string) => Promise<unknown>
  register: (username: string, password: string) => Promise<unknown>
  logout: () => Promise<unknown>
}
const auth: Auth | undefined = typeof window === 'undefined' ? undefined : (window as any).qxAuth
const username = ref(''),
  password = ref(''),
  repeat = ref(''),
  active = ref(false),
  registering = ref(false),
  busy = ref(false),
  error = ref('')

function clearSecrets() {
  password.value = ''
  repeat.value = ''
  error.value = ''
}
function reset() {
  clearSecrets()
  active.value = false
  registering.value = false
  username.value = ''
}
onHide(reset)
function open() {
  if (busy.value) return
  reset()
  active.value = true
}
function close() {
  if (!busy.value) reset()
}
function changeMode() {
  if (busy.value) return
  clearSecrets()
  registering.value = !registering.value
}
async function submit() {
  if (!auth || busy.value || !active.value) return
  const name = username.value.trim()
  if (!/^[a-zA-Z0-9_]{4,24}$/.test(name)) {
    error.value = '用户名须为 4–24 位英文字母、数字或下划线。'
    return
  }
  if (password.value.length < 10 || password.value.length > 64) {
    error.value = '请输入 10–64 位密码。'
    return
  }
  if (registering.value && password.value !== repeat.value) {
    error.value = '两次输入的密码不一致，请重新确认。'
    return
  }
  busy.value = true
  error.value = ''
  try {
    if (registering.value) await auth.register(name, password.value)
    else await auth.login(name, password.value)
    reset()
  } catch (e) {
    if (active.value) error.value = e instanceof Error ? e.message : '暂时无法连接账号服务，请稍后重试。'
  } finally {
    busy.value = false
  }
}
async function logout() {
  if (!auth || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await auth.logout()
  } catch (e) {
    error.value = e instanceof Error ? e.message : '未能退出，请刷新后重试。'
  } finally {
    busy.value = false
  }
}
</script>
<style scoped>
.access {
  margin-bottom: var(--space);
}
.access-bar {
  padding: var(--gap) var(--space);
  border: 1px solid #cfdfd4;
  border-radius: var(--stack);
  background: linear-gradient(108deg, #e4f1e9, #f1f4eb);
}
.access-name {
  min-width: 7em;
  word-break: break-all;
}
.access-name .item-title {
  font-size: 0.97em;
  color: var(--teal);
}
.access-bar .access-open {
  min-height: var(--control);
  padding: 8px var(--inset);
  font-size: 0.9em;
}
.access-intro {
  border-radius: var(--gap);
  padding: var(--gap) var(--inset);
  background: var(--mint);
  color: var(--teal);
}
.access-label {
  display: block;
  font-weight: 650;
  font-size: 0.88em;
  margin: var(--inset) 0 5px;
}
</style>
