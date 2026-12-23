<template>
  <view v-if="tile" class="tile" :class="cover"
    ><image class="fit" :src="'/static/' + cover + '-tile.jpg'" mode="aspectFill" aria-hidden="true"
  /></view>
  <view v-else class="plate" :class="[cover, small ? 'small-plate' : '']" aria-hidden="true">
    <image class="fit" :src="'/static/' + cover + '.jpg'" mode="aspectFill" />
    <view class="plate-letter"
      ><text class="italic">{{ art[0] }}</text
      ><text class="study">{{ art[1] }}</text></view
    >
    <text v-if="!small" class="edition"
      >Nº {{ cover === 'fern' ? '07' : cover === 'sea' ? '09' : '08' }}　/　冬季</text
    >
    <view class="gleam" />
  </view>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { covers } from '../services/format'
import type { Cover } from '../services/types'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
const p = defineProps<{ cover: Cover; small?: boolean; tile?: boolean }>()
const art = computed(() => covers[p.cover] || covers.fern)
</script>
