<template>
  <!-- 微信编译器会丢弃 .self，显式阻断弹层内的点击冒泡。 -->
  <view class="scrim" @tap="emit('close')">
    <view class="sheet" role="dialog" aria-modal="true" :aria-label="title" @tap.stop>
      <view class="sheet-head row spread"
        ><text class="h2">{{ title }}</text
        ><button class="circle" aria-label="关闭弹窗" @tap="emit('close')">
          <QIcon name="x" :size="21" /></button
      ></view>
      <view class="sheet-scroll" @touchmove.stop
        ><view class="sheet-body"><slot /></view
      ></view>
      <view v-if="ok" class="sheet-foot"
        ><button :class="danger ? 'btn danger' : 'btn'" :disabled="disabled || busy" @tap="emit('ok')">
          {{ busy ? '正在确认…' : ok }}
        </button></view
      >
    </view>
  </view>
</template>
<script setup lang="ts">
import QIcon from './Icon.vue'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
defineProps<{ title: string; ok?: string; danger?: boolean; busy?: boolean; disabled?: boolean }>()
const emit = defineEmits(['close', 'ok'])
</script>
