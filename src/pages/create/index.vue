<template>
  <view class="screen inner" :class="styleKey" :style="styleVars">
    <Bar title="发起活动" />
    <view class="wrap">
      <view class="narrow">
        <view v-if="app.user.role !== 'host'" class="box empty"
          >请在签厅切换到演示发起人身份<button class="btn" @tap="home()">返回签厅</button></view
        >
        <view v-else>
          <view class="stepbar"
            ><button
              v-for="(v, i) in steps"
              :key="i"
              :disabled="i > step"
              :class="{ now: step === i, done: step > i }"
              @tap="go(i)"
            >
              <text>{{ i + 1 }}</text
              >{{ v }}
            </button></view
          >
          <view v-if="step === 0" class="fade">
            <view class="ticket draft"
              ><Plate :cover="draft.cover" small /><view class="ticket-main"
                ><text class="serif feature-title">{{ draft.title || '你的活动名称' }}</text
                ><text class="sub">{{ draft.location || '活动地点' }} · {{ stamp(times.start) }}</text></view
              ></view
            >
            <view class="choices row"
              ><button
                v-for="k in coversList"
                :key="k"
                class="chip"
                :class="{ on: k === draft.cover }"
                @tap="draft.cover = k"
              >
                {{ covers[k][2] }}票面
              </button></view
            >
            <view class="fields">
              <text class="item-title">活动名称</text
              ><input
                class="field"
                v-model="draft.title"
                :maxlength="48"
                placeholder="如，冬日装帧工坊"
                aria-label="活动名称"
              />
              <text class="item-title">活动地点</text
              ><input
                class="field"
                v-model="draft.location"
                :maxlength="100"
                placeholder="填写校区、楼栋与房间号"
                aria-label="活动地点"
              />
              <text class="item-title">活动开始 · 北京时间</text
              ><DateTimeField :value="times.start" @change="(t) => (times.start = t)" />
              <text class="item-title">活动说明 <text class="caption inline">选填</text></text
              ><textarea
                v-model="draft.description"
                class="field area"
                maxlength="480"
                placeholder="介绍活动内容、参与条件和准备事项"
              />
            </view>
            <text class="hint">内容将公开展示。草稿只保存在本机，请勿输入个人隐私信息。</text>
          </view>
          <view v-if="step === 1" class="fade fields">
            <text class="h2">名额与分配方式</text>
            <view class="row gap">
              <view class="grow"
                ><text class="sub">席位数量</text
                ><input
                  v-model="draft.seats"
                  class="field"
                  placeholder="1–300"
                  aria-label="席位数量"
                  type="number"
                  maxlength="3"
              /></view>
              <view class="grow"
                ><text class="sub">初始模拟报名</text
                ><input
                  v-model="draft.simulants"
                  class="field"
                  placeholder="0–298"
                  aria-label="初始模拟报名"
                  type="number"
                  maxlength="3"
              /></view>
            </view>
            <text class="hint">模拟报名仅添加合成身份，另留至少两个票号供同学报名。默认不添加。</text>
            <text class="item-title">活动系列</text>
            <picker mode="selector" :value="seriesIndex" :range="seriesLabels" @change="chooseSeries"
              ><view class="row spread field"
                ><text>{{ seriesLabels[seriesIndex] }}</text
                ><QIcon name="chevron-down" /></view
            ></picker>
            <view class="scheme">
              <button
                v-for="v in modes"
                :key="v.id"
                class="option"
                :class="{ chosen: draft.mode === v.id }"
                :disabled="!!draft.series"
                @tap="draft.mode = v.id"
              >
                <QIcon :name="draft.mode === v.id ? 'circle-check' : 'circle-dot'" /><view class="grow left"
                  ><text class="bold">{{ v.name }}</text
                  ><text class="sub">{{ v.note }}</text></view
                >
              </button>
            </view>
            <text class="hint">同系列沿用原规则与历史，上一场结算后才可发起下一场。</text>
            <view class="spread row wraprow"
              ><text class="h2">关键时间</text
              ><button class="link" @tap="autoTimes">按开始时间推荐</button></view
            >
            <view v-for="v in timeFields" :key="v.key"
              ><text class="item-title">{{ v.label }}</text
              ><DateTimeField :value="times[v.key]" @change="(t) => (times[v.key] = t)" />
              <text v-if="v.key === 'close'" class="hint"
                >异议期至 {{ stamp(times.close + 60000) }}，见证截止 {{ stamp(times.close + 120000) }}。</text
              ></view
            >
            <text class="hint">均为北京时间。实际开奖锁定在计划时刻或之后的首个模拟信标轮次。</text>
          </view>
          <view v-if="step === 2" class="fade">
            <view class="ticket">
              <Plate :cover="draft.cover" />
              <view class="ticket-main"
                ><text class="serif feature-title">{{ draft.title }}</text
                ><view class="facts"
                  ><text>{{ draft.seats }} 个席位</text
                  ><text>{{ draft.mode === 'care' ? '未中补偿' : '等权抽签' }}</text></view
                ></view
              >
              <view class="tear" /><view class="pad copy">
                <view v-for="v in summary" :key="v[0]" class="row spread gap wraprow"
                  ><text class="sub">{{ v[0] }}</text
                  ><text class="bold">{{ v[1] }}</text></view
                >
              </view>
            </view>
            <view class="demo-block"
              ><text class="bold">发布后锁定</text
              ><text class="sub"
                >模拟登记方将签发编号、种子承诺与公告。4 名模拟见证中须有 3
                名按时签认同一份名单，逾期不成立。名额、规则、原轮与原顺序不可修改。</text
              ><text class="caption">v2 · focus8-v3 · order3 · 本机模拟，不发放实际席位。</text></view
            >
          </view>
          <view v-if="issue" class="alert">{{ issue }}</view>
          <text v-else class="hint">{{ saved ? '草稿已保存在本机' : '请核对活动设置' }}</text>
        </view>
      </view>
    </view>
    <view v-if="app.user.role === 'host'" class="dock"
      ><view class="dock-inner">
        <button class="link" :disabled="posting" @tap="step === 0 ? back() : go(step - 1)">
          {{ step === 0 ? '稍后继续' : '上一步' }}
        </button>
        <button class="btn grow" :disabled="posting" @tap="next">
          {{ posting ? '发布中…' : step === 0 ? '设置规则' : step === 1 ? '预览活动' : '确认发布演示场'
          }}<QIcon name="arrow-right" color="#ffffff" :size="19" />
        </button> </view
    ></view>
  </view>
</template>
<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import Bar from '../../components/Bar.vue'
import Plate from '../../components/Plate.vue'
import QIcon from '../../components/Icon.vue'
import DateTimeField from '../../components/DateTimeField.vue'
import {
  app,
  prefs,
  styleKey,
  styleVars,
  requestKey,
  api,
  reason,
  reload,
  home,
  back,
  sharePath,
  keep,
} from '../../services/state'
import { stamp, covers } from '../../services/format'
import type { Draw, Cover } from '../../services/types'
const step = ref(0),
  posting = ref(false),
  saved = ref(false),
  issue = ref('')
const steps = ['写活动', '定规则', '确认发布'],
  coversList: Cover[] = ['fern', 'print', 'sea']
const modes = [
  { id: 'equal', name: '等权抽签', note: '所有有效票首轮机会相同。' },
  { id: 'care', name: '连续未中补偿', note: '新人等权，按同系列历史分担和补偿。' },
]
const timeFields = [
  { key: 'close', label: '报名截止' },
  { key: 'plan', label: '计划开奖' },
  { key: 'settle', label: '递补截止' },
] as const
const hour = 3600000,
  start = Math.ceil(Date.now() / hour) * hour + 24 * hour
const draft = reactive({
  title: '',
  location: '',
  description: '',
  cover: 'fern' as Cover,
  seats: '10',
  simulants: '0',
  mode: 'equal',
  series: '',
})
const times = reactive({ start, close: start - 4 * hour, plan: start - 3 * hour, settle: start - hour })
let request = requestKey()
const series = computed(() =>
  app.events.filter(
    (v, i, a) =>
      a.findIndex((x) => x.series === v.series) === i &&
      v.canManage &&
      ['cancelled', 'closed', 'failed'].includes(v.phase)
  )
)
const seriesLabels = computed(() => ['新建系列', ...series.value.map((v) => '延续 · ' + v.title)])
const seriesIndex = computed(() => series.value.findIndex((v) => v.series === draft.series) + 1)
function chooseSeries(event: any) {
  const e = series.value[Number(event.detail.value) - 1]
  draft.series = e?.series || ''
  draft.mode = e?.mode || 'equal'
}
const round = computed(() => 1 + Math.ceil((times.plan - 1692803367000) / 3000))
const summary = computed(() => [
  ['地点', draft.location],
  ['模拟报名', draft.simulants + ' 人'],
  ['报名截止', stamp(times.close)],
  ['见证截止', stamp(times.close + 120000)],
  ['计划开奖', stamp(times.plan)],
  ['模拟信标', '第 ' + round.value + ' 轮'],
  ['实际预定', stamp(1692803367000 + (round.value - 1) * 3000, 'sec')],
  ['递补截止', stamp(times.settle)],
  ['活动开始', stamp(times.start)],
])
onLoad(async () => {
  try {
    await reload()
  } catch (e) {
    issue.value = reason(e)
  }
  const prior = uni.getStorageSync('qx3:draft-host')
  if (prior && app.user.role === 'host') {
    Object.assign(draft, prior.draft)
    Object.assign(times, prior.times)
    request = prior.request || request
    saved.value = true
  }
})
watch(
  [draft, times],
  () => {
    if (app.user.role !== 'host' || posting.value) return
    request = requestKey()
    keep('draft-host', { draft: { ...draft }, times: { ...times }, request })
    saved.value = true
    issue.value = ''
  },
  { flush: 'sync' }
)
function autoTimes() {
  times.close = times.start - 4 * hour
  times.plan = times.start - 3 * hour
  times.settle = times.start - hour
}
function go(i: number) {
  if (posting.value) return
  step.value = i
  issue.value = ''
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
function validate() {
  if (!draft.title.trim()) return '请填写活动名称'
  if (!draft.location.trim()) return '请填写活动地点'
  if (times.start <= Date.now()) return '活动开始时间须晚于现在'
  if (!step.value) return ''
  const n = Number(draft.seats),
    m = Number(draft.simulants)
  if (!Number.isInteger(n) || n < 1 || n > 300) return '席位数量应为 1 至 300 的整数'
  if (!Number.isInteger(m) || m < 0 || m > 298) return '模拟报名人数应为 0 至 298 的整数'
  if (times.close <= Date.now()) return '报名截止须晚于当前时间'
  if (times.plan < times.close + 150000) return '请在报名截止后预留至少 2 分 30 秒再开奖'
  if (times.settle <= times.plan || times.start <= times.settle) return '递补截止须晚于开奖并早于活动开始'
  if (draft.series && !seriesIndex.value) return '前场尚未结算，请重新选择系列'
  return ''
}
function fail(text: string) {
  issue.value = text
  setTimeout(() => uni.pageScrollTo({ scrollTop: 5000, duration: prefs.reduce ? 0 : 200 }), 30)
}
async function next() {
  if (posting.value) return
  const warning = validate()
  if (warning) return fail(warning)
  if (step.value < 2) return go(step.value + 1)
  posting.value = true
  try {
    const { series, ...rest } = draft
    const e = await api<Draw>('events', {
      ...rest,
      ...(series ? { series } : {}),
      seats: Number(draft.seats),
      simulants: Number(draft.simulants),
      ...times,
      requestId: request,
    })
    uni.removeStorageSync('qx3:draft-host')
    uni.redirectTo({ url: sharePath(e.id) })
  } catch (e) {
    posting.value = false
    fail(reason(e))
  }
}
</script>
<style>
.stepbar,
.choices,
.scheme {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 20px;
}
.stepbar button {
  flex: 1;
  font-size: 0.9em;
  color: #52675f;
  font-weight: 600;
}
.stepbar button text {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  font:
    600 14px Consolas,
    monospace;
  background: #e6e9df;
}
.stepbar button.now,
.stepbar button.done {
  color: #075d56;
}
.stepbar .now text {
  background: #075d56;
  color: white;
}
.stepbar .done text {
  background: #d1e7db;
}
.choices {
  justify-content: center;
  margin: 15px 0 24px;
}
.fields .item-title,
.fields .h2 {
  margin: 19px 0 8px;
}
.fields .row .sub {
  margin: 12px 0 7px;
}
.fields .inline {
  display: inline;
}
.fields .field.row {
  display: flex;
}
.scheme {
  margin: 15px 0;
}
.option {
  background: #fffefa;
  flex: 1 1 180px;
  border: 1px solid #c8d5c9;
  border-radius: 15px;
  padding: 17px;
  gap: 10px;
  text-align: left;
}
.option.chosen {
  border-color: #075d56;
  background: #e5efe6;
}
.option .sub {
  font-weight: 400;
  font-size: 0.88em;
  margin-top: 6px;
}
</style>
