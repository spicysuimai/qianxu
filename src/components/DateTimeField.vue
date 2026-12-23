<template>
  <view class="row gap wraprow datefields">
    <!-- #ifdef H5 -->
    <NativeField type="date" :value="day" label="日期" @change="nativeChange('day', $event)" />
    <NativeField type="time" :value="time" label="时间" @change="nativeChange('time', $event)" />
    <!-- #endif -->
    <!-- #ifndef H5 -->
    <picker class="grow" mode="date" :value="day" @change="change('day', $event)"
      ><view class="field row gap"><QIcon name="calendar-days" :size="18" />{{ day }}</view></picker
    >
    <picker mode="time" :value="time" @change="change('time', $event)"
      ><view class="field row gap"><QIcon name="clock-3" :size="18" />{{ time }}</view></picker
    >
    <!-- #endif -->
  </view>
</template>
<script setup lang="ts">
import { computed } from 'vue'
// #ifdef H5
import { h } from 'vue'
const NativeField = (props: Record<string, unknown>) =>
  h('input', {
    class: 'field dateinput',
    type: props.type,
    value: props.value,
    'aria-label': props.label,
    onChange: props.onChange,
  })
function nativeChange(kind: string, e: Event) {
  const value = (e.target as HTMLInputElement).value
  if (value) change(kind, { detail: { value } })
}
// #endif
import QIcon from './Icon.vue'
import { stamp } from '../services/format'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
const p = defineProps<{ value: number }>(),
  emit = defineEmits<{ change: [t: number] }>()
const day = computed(() => stamp(p.value, 'ymd')),
  time = computed(() => stamp(p.value, 'time'))
function change(kind: string, e: any) {
  const val = e.detail.value
  const s = (kind === 'day' ? val : day.value) + 'T' + (kind === 'time' ? val : time.value) + ':00+08:00'
  const t = Date.parse(s)
  if (Number.isFinite(t)) emit('change', t)
}
</script>
