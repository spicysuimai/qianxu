<template>
  <view>
    <view class="search"
      ><QIcon name="search" :size="18" /><input
        v-model="q"
        placeholder="输入编号，如 017"
        maxlength="16"
        confirm-type="search"
      /><button v-if="q" class="link" @tap="q = ''">清除</button></view
    >
    <view class="spread row group-head"
      ><text class="sub">{{ ev.count }} 张票 · {{ ordered ? '保留原始排名' : '按票号排列' }}</text
      ><button v-if="mine" class="link" @tap="q = mine">定位我的票</button></view
    >
    <view v-for="x in rows" :key="x.id" class="roster-row" :class="{ mine: x.id === mine }">
      <text v-if="ordered" class="rank-no">{{ x.rank }}</text>
      <view class="grow"
        ><text class="mono bold">{{ x.id }}</text
        ><text class="caption">{{ x.tier }} · {{ pct(x.p, 4) }}</text></view
      >
      <text class="sub">{{ ordered ? x.status : tierName(x.tier) }}</text>
      <button v-if="replay" class="link" @tap="$emit('replay', x.id)">回放</button>
    </view>
    <view v-if="!rows.length" class="empty">{{ q ? '没有匹配的票号' : '没有有效报名' }}</view>
  </view>
</template>
<script setup lang="ts">
import { ref, computed } from 'vue'
import { prefs } from '../services/state'
import { pct, tierName } from '../services/format'
import QIcon from './Icon.vue'
import type { Draw } from '../services/types'
defineOptions({ options: { virtualHost: true, styleIsolation: 'shared' } })
const p = defineProps<{ ev: Draw; replay?: boolean }>()
defineEmits(['replay'])
const q = ref('')
const mine = computed(() => (!prefs.project && p.ev.my?.status !== 'withdrawn' ? p.ev.my?.ticketId : ''))
const ordered = computed(() => p.ev.order.length > 0)
const rows = computed(() => {
  const e = p.ev,
    list = e.phase === 'review' ? e.reviewRoster || [] : e.roster,
    ids = ordered.value ? e.order : list.map((r) => r.ticketId)
  return ids
    .map((id, i) => {
      const a = list.find((v) => v.ticketId === id),
        j = e.waiting.indexOf(id)
      const status = e.holders.includes(id)
        ? i < e.seats
          ? '中签'
          : '已递补'
        : j >= 0
          ? e.phase === 'closed'
            ? '未递补'
            : '候补 ' + (j + 1)
          : i < e.seats
            ? '已放弃'
            : '已退出'
      return { id, rank: i + 1, tier: a?.tier || '', p: a?.probability ?? null, status }
    })
    .filter((v) => v.id.includes(q.value.trim().toUpperCase()))
})
</script>
