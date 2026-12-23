<template>
  <view v-if="error || slow" class="alert">
    <view class="row gap"
      ><QIcon name="circle-alert" color="#a13a25" /><text class="grow">{{ error || '仍在等待最新状态' }}</text
      ><button class="link" @tap="$emit('retry')">重试</button></view
    >
    <text v-if="synced" class="caption">上次同步 {{ stamp(synced, 'sec') }} · 当前信息可能已过期</text>
  </view>
  <view v-else-if="loading" class="skeleton"><view /><view /><view /></view>
</template>
<script setup lang="ts">
import QIcon from './Icon.vue'
import { stamp } from '../services/format'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
defineProps<{ error: string; slow: boolean; loading: boolean; synced?: number }>()
defineEmits(['retry'])
</script>
