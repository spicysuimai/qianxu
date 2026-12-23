<template>
  <view class="screen qx-real" :class="styleKey" :style="styleVars">
    <Bar :title="live ? '独立见证' : '发起抽签'" :badge="live ? '独立登记' : '日常抽签'" />
    <view class="wrap narrow fade">
      <view v-if="prefs.project" class="box pad"
        ><text class="sub">投屏模式下暂停发起和办理。</text
        ><button class="link" @tap="changeProjection(false)">关闭投屏</button></view
      >
      <template v-else>
        <view v-if="!prev && !pending" class="tabs real-tabs">
          <button :class="{ on: !live }" @tap="choose(false)">日常抽签</button>
          <button :class="{ on: live }" @tap="choose(true)">独立见证</button>
        </view>
        <Snapshot :loading="loading" :slow="slow" :error="err" @retry="update" />
        <view v-if="live">
          <view class="ticket">
            <view class="live-cover"
              ><image class="fit" src="/static/beacon.jpg" mode="aspectFill" /><view class="live-type"
                ><text class="eyebrow">独立登记 · 公告留档</text
                ><text class="serif h1">重要名额，多方见证</text></view
              ></view
            >
            <view class="ticket-main"
              ><text class="item-title">收到邀请，直接打开对应场次</text
              ><text class="sub daily-lead"
                >报名和放弃须由本人在独立登记处确认。四人中至少三人按时签认同一名单，才能按预定轮次开奖。</text
              >
              <view class="search"
                ><QIcon name="search" /><input
                  v-model="rid"
                  aria-label="独立见证编号"
                  placeholder="粘贴 live- 开头的编号"
                  maxlength="32"
                  @confirm="visit"
                /><button class="link" @tap="visit">进入</button></view
              >
            </view>
          </view>
          <button class="line-link" @tap="application = !application">
            <QIcon name="landmark" /><text class="grow">发起人如何申请独立见证？</text
            ><QIcon :name="application ? 'chevron-up' : 'chevron-down'" />
          </button>
          <view v-if="application" class="box pad">
            <text class="sub"
              >先向独立登记机构提交活动需求，核准资格、名额和四名见证人。领取正式编号后，从这里核对原始规则并转发。没有独立登记时不能发放见证票。</text
            >
            <button class="link" @tap="draftLive = true">整理申请材料<QIcon name="arrow-right" /></button>
          </view>
          <view class="row spread group-head"
            ><text class="h2">已核准的活动</text
            ><button class="circle" aria-label="更新核准目录" @tap="update">
              <QIcon name="refresh-cw" /></button
          ></view>
          <view v-if="!loading && !err && !items.length" class="box pad"
            ><text class="sub">目前没有已核准的见证场。可联系独立登记方核对编号。</text></view
          >
          <view v-if="items.length" class="box pad">
            <button v-for="s in items" :key="s.rid" class="line-link" @tap="nav('quick', s.rid)">
              <view class="grow"
                ><text class="item-title">{{ s.title || '公示待同步' }}</text
                ><text class="caption">{{ short(s.rid) }} · {{ stamp(s.open) }} 开放</text></view
              ><QIcon name="chevron-right" />
            </button>
            <button class="link" v-if="after" @tap="loadMore">查看更多场次</button>
          </view>
        </view>
        <view v-if="(!live || draftLive) && !loading && !pending && !prevError" class="real-form">
          <view class="box pad">
            <text class="item-title">{{
              live ? '申请材料 · 交给登记方' : prev ? '接续上一场' : '这次抽什么？'
            }}</text>
            <text v-if="prev" class="hint">沿用同一系列和抽签方式，依据已结束的场次计算历史。</text>
            <input
              class="field"
              v-model="title"
              maxlength="48"
              placeholder="如 周六羽毛球场地"
              aria-label="活动名称"
            />
            <view class="row spread gap field-line">
              <text class="bold grow">中签名额</text>
              <view class="row real-stepper"
                ><button class="circle" aria-label="减少名额" @tap="count(-1)"><QIcon name="minus" /></button>
                <input type="number" v-model="seats" maxlength="3" aria-label="名额" /><button
                  class="circle"
                  aria-label="增加名额"
                  @tap="count(1)"
                >
                  <QIcon name="plus" />
                </button>
              </view>
            </view>
            <input
              class="field"
              v-model="location"
              maxlength="70"
              :placeholder="live ? '具体地点和使用时段' : '时间、地点或领取方式（选填）'"
              aria-label="地点"
            />
            <textarea
              class="field area"
              v-model="note"
              maxlength="180"
              :placeholder="live ? '主办单位、实际用途、参加资格和受控系列' : '报名要求或补充说明（选填）'"
              aria-label="补充说明"
            />
            <text class="hint">收到链接或编号的人都能查看以上信息。请勿填写个人联系方式。</text>
          </view>
          <view v-if="webGate && !live" class="box pad">
            <view class="row spread gap">
              <text class="item-title">报名资格</text>
              <text v-if="prev" class="caption">沿用系列设置</text>
            </view>
            <view class="tabs real-tabs">
              <button :disabled="!!prev" :class="{on:!restricted}" @tap="restricted = false">自由报名</button>
              <button :disabled="!!prev" :class="{on:restricted}" @tap="restricted = true">一人一码</button>
            </view>
            <view v-if="restricted">
              <text class="sub">参加人数上限</text>
              <input class="field" v-model="gateSize" :disabled="!!prev" type="number" maxlength="3" aria-label="资格码份数" placeholder="填写可报名人数，最多 300 人" />
              <text class="hint">发布后按名单私下发码。每个码仅绑定一个身份，同一系列沿用原码。换设备请登录原账号或恢复原游客身份。</text>
            </view>
            <text v-else class="hint">拿到链接即可参加。同一账号或游客身份每场一票，无法阻止换身份重复报名。</text>
          </view>
          <view class="box pad">
            <text class="item-title">报名截止 · 北京时间</text>
            <view class="row wraprow gap real-presets"
              ><button
                v-for="p in periods"
                :key="p.n"
                class="chip"
                :class="{ on: selected === p.n }"
                @tap="choosePeriod(p.n)"
              >
                {{ p.name }}
              </button></view
            >
            <DateTimeField :value="close" @change="customClose" />
            <view v-if="!live" class="soft-area">
              <text class="sub">预定开奖　{{ stamp(plan.target, 'sec') }}</text
              ><text class="caption"
                >截止约两分钟后，取 Quicknet 第 {{ plan.round }} 轮。信标延迟时等待同一轮。</text
              >
            </view>
            <text class="item-title field-line">开奖后的递补时间</text>
            <view class="row gap wraprow real-presets"
              ><button
                v-for="p in spans"
                :key="p.n"
                class="chip"
                :class="{ on: period === p.n }"
                @tap="period = p.n"
              >
                {{ p.name }}
              </button></view
            >
            <text class="caption">中签者主动放弃后，按候补顺序自动递补。</text>
          </view>
          <view class="box pad">
            <text class="item-title">抽签方式</text>
            <view class="tabs real-tabs"
              ><button
                v-for="m in modes"
                :key="m"
                :class="{ on: mode === m }"
                :disabled="!!prev"
                @tap="mode = m"
              >
                {{ modeText(m) }}
              </button></view
            >
            <text class="sub">{{
              mode === 'equal'
                ? '每张有效票拥有相同的首轮中签机会。'
                : '适合定期活动。新人首场保持等权。接续已结束的系列后，系统依据此前参与记录调整机会，匿名补偿档位会公开。'
            }}</text>
            <view v-if="!live"
              ><text class="item-title field-line">选择票面</text>
              <view class="row gap real-papers"
                ><button v-for="p in art" :key="p" :class="{ picked: p === cover }" @tap="cover = p">
                  <Plate :cover="p" tile /><text class="caption">{{ covers[p][2] }}</text>
                </button></view
              >
            </view>
          </view>
          <text class="hint">{{
            live
              ? '申请材料由登记方另行核准。整理材料不会发布活动。'
              : '日常场由平台负责登记，未经过独立见证。发布后规则锁定，发起人不能报名、指定中签者或重抽。'
          }}</text>
          <text v-if="issue" class="alert">{{ issue }}</text>
          <button class="btn wide real-bottom" @tap="preview">
            {{ live ? '预览申请材料' : '预览并发布' }}<QIcon name="arrow-right" color="#fff" />
          </button>
        </view>
        <view v-if="prevError" class="alert">{{ prevError }}</view>
        <view v-if="live && !draftLive && issue" class="alert">{{ issue }}</view>
        <view v-if="pending" class="box pad">
          <text class="item-title">上次发布还未确认</text
          ><text class="sub daily-lead">{{ pending.form.title }} · {{ pending.form.seats }} 个名额</text
          ><text class="hint">先查原请求，避免在弱网下创建两场。也可以返回「我的签」核对已发起记录。</text>
          <button class="btn wide daily-lead" @tap="publish" :disabled="sending">查询并继续原请求</button>
          <text v-if="issue" class="alert">{{ issue }}</text>
        </view>
      </template>
    </view>
    <Sheet
      v-if="review && !prefs.project"
      :title="live ? '核对申请材料' : '发布前确认'"
      :ok="live ? '复制申请材料' : sending ? '发布中' : '确认发布'"
      :busy="sending"
      @ok="publish"
      @close="!sending && (review = false)"
    >
      <view class="ticket"
        ><Plate :cover="cover" small /><view class="ticket-main">
          <text class="serif h2">{{ title }}</text
          ><text class="sub daily-lead"
            >{{ live ? '独立见证申请' : '日常抽签 · 平台登记' }}　{{ seats }} 个名额 ·
            {{ modeText(mode) }}</text
          >
          <text v-if="location" class="hint">{{ location }}</text
          ><text v-if="note" class="hint">{{ note }}</text>
        </view></view
      >
      <text class="hint">截止　{{ stamp(close, 'sec') }}</text>
      <view v-if="!live"
        ><text class="hint">开奖　{{ stamp(plan.target, 'sec') }} · 第 {{ plan.round }} 轮</text>
        <text class="hint">递补窗口　实际开奖后 {{ periodLabel }}</text>
        <text v-if="webGate" class="hint">{{ restricted ? '一人一码 · ' + gateSize + ' 份资格' : '自由报名 · 按账号或游客身份去重' }}</text>
        <text class="hint"
          >任何拿到分享卡的人都能转发。日常场仅按微信登录账号去重，资格和名单由平台管理，不含独立见证。</text
        >
      </view>
      <text v-else class="hint">请通过主办单位的独立渠道提交。实际编号、见证时限和轮次以核准公示为准。</text>
      <text v-if="issue" class="alert">{{ issue }}</text>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import Sheet from '../../components/Sheet.vue'
import Snapshot from '../../components/Snapshot.vue'
import DateTimeField from '../../components/DateTimeField.vue'
import Plate from '../../components/Plate.vue'
import Bar from '../../components/Bar.vue'
import QIcon from '../../components/Icon.vue'
import {
  nav,
  prefs,
  copy,
  reason,
  styleKey,
  styleVars,
  setting,
  useRefresh,
  sharePath,
} from '../../services/state'
import { short, stamp, covers } from '../../services/format'
import {
  room,
  daily,
  ensureAccount,
  modeText,
  newRequest,
  pendingText,
  retryable,
  stageTarget,
  liveId,
  accountScope,
  type Choice,
  type Room,
  type Form,
} from '../../services/daily'
import { campusCall, sessionToken, type PublicRow } from '../../services/campus'
import type { Cover } from '../../services/types'
const art: Cover[] = ['fern', 'sea', 'print'],
  modes: Choice[] = ['equal', 'care']
const webGate = typeof window !== 'undefined' && !!((window as any).qxIdentity || (window as any).qxAuth)
const restricted = ref(false)
const gateSize = ref('30')
const periods = [
  { name: '5 分钟', n: 5 },
  { name: '15 分钟', n: 15 },
  { name: '1 小时', n: 60 },
  { name: '明天此时', n: 1440 },
]
const spans = [
  { name: '5 分钟', n: 5 },
  { name: '半小时', n: 30 },
  { name: '1 小时', n: 60 },
  { name: '1 天', n: 1440 },
  { name: '3 天', n: 4320 },
]
const title = ref(''),
  location = ref(''),
  note = ref(''),
  cover = ref<Cover>('fern'),
  mode = ref<Choice>('equal'),
  seats = ref('1'),
  close = ref(0),
  period = ref(60),
  selected = ref(0),
  prev = ref(''),
  prevError = ref(''),
  issue = ref(''),
  sending = ref(false),
  review = ref(false)
const periodLabel = computed(()=>spans.find(s=>s.n===period.value)?.name || period.value+' 分钟')
const plan = computed(() => stageTarget(close.value))
const loading = ref(false),
  live = ref(false),
  rid = ref(''),
  items = ref<(PublicRow & { title?: string })[]>([]),
  after = ref(''),
  application = ref(false),
  draftLive = ref(false)
type Pending = { form: Form; requestId: string }
const pending = ref<Pending>()
let initialized = false,
  storageKey = '',
  seq = 0
function choosePeriod(n: number) {
  selected.value = n
  close.value = Math.ceil((Date.now() + 60000 * n) / 60000) * 60000
}
function customClose(v: number) {
  selected.value = 0
  close.value = v
}
function count(n: number) {
  seats.value = String(Math.max(1, Math.min(300, (Number(seats.value) || 0) + n)))
}
onLoad((opts) => {
  live.value = opts?.kind === 'live'
  prev.value = String(opts?.prev || '')
  choosePeriod(live.value ? 1440 : 15)
})
function choose(value: boolean) {
  if (sending.value || pending.value) return
  seq++
  issue.value = ''
  live.value = value
  draftLive.value = false
  application.value = false
  void update()
}
function visit() {
  if (liveId(rid.value.trim())) nav('quick', rid.value.trim())
  else issue.value = '请填写完整的独立见证编号，日常场请从签厅进入。'
}
async function browse(afterId: string, ver: number) {
  const res = await campusCall<{ rows: PublicRow[]; next: string | null }>('listPublic', {
    after: afterId,
    limit: 6,
  })
  const batch = await Promise.all(
    res.rows.map(async (item) => {
      try {
        const data = await campusCall<{ value: { title?: string; rid: string } }>('getPublic', item.rid)
        return { ...item, title: data.value.rid === item.rid ? data.value.title : '' }
      } catch {
        return item
      }
    })
  )
  if (ver !== seq || !live.value) return
  items.value = afterId ? items.value.concat(batch) : batch
  after.value = res.next || ''
}
async function loadMore() {
  if (!after.value || loading.value) return
  loading.value = true
  try {
    await browse(after.value, ++seq)
  } catch (e) {
    issue.value = reason(e)
  } finally {
    loading.value = false
  }
}
async function recover() {
  if (!sessionToken()) return
  const key = 'daily:pending:' + (await accountScope())
  storageKey = key
  const last = uni.getStorageSync(key)
  if (last && last.form && last.requestId) pending.value = last
}
const { err, slow, update } = useRefresh(async () => {
  const n = ++seq
  if (prefs.project) return
  loading.value = true
  try {
    if (live.value) {
      await browse('', n)
      return
    }
    if (!initialized && prev.value) {
      const last = await room(prev.value)
      if (last.role !== 'host' || last.phase !== 'closed' || last.next) {
        prevError.value = '只有原发起人可以接续已结束、尚无续场的抽签。'
        return
      }
      title.value = last.title
      location.value = last.location
      note.value = last.note
      mode.value = last.mode
      seats.value = String(last.seats)
      restricted.value = !!last.gate
      gateSize.value = String(last.gate || 30)
      cover.value = last.cover
    }
    if (!initialized) await recover()
    initialized = true
  } finally {
    if (n === seq) loading.value = false
  }
}, 0)
function preview() {
  issue.value = ''
  if (!title.value.trim()) issue.value = '请填写活动名称。'
  else if (!/^[1-9][0-9]{0,2}$/.test(seats.value) || Number(seats.value) > 300)
    issue.value = '请输入 1 到 300 之间的名额。'
  else if (!live.value && webGate && restricted.value && (!/^[1-9][0-9]{0,2}$/.test(gateSize.value) || Number(gateSize.value)>300 || Number(gateSize.value)<Number(seats.value)))
    issue.value = '资格码份数不得少于名额，最多 300 份。'
  else if (close.value < Date.now() + 30000 || close.value > Date.now() + 90 * 86400000)
    issue.value = '请将截止时间设在 30 秒到 90 天之间。'
  else if (live.value && (!location.value.trim() || !note.value.trim()))
    issue.value = '请补充实际地点、时段和参与资格。'
  else review.value = true
}
function form(): Form {
  return {
    ...(webGate && restricted.value && !live.value ? {gate:Number(gateSize.value)}:{}),
    title: title.value.trim(),
    location: location.value.trim(),
    note: note.value.trim(),
    seats: Number(seats.value),
    mode: mode.value,
    cover: cover.value,
    close: close.value,
    period: period.value,
    prev: prev.value,
  }
}
async function publish() {
  if (prefs.project || sending.value) return
  issue.value = ''
  if (live.value) {
    const f = form()
    copy(
      [
        '签序 · 独立见证申请（待核准）',
        f.title,
        f.location,
        f.note,
        f.seats + ' 个名额 · ' + modeText(f.mode),
        '拟截止 ' + stamp(f.close, 'ymd') + ' ' + stamp(f.close, 'time') + ' 北京时间',
        '拟递补 ' + f.period + ' 分钟',
        '请核实唯一实体名额、参与资格、系列、独立公告与四名见证人。',
      ].join('\n')
    )
    review.value = false
    return
  }
  sending.value = true
  try {
    await ensureAccount()
    const prior = pending.value
    const key = 'daily:pending:' + (await accountScope())
    if (storageKey && storageKey !== key) {
      pending.value = undefined
      review.value = false
      storageKey = ''
      throw Error('账号已变化，请重新核对活动。')
    }
    storageKey = key
    if (!prior) {
      await recover()
      if (pending.value) {
        review.value = false
        return
      }
      const draft = { form: form(), requestId: newRequest() }
      uni.setStorageSync(storageKey, draft)
      pending.value = draft
    }
    const p = pending.value!
    try {
      const { value } = await daily<{ value: Room }>('create', { ...p.form, requestId: p.requestId })
      if (value.kind !== 'daily' || value.role !== 'host') throw Error('请到我的签检查发布记录。')
      uni.removeStorageSync(storageKey)
      pending.value = undefined
      review.value = false
      uni.redirectTo({ url: sharePath(value.id) })
    } catch (e) {
      if (!retryable(e)) {
        uni.removeStorageSync(storageKey)
        pending.value = undefined
      } else review.value = false
      throw e
    }
  } catch (e) {
    issue.value = pendingText(e)
  } finally {
    sending.value = false
  }
}
function changeProjection(value: boolean) {
  setting('project', value)
  void update()
}
</script>
