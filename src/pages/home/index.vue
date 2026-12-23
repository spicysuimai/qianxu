<template>
  <view class="screen" :class="styleKey" :style="styleVars">
    <Bar @tab="switchTab" @account="sheet = 'account'" />
    <view class="wrap">
      <Snapshot :error="err" :slow="slow" :loading="!app.ready" :synced="app.synced" @retry="update" />
      <view v-if="app.ready && prefs.tab === 0" class="fade">
        <view class="heading row spread">
          <view class="row gap"
            ><text class="h1">{{ all ? '全部活动' : '近期开放' }}</text
            ><button v-if="all" class="link" @tap="showFeatured">返回精选</button></view
          >
          <button class="link new" @tap="create"><QIcon name="plus" :size="21" />发起活动</button>
        </view>
        <view v-if="!all" class="hall">
          <button v-if="hero" class="ticket feature" @tap="event(hero.id)">
            <Plate :cover="hero.cover" />
            <view class="ticket-main">
              <view class="row spread gap"
                ><text class="serif feature-title">{{ hero.title }}</text
                ><text class="state-tag">{{ phase(hero) }}</text></view
              >
              <view class="facts"
                ><text>{{ hero.seats }} 个席位</text><text>已报名 {{ hero.count }} 人</text
                ><text>{{ method(hero) }}</text></view
              >
            </view>
            <view class="tear" />
            <view class="spread row ticket-foot">
              <view class="left"
                ><text class="sub">报名截止</text><text class="time-big">{{ stamp(hero.close) }}</text></view
              >
              <view class="btn"
                >{{
                  prefs.project
                    ? '查看活动'
                    : active(hero)
                      ? '我的票根'
                      : app.user.role === 'host'
                        ? '查看详情'
                        : '查看并报名'
                }}
                <QIcon name="arrow-right" color="#ffffff" :size="20"
              /></view>
            </view>
          </button>
          <view v-else class="empty box"
            ><QIcon name="ticket" :size="35" /><text>现在没有开放报名的活动</text
            ><button class="link" @tap="all = true">查看全部活动</button></view
          >
          <view class="rail"
            ><button class="quick-entry" @tap="nav('quick')" aria-label="公开见证，查看实网抽签">
              <view class="q-icon"
                ><image src="/static/beacon.jpg" mode="aspectFill" aria-hidden="true"
              /></view>
              <view class="grow left"
                ><text class="item-title">公开见证</text>
                <text class="sub">Quicknet 实网抽签 · 离线复核</text></view
              >
              <QIcon name="arrow-up-right" :size="22" />
            </button>
            <view class="stack">
              <view class="spread row group-head"
                ><text class="h2">更多活动</text
                ><button class="link muted" @tap="all = true">
                  全部 <QIcon name="chevron-right" :size="17" /></button
              ></view>
              <Activity v-for="ev in more" :key="ev.id" :ev="ev" @open="event(ev.id)" />
              <view v-if="!more.length" class="caption">暂无其他活动</view>
            </view>
            <view class="stack recent" v-if="recent">
              <view class="row spread group-head"
                ><text class="h2">最近开奖</text
                ><button class="link muted" @tap="switchTab(1)">
                  去验签 <QIcon name="arrow-right" :size="16" /></button
              ></view>
              <button class="mini-proof" @tap="nav('verify', recent.id)">
                <view class="flourish"><QIcon name="shield-check" :size="29" /></view>
                <view class="grow left"
                  ><text class="item-title">{{ recent.title }}</text
                  ><text class="sub">{{ recent.id }} · {{ recent.count }} 张票可复核</text></view
                >
                <QIcon name="chevron-right" />
              </button>
            </view>
          </view>
        </view>
        <view v-else class="box fade pad">
          <view class="search"
            ><QIcon name="search" /><input
              v-model="query"
              placeholder="搜索活动名称或编号"
              confirm-type="search" /><button v-if="query" aria-label="清除" @tap="query = ''">
              <QIcon name="x" /></button
          ></view>
          <view class="tabs"
            ><button v-for="(x, i) in filters" :key="x" :class="{ on: filter === i }" @tap="filter = i">
              {{ x }}
            </button></view
          >
          <Activity v-for="ev in found" :key="ev.id" :ev="ev" view="all" @open="event(ev.id)" />
          <view v-if="!found.length" class="empty">没有匹配的活动</view>
        </view>
        <view class="trust-foot"
          ><QIcon name="shield-check" color="#63766e" :size="16" /><text
            >模拟见证 · 未获得独立见证</text
          ></view
        >
      </view>
      <view v-if="app.ready && prefs.tab === 1" class="fade narrow">
        <view class="heading row spread"
          ><text class="h1">公开验签</text
          ><button class="link" @tap="nav('lab')"><QIcon name="flask-conical" />公平实验室</button></view
        >
        <button class="quick-entry" @tap="nav('quick')" aria-label="公开见证，查看实网抽签">
          <view class="q-icon"><image src="/static/beacon.jpg" mode="aspectFill" aria-hidden="true" /></view>
          <view class="grow left"
            ><text class="item-title">公开见证</text>
            <text class="sub">Quicknet 实网抽签 · 离线复核</text></view
          >
          <QIcon name="arrow-up-right" :size="22" />
        </button>
        <view class="box verify-intro pad">
          <text class="h2 serif">每张票，都可以自己核对</text>
          <text class="sub">输入活动编号，核对已封存的名单、承诺与完整顺位。</text>
          <view class="search"
            ><QIcon name="scan-line" /><input
              v-model="code"
              placeholder="活动编号，如 INK005"
              maxlength="64"
              confirm-type="search"
              @confirm="locate" /><button class="link" @tap="locate">
              核对<QIcon name="arrow-right" :size="17" /></button
          ></view>
        </view>
        <view class="group-head row spread"
          ><text class="h2">可核对的场次</text><text class="caption">模拟见证</text></view
        >
        <Activity v-for="ev in verifiable" :key="ev.id" :ev="ev" view="check" @open="nav('verify', ev.id)" />
        <view v-if="!verifiable.length" class="empty">暂时没有封存场次</view>
        <text class="hint">页面可核对本机演示数据。真实独立核验需要在应用之外留存材料和受信工具。</text>
      </view>
      <view v-if="app.ready && prefs.tab === 2" class="fade narrow">
        <view class="heading row spread"
          ><text class="h1">我的签</text
          ><view class="row gap"
            ><button class="circle" aria-label="消息通知" @tap="notes">
              <QIcon name="bell" /><view v-if="unread" class="notify" /></button
            ><button class="circle" aria-label="设置" @tap="sheet = 'account'">
              <QIcon name="settings" /></button></view
        ></view>
        <button class="id-card" @tap="sheet = 'account'">
          <view class="id-face"><QIcon name="user-round" color="#f8f5eb" :size="27" /></view
          ><view class="grow left"
            ><text class="h2">{{ prefs.project ? '投屏模式' : app.user.name }}</text
            ><text class="sub">{{
              prefs.project ? '已隐藏个人票根及回执' : '本地演示身份 · 点击切换'
            }}</text></view
          ><QIcon name="chevron-right" />
        </button>
        <view class="tabs"
          ><button
            v-for="(x, i) in ['我参与的', '我发起的']"
            :key="i"
            :class="{ on: mine === i }"
            @tap="mine = i"
          >
            {{ x }}
          </button></view
        >
        <view v-if="prefs.project" class="empty"
          >投屏模式下已隐藏私人信息<button class="link" @tap="setting('project', false)">
            关闭投屏模式
          </button></view
        >
        <view v-else-if="!personal.length" class="empty"
          ><QIcon name="wallet" :size="36" /><text>{{ mine ? '暂时没有发起的活动' : '暂时没有票根' }}</text
          ><button class="link" @tap="mine ? create() : switchTab(0)">
            {{ mine ? '发起活动' : '去签厅看看' }}
          </button></view
        >
        <Activity
          v-for="ev in prefs.project ? [] : personal"
          :key="ev.id"
          :ev="ev"
          :view="mine ? 'all' : 'mine'"
          @open="event(ev.id)"
        />
        <button class="line-link divider" @tap="nav('lab')">
          <QIcon name="flask-conical" /><text class="grow">公平实验室</text><QIcon name="chevron-right" />
        </button>
        <button class="line-link" @tap="sheet = 'about'">
          <QIcon name="book-open" /><text class="grow">关于签序与数据使用</text><QIcon name="chevron-right" />
        </button>
      </view>
    </view>
    <view class="mobile-nav nav">
      <button v-for="(t, i) in tabs" :key="i" :class="{ selected: prefs.tab === i }" @tap="switchTab(i)">
        <QIcon :name="t[1]" :size="24" :color="prefs.tab === i ? '#075d56' : '#59706a'" /><text>{{
          t[0]
        }}</text>
      </button>
    </view>
    <Sheet v-if="sheet === 'account'" title="演示身份与显示" @close="sheet = ''">
      <text class="sub">身份仅用于本机演示。切换后只显示该身份的回执和通知。</text>
      <button v-for="u in users" :key="u.id" class="line-link" @tap="choose(u.id)">
        <QIcon :name="u.icon" /><text class="grow">{{ u.name }}</text
        ><QIcon v-if="u.id === app.user.id" name="circle-check" />
      </button>
      <view class="divider line-link"
        ><text class="grow">减少动态效果</text
        ><switch
          aria-label="减少动态效果"
          :aria-checked="prefs.reduce"
          color="#075d56"
          :checked="prefs.reduce"
          @change="toggleReduce"
      /></view>
      <view class="line-link"
        ><text class="grow">投屏隐藏私人信息</text
        ><switch
          aria-label="投屏隐藏私人信息"
          :aria-checked="prefs.project"
          color="#075d56"
          :checked="prefs.project"
          @change="toggleProject"
      /></view>
      <view class="row spread line-link wraprow"
        ><text>文字大小</text
        ><view class="row gap"
          ><button
            v-for="v in [1, 1.5, 2]"
            :key="v"
            class="chip"
            :class="{ on: prefs.scale === v }"
            @tap="setting('scale', v)"
          >
            {{ v * 100 }}%
          </button></view
        ></view
      >
      <button class="link" @tap="sheet = 'about'">
        关于本机演示 <QIcon name="chevron-right" :size="16" />
      </button>
    </Sheet>
    <Sheet
      v-if="sheet === 'host'"
      title="进入发起人视角"
      ok="切换身份并发起"
      :busy="switching"
      @close="sheet = ''"
      @ok="choose('host', true)"
    >
      <text class="body"
        >发起人可以设定活动信息、发布和分享，不能报名、指定结果或重抽。可随时在「演示场次」中切回同学身份体验报名。</text
      >
    </Sheet>
    <Sheet v-if="sheet === 'notices'" title="消息通知" @close="sheet = ''">
      <text v-if="!app.notices.length || prefs.project" class="sub">{{
        prefs.project ? '投屏中隐藏私人通知' : '暂时没有通知'
      }}</text>
      <button
        v-for="u in prefs.project ? [] : app.notices"
        :key="u.id"
        class="line-link"
        @tap="event(u.eventId)"
      >
        <view class="grow"
          ><text class="item-title">{{ u.title }}</text
          ><text class="sub">{{ u.detail }}</text
          ><text class="caption">{{ stamp(u.at) }}</text></view
        ><QIcon name="chevron-right" />
      </button>
    </Sheet>
    <Sheet v-if="sheet === 'about'" title="关于签序" @close="sheet = ''">
      <view class="copy"
        ><text>签序是校园活动报名与公开验签工具。活动有独立编号，每次报名都有一张可以核对的匿名票。</text
        ><text
          >普通票根使用本机合成身份和模拟信标。公开见证使用真实 Quicknet
          信标，联调场仍由本机模拟持钥，不发放实际席位。匿名票号、档位、顺位和变更用于公开复算。补偿档可能透露近期参与经历。</text
        ><text
          >本机保存演示身份、显示偏好与草稿；服务端的演示记录在清理演示数据库前保留。请勿填写姓名、学号、联系方式或其他真实隐私信息。</text
        ></view
      >
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import Bar from '../../components/Bar.vue'
import Snapshot from '../../components/Snapshot.vue'
import Plate from '../../components/Plate.vue'
import Activity from '../../components/Activity.vue'
import QIcon from '../../components/Icon.vue'
import Sheet from '../../components/Sheet.vue'
import {
  app,
  prefs,
  styleKey,
  styleVars,
  nav,
  msg,
  reload,
  login,
  api,
  reason,
  useRefresh,
  setting,
} from '../../services/state'
import { stamp, method, phase, active } from '../../services/format'
import type { Identity, Notice } from '../../services/types'
const sheet = ref(''),
  filter = ref(0),
  all = ref(false),
  mine = ref(0),
  switching = ref(false),
  query = ref(''),
  code = ref('')
const tabs = [
  ['签厅', 'ticket'],
  ['验签', 'shield-check'],
  ['我的签', 'wallet'],
]
const users: { id: Identity; name: string; icon: string }[] = [
  { id: 'student', name: '本同学', icon: 'user-round-check' },
  { id: 'peer', name: '另一位同学', icon: 'user-round' },
  { id: 'host', name: '活动发起人', icon: 'landmark' },
  { id: 'guest', name: '访客', icon: 'eye' },
]
const filters = ['全部', '报名中', '待开奖', '已开奖']
const open = computed(() => app.events.filter((e) => e.phase === 'open').sort((a, b) => a.close - b.close))
const hero = computed(() => open.value.find((e) => e.id === 'BLUE01') || open.value[0])
const more = computed(() =>
  [
    ...open.value.filter((e) => e !== hero.value),
    ...app.events.filter((e) => ['review', 'sealed'].includes(e.phase)),
  ].slice(0, 3)
)
const verifiable = computed(() =>
  app.events
    .filter((e) => ['drawn', 'closed', 'sealed', 'failed'].includes(e.phase))
    .sort((a, b) => b.plan - a.plan)
)
const recent = computed(() => verifiable.value.find((e) => e.phase === 'drawn') || verifiable.value[0])
const found = computed(() =>
  app.events.filter(
    (e) =>
      (e.title + e.id).toUpperCase().includes(query.value.trim().toUpperCase()) &&
      (!filter.value ||
        [['open'], ['review', 'sealed'], ['closed', 'drawn']][filter.value - 1].includes(e.phase))
  )
)
const personal = computed(() =>
  app.events
    .filter((e) => (mine.value ? e.canManage : e.my))
    .sort(
      (a, b) =>
        Number(['closed', 'cancelled'].includes(a.phase)) - Number(['closed', 'cancelled'].includes(b.phase))
    )
)
const unread = computed(() => !prefs.project && app.notices.some((x) => !x.read))
onLoad((q) => {
  prefs.tab = [1, 2].includes(Number(q?.tab)) ? Number(q?.tab) : 0
})
const { err, slow, update } = useRefresh(reload)
function showFeatured() {
  all.value = false
  query.value = ''
  filter.value = 0
}
function switchTab(i: number) {
  if (prefs.tab === i && i === 0) all.value = false
  prefs.tab = i
  sheet.value = ''
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
function event(id: string) {
  sheet.value = ''
  nav('event', id)
}
function create() {
  if (app.user.role === 'host') nav('create')
  else sheet.value = 'host'
}
async function choose(id: Identity, go = false) {
  if (switching.value) return
  switching.value = true
  try {
    await login(id)
    await reload()
    mine.value = id === 'host' ? 1 : 0
    sheet.value = ''
    if (go) nav('create')
    else msg('已切换演示身份')
  } catch (e) {
    msg(reason(e))
  } finally {
    switching.value = false
  }
}
function toggleReduce(e: any) {
  setting('reduce', e.detail.value)
}
function toggleProject(e: any) {
  setting('project', e.detail.value)
}
async function notes() {
  sheet.value = 'notices'
  if (unread.value)
    try {
      app.notices = (await api<{ notices: Notice[] }>('notices/read', {})).notices
    } catch (e) {
      msg(reason(e))
    }
}
function locate() {
  const id = code.value.trim().toUpperCase()
  if (!id) return msg('请输入活动编号')
  if (/^(try|live)-[0-9a-f]{24}$/i.test(id)) return nav('quick', id.toLowerCase())
  if (!app.events.find((e) => e.id.toUpperCase() === id)) return msg('找不到这场活动，请核对编号')
  nav('verify', id)
}
</script>
