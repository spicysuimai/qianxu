<template>
  <view class="bar"
    ><view class="row spread bar-inner">
      <button
        v-if="title"
        class="circle"
        :aria-label="root ? '选择公开场次' : '返回'"
        @tap="root ? emit('tab', 0) : back()"
      >
        <QIcon :name="root ? 'archive' : 'chevron-left'" :size="25" />
      </button>
      <button v-else class="brand" aria-label="签序首页" @tap="select(0)">
        <image src="/static/mark.png" mode="aspectFit" /><text>签序</text>
      </button>
      <text v-if="title" class="bar-title">{{ title }}</text>
      <view v-else class="nav wide-nav"
        ><button
          v-for="(v, i) in tabs"
          :key="v[0]"
          :class="prefs.tab === i ? 'selected' : ''"
          @tap="select(i)"
        >
          <QIcon :name="v[1]" :color="prefs.tab === i ? '#075d56' : '#51635f'" />{{ v[0] }}
        </button></view
      >
      <view class="row gap">
        <button v-if="!title && campusEnabled" class="circle" aria-label="账号与显示" @tap="emit('account')">
          <QIcon name="settings-2" :size="22" />
        </button>
        <!-- CLASSROOM_ONLY -->
        <button v-else-if="!title" class="demo" aria-label="演示场次，切换身份" @tap="emit('account')">
          <view class="dot" />演示场次<QIcon name="chevron-down" :size="14" />
        </button>
        <!-- END_CLASSROOM -->
        <text v-else class="demo passive">{{ badge || (campusEnabled ? '签序' : '演示场次') }}</text>
        <!-- CLASSROOM_ONLY -->
        <button
          v-if="!title && !campusEnabled"
          class="circle avatar"
          aria-label="我的设置"
          @tap="emit('account')"
        >
          <QIcon :name="app.user.role === 'host' ? 'landmark' : 'user-round'" :size="19" />
        </button>
        <!-- END_CLASSROOM -->
      </view>
    </view></view
  >
</template>
<script setup lang="ts">
import { campusEnabled } from '../services/campus'
import QIcon from './Icon.vue'
import { app, prefs, back } from '../services/state'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
defineProps<{ title?: string; badge?: string; root?: boolean }>()
const emit = defineEmits(['account', 'tab'])
const tabs = [
  ['签厅', 'ticket'],
  ['验签', 'shield-check'],
  ['我的签', 'wallet'],
]
function select(i: number) {
  emit('tab', i)
}
</script>
