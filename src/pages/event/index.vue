<template>
  <view class="screen inner" :class="styleKey" :style="styleVars">
    <Bar :title="my ? '我的票根' : '活动详情'" />
    <view class="wrap">
      <Snapshot v-if="!notFound" :error="err" :slow="slow" :loading="!ev" :synced="synced" @retry="update" />
      <view v-if="notFound" class="empty"
        >找不到这场活动<button class="btn" @tap="home()">回签厅</button></view
      >
      <view v-if="ev" class="two-up fade">
        <view class="col">
          <view class="ticket detail" :class="{ 'stamp-in': animate, sealed: ev.phase === 'sealed' }">
            <Plate :cover="ev.cover" :small="!!my" />
            <view class="ticket-main">
              <view class="row gap spread"
                ><text class="serif feature-title">{{ ev.title }}</text>
                <button v-if="my" class="code" @tap="copy(my.ticketId)">{{ my.ticketId }}</button>
                <text v-else class="state-tag">{{ phase(ev) }}</text>
              </view>
              <view class="facts"
                ><text>{{ ev.id }}</text
                ><text>{{ method(ev) }}</text
                ><text>{{ ev.seats }} 个席位</text></view
              >
            </view>
            <view class="tear" />
            <view v-if="my" class="verdict">
              <text class="serif verdict-title">{{ result(ev) }}</text>
              <text class="sub">{{ subtitle }}</text>
              <view v-if="my.rank" class="ruler">
                <view class="ticks" aria-hidden="true">
                  <view
                    v-for="i in marks"
                    :key="i"
                    class="tick"
                    :style="{ animationDelay: Math.min(165, i * 5) + 'ms' }"
                    :class="{ top: i <= ev.seats, spot: i === my.rank }"
                  />
                </view>
                <view class="spread row"
                  ><text class="caption">中签区 · {{ Math.min(ev.count, ev.seats) }} 席</text
                  ><text class="caption teal bold">你在第 {{ my.rank }} 位</text></view
                >
              </view>
            </view>
            <view v-else-if="hasDraw" class="verdict">
              <text class="serif verdict-title">{{
                !ev.count ? '无人报名' : ev.count <= ev.seats ? '全员中签' : phase(ev)
              }}</text>
              <text class="sub"
                >{{ ev.count }} 人参与 · {{ ev.holders.length }} 人当前持席 ·
                {{ ev.waiting.length }} 人候补</text
              >
            </view>
            <view v-else class="pad">
              <view class="row spread gap"
                ><view
                  ><text class="caption">有效报名</text><text class="h2">{{ ev.count }} 人</text></view
                ><view
                  ><text class="caption">报名截止 · 北京时间</text
                  ><text class="h2">{{ stamp(ev.close) }}</text></view
                ></view
              >
              <view class="line-meter"
                ><view :style="{ width: Math.min(100, (100 * ev.count) / ev.seats) + '%' }"
              /></view>
              <text class="caption">{{
                ev.cancellation ||
                (!ev.issued || ev.issued < 300 ? '每人一票，报名人数可超过席位数' : '本场票号已发完')
              }}</text>
            </view>
            <view class="tear" />
            <view class="pad ticket-data">
              <view v-if="countdown" class="row spread gap clock-line"
                ><text class="sub">{{ countdown.label }}</text
                ><text class="bold clock-text">{{ err ? '等待重新同步' : countdown.value }}</text></view
              >
              <view v-if="my && my.status !== 'withdrawn'" class="row spread gap"
                ><text class="sub">首轮机会</text
                ><text class="bold">{{
                  my.probability != null ? pct(my.probability, 4) : '名单封存后计算'
                }}</text></view
              >
              <view v-if="my && my.tier" class="row spread gap"
                ><text class="sub">本票档位</text><text>{{ tierName(my.tier) }} · {{ my.tier }}</text></view
              >
              <view class="row spread gap"
                ><text class="sub">{{ hasDraw ? '递补截止' : '预定开奖' }}</text
                ><text class="bold">{{ stamp(hasDraw ? ev.settle : ev.targetAt, 'sec') }}</text></view
              >
              <view v-if="my && my.status === 'waiting' && !closed" class="row spread gap"
                ><text class="sub">正在等候</text><text>你前面还有 {{ Number(my.wait) - 1 }} 人</text></view
              >
              <button v-if="my" class="barcode" aria-label="查看个人回执" @tap="receipt">
                <view class="bars" /><text class="mono">{{ my.ticketId }}</text>
              </button>
              <view v-else class="row gap"
                ><QIcon name="map-pin" :size="17" /><text class="sub">{{ ev.location }}</text></view
              >
            </view>
          </view>
          <button v-if="my" class="line-link" @tap="receipt">
            <QIcon name="ticket-check" /><view class="grow"
              ><text>登记回执</text
              ><text class="sub">仅本人可见 · {{ stamp(my.joinedAt, 'sec') }}</text></view
            ><QIcon name="chevron-right" />
          </button>
          <button v-if="hasDraw || ev.phase === 'sealed'" class="line-link" @tap="nav('verify', id)">
            <QIcon name="shield-check" /><view class="grow"
              ><text>查看验签</text><text class="sub">模拟见证 · 第 {{ ev.round }} 轮</text></view
            ><QIcon name="chevron-right" />
          </button>
          <button v-if="my && ev.mode === 'care'" class="line-link" @tap="sheet = 'chance'">
            <QIcon name="chart-no-axes-column-increasing" /><text class="grow">我的机会怎么算？</text
            ><QIcon name="chevron-right" />
          </button>
          <button v-if="hasDraw" class="line-link" @tap="sheet = 'changes'">
            <QIcon name="list-ordered" /><text class="grow">递补记录</text
            ><text class="sub">{{ ev.changes.length }} 次变更</text><QIcon name="chevron-right" />
          </button>
          <button v-if="can('withdraw') && my" class="line-link" @tap="ask('withdraw')">
            <QIcon name="rotate-ccw" /><text class="grow">撤回报名</text><QIcon name="chevron-right" />
          </button>
          <button v-if="can('release') && my" class="line-link danger-text" @tap="ask('release')">
            放弃我的席位
          </button>
          <button v-if="can('leave') && my" class="line-link danger-text" @tap="ask('leave')">
            退出候补
          </button>
        </view>
        <view class="col">
          <view class="group-head row spread first"
            ><text class="h2">活动安排</text
            ><button class="link" @tap="sheet = 'share'">
              <QIcon name="share-2" :size="17" />分享
            </button></view
          >
          <view class="paper">
            <text class="body">{{ ev.description || '请按票面时间到场，并出示最新有效票根。' }}</text>
            <view class="info-row"
              ><QIcon name="calendar-days" :size="18" /><text>{{ stamp(ev.start) }} 开始</text></view
            >
            <view class="info-row"
              ><QIcon name="map-pin" :size="18" /><text>{{ ev.location }}</text></view
            >
            <view class="info-row"
              ><QIcon name="landmark" :size="18" /><text>{{ ev.host }} · 本机演示登记</text></view
            >
          </view>
          <view class="group-head row spread"
            ><text class="h2">抽签进度</text><text class="caption">北京时间</text></view
          >
          <view class="paper">
            <view
              v-for="(t, i) in timeline"
              :key="i"
              class="timeline"
              :class="{ past: t.done, current: t.next }"
            >
              <view class="bead" /><view class="grow"
                ><view class="row spread gap"
                  ><text class="bold">{{ t.name }}</text
                  ><text class="sub">{{ stamp(t.at, 'sec') }}</text></view
                >
                <text v-if="t.note" class="caption">{{ t.note }}</text></view
              >
            </view>
            <view class="seals" v-if="ev.phase !== 'open' && ev.phase !== 'cancelled'">
              <view v-for="i in 4" :key="i" class="seal" :class="{ made: ev.witnesses >= i }"
                ><QIcon :name="ev.witnesses >= i ? 'check' : 'clock-3'" :size="15" />{{ i }}</view
              >
              <text class="caption">模拟见证 {{ ev.witnesses }} / 4</text>
            </view>
          </view>
          <button class="line-link" @tap="sheet = 'rules'">
            <QIcon name="book-open" /><text class="grow">抽签规则与公开范围</text
            ><text class="sub">{{ method(ev) }}</text
            ><QIcon name="chevron-right" />
          </button>
          <button class="line-link" @tap="sheet = 'record'">
            <QIcon name="archive" /><text class="grow">登记公告与凭证</text><QIcon name="chevron-right" />
          </button>
          <button v-if="ev.phase === 'review'" class="line-link" @tap="sheet = 'roster'">
            <QIcon name="list-ordered" /><text class="grow">核对截止名单</text><QIcon name="chevron-right" />
          </button>
          <button v-if="my && can('dispute')" class="line-link" @tap="ask('dispute')">
            <QIcon name="circle-help" /><text class="grow">向登记方申请复核</text
            ><QIcon name="chevron-right" />
          </button>
          <view class="demo-block">
            <view class="row spread gap"
              ><text class="bold">本机演示</text><text class="caption">模拟身份与见证</text></view
            >
            <text class="caption">每场有独立的演示时钟。推进后不能回退，也不能挑选中签人。</text>
            <view class="row wraprow gap">
              <button v-if="can('advance')" class="chip" @tap="ask('advance')">
                <QIcon name="step-forward" :size="16" />{{ advanceLabel }}
              </button>
              <button v-if="can('demoRelease')" class="chip" @tap="ask('demoRelease')">模拟他人放弃</button>
              <button v-if="can('fill')" class="chip" @tap="ask('fill')">补充模拟报名</button>
              <button v-if="can('cancel')" class="chip danger-text" @tap="ask('cancel')">取消活动</button>
              <button v-if="app.user.role !== 'student' && !prefs.project" class="chip" @tap="switchUser">
                切回同学身份
              </button>
              <button class="link" @tap="update"><QIcon name="refresh-cw" :size="16" />刷新</button>
            </view>
          </view>
          <text class="hint"
            >所有场次仅供演示，不代表真实独立登记或实际获席。{{
              prefs.project ? '投屏已隐藏个人状态。' : ''
            }}</text
          >
        </view>
      </view>
    </view>
    <view v-if="ev" class="dock"
      ><view class="dock-inner">
        <button class="link dock-assist" @tap="second">
          <QIcon :name="hasDraw ? 'shield-check' : 'book-open'" />{{ hasDraw ? '验签' : '规则' }}
        </button>
        <button class="btn grow" :disabled="posting || !!err" @tap="primary">
          {{ primaryLabel }} <QIcon name="arrow-right" color="#ffffff" :size="19" />
        </button> </view
    ></view>
    <Sheet
      v-if="ev && sheet === 'confirm'"
      :title="prompt[0]"
      :ok="prompt[1]"
      :danger="danger"
      :busy="posting"
      :disabled="!!err"
      @close="dismiss"
      @ok="submit"
    >
      <view class="copy">
        <view class="row gap"
          ><Plate :cover="ev.cover" tile /><view class="grow"
            ><text class="item-title">{{ ev.title }}</text
            ><text class="sub">{{ ev.id }} · {{ prefs.project ? '演示场次' : app.user.name }}</text></view
          ></view
        >
        <text>{{ prompt[2] }}</text>
        <text v-if="action === 'join'" class="sub"
          >仅登记本场匿名票号、档位及结果。{{
            ev.mode === 'care' ? '知道票号的人可能从补偿档推断你的参与经历。' : ''
          }}报名截止前可撤回，重报仍用原票。</text
        >
        <input
          v-if="action === 'fill'"
          class="field"
          v-model="note"
          type="number"
          placeholder="新增人数"
          maxlength="3"
        />
        <textarea
          v-if="action === 'cancel' || action === 'dispute'"
          v-model="note"
          :maxlength="action === 'cancel' ? 120 : 300"
          class="field area"
          placeholder="填写原因，请勿包含个人资料"
        />
        <view v-if="action === 'dispute'"
          ><view v-for="v in ev.disputes" :key="v.id" class="sub"
            ><text class="bold">{{ v.reason }}</text> · {{ v.answer || '待复核' }}</view
          ></view
        >
        <text class="caption">模拟登记渠道 · {{ stamp(ev.now, 'sec') }} · 北京时间</text>
        <text v-if="issue" class="alert">{{ issue }}</text>
        <button v-if="issue" class="link" @tap="queryLatest">关闭并查询最新状态</button>
      </view>
    </Sheet>
    <Sheet
      v-if="ev && my && sheet === 'receipt'"
      title="我的登记回执"
      ok="保存私人回执"
      @close="sheet = ''"
      @ok="saveReceipt"
    >
      <view class="copy">
        <view class="receipt-hero row spread"
          ><text class="serif h1">{{ my.ticketId }}</text
          ><QIcon name="ticket-check" :size="32"
        /></view>
        <view class="row spread gap"
          ><text class="sub">登记状态</text><text>{{ result(ev) }}</text></view
        >
        <view class="row spread gap"
          ><text class="sub">登记记录</text><text>{{ ev.id }} · {{ stamp(my.joinedAt, 'sec') }}</text></view
        >
        <text class="sub"
          >本场票号用于定位与复算，号码先后不代表中签优先级。截止前重报使用原票，私人回执请自行保管。</text
        >
        <text class="caption">回执编号 · 点击复制</text
        ><button class="hash" @tap="copy(my.receipt)">{{ my.receipt }}</button>
        <text v-if="my.candidates && ev.mode === 'care'" class="sub"
          >历史候选档 · 常规 {{ my.candidates.regular }}，稀缺
          {{ my.candidates.scarce }}。以封存时的报名比例定档。</text
        >
        <view v-for="item in personal?.actions || []" :key="item.seq" class="row spread gap"
          ><text>#{{ item.seq }} · {{ actionName[item.action] || item.action }}</text
          ><text class="sub">{{ stamp(item.at, 'sec') }}</text></view
        >
        <text v-if="personal" class="hash caption" selectable>历史版本 {{ personal.hist }}</text>
        <text v-if="issue" class="alert">{{ issue }}</text>
      </view>
    </Sheet>
    <Sheet
      v-if="ev && sheet === 'share'"
      title="分享公开活动"
      ok="复制活动编号"
      @ok="copy(id)"
      @close="sheet = ''"
    >
      <view class="copy"
        ><Plate :cover="ev.cover" small /><text class="h2">{{ ev.title }}</text
        ><text>{{ ev.id }} · {{ phase(ev) }}</text
        ><text class="sub">分享内容不含私人回执。当前为本机演示，链接只能在能访问本机服务的环境打开。</text>
        <!-- #ifdef H5 -->
        <button class="btn secondary" @tap="copy(shareLink(id) || id)">复制活动链接</button>
        <!-- #endif -->
        <!-- #ifdef MP-WEIXIN -->
        <button class="btn secondary" open-type="share">分享给微信好友</button>
        <!-- #endif -->
      </view>
    </Sheet>
    <Sheet
      v-if="ev && sheet === 'roster'"
      :title="hasDraw ? '完整原始顺位' : ev.phase === 'review' ? '截止名单' : '封存名单'"
      @close="sheet = ''"
    >
      <text v-if="ev.reviewNote" class="sub">{{ ev.reviewNote }}</text>
      <Roster :ev="ev" :replay="hasDraw" @replay="replay" />
    </Sheet>
    <Sheet v-if="ev && sheet === 'changes'" title="递补记录" @close="sheet = ''">
      <view class="copy"
        ><text class="sub">按原始顺位递补，已放弃与已退出者跳过。原始名次始终保留。</text>
        <view v-for="(v, i) in ev.changes" :key="i" class="event-log"
          ><text class="bold">{{ v.ticketId }} {{ v.action === 'leave' ? '退出候补' : '放弃席位' }}</text
          ><text v-if="v.promoted" class="teal"> → {{ v.promoted }} 递补</text
          ><text class="caption">{{ stamp(v.at, 'sec') }}</text></view
        >
        <text v-if="!ev.changes.length" class="empty">尚无变更记录</text>
        <button v-if="can('demoRelease')" class="btn secondary" @tap="ask('demoRelease')">
          模拟他人放弃
        </button></view
      >
    </Sheet>
    <Sheet
      v-if="ev && sheet === 'record'"
      title="登记公告与凭证"
      ok="导出公开材料"
      @ok="download"
      @close="sheet = ''"
    >
      <view class="copy">
        <text class="bold">{{ ev.id }}　·　{{ ev.title }}</text
        ><text class="sub"
          >模拟登记簿保留本场公告与变更。发布后锁定规则、名额、承诺和未来轮次。本机演示不构成外部信任依据。</text
        >
        <button class="btn secondary" @tap="registry">{{ registryText }}</button>
        <view v-for="item in ev.timeline" :key="item.title + item.at" class="event-log"
          ><text class="caption">{{ stamp(item.at, 'sec') }}</text
          ><text class="bold">{{ item.title }}</text
          ><text class="sub">{{ item.detail }}</text></view
        >
        <view v-for="v in hashes" :key="v[0]"
          ><text class="caption">{{ v[0] }}</text
          ><button class="hash" @tap="copy(v[1])">{{ v[1] }}</button></view
        >
      </view>
    </Sheet>
    <Sheet
      v-if="ev && (sheet === 'rules' || sheet === 'chance')"
      :title="sheet === 'chance' ? '我的机会' : '抽签规则与公开范围'"
      ok="打开公平实验室"
      @ok="openLab"
      @close="sheet = ''"
    >
      <view class="copy">
        <view v-if="my && my.probability != null" class="receipt-hero"
          ><text class="caption">{{ my.ticketId }} · {{ tierName(my.tier) }}</text
          ><text class="h1">{{ pct(my.probability, 4) }}</text
          ><text>等权 {{ pct(chance, 4) }} · {{ delta }}</text></view
        >
        <text class="bold">{{ method(ev) }} · {{ ev.seats }} 席 · 最多发放 300 张票</text>
        <text
          >报名截止时按有效人数计算首轮等权机会，人数不超过名额时全员中签。获席者和候补分别乱序，递补时不再加权。</text
        >
        <text v-if="ev.mode === 'care'"
          >首次参与者保留等权机会。连续未中至少两次可申请补偿。上次获席者参与分担。等权机会不高于 10%
          时，近期多次获席或最近半席机会内有获席者也参与分担，个人至少保留等权机会的 76%。</text
        >
        <text v-if="ev.mode === 'care'"
          >从最近参场向前累计每场等权机会，最多一席或 100 次。近期没有获席者，累计不足 1/4 席最多申请 5
          分，不足半席最多 12 分，其后最多 36
          分。无可分担者时维持等权。仅公开限分后档位，仍可能透露部分经历。</text
        >
        <text
          >公示本场匿名票号、档位、承诺、原始顺序和变更记录。凭证与记录保存在本机演示库。本人可从票根提交复核，不能事后补报名。</text
        >
        <text class="sub"
          >模拟登记 · 4 人中至少 3
          人签认同一份名单，见证逾期则本场不成立。使用预定轮次的模拟信标，不能换轮或重抽。</text
        >
        <text class="caption mono">v2 / focus8-v3 / order3</text>
      </view>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { ref, computed } from 'vue'
import { onLoad, onShow, onHide, onUnload, onShareAppMessage } from '@dcloudio/uni-app'
import Bar from '../../components/Bar.vue'
import Plate from '../../components/Plate.vue'
import QIcon from '../../components/Icon.vue'
import Sheet from '../../components/Sheet.vue'
import Snapshot from '../../components/Snapshot.vue'
import Roster from '../../components/Roster.vue'
import type { Draw } from '../../services/types'
import {
  app,
  prefs,
  styleKey,
  styleVars,
  copy,
  msg,
  nav,
  home,
  requestKey,
  api,
  save,
  reason,
  ensureSession,
  login,
  useRefresh,
  sharePath,
  shareLink,
  reload,
  ApiError,
} from '../../services/state'
import { idOf, phase, result, stamp, pct, tierName, method } from '../../services/format'
const id = ref(''),
  ev = ref<Draw>(),
  synced = ref(0),
  sheet = ref(''),
  note = ref(''),
  issue = ref(''),
  posting = ref(false),
  action = ref(''),
  animate = ref(false),
  notFound = ref(false)
const personal = ref<{ hist: string; actions: { action: string; at: number; seq: number }[] }>()
const my = computed(() => (prefs.project || account.value !== app.epoch ? null : ev.value?.my))
// Only estimate the display between signed-in reads. The server decides every cutoff.
const tickAt = ref(Date.now())
let clockTimer: ReturnType<typeof setInterval> | undefined
const countdown = computed(() => {
  const e = ev.value
  if (!e) return null
  const target =
    e.phase === 'open' ? e.close : e.phase === 'sealed' ? e.targetAt : e.phase === 'drawn' ? e.settle : 0
  if (!target) return null
  const label = e.phase === 'open' ? '距报名截止' : e.phase === 'sealed' ? '距预定开奖' : '距递补截止'
  const remaining = Math.ceil((target - e.now - Math.max(0, tickAt.value - synced.value)) / 1000)
  if (remaining <= 0) return { label, value: '正在同步进度' }
  const fmt = (num: number) => String(num).padStart(2, '0')
  const days = Math.floor(remaining / 86400)
  const time = [Math.floor(remaining / 3600) % 24, Math.floor(remaining / 60) % 60, remaining % 60]
    .map(fmt)
    .join(':')
  return { label, value: (days ? days + ' 天 ' : '') + time }
})
function stopClock() {
  clearInterval(clockTimer)
}
onShow(() => {
  stopClock()
  tickAt.value = Date.now()
  clockTimer = setInterval(() => {
    const prev = countdown.value?.value
    tickAt.value = Date.now()
    if (prev && prev !== '正在同步进度' && countdown.value?.value === '正在同步进度' && !posting.value)
      void update()
  }, 1000)
})
onHide(stopClock)
onUnload(stopClock)
const closed = computed(() => ev.value?.phase === 'closed')
const hasDraw = computed(() => closed.value || ev.value?.phase === 'drawn')
const chance = computed(() => (ev.value?.count ? Math.min(1, ev.value.seats / ev.value.count) : 0))
const delta = computed(() => {
  const d = 100 * ((my.value?.probability ?? 0) - chance.value)
  return Math.abs(d) < 0.000001
    ? '与等权相同'
    : (d > 0 ? '增加 ' : '减少 ') + Number(Math.abs(d).toFixed(4)) + ' 个百分点'
})
const hashes = computed(() =>
  [
    ['种子承诺 S', ev.value?.commitment || ''],
    ['封存承诺 C', ev.value?.sealHash || ''],
    ['种子原文', ev.value?.seed || ''],
  ].filter((x) => x[1])
)
function can(a: string) {
  return !!ev.value?.actions.includes(a)
}
const marks = computed(() => {
  const n = ev.value?.order.length || 0,
    rank = my.value?.rank || 0
  return n <= 36
    ? Array.from({ length: n }, (_, i) => i + 1)
    : Array.from(
        new Set([...Array.from({ length: 33 }, (_, i) => Math.round(1 + ((n - 1) * i) / 32)), rank])
      ).sort((a, b) => a - b)
})
const subtitle = computed(() => {
  const e = ev.value!,
    p = my.value
  if (e.phase === 'cancelled') return e.cancellation
  if (e.phase === 'failed') return '未取得有效见证，本场不参与结算'
  if (p?.status === 'withdrawn') return '本票已退出本场，截止前可恢复原票'
  if (p?.rank)
    return '原始第 ' + p.rank + ' 位 · ' + (e.seats >= e.count ? '全员中签' : '前 ' + e.seats + ' 位中签')
  return e.phase === 'open'
    ? '报名截止前可撤回 · 席位尚未确定'
    : e.phase === 'sealed'
      ? '请核对票号与档位，等待预定信标'
      : '截止名单复核中'
})
const timeline = computed(() => {
  const e = ev.value!,
    stage = ['open', 'review', 'sealed', 'drawn', 'closed'].indexOf(e.phase)
  return [
    { name: '报名截止', at: e.close, note: e.count + ' 人已报名' },
    { name: '异议复核', at: e.review, note: '' },
    { name: '见证截止', at: e.bind, note: '同稿至少 3 人签认' },
    { name: '预定开奖', at: e.targetAt, note: '模拟信标 · 第 ' + e.round + ' 轮' },
    { name: '递补截止', at: e.settle, note: '' },
  ].map((v, i) => ({ ...v, done: stage >= [1, 2, 2, 3, 4][i], next: i === [0, 1, 3, 4, -1][stage] }))
})
const advanceLabel = computed(
  () =>
    ({
      open: '推进至报名截止',
      review: '推进至封存',
      sealed: '推进至开奖',
      drawn: '结束递补',
      closed: '',
      cancelled: '',
      failed: '',
    })[ev.value?.phase || 'closed']
)
const actionName: Record<string, string> = {
  join: '报名',
  withdraw: '撤回',
  leave: '退出候补',
  release: '放弃席位',
}
const prompt = computed(
  () =>
    (
      ({
        join: [
          '确认本人报名',
          '在模拟登记方确认',
          '每人限一张有效票。报名成功后会签发私人回执，获席与否以本场原始顺位为准。',
        ],
        withdraw: ['撤回报名', '确认撤回', '本次报名将退出有效名单。截止前可恢复同一张票，截止后无法恢复。'],
        release: ['放弃席位', '确认放弃', '席位将按原始顺位立即递补，不能收回。已获席记录仍保留。'],
        leave: ['退出候补', '确认退出', '退出后本场不会再递补给你，无法撤销。'],
        dispute: ['申请复核', '提交登记方', '登记方会按原始记录核对票号、档位和授权。不能用异议补报名。'],
        cancel: ['取消活动', '确认取消活动', '整场取消后不可再报名，原活动编号与资源不会释放。'],
        fill: ['补充模拟报名', '加入模拟参与者', '只增加独立的合成身份，不能指定票号、权重或结果。'],
        advance: [
          '推进演示时钟',
          advanceLabel.value,
          '仅本场时间前进。请确认已完成当前步骤，推进后无法回退。',
        ],
        demoRelease: [
          '模拟持席者放弃',
          '模拟放弃并递补',
          '顺序靠前的一名合成持席者将放弃席位。只按当前候补顺序递补，不改变原始排名。',
        ],
      }) as Record<string, string[]>
    )[action.value] || []
)
const danger = computed(() => ['cancel', 'release', 'leave', 'withdraw'].includes(action.value))
const primaryLabel = computed(() => {
  const e = ev.value!
  if (posting.value) return '正在确认…'
  if (hasDraw.value) return e.count ? '查看完整顺位' : '查看验签'
  if (e.phase === 'sealed') return '核对封存名单'
  if (e.phase === 'review') return '核对截止名单'
  if (e.phase !== 'open') return '查看登记公告'
  if (prefs.project || e.canManage) return '分享公开活动'
  if (app.user.role === 'guest') return '选择同学身份报名'
  if (can('join')) return my.value ? '恢复原票报名' : '确认报名'
  return my.value ? '查看登记回执' : '本场票号已发完'
})
const account = ref(-1)
let version = 0,
  request = '',
  snapshot: Draw | undefined
function apply(e: Draw) {
  const animateId = 'qx:seen:' + app.user.id + ':' + e.id + ':' + e.phase + ':' + e.my?.status
  animate.value = !!e.my && !uni.getStorageSync(animateId) && ['drawn', 'sealed'].includes(e.phase)
  if (animate.value) uni.setStorageSync(animateId, true)
  ev.value = e
  account.value = app.epoch
  synced.value = Date.now()
  tickAt.value = synced.value
  if (sheet.value === 'confirm' && snapshot && snapshot.phase !== e.phase) {
    sheet.value = ''
    msg('抽签进度已更新，请核对最新状态')
  }
}
onLoad((q) => {
  id.value = idOf(q)
})
onShareAppMessage(() => ({ title: ev.value?.title || '签序 · 演示场次', path: sharePath(id.value) }))
const { err, slow, update } = useRefresh(async () => {
  if (posting.value) return
  const n = ++version
  if (!id.value) {
    notFound.value = true
    return
  }
  await ensureSession()
  if (!app.ready) await reload()
  if (account.value !== app.epoch) {
    ev.value = undefined
    personal.value = undefined
    sheet.value = ''
  }
  try {
    const next = await api<Draw>('events/' + id.value)
    if (n === version) apply(next)
  } catch (e) {
    if (e instanceof ApiError && e.code === 'NOT_FOUND') notFound.value = true
    else throw e
  }
}, 10000)
function ask(a: string) {
  if (err.value) return msg('请先恢复连接')
  note.value = a === 'fill' ? '10' : ''
  action.value = a
  sheet.value = 'confirm'
  issue.value = ''
  request = requestKey()
  snapshot = ev.value
}
function queryLatest() {
  dismiss()
  void update()
}
function openLab() {
  sheet.value = ''
  nav('lab')
}
function dismiss() {
  if (!posting.value) {
    sheet.value = ''
    issue.value = ''
  }
}
async function submit() {
  if (posting.value || !snapshot) return
  const a = action.value,
    b: Record<string, unknown> = { requestId: request }
  if (['cancel', 'dispute'].includes(a)) {
    if (!note.value.trim()) {
      issue.value = '请填写原因'
      return
    }
    b.reason = note.value.trim()
  }
  if (a === 'fill') {
    if (!Number.isInteger(Number(note.value)) || Number(note.value) < 1) {
      issue.value = '请输入正整数'
      return
    }
    b.count = Number(note.value)
  }
  if (['release', 'leave', 'withdraw'].includes(a)) {
    b.expectedStatus = snapshot.my?.status
    b.expectedTicketId = snapshot.my?.ticketId
  }
  if (['advance', 'demoRelease'].includes(a)) b.expectedPhase = snapshot.phase
  version++
  posting.value = true
  issue.value = ''
  try {
    const next = await api<Draw>('events/' + id.value + '/' + a, b)
    apply(next)
    sheet.value = ''
    if (a === 'join') {
      animate.value = true
      await receipt()
    } else if (a === 'dispute') msg(next.disputes[0]?.answer || '已提交复核')
    else if (a === 'demoRelease') sheet.value = 'changes'
    else msg(a === 'advance' ? phase(next) : '登记记录已更新')
    if (a !== 'demoRelease') uni.pageScrollTo({ scrollTop: 0, duration: prefs.reduce ? 0 : 180 })
  } catch (e) {
    issue.value =
      e instanceof ApiError && e.code === 'NETWORK'
        ? '确认状态未知，请先查询本场回执或用相同请求重试。'
        : reason(e)
  } finally {
    posting.value = false
  }
}
async function receipt() {
  sheet.value = 'receipt'
  issue.value = ''
  personal.value = undefined
  try {
    personal.value = await api('events/' + id.value + '/receipt')
  } catch (e) {
    issue.value = reason(e)
  }
}
async function saveReceipt() {
  if (!personal.value) await receipt()
  if (personal.value) save(personal.value, id.value + '-private', true)
}
async function download() {
  try {
    save(await api('events/' + id.value + '/proof'), id.value + '-public')
  } catch (e) {
    msg(reason(e))
  }
}
async function switchUser() {
  try {
    await login('student')
    await reload()
    await update()
    msg('已切换至同学身份')
  } catch (e) {
    msg(reason(e))
  }
}
function primary() {
  const e = ev.value!
  if (hasDraw.value) {
    if (e.count) sheet.value = 'roster'
    else nav('verify', id.value)
    return
  }
  if (e.phase === 'sealed') {
    sheet.value = 'roster'
    return
  }
  if (e.phase === 'review') {
    sheet.value = 'roster'
    return
  }
  if (e.phase !== 'open') {
    sheet.value = 'record'
    return
  }
  if (e.canManage || prefs.project) {
    sheet.value = 'share'
    return
  }
  if (app.user.role === 'guest') return switchUser()
  if (can('join')) return ask('join')
  if (my.value) return receipt()
  msg('本场票号已发完')
}
function second() {
  if (hasDraw.value) nav('verify', id.value)
  else sheet.value = 'rules'
}
function replay(t: string) {
  sheet.value = ''
  nav('verify', id.value, '&ticket=' + t)
}
let registryText = '打开模拟登记簿'
// #ifdef MP-WEIXIN
registryText = import.meta.env.VITE_DEMO_PAIR ? '复制活动编号' : '复制登记簿地址'
// #endif
function registry() {
  // #ifdef H5
  window.open('/registry/' + id.value, '_blank', 'noopener,noreferrer')
  // #endif
  // #ifdef MP-WEIXIN
  if (import.meta.env.VITE_DEMO_PAIR) return copy(id.value)
  copy((import.meta.env.VITE_DEMO_ORIGIN || 'http://127.0.0.1:4318') + '/registry/' + id.value)
  // #endif
}
</script>
