<template>
  <view class="screen qx-real detail" :class="styleKey" :style="styleVars">
    <Bar title="活动票根" badge="日常抽签" />
    <view class="wrap narrow">
      <Snapshot :loading="!event" :slow="slow" :error="err" :synced="synced" @retry="update" />
      <view v-if="event" class="fade">
        <view class="ticket">
          <Plate :cover="event.cover" small />
          <view class="ticket-main">
            <view class="row spread wraprow gap"
              ><text class="state-tag">{{ stageText(event) }}</text>
              <button class="link muted small-copy" @tap="copy(event.id)">
                <text class="mono">{{ event.id }}</text
                ><QIcon name="copy" :size="15" />
              </button>
            </view>
            <text class="h1 serif room-name">{{ event.title }}</text>
            <view class="facts"
              ><text>{{ event.seats }} 个名额</text><text>{{ event.count }} 人报名</text
              ><text>{{ modeText(event.mode) }}</text
              ><text v-if="event.gate">凭资格码报名</text></view
            >
            <view v-if="event.location" class="row gap hint real-place"
              ><QIcon name="map-pin" :size="16" /><text class="grow">{{ event.location }}</text></view
            >
            <text v-if="event.note" class="hint">{{ event.note }}</text>
          </view>
          <view class="tear" />
          <view class="ticket-foot" aria-live="polite">
            <view v-if="prefs.project"
              ><text class="sub">{{ privacyPause() }}</text
              ><button class="link" @tap="changeProjection(false)">关闭投屏</button></view
            >
            <view v-else-if="event.phase === 'cancelled'"
              ><text class="h2">本场已取消</text><text class="hint">{{ event.reason }}</text></view
            >
            <view v-else-if="event.my" class="real-stub">
              <view class="row spread gap wraprow">
                <view
                  ><text class="caption">我的票号</text
                  ><text class="mono real-number">{{ event.my.ticket }}</text></view
                >
                <text class="h2 teal">{{ label(event) }}</text>
              </view>
              <text class="sub" v-if="event.my.rank"
                >原始第 {{ event.my.rank }} 位{{
                  event.my.status === 'promoted' ? ' · 已按原顺序递补' : ''
                }}</text
              >
              <text class="sub" v-if="event.my.used">核销时间　{{ stamp(event.my.used, 'sec') }}</text>
              <text class="sub" v-else-if="event.my.status === 'withdrawn'"
                >截止前重新报名可以恢复原票。</text
              >
              <text class="sub" v-else-if="event.my.status === 'joined'">{{
                event.phase === 'open'
                  ? '报名成功，关闭微信后仍会按时处理。'
                  : '名单已固定，可核对本票和中签机会。'
              }}</text>
              <text v-if="event.my.rate !== null" class="sub"
                >首轮中签机会 {{ pct(event.my.rate, 4) }} · {{ tierName(event.my.tier) }}</text
              >
              <view class="row spread gap wraprow"
                ><button class="link" @tap="sheet = 'receipt'">
                  查看回执<QIcon name="chevron-right" :size="16" />
                </button>
                <button class="link muted" v-if="secondary" @tap="begin(secondary)">
                  {{ actionTitles[secondary] }}
                </button>
              </view>
            </view>
            <view v-else-if="host">
              <text class="h2">我是发起人</text>
              <text class="sub daily-lead">{{
                event.phase === 'open'
                  ? '把活动分享给同学。发起人不参与本场抽签。'
                  : drawn
                    ? '已核销 ' + event.checked.length + ' / ' + event.holders.length + ' 个名额。'
                    : '名单已锁定，等待公开信标。'
              }}</text>
              <button v-if="event.phase === 'closed' && !event.next" class="link" @tap="again">
                接续本系列，再发下一场<QIcon name="arrow-right" />
              </button>
              <button v-if="event.next" class="link" @tap="nav('event', event.next)">
                查看下一场<QIcon name="arrow-right" />
              </button>
            </view>
            <view v-else
              ><text class="caption">{{ event.phase === 'open' ? '报名截止' : '预定开奖' }} · 北京时间</text>
              <text class="time-big">{{
                stamp(event.phase === 'open' ? event.close : event.target, 'sec')
              }}</text>
              <button v-if="!signed" class="link" @tap="sign">已报名？微信登录找回票根</button>
              <text v-if="event.phase === 'open' && event.issued >= 300" class="hint">本场票号已发完。</text>
              <text v-else-if="needsCode" class="hint"
                >请用发起人单独发给你的资格码验证，验证后即可报名。</text
              >
              <text v-else-if="event.gate && event.authorized && event.phase === 'open'" class="hint teal"
                >资格已验证，请点下方「我要报名」领取票号。</text
              >
            </view>
          </view>
        </view>
        <Gate v-if="event.gate && !prefs.project" :room="event" @change="update()" />
        <view v-if="event.phase === 'open'" class="draw-clock row spread gap wraprow">
          <text class="sub">距报名截止</text><text class="mono">{{ timeLeft(event.close, now) }}</text>
        </view>
        <view v-if="notice" class="alert">{{ notice }}</view>
        <view v-if="event.phase === 'sealed'" class="box pad daily-lead">
          <text class="item-title">{{ now < event.target ? '名单已封存' : '正在等待预定轮信标' }}</text>
          <text class="sub daily-lead">{{
            now < event.target
              ? '距预定开奖约 ' + Math.ceil((event.target - now) / 1000) + ' 秒。'
              : '只接受发布时约定的这一轮。取证延迟时继续等待。'
          }}</text>
          <text v-if="event.protocol === 'daily-v2' && event.seal" class="hint"
            >请在开奖前保存封存材料。开奖后可对照名单和种子，独立复核完整顺序。</text
          >
          <button class="link" @tap="nav('verify', event.id)">核对并保存名单<QIcon name="download" /></button>
        </view>
        <view v-if="drawn || event.phase === 'sealed'" class="box pad daily-lead">
          <view class="row spread gap wraprow"
            ><text class="h2">{{ drawn ? '公开结果' : '匿名名单' }}</text
            ><button class="link" @tap="nav('verify', event.id)">
              验签与导出<QIcon name="arrow-right" /></button
          ></view>
          <view v-if="drawn" class="result-summary row gap wraprow">
            <text class="caption">{{ event.holders.length }} 人持席</text>
            <text class="caption">{{ event.waiting.length }} 人候补</text>
            <text v-if="event.changes.length" class="caption">{{ event.changes.length }} 次变更</text>
          </view>
          <view v-if="drawn" class="tabs real-tabs"
            ><button
              v-for="(tab, i) in viewTabs"
              :key="tab"
              :class="{ on: panel === i }"
              @tap="changePanel(i)"
            >
              {{ tab }}
            </button></view
          >
          <view v-if="!drawn || panel < 3">
            <view v-if="event.count" class="search"
              ><QIcon name="search" /><input
                maxlength="6"
                v-model="query"
                aria-label="查找票号"
                placeholder="输入票号，如 012"
              /><button v-if="query" class="link" aria-label="清空票号搜索" @tap="query = ''">
                <QIcon name="x" :size="16" />
              </button>
              <button
                v-if="!prefs.project && event.my && event.my.status !== 'withdrawn'"
                class="link"
                @tap="focus"
              >
                我的票
              </button></view
            >
            <text v-if="!event.count" class="hint">无人报名，没有分配名额。</text>
            <text v-else-if="!visible.length" class="hint">此列表中没有匹配的票号。</text>
            <scroll-view
              v-else
              :key="listKey"
              class="order-window"
              :class="{ 'is-long': visible.length > 8 }"
              :scroll-y="visible.length > 8"
              :lower-threshold="64"
              @scrolltolower="loadRows"
            >
              <view
                v-for="item in visible.slice(0, limit)"
                :key="item.id"
                class="real-line row spread gap"
                :class="{ own: !prefs.project && event.my?.ticket === item.id }"
              >
                <text class="caption">{{ item.place }}</text
                ><text class="mono grow">{{ item.id }}</text>
                <text class="caption">{{ item.text }}</text>
              </view>
            </scroll-view>
            <button class="link wide" v-if="limit < visible.length" @tap="loadRows">
              再看 {{ Math.min(30, visible.length - limit) }} 张
            </button>
          </view>
          <view v-else>
            <text class="hint" v-if="!event.changes.length">暂时没有放弃或递补记录。</text>
            <view v-for="item in event.changes" :key="item.ticketId" class="real-line">
              <text class="item-title"
                >{{ item.ticketId }} {{ item.action === 'release' ? '放弃名额' : '退出候补' }}</text
              >
              <text class="sub"
                >{{ stamp(item.at, 'sec')
                }}{{ item.promoted ? ' · ' + item.promoted + ' 递补中签' : '' }}</text
              >
            </view>
          </view>
          <text v-if="drawn" class="hint"
            >原始排名不变。放弃后，名额按候补顺序自动递补。{{
              event.phase === 'closed' ? '递补已结束。' : ''
            }}</text
          >
        </view>
        <view v-if="records.length" class="box pad daily-lead">
          <view class="row spread gap wraprow">
            <text class="h2">公开存证</text>
            <text class="caption">{{
              event.seed ? '种子已揭示' : event.seal ? '名单已锁定' : '种子已承诺'
            }}</text>
          </view>
          <text class="hint" v-if="event.sealedAt">封存于 {{ stamp(event.sealedAt, 'sec') }} · 北京时间</text>
          <text class="hint" v-else>报名截止后公布名单和封存承诺，开奖时公开种子原文。</text>
          <button
            v-for="record in records"
            :key="record.title"
            class="line-link receipt-hash"
            :aria-label="'复制完整' + record.title"
            @tap="copy(record.value)"
          >
            <view class="grow">
              <text class="caption">{{ record.title }}</text>
              <text class="mono">{{ short(record.value) }}</text>
            </view>
            <QIcon name="copy" :size="17" />
          </button>
          <text class="caption">点任意一行复制完整值。</text>
        </view>
        <view class="box pad daily-lead">
          <view class="row spread gap wraprow"
            ><text class="h2">抽签安排</text><text class="caption">北京时间</text></view
          >
          <view class="real-line row spread gap"
            ><text>报名截止</text><text>{{ stamp(event.close, 'sec') }}</text></view
          >
          <view class="real-line row spread gap"
            ><text>预定开奖</text><text>{{ stamp(event.target, 'sec') }}</text></view
          >
          <view v-if="drawn && event.drawnAt" class="real-line row spread gap">
            <text>实际开奖</text><text>{{ stamp(event.drawnAt, 'sec') }}</text>
          </view>
          <view v-if="event.phase !== 'cancelled'" class="real-line row spread gap">
            <text>{{ drawn || event.protocol !== 'daily-v2' ? '停止递补' : '递补时长' }}</text>
            <text>{{ drawn || event.protocol !== 'daily-v2' ? stamp(event.settle, 'sec') : graceText }}</text>
          </view>
          <text
            class="hint"
            v-if="
              event.protocol === 'daily-v2' && event.phase === 'drawn' && event.settle > event.plannedSettle
            "
          >
            递补时长从实际开奖起计算，等候信标不占用递补时间。
          </text>
          <text class="hint"
            >日常抽签 · 平台登记，未经独立见证。每个微信登录账号仅一票。已发 {{ event.issued }} / 300
            个票号，撤回保留原号。</text
          >
          <text v-if="event.mode === 'care'" class="hint"
            >本系列按实际获席情况补偿连续未中者。新人第一次参加保持等权。公开档位可能反映过往获席情况。</text
          >
          <button class="line-link" @tap="nav('verify', event.id)">
            <QIcon name="shield-check" /><view class="grow"
              ><text>Quicknet 第 {{ event.round }} 轮</text
              ><text class="sub">已锁定规则，查看核验依据</text></view
            ><QIcon name="chevron-right" />
          </button>
        </view>
        <view class="box pad" v-if="host && drawn && event.checked.length">
          <text class="h2">到场核销</text
          ><view v-for="c in event.checked" :key="c.ticket" class="row spread gap real-line"
            ><text class="mono">{{ c.ticket }}</text
            ><text class="caption">{{ stamp(c.at, 'sec') }}</text></view
          >
        </view>
        <button class="link danger real-bottom" v-if="secondary && host" @tap="begin(secondary)">
          {{ actionTitles[secondary] }}
        </button>
      </view>
    </view>
    <view class="dock" v-if="event">
      <view class="dock-inner">
        <button v-if="main" class="link" @tap="sheet = 'share'"><QIcon name="share-2" />分享</button>
        <button v-if="main" class="btn grow" :disabled="!!err || busy || working" @tap="begin(main)">
          {{ main === 'join' && event.my?.status === 'withdrawn' ? '恢复原票' : actionTitles[main] }}
        </button>
        <button v-else-if="!prefs.project && event.my?.pass" class="btn grow" @tap="sheet = 'pass'">
          出示核销码
        </button>
        <button
          v-else-if="!signed && !prefs.project && !host && !event.my && event.phase !== 'open'"
          class="btn grow"
          @tap="sign"
        >
          登录查看我的签
        </button>
        <text v-else-if="needsCode" class="caption grow">请先在上方验证资格码</text>
        <button v-else-if="!main" class="btn grow" @tap="sheet = 'share'">
          <QIcon name="share-2" color="#fff" />分享活动
        </button>
        <button
          v-if="
            !prefs.project && !main && (needsCode || event.my?.pass || (!signed && event.phase !== 'open'))
          "
          class="link"
          @tap="sheet = 'share'"
        >
          分享
        </button>
        <button class="circle" aria-label="刷新活动" :disabled="busy || working" @tap="update">
          <QIcon name="refresh-cw" />
        </button>
      </view>
    </view>
    <Sheet v-if="sheet === 'share' && event" title="邀请与分享" @close="dismiss">
      <text class="item-title">{{ event.title }}</text>
      <text v-if="event.gate" class="hint teal">资格码请单独发放，邀请中不含资格码。</text>
      <text class="hint">分享只含活动入口。持有编号的人都可以转发，分享卡不包含你的票根和核销码。</text>
      <!-- #ifdef MP-WEIXIN -->
      <button class="btn wide daily-lead" open-type="share">分享给微信好友或群聊</button>
      <!-- #endif -->
      <!-- #ifdef H5 -->
      <button class="btn wide daily-lead" @tap="copy(shareLink(event.id) || event.id)">复制邀请链接</button>
      <!-- #endif -->
      <button class="line-link" @tap="copy(event.id)">
        <text class="grow mono">{{ event.id }}</text
        >复制编号<QIcon name="copy" />
      </button>
    </Sheet>
    <Sheet
      v-if="sheet === 'act' && event && draft && !prefs.project"
      :title="actionTitles[draft.action]"
      :ok="uncertain ? '查询并重试' : actionConfirm[draft.action]"
      :busy="working"
      :danger="['cancel', 'withdraw', 'leave', 'release'].includes(draft.action)"
      @close="dismiss"
      @ok="submit"
    >
      <text class="item-title">{{ event.title }} · {{ event.seats }} 个名额</text>
      <text class="hint">{{ guide[draft.action] }}</text>
      <text v-if="event.mode === 'care' && draft.action === 'join'" class="hint"
        >本系列使用未中补偿。新人首场保持等权，公开档位可能反映你近期的参与记录。</text
      >
      <text v-if="draft.action === 'join'" class="hint"
        >日常场由平台登记，未经过独立见证。平台公开匿名票号、顺序和递补记录。</text
      >
      <input
        v-if="draft.action === 'cancel'"
        :disabled="uncertain || working"
        class="field daily-lead"
        placeholder="填写取消原因，所有参与者可见"
        aria-label="取消原因"
        maxlength="100"
        v-model="input"
      />
      <input
        v-if="draft.action === 'redeem'"
        :disabled="uncertain || working"
        class="field daily-lead"
        placeholder="输入持票人出示的 12 位核销码"
        aria-label="核销码"
        maxlength="21"
        v-model="input"
      />
      <text v-if="issue" class="alert">{{ issue }}</text>
    </Sheet>
    <Sheet v-if="sheet === 'receipt' && event?.my && !prefs.project" title="本人报名回执" @close="dismiss">
      <text class="serif h2">{{ event.my.ticket }} · {{ label(event) }}</text>
      <text class="hint">受理时间　{{ stamp(event.my.at, 'sec') }}</text>
      <text class="hint">回执号</text><text class="hash" selectable>{{ event.my.receipt }}</text>
      <text class="hint" v-if="event.mode === 'care'"
        >本场前连续未获席 {{ event.my.misses }} 次。按同系列已结算场次统计。</text
      >
      <text class="hint">这是平台保存的报名记录，不等于独立见证凭证。请勿分享私人回执。</text>
      <button class="link" @tap="saveReceipt">保存个人回执<QIcon name="download" /></button>
    </Sheet>
    <Sheet
      v-if="sheet === 'pass' && event?.my?.pass && !prefs.project"
      title="出示给现场核销人"
      @close="dismiss"
    >
      <text class="item-title">{{ event.title }} · {{ event.my.ticket }}</text>
      <text class="mono real-number daily-lead" selectable>{{ passCode }}</text>
      <text class="hint">凭码一次核销，核销后不可放弃。请勿发到群里。</text>
      <button class="link" @tap="copy(event.my.pass)">复制核销码<QIcon name="copy" /></button>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { ref, computed } from 'vue'
import { onLoad, onShow, onHide, onUnload, onShareAppMessage } from '@dcloudio/uni-app'
import Gate from '../../campus/Gate.vue'
import QIcon from '../../components/Icon.vue'
import Sheet from '../../components/Sheet.vue'
import Bar from '../../components/Bar.vue'
import Plate from '../../components/Plate.vue'
import Snapshot from '../../components/Snapshot.vue'
import {
  useRefresh,
  reason,
  shareLink,
  save,
  msg,
  copy,
  setting,
  styleKey,
  styleVars,
  nav,
  prefs,
} from '../../services/state'
import { pct, short, stamp, tierName } from '../../services/format'
import {
  room,
  label,
  stageText,
  modeText,
  privacyPause,
  roomShare,
  daily,
  ensureAccount,
  retryable,
  newRequest,
  pendingText,
  type Room,
  type Action,
} from '../../services/daily'
import { sessionToken } from '../../services/campus'
const event = ref<Room>(),
  sheet = ref(''),
  issue = ref(''),
  notice = ref(''),
  input = ref(''),
  signed = ref(false),
  working = ref(false),
  uncertain = ref(false)
const synced = ref(0),
  now = ref(0),
  query = ref(''),
  limit = ref(30),
  panel = ref(0)
type Attempt = {
  id: string
  action: Action
  revision: number
  requestId: string
  code?: string
  reason?: string
}
const draft = ref<Attempt>()
const viewTabs = ['持席', '候补', '原排名', '递补']
const actionTitles = {
  join: '我要报名',
  withdraw: '撤回报名',
  release: '放弃名额',
  leave: '退出候补',
  cancel: '取消本场活动',
  redeem: '现场核销',
}
const actionConfirm = {
  join: '确认报名',
  withdraw: '确认撤回',
  release: '确认放弃',
  leave: '确认退出',
  cancel: '确认取消活动',
  redeem: '确认核销',
}
const guide = {
  join: '一个账号只领一张票。报名截止前可撤回或恢复，再次报名沿用原票。',
  withdraw: '本票将退出抽签。截止前可再次报名，恢复原票。',
  release: '原始名次保留，名额将自动交给下一位候补。放弃后不能恢复。',
  leave: '退出后即使出现空位，也不能再获得递补。',
  cancel: '取消原因将公开，全部票根保留取消记录。取消后不能恢复。',
  redeem: '请向到场者核对活动名称与本人的核销码。核销仅限当前持席者，确认后不可撤销。',
}
let id = '',
  generation = 0,
  running = true,
  owner = '',
  startedBy = '',
  clock: ReturnType<typeof setInterval> | undefined
const host = computed(() => !prefs.project && event.value?.role === 'host')
const drawn = computed(() => event.value?.phase === 'drawn' || event.value?.phase === 'closed')
const needsCode = computed(() => {
  const r = event.value
  return (
    !prefs.project && !!r?.gate && r.phase === 'open' && now.value < r.close && !host.value && !r.authorized
  )
})
const graceText = computed(() => {
  const r = event.value
  if (!r) return ''
  const minutes = Math.round((r.plannedSettle - r.target) / 60000)
  if (!(minutes > 0)) return '从实际开奖起计算'
  const duration =
    minutes % 1440 === 0
      ? minutes / 1440 + ' 天'
      : minutes % 60 === 0
        ? minutes / 60 + ' 小时'
        : minutes + ' 分钟'
  return '实际开奖起 ' + duration
})
const records = computed(() => {
  const r = event.value
  if (!r || r.protocol !== 'daily-v2' || r.phase === 'cancelled') return []
  return [
    { title: '种子承诺', value: r.seedCommit },
    { title: '名单指纹', value: r.rosterHash },
    { title: '封存承诺', value: r.seal },
    { title: '种子原文', value: drawn.value ? r.seed || '' : '' },
  ].filter((row) => !!row.value)
})
function timeLeft(close: number, time: number) {
  const seconds = Math.ceil((close - time) / 1000)
  if (seconds <= 0) return '名单封存中'
  const units = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
  const days = seconds >= 86400 ? Math.floor(seconds / 86400) + ' 天 ' : ''
  return days + units.map((n) => String(n).padStart(2, '0')).join(':')
}
const passCode = computed(() => event.value?.my?.pass?.match(/.{1,4}/g)?.join(' ') || '')
const main = computed<Action | undefined>(() => {
  const e = event.value
  if (!e || prefs.project || needsCode.value) return
  if (host.value) return drawn.value && e.holders.length > e.checked.length ? 'redeem' : undefined
  if (
    e.phase === 'open' &&
    now.value < e.close &&
    (!e.my || e.my.status === 'withdrawn') &&
    (e.my || e.issued < 300)
  )
    return 'join'
})
const secondary = computed<Action | undefined>(() => {
  const e = event.value,
    t = e?.my
  if (!e || prefs.project || err.value) return
  if (e.phase === 'open' && now.value < e.close)
    return host.value ? 'cancel' : t?.status === 'joined' ? 'withdraw' : undefined
  if (e.phase === 'drawn' && now.value < e.settle && t && !t.used)
    return t.pass ? 'release' : t.status === 'waiting' ? 'leave' : undefined
})
const visible = computed(() => {
  const e = event.value
  if (!e) return []
  const pool = !drawn.value ? e.roster.map((r) => r.id) : [e.holders, e.waiting, e.order][panel.value] || []
  return pool
    .map((x, i) => ({
      id: x,
      place: !drawn.value
        ? '票号'
        : panel.value === 0
          ? '持席'
          : panel.value === 1
            ? '候补 ' + (i + 1)
            : '第 ' + (i + 1) + ' 位',
      text: !drawn.value
        ? pct(e.roster[i].probability, 4)
        : panel.value === 2
          ? i < e.seats
            ? '原中签'
            : '原候补'
          : '原第 ' + (e.order.indexOf(x) + 1) + ' 位',
    }))
    .filter((t) => t.id.includes(query.value.trim().toUpperCase()))
})
const listKey = computed(() => [event.value?.phase, panel.value, query.value].join('/'))
function loadRows() {
  if (limit.value < visible.value.length) limit.value += 30
}
function changePanel(i: number) {
  panel.value = i
  limit.value = 30
  query.value = ''
}
function focus() {
  if (drawn.value) changePanel(2)
  query.value = event.value?.my?.ticket || ''
}
function again() {
  nav('create', '', '?prev=' + id)
}
function apply(r: Room) {
  if (!running || r.id !== id || r.kind !== 'daily') return
  if (event.value && r.version < event.value.version) return
  event.value = r
  owner = sessionToken()
  signed.value = !!owner
  synced.value = Date.now()
  now.value = r.now
  if (sheet.value === 'pass' && !r.my?.pass) sheet.value = ''
}
function dismiss() {
  if (working.value) return
  sheet.value = ''
  input.value = ''
  issue.value = ''
  draft.value = undefined
  uncertain.value = false
}
onLoad((opts) => {
  id = String(opts?.id || '')
})
onShareAppMessage(() => roomShare(event.value))
async function refresh() {
  if (working.value) return
  const n = ++generation
  if (owner !== sessionToken()) {
    event.value = undefined
    owner = sessionToken()
    dismiss()
  }
  try {
    const r = await room(id)
    if (n === generation && running) apply(r)
  } finally {
    if (owner !== sessionToken()) {
      event.value = undefined
      signed.value = false
    }
  }
}
onShow(() => {
  running = true
  clearInterval(clock)
  clock = setInterval(() => {
    const e = event.value
    if (!e) return
    now.value = e.now + Math.max(0, Date.now() - synced.value)
    const wait =
      e.phase === 'sealed' && now.value >= e.target
        ? 4500
        : e.phase === 'open' && now.value >= e.close
          ? 1200
          : 17500
    if (
      !busy.value &&
      !working.value &&
      Date.now() - synced.value >= wait &&
      Date.now() - lastAttempt >= wait
    ) {
      lastAttempt = Date.now()
      void update()
    }
  }, 1000)
})
let lastAttempt = 0
const { slow, err, busy, update } = useRefresh(refresh, 0)
function cleanup() {
  clearInterval(clock)
  generation++
  running = false
  event.value = undefined
  query.value = ''
  dismiss()
}
onHide(cleanup)
onUnload(cleanup)
async function sign() {
  try {
    await ensureAccount()
    await update()
  } catch (e) {
    notice.value = reason(e)
  }
}
async function begin(action: Action) {
  if (working.value || prefs.project || (action === 'join' && needsCode.value)) return
  notice.value = ''
  if (!sessionToken()) {
    await sign()
    if (!sessionToken()) return
    if ((action === 'join' && main.value !== 'join') || !event.value) return
  }
  const e = event.value
  if (!e || !running || e.id !== id || owner !== sessionToken()) return
  startedBy = sessionToken()
  input.value = ''
  issue.value = ''
  uncertain.value = false
  draft.value = { id, action, revision: e.my?.revision || 0, requestId: newRequest() }
  sheet.value = 'act'
}
async function submit() {
  const d = draft.value
  if (!d || prefs.project || working.value) return
  if (startedBy !== sessionToken()) {
    dismiss()
    await update()
    return
  }
  if (d.action === 'cancel' && !input.value.trim()) {
    issue.value = '请填写取消原因。'
    return
  }
  if (d.action === 'redeem' && !/^[a-fA-F0-9]{12}$/.test(input.value.replace(/\s/g, ''))) {
    issue.value = '请核对 12 位核销码。'
    return
  }
  if (d.action === 'cancel') d.reason = input.value.trim()
  if (d.action === 'redeem') d.code = input.value.replace(/\s/g, '').toUpperCase()
  working.value = true
  generation++
  try {
    const r = await daily<{ value: Room }>('act', { ...d })
    if (!running || startedBy !== sessionToken()) return
    apply(r.value)
    msg(
      {
        join: '已领到票根',
        withdraw: '报名已撤回',
        cancel: '活动已取消',
        release: '已放弃名额',
        leave: '已退出候补',
        redeem: '核销成功',
      }[d.action]
    )
    working.value = false
    dismiss()
  } catch (e) {
    if (!running) return
    uncertain.value = retryable(e)
    issue.value = pendingText(e)
    if (!uncertain.value) {
      notice.value = issue.value
      working.value = false
      dismiss()
      await update()
    }
  } finally {
    working.value = false
    if (!running) dismiss()
  }
}
function saveReceipt() {
  const e = event.value,
    t = e?.my
  if (!e || !t || prefs.project) return
  save(
    {
      kind: 'daily',
      scope: 'private',
      id: e.id,
      rules: e.rules,
      ticket: t.ticket,
      status: t.status,
      at: t.at,
      receipt: t.receipt,
    },
    e.id + '-private',
    true
  )
}
function changeProjection(value: boolean) {
  setting('project', value)
  void update()
}
</script>
