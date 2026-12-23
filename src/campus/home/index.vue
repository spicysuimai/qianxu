<template>
  <view class="screen qx-real" :class="styleKey" :style="styleVars">
    <Bar @tab="switchTab" @account="sheet = 'account'" />
    <view class="wrap narrow">
      <view v-if="prefs.tab === 0" class="fade">
        <view class="row spread heading">
          <text class="h1">签厅</text>
          <button class="link" @tap="enter(false)"><QIcon name="hash" :size="17" />输入活动编号</button>
        </view>
        <button class="ticket feature" @tap="nav('create')">
          <Plate cover="fern" />
          <view class="ticket-main">
            <view class="row spread gap wraprow"
              ><text class="serif feature-title">日常抽签</text><text class="state-tag">微信邀请</text></view
            >
            <text class="sub daily-lead">填好名额和时间，发到群里就能报名。截止后按约定轮次开奖。</text>
          </view>
          <view class="tear" />
          <view class="ticket-foot row spread gap wraprow">
            <view class="left grow"
              ><text class="caption">平台登记</text><text class="item-title">公开随机数</text></view
            >
            <view class="btn">发起抽签<QIcon name="arrow-right" color="#ffffff" /></view>
          </view>
        </button>
        <button class="quick-entry real-live" @tap="openList">
          <view class="q-icon"><image src="/static/beacon.jpg" mode="aspectFill" aria-hidden="true" /></view>
          <view class="grow left"
            ><text class="item-title">独立见证抽签</text
            ><text class="sub">重要名额由独立机构登记，至少 3 位见证人签认。</text></view
          >
          <QIcon name="chevron-right" />
        </button>
        <view class="row spread group-head"
          ><text class="h2">近期活动</text
          ><button class="link" @tap="switchTab(2)">我的签<QIcon name="chevron-right" :size="17" /></button
        ></view>
        <view v-if="prefs.project" class="box pad"
          ><text class="sub">{{ privacyPause() }}</text></view
        >
        <view v-else-if="!signed" class="box pad">
          <text class="item-title">收到同学的分享卡？</text
          ><text class="sub daily-lead"
            >从微信聊天点开分享卡就能看活动。登录后，这里会留下你发起和参加过的抽签。</text
          >
          <button class="link" @tap="signin">登录查看我的活动<QIcon name="arrow-right" :size="17" /></button>
        </view>
      </view>
      <view v-if="prefs.tab === 1" class="fade">
        <view class="row spread heading"
          ><text class="h1">公开验签</text
          ><button class="link" @tap="nav('lab')"><QIcon name="flask-conical" />公平实验室</button></view
        >
        <view class="box pad">
          <text class="serif h2">核对这一场的结果</text
          ><text class="sub daily-lead">从分享卡复制活动编号。查公开结果无需登录。</text>
          <view class="search"
            ><QIcon name="hash" /><input
              v-model="number"
              maxlength="36"
              aria-label="活动编号"
              placeholder="输入活动编号"
              confirm-type="search"
              @confirm="locate(true)" /><button class="link" @tap="locate(true)">
              核对<QIcon name="arrow-right" /></button
          ></view>
        </view>
        <view class="box pad">
          <text class="item-title">两种抽签能核对什么？</text>
          <text class="hint"
            ><text class="bold teal">日常抽签　</text
            >平台登记名单，用预先指定的公开随机数计算顺序。可导出名单和结果自行复算。资格、时间和名单由平台管理。</text
          >
          <text class="hint"
            ><text class="bold teal">独立见证　</text>登记方另行核实身份。至少 3
            位见证人按时签认同一份材料，公告簿留档，才能开奖。不会自动改为日常场。</text
          >
          <button class="link" @tap="openList">查看见证公示<QIcon name="arrow-right" /></button>
        </view>
        <view v-if="signed && !prefs.project" class="group-head row"
          ><text class="h2">我的日常抽签</text></view
        >
      </view>
      <view v-if="prefs.tab === 2" class="fade">
        <view class="row spread heading"
          ><text class="h1">我的签</text
          ><button class="link" @tap="sheet = 'account'"><QIcon name="settings-2" />设置</button></view
        >
        <view v-if="prefs.project" class="box pad"
          ><text class="sub">{{ privacyPause() }}</text
          ><button class="link" @tap="changeProjection(false)">关闭投屏</button></view
        >
        <view v-else-if="!signed" class="box pad">
          <text class="item-title">找回我的票根</text>
          <text class="sub daily-lead">用报名时的微信账号登录，查看日常抽签记录。</text>
          <button class="btn wide daily-lead" @tap="signin">微信登录</button>
        </view>
        <view v-else class="tabs"
          ><button v-for="(t, i) in filters" :key="t" :class="{ on: filter === i }" @tap="filter = i">
            {{ t }}
          </button></view
        >
      </view>
      <Snapshot :error="err" :slow="slow" :loading="init && signed && !prefs.project" @retry="update" />
      <view v-if="signed && !prefs.project && !init">
        <view class="box pad" v-if="shown.length">
          <button
            v-for="r in shown"
            :key="r.id"
            class="activity row gap left"
            @tap="nav(prefs.tab === 1 ? 'verify' : 'event', r.id)"
          >
            <Plate :cover="r.cover" tile /><view class="grow"
              ><text class="item-title">{{ r.title }}</text>
              <text class="caption"
                >日常 · {{ r.role === 'host' ? '我发起的' : r.my?.ticket }} · {{ stamp(r.target) }} 开奖</text
              ></view
            >
            <text class="state-tag">{{ label(r) }}</text>
          </button>
        </view>
        <view v-else-if="!err" class="box pad"
          ><text class="sub">{{ next ? '本页暂无匹配的日常抽签' : '这里还没有相关的日常抽签' }}</text></view
        >
        <button v-if="next && prefs.tab !== 0" class="link wide" @tap="more">加载更早的活动</button>
      </view>
      <view v-if="prefs.tab === 2 && !prefs.project" class="box pad">
        <text class="h2">独立见证</text>
        <text class="hint">独立登记处签发的查签凭条仅保存在当前设备。保管好本人回执。</text>
        <button v-for="p in passes" :key="p.id" class="line-link" @tap="nav('quick', p.id)">
          <view class="grow"
            ><text class="item-title">{{ p.title }}</text
            ><text class="caption">{{ p.ticket }} · {{ stamp(p.at) }}</text></view
          ><QIcon name="chevron-right" />
        </button>
        <button class="link" @tap="openList">查找见证活动与凭条<QIcon name="arrow-right" /></button>
      </view>
      <text v-if="issue" class="alert">{{ issue }}</text>
    </view>
    <view class="mobile-nav nav"
      ><button v-for="(t, i) in tabs" :key="t[0]" :class="{ selected: prefs.tab === i }" @tap="switchTab(i)">
        <QIcon :name="t[1]" :size="23" :color="prefs.tab === i ? '#075d56' : '#59706a'" /><text>{{
          t[0]
        }}</text>
      </button></view
    >
    <Sheet
      v-if="sheet === 'enter'"
      title="从活动编号进入"
      ok="打开活动"
      @ok="locate(false)"
      @close="sheet = ''"
    >
      <input
        class="field"
        v-model="number"
        placeholder="粘贴完整活动编号"
        maxlength="36"
        aria-label="完整活动编号"
        @confirm="locate(false)"
      />
      <text class="hint">日常编号以 D 开头，独立见证编号以 live- 开头。</text>
      <text v-if="issue" class="alert">{{ issue }}</text>
    </Sheet>
    <Sheet v-if="sheet === 'account'" title="账号与显示" @close="sheet = ''">
      <button class="line-link" @tap="signed ? logout() : signin()">
        <QIcon name="user-round" /><text class="grow">{{ signed ? '退出本机登录' : '微信登录' }}</text
        ><QIcon name="chevron-right" />
      </button>
      <button class="line-link" @tap="changeProjection(!prefs.project)">
        <QIcon name="eye-off" /><text class="grow">投屏时隐藏私人信息</text
        ><text class="state-tag">{{ prefs.project ? '已开启' : '已关闭' }}</text>
      </button>
      <button class="line-link" @tap="setting('reduce', !prefs.reduce)">
        <QIcon name="sparkle" /><text class="grow">减少动态效果</text
        ><text class="state-tag">{{ prefs.reduce ? '已开启' : '已关闭' }}</text>
      </button>
      <view class="tabs"
        ><button
          v-for="s in [1, 1.5, 2]"
          :key="s"
          :class="{ on: prefs.scale === s }"
          @tap="setting('scale', s)"
        >
          {{ s === 1 ? '标准' : s === 1.5 ? '大字' : '特大' }}
        </button></view
      >
      <text class="hint"
        >使用账号区分报名人，不读取通讯录或群成员。日常活动的分享卡和编号均可转发，知晓编号的人可以查看活动及匿名结果。请勿在活动描述中填写敏感信息。</text
      >
      <text v-if="issue" class="alert">{{ issue }}</text>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onHide, onShareAppMessage } from '@dcloudio/uni-app'
import Bar from '../../components/Bar.vue'
import Snapshot from '../../components/Snapshot.vue'
import Sheet from '../../components/Sheet.vue'
import Plate from '../../components/Plate.vue'
import QIcon from '../../components/Icon.vue'
import { styleKey, styleVars, prefs, useRefresh, nav, setting, reason } from '../../services/state'
import { stamp } from '../../services/format'
import {
  daily,
  label,
  ensureAccount,
  reach,
  privacyPause,
  roomShare,
  type Room,
  type Mine,
} from '../../services/daily'
import { campusLogout, sessionToken } from '../../services/campus'
import { mySlips, type LocalSlip } from '../../services/slip'
const tabs = [
  ['签厅', 'ticket'],
  ['验签', 'shield-check'],
  ['我的签', 'wallet'],
]
const filters = ['全部', '我参与的', '我发起的']
const init = ref(true),
  signed = ref(false),
  sheet = ref(''),
  number = ref(''),
  issue = ref(''),
  rows = ref<Room[]>([]),
  filter = ref(0),
  next = ref(''),
  passes = ref<LocalSlip[]>([])
let gen = 0,
  owner = '',
  pages = 1
onLoad((q) => {
  prefs.tab = [0, 1, 2].includes(Number(q?.tab)) ? Number(q?.tab) : 0
})
onShareAppMessage(() => roomShare())

onHide(() => {
  ++gen
  rows.value = []
  passes.value = []
  init.value = true
  sheet.value = ''
  issue.value = ''
})
const shown = computed(() =>
  prefs.tab === 0
    ? rows.value.slice(0, 3)
    : prefs.tab !== 2 || filter.value === 0
      ? rows.value
      : rows.value.filter((r) => r.role === (filter.value === 1 ? 'player' : 'host'))
)
async function refresh() {
  const id = ++gen,
    token = sessionToken()
  if (token !== owner || prefs.project) {
    rows.value = []
    passes.value = []
    pages = 1
    next.value = ''
    owner = token
  }
  signed.value = !!token
  if (!token || prefs.project) {
    init.value = false
    return
  }
  try {
    if (prefs.tab === 2) {
      const local = await mySlips()
      if (id !== gen || token !== sessionToken()) return
      passes.value = local
    }
    let after = ''
    const all: Room[] = []
    for (let i = 0; i < pages; i++) {
      const res = await daily<Mine>('mine', { after, limit: 12 })
      if (id !== gen || token !== sessionToken()) return
      all.push(...res.rows)
      after = res.next || ''
      if (!after) break
    }
    rows.value = all
    next.value = after
  } finally {
    if (id === gen) {
      init.value = false
      if (token !== sessionToken()) {
        signed.value = false
        rows.value = []
        passes.value = []
      }
    }
  }
}
const { slow, err, update } = useRefresh(refresh, 35000)
function switchTab(i: number) {
  prefs.tab = i
  issue.value = ''
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  void update()
}
function more() {
  if (next.value) {
    pages++
    void update()
  }
}
async function signin() {
  issue.value = ''
  try {
    await ensureAccount()
    sheet.value = ''
    await update()
  } catch (e) {
    issue.value = reason(e)
  }
}
async function logout() {
  ++gen
  rows.value = []
  signed.value = false
  sheet.value = ''
  try {
    await campusLogout()
  } catch {
    issue.value = '本地登录已清除，请在账号服务核对远端会话。'
  } finally {
    await update()
  }
}
function enter(_verify: boolean) {
  number.value = ''
  issue.value = ''
  sheet.value = 'enter'
}
function locate(check: boolean) {
  try {
    reach(number.value, check)
    sheet.value = ''
    issue.value = ''
  } catch (e) {
    issue.value = reason(e)
  }
}
function openList() {
  nav('create', '', '?kind=live')
}
function changeProjection(value: boolean) {
  setting('project', value)
  void update()
}
</script>
