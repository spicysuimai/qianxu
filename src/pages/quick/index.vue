<template>
  <view class="screen quick" :class="styleKey" :style="styleVars">
    <Bar
      title="公开见证"
      :root="false"
      :badge="campusEnabled || detail?.env === 'live' ? '站外登记' : '实网联调'"
      @tab="sheet = 'events'"
    />
    <view class="wrap">
      <view class="q-heading row spread gap wraprow">
        <button class="link" @tap="sheet = 'events'">
          <QIcon name="archive" />{{ currentLabel }}<QIcon name="chevron-down" :size="16" />
        </button>
        <view class="row gap wraprow">
          <button class="link muted" @tap="sheet = 'help'">
            <QIcon name="circle-help" :size="18" />如何核对
          </button>
          <button class="circle" aria-label="刷新公示" @tap="update">
            <QIcon name="refresh-cw" :size="19" />
          </button>
        </view>
      </view>
      <Snapshot :loading="!detail" :slow="slow" :error="err" :synced="detail?.at" @retry="update" />
      <view v-if="detail?.warning" class="alert">{{ detail.warning }}</view>
      <Slip
        v-if="campusEnabled && detail?.registryKey && active && !prefs.project"
        :key="'receipt-' + detail.rid"
        :event="detail"
        @pick="pickSlip"
      />
      <Campus
        v-if="campusEnabled && detail && active"
        :key="detail.rid"
        :item="detail"
        :now="now"
        @visit="visit"
        @select="select"
      />
      <view v-if="detail && !detail.report" class="box pad">
        <text class="h2">{{ detail.status === 'boot' ? '正在启动六个联调进程' : '暂时无法核对公示' }}</text>
        <text class="hint">{{
          detail.status === 'boot'
            ? '分开生成本场的登记、公告和见证密钥。活动将在完成首次登记后开放。'
            : '请到预先公布的独立渠道确认。这里不会根据超时判定结果。'
        }}</text>
        <button v-if="detail.links" class="line-link" @tap="visit(detail.links.board)">
          打开公告簿<QIcon name="external-link" />
        </button>
        <button class="line-link" @tap="sheet = 'events'">查看其他场次<QIcon name="chevron-right" /></button>
      </view>
      <view v-if="detail && detail.report" class="q-layout fade">
        <view class="q-sidebar">
          <view class="ticket">
            <view class="q-cover">
              <image class="q-art" src="/static/beacon.jpg" mode="scaleToFill" aria-hidden="true" />
              <view class="q-orbit" aria-hidden="true" />
              <view class="q-light" aria-hidden="true" />
              <view class="q-ink"
                ><text class="q-source">DRAND　/　QUICKNET</text>
                <text class="q-round">{{ detail.round }}</text>
                <text class="q-bound">{{
                  detail.report.replay?.Z ? '原轮签名已核对' : '预先锁定的目标轮'
                }}</text></view
              >
            </view>
            <view class="ticket-main">
              <view class="row spread gap wraprow"
                ><text class="h2 serif">{{ detail.title }}</text
                ><text class="state-tag" :class="{ quiet: !detail.report.replay?.J }">{{ phase }}</text></view
              >
              <view class="facts"
                ><text>{{ detail.seats }} 个席位</text
                ><text>{{ detail.count == null ? '人数待核对' : detail.count + ' 人报名' }}</text
                ><text>{{ detail.mode === 'care' ? '未中补偿' : '等权抽签' }}</text></view
              >
              <view class="q-keyline"
                ><text class="caption">{{
                  detail.via === 'record'
                    ? '公开实测样本'
                    : detail.via === 'external'
                      ? '外部预置场次'
                      : '本机实网演练'
                }}</text>
                <button class="link q-copy" @tap="copy(detail.rid)">
                  <text class="mono">{{ short(detail.rid) }}</text
                  ><QIcon name="copy" :size="16" /></button
              ></view>
            </view>
            <view class="tear" />
            <view class="pad q-base">
              <view class="row spread gap wraprow">
                <view
                  ><text class="caption">指定轮时间 · 北京时间</text
                  ><text class="time-big">{{ stamp(detail.targetAt, 'sec') }}</text></view
                >
                <view v-if="detail.posted"
                  ><text class="caption">签收领先</text
                  ><text class="time-big teal"
                    >{{ ((detail.targetAt - detail.posted) / 1000).toFixed(3) }} 秒</text
                  ></view
                >
              </view>
              <text v-if="running" class="q-count">{{ countdown }}</text>
              <view v-if="detail.links" class="q-links">
                <button
                  v-if="!prefs.project && showRegistry"
                  class="btn wide"
                  @tap="visit(detail.links.registry)"
                >
                  {{ detail.status === 'open' ? '前往登记处报名' : '前往登记处查询'
                  }}<QIcon name="arrow-up-right" color="#fff" :size="19" />
                </button>
                <!-- #ifdef MP-WEIXIN -->
                <button v-if="campusEnabled" class="btn secondary wide" open-type="share">
                  分享见证场次<QIcon name="share-2" />
                </button>
                <!-- #endif -->
                <button class="btn secondary wide" @tap="visit(detail.links.board)">
                  独立公告簿<QIcon name="external-link" :size="18" />
                </button>
              </view>
              <text class="hint">{{
                detail.env === 'live'
                  ? '已核对机构事前审核签名。报名凭据只交给独立登记处，现场身份与实际控制关系仍需站外核实。'
                  : '使用真实 Quicknet 随机数。持钥角色在同一台设备上演练，未核实人员独立性，不发放真实席位。'
              }}</text>
              <text v-if="detail.env === 'live'" class="hint"
                >{{ detail.site }} · {{ detail.eligibility }}</text
              >
            </view>
          </view>
          <!-- CLASSROOM_ONLY -->
          <view v-if="canStart || currentRun" class="q-new box pad">
            <text class="item-title">{{ currentRun ? '有一场联调正在进行' : '亲自试一次' }}</text>
            <text class="sub">{{
              currentRun
                ? '可随时回来查看原始材料，关闭主页面不会中断演练。'
                : '用 30 个合成身份和你的可选体验票，等待下一个预定轮。约 2 分半钟。'
            }}</text>
            <button v-if="!currentRun" class="btn wide" @tap="sheet = 'start'">
              <QIcon name="play" color="#fff" :size="19" />开始实网联调
            </button>
            <button v-else-if="currentRun.rid !== detail.rid" class="btn wide" @tap="select(currentRun.rid)">
              查看正在进行的联调
            </button>
          </view>
          <button
            v-if="!canStart && !currentRun && detail.via !== 'external'"
            class="line-link"
            @tap="sheet = 'help'"
          >
            <QIcon name="monitor-smartphone" /><text class="grow">如何在电脑上发起实网联调</text
            ><QIcon name="chevron-right" />
          </button>
          <!-- END_CLASSROOM -->
        </view>
        <view class="q-main">
          <view class="q-tabs row">
            <button v-for="(item, i) in tabs" :key="item" :class="{ active: panel === i }" @tap="panel = i">
              {{ item }}
            </button>
          </view>
          <view v-if="panel === 0" class="fade">
            <view class="box pad">
              <view class="row spread gap wraprow"
                ><text class="h2">{{ detail.posted ? '同稿见证已签收' : '等待完整签收' }}</text
                ><text class="caption">4 份中至少 3 份</text></view
              >
              <view class="q-signatures"
                ><view v-for="who in witnesses" :key="who.id" class="q-who" :class="{ done: who.done }">
                  <view class="q-seal"
                    ><QIcon
                      :name="who.done ? 'check' : 'clock-3'"
                      :size="19"
                      :color="who.done ? '#075d56' : '#70807a'"
                  /></view>
                  <text class="bold">{{ who.name }}</text
                  ><text class="caption">{{ who.detail }}</text>
                </view></view
              >
              <text class="sub">{{
                detail.posted
                  ? '三份签名和完整名单已被公告簿签收。追加见证保留在独立记录中。'
                  : '仅当同一份完整材料在截止前取得三签并被公告簿签收，才能封存。'
              }}</text>
            </view>
            <view class="box pad">
              <text class="h2">公开时间线</text>
              <view class="q-track">
                <view v-for="s in stages" :key="s.label" class="q-step" :class="{ passed: s.ok }">
                  <view class="q-mark" /><view class="grow"
                    ><text class="item-title">{{ s.label }}</text>
                    <text class="caption">{{ s.note }}</text></view
                  >
                  <text class="mono q-time">{{ s.at ? stamp(s.at, 'sec') : '待签收' }}</text>
                </view>
              </view>
              <button class="line-link" @tap="visit(detail.beaconURL)">
                <QIcon name="external-link" /><text class="grow">查看第 {{ detail.round }} 轮公开原件</text
                ><QIcon name="arrow-up-right" :size="17" />
              </button>
            </view>
            <view class="box pad">
              <text class="h2">四步核对</text>
              <view v-for="s in detail.report.steps" :key="s.title" class="q-assess">
                <QIcon
                  :name="s.status === 'pass' ? 'circle-check' : s.status === 'fail' ? 'circle-x' : 'clock-3'"
                  :color="s.status === 'pass' ? '#075d56' : s.status === 'fail' ? '#aa3823' : '#63766e'"
                />
                <view class="grow"
                  ><text class="item-title">{{ s.title }}</text
                  ><text class="sub">{{ s.summary }}</text></view
                >
              </view>
              <button v-if="hasOrder" class="btn secondary wide" @tap="panel = 1">
                查看逐票结果<QIcon name="arrow-right" />
              </button>
            </view>
          </view>
          <view v-else-if="panel === 1" class="fade">
            <view v-if="detail.posted" class="box pad">
              <view class="row spread gap wraprow"
                ><text class="h2">{{ hasOrder ? '按票查签' : '核对封存名单' }}</text
                ><text class="caption">{{ detail.count }} 张有效票</text></view
              >
              <view class="search q-search"
                ><QIcon name="search" /><input
                  v-model="query"
                  placeholder="票号，如 QX-017"
                  maxlength="6"
                  confirm-type="search"
                  aria-label="查询公开票号"
                /><button v-if="query" class="link" @tap="query = ''">清除</button></view
              >
              <text v-if="hasOrder" class="hint"
                >{{ detail.report.changes?.summary }}。原始名次始终保留。</text
              >
              <text v-else class="hint">原轮信标尚未核对，名单按票号排列。</text>
              <view v-if="selectedTicket" class="q-detail">
                <view class="row gap spread wraprow"
                  ><text class="mono bold">{{ selectedTicket.id }}</text
                  ><text class="caption">{{ selectedTicket.tier }} 档</text></view
                >
                <text class="h2" v-if="hasOrder"
                  >原始第 {{ selectedTicket.rank }} 位 · {{ selectedTicket.initial }}</text
                >
                <text class="sub" v-if="hasOrder">所附进度　{{ selectedTicket.state }}</text>
                <text class="sub" v-if="selectedTicket.part"
                  >首轮机会 {{ selectedTicket.part.fraction }}，首次洗牌第
                  {{ selectedTicket.pool }} 位。</text
                >
                <text class="caption mono" v-if="selectedTicket.part"
                  >[{{ selectedTicket.part.left }}, {{ selectedTicket.part.right }})　{{
                    selectedTicket.part.point == null ? '无命中点' : '命中 ' + selectedTicket.part.point
                  }}</text
                >
              </view>
              <view class="q-table">
                <view class="q-rank q-label"
                  ><text>{{ hasOrder ? '原位' : '序号' }}</text
                  ><text>签号</text><text>档位</text><text>{{ hasOrder ? '所附权益' : '入池' }}</text></view
                >
                <button
                  v-for="r in results.slice(0, limit)"
                  :key="r.id"
                  class="q-rank"
                  :class="{ chosen: selectedTicket?.id === r.id }"
                  @tap="chooseTicket(r.id)"
                >
                  <text>{{ r.rank }}</text
                  ><text class="mono">{{ r.id }}</text
                  ><text>{{ r.tier }}</text
                  ><text>{{ r.state }}</text>
                </button>
                <text v-if="!results.length" class="hint">{{
                  detail.count ? '未找到对应的公开票号。' : '本场无人报名。'
                }}</text>
              </view>
              <button v-if="results.length > limit" class="link q-more" @tap="limit += 30">
                继续查看剩余 {{ results.length - limit }} 张票<QIcon name="chevron-down" :size="17" />
              </button>
            </view>
            <view v-else class="box pad"
              ><text class="h2">等待封存名单</text
              ><text class="hint">请在独立登记处查看截止初稿与本人回执。有疑问请在异议期内反馈。</text></view
            >
            <view v-if="detail.report.changes?.events?.length" class="box pad"
              ><text class="h2">权益变更</text>
              <view v-for="e in detail.report.changes.events" :key="e.seq" class="q-assess">
                <text class="mono">{{ e.seq }}</text
                ><view class="grow"
                  ><text class="item-title"
                    >{{ e.ticketId }} {{ e.action === 'leave' ? '退出候补' : '放弃席位' }}</text
                  >
                  <text class="sub"
                    >{{ e.promotedId ? e.promotedId + ' 递补 · ' : '' }}{{ stamp(e.at, 'sec') }}</text
                  ></view
                >
              </view></view
            >
          </view>
          <view v-else class="fade">
            <view class="box pad">
              <text class="h2">如果平台停止服务</text>
              <text class="hint"
                >开奖前保存受信配置与完整签收，原轮发布后再取得信标。用独立复核台核对这三份文件，缺少揭示仍可重建顺位。</text
              >
              <view v-if="detail.partial" class="q-detail">
                <view class="row gap"
                  ><QIcon name="check-check" /><text class="bold">三文件与完整包原序一致</text></view
                >
                <text class="hint"
                  >本页已去掉揭示、声明和递补，再次重建全部
                  {{ detail.count }} 个原始名次。独立验证请在另一台设备上复算。</text
                >
              </view>
              <button class="btn wide q-download" :disabled="saving" @tap="download('bundle')">
                <QIcon name="download" color="#fff" />保存当前公开包
              </button>
              <button
                v-if="detail.partial"
                class="btn secondary wide q-download"
                :disabled="saving"
                @tap="download('partial')"
              >
                仅取三文件复算包
              </button>
              <view class="q-files">
                <button v-for="f in detail.files" :key="f" class="line-link" @tap="download(f)">
                  <QIcon name="file-check-2" :size="18" /><text class="grow"
                    >{{ names[f] }}<text class="caption mono">{{ f }}.json</text></text
                  ><QIcon name="arrow-down-to-line" :size="19" />
                </button>
              </view>
            </view>
            <view class="box pad">
              <text class="h2">完整指纹</text
              ><text class="hint"
                >点击复制完整值。配置与复算工具的可信指纹应从站外独立取得，不能只对照同一页面。</text
              >
              <button v-for="part in codes" :key="part[0]" class="line-link" @tap="copy(part[1])">
                <view class="grow"
                  ><text class="item-title">{{ part[0] }}</text
                  ><text class="hash">{{ part[1] }}</text></view
                ><QIcon name="copy" :size="18" />
              </button>
            </view>
          </view>
        </view>
      </view>
    </view>
    <!-- CLASSROOM_ONLY -->
    <Sheet
      v-if="sheet === 'start'"
      title="开始一次实网联调"
      ok="确认启动"
      :busy="launching"
      @ok="begin"
      @close="sheet = ''"
    >
      <view class="copy"
        ><text>本机将启动登记处、公告簿和四个演练见证进程。约 40 秒内可前往登记处，用体验身份亲自报名。</text>
        <text
          >开始后按真实时间推进，约 2 分半钟结束。公告簿只向 drand
          中继请求预定的公开轮次，不上传名单。断网时不会换轮。</text
        >
        <text class="caption">所有参与身份和角色均为演练。请勿输入真实姓名或正式凭据。</text></view
      >
    </Sheet>
    <!-- END_CLASSROOM -->
    <Sheet v-if="sheet === 'events'" title="选择公开场次" @close="sheet = ''">
      <text v-if="!rows.length" class="hint"
        >暂无已核准的公开场次。请通过登记方提供的渠道核实活动编号与公示。</text
      >
      <button v-for="r in rows" :key="r.rid" class="line-link" @tap="select(r.rid)">
        <view class="grow"
          ><text>{{ sourceLabel(r) }}{{ r.round ? ' · ' + r.round : '' }}</text
          ><text class="caption mono">{{ r.rid }}</text></view
        >
        <QIcon :name="r.rid === id ? 'circle-check' : 'chevron-right'" />
      </button>
    </Sheet>
    <Sheet v-if="sheet === 'help'" title="从哪里取得可信材料" @close="sheet = ''">
      <view class="copy"
        ><text class="bold">报名前</text>
        <text
          >从登记方和第二条可信渠道核对同一活动的编号、完整配置指纹和公钥。凭据只在已核准的独立登记地址输入。</text
        >
        <text class="bold">开奖前后</text>
        <text
          >在公告簿下载完整签收，自存原件。拿到预定的 Quicknet
          轮次后使用单独分发的复核台断网复算。正式场另需独立机构公钥与事前核准原件。</text
        >
        <!-- CLASSROOM_ONLY -->
        <text v-if="!campusEnabled" class="bold">本机演练</text>
        <text v-if="!campusEnabled"
          >在开发工程目录运行 npm
          start，用电脑浏览器打开本机签厅，从公开见证页发起。免联网课堂包只回放已保存的真实信标。实网联调的所有角色仍由同一设备控制。</text
        >
        <!-- END_CLASSROOM -->
        <text class="caption"
          >小程序内的站外入口会复制地址。请核对机构公开的完整域名再办理。页面时间均为北京时间。</text
        ></view
      >
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onHide, onShow, onUnload, onShareAppMessage } from '@dcloudio/uni-app'
import Bar from '../../components/Bar.vue'
import Sheet from '../../components/Sheet.vue'
import Snapshot from '../../components/Snapshot.vue'
import Slip from '../../components/Slip.vue'
import Campus from '../../components/Campus.vue'
import { campusEnabled, publicFeed } from '../../services/campus'
import QIcon from '../../components/Icon.vue'
import { styleKey, styleVars, api, msg, prefs, reason, save, copy, useRefresh } from '../../services/state'
import { short, stamp } from '../../services/format'
import type { Verify } from '../../services/types'
type Item = { rid: string; via: 'record' | 'rehearsal' | 'external'; round?: number; running?: boolean }
const active = ref(true)
function readPublic<T>(path: string) {
  return campusEnabled ? publicFeed<T>(path) : api<T>(path)
}
type Receipt = Verify & {
  replay: NonNullable<Verify['replay']> & { Z?: string }
  changes: NonNullable<Verify['changes']> & {
    seated: string[]
    waiting: string[]
    events: { seq: number; at: number; ticketId: string; action: string; promotedId?: string }[]
  }
}
type Proof = Item & {
  registryKey?: string
  revision?: number
  report?: Receipt
  env: string
  status: string
  at: number
  now: number
  round: number
  count: number | null
  title: string
  mode: string
  site: string
  eligibility: string
  T: string
  targetAt: number
  posted: number | null
  open: number
  close: number
  review: number
  bind: number
  settle: number
  seats: number
  registered: number
  start: number
  links?: { board: string; registry: string }
  warning?: string
  files: string[]
  toolHash: string
  signers: string[]
  extra: string[]
  partial?: boolean
  chain: string
  beaconURL: string
  roster: [string, string][]
}
const id = ref(''),
  rows = ref<Item[]>([]),
  detail = ref<Proof>(),
  canStart = ref(false)
const sheet = ref(''),
  panel = ref(0),
  launching = ref(false),
  saving = ref(false),
  limit = ref(15)
const query = ref(''),
  chosen = ref(''),
  now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined,
  version = 0,
  updated = 0,
  listTime = 0
const tabs = ['见证进度', '逐票查询', '取证复算']
const names: Record<string, string> = {
  trust: '受信配置',
  receipt: '当前签收',
  beacon: '指定信标',
  reveal: '种子揭示',
  draw: '顺位声明',
  changes: '权益进度',
  supplements: '追加签认',
}
const phaseNames: Record<string, string> = {
  scheduled: '即将开放',
  open: '报名中',
  review: '核对名单',
  signing: '见证签认中',
  sealed: '已封存',
  waiting: '等待指定轮',
  drawn: '已开奖',
  closed: '已结算',
  pending: '公告待查询',
  failed: '未成立',
  cancelled: '已取消',
}
const sourceLabel = (r: Item) =>
  r.via === 'record'
    ? '公开实测样本'
    : r.via === 'external'
      ? '站外登记'
      : r.running
        ? '正在联调'
        : '联调留档'
const currentLabel = computed(() => (detail.value ? sourceLabel(detail.value) : '公开场次'))
const currentRun = computed(() => rows.value.find((r) => r.running))
const running = computed(
  () =>
    detail.value?.running ||
    (detail.value?.via === 'external' &&
      !['closed', 'cancelled', 'failed'].includes(detail.value?.status || ''))
)
const showRegistry = computed(() => !!detail.value?.links)
const phase = computed(() => phaseNames[detail.value?.status || ''] || '等待确认')
const hasOrder = computed(() => !!detail.value?.report?.replay?.J)
const valid = /^(?:live|try)-[a-f0-9]{24}$/
let invalidLink = false
onLoad((opts) => {
  if (!opts?.id) return
  if (valid.test(opts.id) && (!campusEnabled || opts.id.startsWith('live-'))) id.value = opts.id
  else invalidLink = true
})
onShareAppMessage(() => ({
  title: campusEnabled ? '【独立见证】' + (detail.value?.title || '签序') : '签序 · 公开见证与复核',
  path: '/pages/quick/index?id=' + id.value,
  imageUrl: '/static/beacon.jpg',
}))
function pickSlip(ticket: string) {
  panel.value = 1
  chooseTicket(ticket)
}
const { slow, err, update } = useRefresh(async () => {
  const n = ++version
  if (invalidLink) throw Error('此见证编号无效，请从原分享卡重新进入。')
  if (!listTime || Date.now() - listTime >= 8000 || !detail.value) {
    const data = await readPublic<{ rows: Item[]; canStart: boolean }>('quicknet')
    if (n !== version) return
    rows.value = data.rows
    // #ifdef H5
    canStart.value = data.canStart && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(location.origin)
    // #endif
    listTime = Date.now()
    if (!id.value) id.value = data.rows.find((r) => r.running)?.rid || data.rows[0]?.rid || ''
  }
  if (!id.value) throw Error('未找到公开场次')
  const next = await readPublic<Proof>('quicknet/' + id.value)
  if (n !== version || next.rid !== id.value) return
  if (next.status === 'boot' && detail.value?.report) return
  detail.value = next
  if (next.via === 'rehearsal' && !next.running) {
    const row = rows.value.find((r) => r.rid === next.rid)
    if (row) row.running = false
  }
  updated = Date.now()
  now.value = next.now
}, 0)
let lastPoll = 0
onShow(() => {
  active.value = true
  clearInterval(clock)
  clock = setInterval(() => {
    now.value = (detail.value?.now || Date.now()) + (updated ? Math.max(0, Date.now() - updated) : 0)
    if (
      running.value &&
      Date.now() - lastPoll >= (campusEnabled ? 30000 : detail.value?.via === 'external' ? 5500 : 1800) &&
      !busyPoll
    ) {
      lastPoll = Date.now()
      busyPoll = true
      void update().finally(() => {
        busyPoll = false
      })
    }
  }, 500)
})
let busyPoll = false
onHide(() => {
  active.value = false
  version++
  clearInterval(clock)
})
onUnload(() => {
  clearInterval(clock)
  version++
})
function select(rid: string) {
  if (!valid.test(rid) || (campusEnabled && !rid.startsWith('live-'))) return
  invalidLink = false
  version++
  id.value = rid
  sheet.value = ''
  detail.value = undefined
  panel.value = 0
  query.value = ''
  chosen.value = ''
  limit.value = 15
  listTime = 0
  lastPoll = Date.now()
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  void update()
}
async function begin() {
  if (launching.value || campusEnabled) return
  launching.value = true
  try {
    const data = await api<{ rid: string }>('quicknet', { action: 'rehearse' })
    select(data.rid)
  } catch (e) {
    msg(reason(e))
  } finally {
    launching.value = false
  }
}
function visit(url: string) {
  if (!/^https:\/\/|^http:\/\/127\.0\.0\.1:\d+\//.test(url)) return
  // #ifdef H5
  window.open(url, '_blank', 'noopener,noreferrer')
  // #endif
  // #ifdef MP-WEIXIN
  if (campusEnabled) {
    uni.showModal({
      title: '前往独立渠道',
      content:
        '请先与机构发布的地址核对。复制后用浏览器打开，在外部确认。请勿把登记口令粘贴到小程序。\n' + url,
      confirmText: '复制地址',
      success: (r) => {
        if (r.confirm) copy(url)
      },
    })
  } else copy(url)
  // #endif
}
async function download(part: string) {
  if (saving.value) return
  const rid = id.value
  saving.value = true
  try {
    const value = await readPublic<unknown>('quicknet/' + rid + '/' + part)
    if (rid === id.value) save(JSON.stringify(value), rid + '-' + part)
  } catch (e) {
    msg(reason(e))
  } finally {
    saving.value = false
  }
}
const countdown = computed(() => {
  const d = detail.value
  if (!d) return ''
  for (const [t, label] of [
    [d.open, '开放报名'],
    [d.close, '报名截止'],
    [d.review, '异议截止'],
    [d.bind, '签认截止'],
    [d.targetAt, '指定轮信标'],
    [d.settle, '递补截止'],
  ] as const) {
    if (t > now.value) {
      const sec = Math.ceil((t - now.value) / 1000)
      return sec > 3600
        ? label + '　' + stamp(t, 'sec')
        : '距' +
            label +
            '　' +
            String(Math.floor(sec / 60)).padStart(2, '0') +
            ' : ' +
            String(sec % 60).padStart(2, '0')
    }
  }
  return '等待核实独立终态'
})
const witnesses = computed(() =>
  [1, 2, 3, 4].map((i) => {
    const d = detail.value,
      who = 'w' + i,
      initial = d?.signers?.includes(who),
      extra = d?.extra?.includes(who)
    return {
      id: who,
      name: '见证 ' + String(i).padStart(2, '0'),
      done: initial || extra,
      detail: initial
        ? d?.posted
          ? '同稿签认'
          : '待签收'
        : extra
          ? '追加签认'
          : d?.posted
            ? '未列入首签'
            : '待签认',
    }
  })
)
const stages = computed(() => {
  const d = detail.value
  if (!d?.report) return []
  return [
    { label: '首次登记', ok: true, at: d.registered, note: '锁定规则、种子承诺和预定轮' },
    { label: '报名截止', ok: now.value >= d.close, at: d.close, note: '按登记处受理时间核对' },
    { label: '异议截止', ok: now.value >= d.review, at: d.review, note: '有未决异议时暂停签认' },
    { label: '完整签收', ok: !!d.posted, at: d.posted, note: '见证截止 ' + stamp(d.bind, 'sec') },
    {
      label: '指定轮发布',
      ok: !!d.report.replay?.Z,
      at: d.targetAt,
      note: d.report.replay?.Z ? 'Quicknet 签名通过' : '只接受预定链和轮次',
    },
    {
      label: '递补截止',
      ok: !!d.report.changes?.final,
      at: d.settle,
      note: d.report.changes?.final ? '已核对所附终态' : '按原始候补顺序递补',
    },
  ]
})
const codes = computed(() => {
  const d = detail.value,
    r = d?.report?.replay
  if (!d || !r) return []
  return [
    ['受信配置 T', d.T],
    ['登记规则 G', r.G],
    ['种子承诺 S', r.S],
    ['封存承诺 C', r.C],
    ['名单 F', r.F],
    ['信标签名摘要 Z', r.Z],
    ['抽取键 K', r.K],
    ['全序摘要 J', r.J],
    ['Quicknet 链', d.chain],
    ['独立复核工具', d.toolHash],
  ].filter((x) => !!x[1]) as string[][]
})
const results = computed(() => {
  const d = detail.value
  if (!d?.report) return []
  const { replay: r, changes: c, order } = d.report
  const ids = hasOrder.value ? order : d.roster.map((row) => row[0])
  const queryId = query.value.trim().toUpperCase()
  return ids
    .map((ticket, i) => {
      const part = r?.intervals?.find((x) => x.ticketId === ticket)
      const tier = part?.tier || d.roster[i][1],
        pool = (r?.pool?.indexOf(ticket) ?? -1) + 1
      const state = !hasOrder.value
        ? '有效'
        : c?.status !== 'pass'
          ? '待核对'
          : c.seated.includes(ticket)
            ? '持席'
            : c.waiting.includes(ticket)
              ? '候补 ' + (c.waiting.indexOf(ticket) + 1)
              : '已退出'
      return {
        id: ticket,
        tier,
        rank: i + 1,
        state,
        initial: i < d.seats ? '中签' : '候补 ' + (i + 1 - d.seats),
        part,
        pool,
      }
    })
    .filter((x) => !queryId || x.id.includes(queryId))
})
const selectedTicket = computed(() => results.value.find((x) => x.id === chosen.value) || results.value[0])
function chooseTicket(ticket: string) {
  chosen.value = ticket
  if (results.value.length > 4) query.value = ticket
}
</script>
