<template>
  <image
    class="ico"
    :style="{ width: size + 'px', height: size + 'px' }"
    :src="src"
    mode="aspectFit"
    aria-hidden="true"
  />
</template>
<script lang="ts">
import icons from '../icons.json'
const cache: Record<string, string> = {}
const bits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
function uri(name: string, color: string) {
  const k = name + color
  if (cache[k]) return cache[k]
  const s = ((icons as Record<string, string>)[name] || icons.info).replace('currentColor', color)
  let b = ''
  for (let i = 0; i < s.length; i += 3) {
    const x = (s.charCodeAt(i) << 16) | (s.charCodeAt(i + 1) << 8) | s.charCodeAt(i + 2)
    b +=
      bits[x >> 18] +
      bits[(x >> 12) & 63] +
      (i + 1 < s.length ? bits[(x >> 6) & 63] : '=') +
      (i + 2 < s.length ? bits[x & 63] : '=')
  }
  return (cache[k] = 'data:image/svg+xml;base64,' + b)
}
</script>
<script setup lang="ts">
import { computed } from 'vue'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
const p = withDefaults(defineProps<{ name: string; size?: number; color?: string }>(), {
  size: 20,
  color: '#075d56',
})
const src = computed(() => uri(p.name, p.color))
</script>
