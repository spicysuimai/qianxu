<template>
  <button class="activity" @tap="$emit('open')">
    <Plate :cover="ev.cover" tile />
    <view class="grow left">
      <text class="item-title">{{ ev.title }}</text>
      <text class="sub">{{ caption }}</text>
    </view>
    <text v-if="label" class="state-tag" :class="ev.phase === 'open' ? '' : 'quiet'">{{ label }}</text>
    <QIcon name="chevron-right" color="#58726e" :size="18" />
  </button>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import QIcon from './Icon.vue'
import Plate from './Plate.vue'
import { phase, result, stamp } from '../services/format'
import type { Draw } from '../services/types'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
const p = defineProps<{ ev: Draw; view?: string }>()
defineEmits(['open'])
const label = computed(() =>
  p.view === 'mine' ? result(p.ev) : p.view === 'check' || p.view === 'all' ? phase(p.ev) : ''
)
const caption = computed(() => {
  const e = p.ev
  if (p.view === 'mine') return (e.my?.ticketId || e.id) + '  ·  ' + stamp(e.start, 'date') + ' 活动'
  if (p.view === 'check') return e.id + '  ·  ' + e.count + ' 人争 ' + e.seats + ' 席'
  return (e.phase === 'open' ? stamp(e.close, 'date') + ' 截止' : phase(e)) + '  ·  ' + e.seats + ' 席'
})
</script>
