<template>
  <view class="screen lab" :class="styleKey" :style="styleVars">
    <Bar title="公平实验室" />
    <view class="wrap narrow lab-wrap">
      <view class="lab-nav">
        <button
          v-for="(name, i) in sections"
          :key="name"
          :class="{ active: page === i }"
          :aria-label="name"
          :aria-pressed="page === i"
          @tap="page = i"
        >
          <text>{{ name.slice(0, 2) }}</text
          ><text>{{ name.slice(2) }}</text>
        </button>
      </view>
      <view v-if="page !== 1" class="lab-head">
        <button class="choose left" @tap="modal = 'sample'">
          <view class="row gap wraprow"
            ><text class="h1 serif">{{ group.n }} 人争 {{ group.k }} 席</text
            ><view class="more"><QIcon name="chevron-down" :size="18" /></view
          ></view>
          <text class="sub">{{ cases[index] }} · {{ groupLabel }}</text>
        </button>
        <button class="link lab-help" @tap="modal = 'help'">
          <QIcon name="circle-help" :size="17" />方法
        </button>
      </view>

      <view v-if="page === 0" class="fade">
        <view class="ticket graph-ticket">
          <view class="lab-field">
            <view class="contour" aria-hidden="true"
              ><view v-for="curve in curves" :key="curve" class="orbit" :style="curve"
            /></view>
            <view class="row spread wraprow gap">
              <text class="small-label">{{ group.t }} 场观察</text>
              <text class="small-label">10,000 条配对路径</text>
            </view>
            <view class="row lab-switch">
              <button
                v-for="item in audiences"
                :key="item.id"
                :class="{ active: focus === item.id }"
                :aria-pressed="focus === item.id"
                @tap="focus = item.id"
              >
                {{ item.name }}
              </button>
            </view>
            <text class="chart-title">{{ headline }}</text>
            <view class="row result-line wraprow">
              <text class="result">{{ current[3].toFixed(2) }}<text class="unit">%</text></text>
              <text class="delta">{{ deltaText }}</text>
            </view>
            <view class="chart">
              <view v-for="(name, i) in methodNames" :key="name" class="bar-line">
                <text>{{ name }}</text>
                <view class="bar-track"
                  ><view class="bar-fill" :class="'tone-' + i" :style="{ width: widths[i] }"
                /></view>
                <text class="value">{{ current[i + 1].toFixed(focus === 'new' ? 4 : 2) }}%</text>
              </view>
            </view>
          </view>
          <view class="tear" />
          <button class="detail-line" @tap="openMetric(focus)">
            <view class="grow left"
              ><text class="item-title">{{ insight }}</text
              ><text class="caption">查看{{ headline }}的配对比较与区间</text></view
            >
            <QIcon name="arrow-up-right" :size="22" />
          </button>
        </view>

        <view class="row spread group-head"
          ><text class="h2">谁的机会变了？</text><text class="caption">旧版 → 新版</text></view
        >
        <view class="box detail-table">
          <button v-for="item in visibleMetrics" :key="item.id" class="measure" @tap="openMetric(item.id)">
            <view class="measure-body">
              <text class="measure-title">{{ item.label }}</text>
              <view class="row value-pair"
                ><text class="muted">{{ item.old }}</text
                ><QIcon name="arrow-right" :size="15" color="#73857d" /><text class="teal bold">{{
                  item.next
                }}</text></view
              >
            </view>
            <QIcon name="chevron-right" color="#6d8478" :size="17" />
          </button>
        </view>

        <view class="row group-head"><text class="h2">补偿的代价</text></view>
        <view class="box cost pad">
          <view v-if="group.m" class="count-row">
            <view v-for="entry in trade" :key="entry.title" class="trade">
              <text class="caption">{{ entry.title }}</text
              ><text class="number">{{ entry.n }}</text>
            </view>
          </view>
          <text class="body" v-if="group.m"
            >合计
            {{ comma(metrics['entry-observed'][0]) }}
            名换入者，比较新版与旧版。首次获席人数和重复获席数相加，才是这批人拿到的总席位。</text
          >
          <text class="body" v-else
            >固定组没有人中途加入。每场总席位不变，更多人首次获席，就会少一些重复获席。</text
          >
          <view class="divider rule-note">
            <text class="item-title">只中过一次，也可能分担</text>
            <text class="sub"
              >若此后一直未再获席，最多连续 {{ halfWindow }} 次参场可能分担。每场最低保留等权机会的 76%，即
              {{ minimum }}%。新人首场仍为 {{ baseline }}%。</text
            >
          </view>
          <button class="link" @tap="jump(1)">看一次分配 <QIcon name="arrow-right" :size="17" /></button>
        </view>
        <view class="row group-head"><text class="h2">试试其他报名比例</text></view>
        <view class="ratio-row">
          <button
            v-for="(choice, i) in ratioCases"
            :key="choice.id"
            class="ratio"
            :class="{ active: i === index }"
            @tap="selectGroup(i, true)"
          >
            <text class="item-title">{{ choice.n }} 争 {{ choice.k }}</text>
            <text class="caption">等权 {{ (100 * choice.k) / choice.n }}%</text>
          </button>
        </view>
        <button class="line-link" @tap="modal = 'sample'">
          <QIcon name="sliders-horizontal" /><text class="grow">查看全部 8 组实验</text
          ><QIcon name="chevron-right" />
        </button>
      </view>

      <view v-if="page === 1" class="fade">
        <view class="lab-head"
          ><view
            ><text class="h1 serif">30 人争 10 席</text
            ><text class="sub">三组各 10 人 · 等权基线 33.33%</text></view
          >
          <button class="link lab-help" @tap="modal = 'help'">
            <QIcon name="circle-help" :size="17" />方法
          </button>
        </view>
        <view class="box pad one-draw">
          <view class="row spread wraprow gap"
            ><text class="h2">谁让出了机会？</text
            ><text class="caption">{{ actual ? '离线实抽' : '理论值' }}</text></view
          >
          <view class="tabs">
            <button :class="{ on: !actual }" @tap="actual = false">理论概率</button>
            <button :class="{ on: actual }" :disabled="!hasDonor" @tap="actual = hasDonor">万轮实抽</button>
          </view>
          <view v-for="rank in ranked" :key="rank.code" class="rank">
            <view class="row spread gap wraprow">
              <text class="item-title">{{ rank.code }} · {{ rank.name }}</text>
              <text class="metric-num">{{ rank.value }}%</text>
            </view>
            <view class="axis">
              <view
                class="axis-fill"
                :class="{ minus: rank.delta < 0, plus: rank.delta > 0 }"
                :style="{ left: rank.left, width: rank.width }"
              />
              <view class="zero" />
            </view>
            <text class="caption">等权 {{ rank.base }}%　{{ rank.change }}</text>
            <text v-if="actual" class="caption"
              >差值 95% 区间 [{{ rank.low }}, {{ rank.high }}] 个百分点</text
            >
          </view>
          <view class="row spread axis-note"><text>−10</text><text>0</text><text>+10 个百分点</text></view>
          <view class="row spread gap divider toggle-source">
            <view class="grow"
              ><text class="item-title">有上次获席者</text
              ><text class="caption">关闭后，R 组改成连续两次未中的 L2</text></view
            >
            <switch color="#075d56" :checked="hasDonor" @change="toggleSource" />
          </view>
          <text class="sub">{{ oneNote }}</text>
        </view>
        <view class="box pad">
          <text class="h2">新人拿到的机会没变</text>
          <text class="body note-pad"
            >本场只有 10 个席位，N 的首轮概率始终是
            1/3。中签名单和候补名单会分别再打乱一次，候补顺序没有第二次补偿。</text
          >
          <text class="caption"
            >实抽来自固定名单历史实验 static-30-10。此比例下，新版沿用相同的概率分配。每档累计 100,000
            人次，同一组输入对照等权与补偿。</text
          >
        </view>
      </view>

      <view v-if="page === 2" class="fade">
        <view class="box">
          <view class="sample-head">
            <text class="small-label">路径 0000 · {{ group.id }}</text>
            <view class="row spread wraprow gap sample-index">
              <text
                >第 <text class="round-number">{{ round }}</text> / {{ group.t }} 场</text
              >
              <view class="row gap"
                ><button class="circle step" aria-label="上一场" :disabled="round === 1" @tap="move(-1)">
                  <QIcon name="chevron-left" color="#fff" /></button
                ><button class="circle step" aria-label="下一场" :disabled="round === group.t" @tap="move(1)">
                  <QIcon name="chevron-right" color="#fff" /></button
              ></view>
            </view>
            <slider
              :min="1"
              :max="group.t"
              :value="round"
              activeColor="#ffdf9e"
              backgroundColor="#60877b"
              block-color="#fffefa"
              :block-size="20"
              @change="slide"
              @changing="slide"
            />
            <view class="row spread shortcuts"
              ><button @tap="round = 1">首场</button
              ><button v-if="split" @tap="round = split">首次不同</button
              ><button @tap="round = group.t / 2">中段</button
              ><button @tap="round = group.t">末场</button></view
            >
          </view>
          <view class="tear" />
          <view class="pad">
            <view class="row spread gap wraprow"
              ><text class="h2">本场获席位置</text><text class="caption">{{ group.k }} 个席位</text></view
            >
            <text class="caption note-pad">{{ sceneCaption }}</text>
            <view v-for="outcome in pathScene" :key="outcome.title" class="outcome">
              <text class="item-title">{{ outcome.title }}</text>
              <view class="tickets"
                ><view v-for="seat in outcome.winners" :key="seat.id" class="position" :class="seat.kind">
                  <text class="place-no">{{ seat.id }}</text
                  ><text>{{ seat.label }}</text>
                </view></view
              >
              <text v-if="group.c" class="caption"
                >截至本场，{{ group.c }} 名常驻者中还有 {{ outcome.blank }} 人未中</text
              >
            </view>
          </view>
        </view>
        <text class="hint"
          >仅展示本组 10,000 条路径中预先取出的第 0
          条，可拖动查看任意一场。号码表示当场的位置，换人后同一号码可能属于另一人。三种方案共用换人计划与随机输入，各自结算。这里没有模拟候补和递补。</text
        >
        <button class="line-link divider" @tap="jump(0)">
          <QIcon name="chart-no-axes-column-increasing" /><text class="grow">回到全组统计</text
          ><QIcon name="arrow-right" />
        </button>
      </view>
      <text class="caption footnote">离线合成实验 · 不改变任何活动的抽签结果</text>
    </view>

    <Sheet v-if="modal === 'sample'" title="切换实验组" @close="modal = ''">
      <text class="sub">每组 10,000 条独立路径。各组观察期不同，适合同组比较。</text>
      <button v-for="(s, i) in panels" :key="s.id" class="line-link" @tap="selectGroup(i, false)">
        <view class="grow"
          ><text class="item-title">{{ cases[i] }} · {{ s.n }} 人争 {{ s.k }} 席</text>
          <text class="caption">{{ s.t }} 场 · {{ s.c }} 人常驻 · 每场换 {{ s.m }} 人</text></view
        >
        <QIcon :name="i === index ? 'circle-check' : 'chevron-right'" :size="20" />
      </button>
    </Sheet>
    <Sheet v-if="modal === 'metric'" title="配对比较" @close="modal = ''">
      <text class="h2">{{ detail.label }}</text>
      <text class="sub note-pad"
        >{{ detail.description }} 共 {{ comma(detail.row[0]) }} {{ detail.denom }}。</text
      >
      <view class="interval-card">
        <text class="caption">新版相对旧版 · {{ detail.delta }}</text>
        <text class="item-title">95% 区间 [{{ detail.lo }}, {{ detail.hi }}]</text>
        <text class="sub">{{ detail.interpret }}</text>
      </view>
      <view v-for="arm in allArms" :key="arm.name" class="arm">
        <text>{{ arm.name }}</text
        ><text class="bold">{{ arm.value }}</text>
      </view>
      <text class="hint"
        >七种方案共享同一参场计划。先看主样本选择半窗分担，再用独立复测检查结果。这里的区间按路径配对估计，未做多重比较校正。</text
      >
    </Sheet>
    <Sheet v-if="modal === 'help'" title="实验怎样进行？" @close="modal = ''">
      <view class="copy">
        <text class="item-title">每条路径是一段完整的参场经历</text>
        <text
          >每组 10,000 条路径，每条比较七种方案。等权是基准，旧版为 focus8-v2，新版为 focus8-v3 的半窗分担方案
          near。主样本用于选方案，独立复测另算。</text
        >
        <text class="item-title">从第二场起换人</text>
        <text
          >常驻者持续参加，没有保留席位。其余位置按预设计划换人，换入者从未参加过，离场后不回流。分档不读取常驻标签或未来计划。全程未中只看常驻者。换入者的观察期从换入起到离场或实验结束。</text
        >
        <text class="item-title">谁在分担</text>
        <text
          >名额占比不超过 10% 时，回看最近至多 100 次参场，历次等权机会之和不超过
          1。上次获席者、窗口内多次获席者、只获席一次且这次位于最近半席机会内的人共同分担。窗口内零获席者按未中次数申请。累计机会不足
          1/4 时至多申请 5 分，不足 1/2 时至多 12 分。</text
        >
        <text
          >个人首次获席前，每次机会至少与等权相同。已经获得过席位的人可能连续多场让出部分机会，不保证下一次中签。</text
        >
        <text class="item-title">怎样复核</text>
        <text
          >实验数据随页面离线加载。仓库 experiments/dmmf-flow 的 metrics.csv 提供全部统计，各组同名 NPZ 的
          winners 和 moves 保存获席位置和换人记录。单场对照取自 focus8-ratios 的 summary.csv。</text
        >
      </view>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import Bar from '../../components/Bar.vue'
import Sheet from '../../components/Sheet.vue'
import QIcon from '../../components/Icon.vue'
import { styleKey, styleVars, prefs } from '../../services/state'
import facts from './data.json'

// This is a static extract of the completed offline experiment, never the live allocation engine.
// Each metric is denominator, equal/v2/near means, paired delta + 95% bounds, net numerator,
// and four other arms. Sample entries are round-major winners on path 0. A negative sign marks
// a position replaced in that same round. All sums here are across 10,000 paired paths.
type Panel = {
  id: string
  n: number
  k: number
  t: number
  m: number
  c: number
  metrics: Record<string, number[]>
  sample: number[][]
}
const panels = facts.panels as Panel[]
const ratioCases = panels.slice(0, 3)
const cases = ['主样本', '五席组', '小组', '独立复测', '固定组', '慢流动', '快流动', '无常驻']
const sections = ['万轮对照', '单场分配', '逐场回放']
const methodNames = ['等权', '旧版', '新版']
const curves = Array.from(
  { length: 17 },
  (_, i) =>
    'width:' + (310 - i * 12) + 'px;height:' + (250 - i * 10) + 'px;top:' + i * 5 + 'px;right:' + i * 2 + 'px'
)
const index = ref(0),
  page = ref(0),
  focus = ref('core-blank-end'),
  modal = ref(''),
  metricId = ref('core-blank-end')
const group = computed(() => panels[index.value])
const groupLabel = computed(() =>
  group.value.m ? group.value.c + ' 人常驻 · 每场换 ' + group.value.m + ' 人' : '全员持续参场'
)
const metrics = computed(() => group.value.metrics)
const baseline = computed(() => (100 * group.value.k) / group.value.n)
const minimum = computed(() => Number((baseline.value * 0.76).toFixed(2)))
const halfWindow = computed(() => 50 / baseline.value)
const round = ref(1)
const comma = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const signed = (n: number, d = 5) => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(d)
function selectGroup(i: number, top: boolean) {
  index.value = i
  if (!metrics.value[focus.value]) focus.value = group.value.c ? 'core-blank-end' : 'entry-observed'
  metricId.value = focus.value
  round.value = 1
  modal.value = ''
  if (top) uni.pageScrollTo({ scrollTop: 0, duration: prefs.reduce ? 0 : 220 })
}
function jump(i: number) {
  page.value = i
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
}
onLoad((q) => {
  const i = panels.findIndex((s) => s.id === q?.sample)
  if (i >= 0) selectGroup(i, false)
  if (q?.view === 'single') page.value = 1
  if (q?.view === 'replay') page.value = 2
})
const audiences = computed(() =>
  [
    { id: 'core-blank-end', name: '常驻者' },
    { id: 'entry-observed', name: '换入者' },
    { id: 'new', name: '新人首场' },
  ].filter((x) => metrics.value[x.id])
)
const current = computed(() => metrics.value[focus.value])
const widths = computed(() => {
  const values = current.value.slice(1, 4)
  const max = Math.max(...values)
  return values.map((x) => (max === 0 ? '0%' : ((100 * x) / max).toFixed(4) + '%'))
})
const headline = computed(() =>
  focus.value === 'new'
    ? '新人第一次参场中签率'
    : focus.value === 'entry-observed'
      ? '换入后至少获席一次'
      : '常驻者全程未中率'
)
const deltaText = computed(() => {
  const d = current.value[4]
  if (focus.value === 'new') return '理论值 ' + baseline.value + '%'
  return '比旧版' + (d < 0 ? '低 ' : '高 ') + Math.abs(d).toFixed(Math.abs(d) < 0.1 ? 4 : 2) + ' 个百分点'
})
const insight = computed(() => {
  if (focus.value === 'new') return '首场机会恒为 ' + baseline.value + '%，实抽会波动'
  if (focus.value === 'entry-observed')
    return (
      '比旧版' + (current.value[7] < 0 ? '少 ' : '多 ') + comma(Math.abs(current.value[7])) + ' 人首次获席'
    )
  const delta = metrics.value['core-misses-end'][4]
  return '比旧版平均每人' + (delta < 0 ? '少' : '多') + '落空 ' + Math.abs(delta).toFixed(2) + ' 场'
})
const metricLabels: Record<string, [string, string]> = {
  'core-blank-end': ['全程未中', '全程都没有获得席位的常驻者比例。'],
  'core-misses-end': ['首次获席前平均落空', '常驻者首场中签计 0 次，始终未中计满观察期。'],
  'core-blank-half': ['前半程仍未中', '观察期前一半从未获席的常驻者比例。'],
  'core-five-end': ['至少获席五次', '全程至少获席五次的常驻者比例。'],
  new: ['新人首场中签', '第二场起换入者，首次参场就获席的比例。'],
  'entry-observed': ['换入后至少中一次', '第二场起换入后，在离开或期末前至少获席一次的比例。'],
  'entry-5': ['换入后 5 场内获席', '换入后实际观察满 5 场的人中，前 5 场至少一次获席的比例。'],
  'entry-10': ['换入后 10 场内获席', '换入后实际观察满 10 场的人中，前 10 场至少一次获席的比例。'],
  'entry-20': ['换入后 20 场内获席', '换入后实际观察满 20 场的人中，前 20 场至少一次获席的比例。'],
  'entry-all-seats': ['换入者总席位', '每条路径中第二场起换入者累计获得的席位数。'],
  'entry-repeat-seats': ['换入者重复获席', '每条路径中第二场起换入者第二次及以后获得的席位数。'],
}
function unit(id: string) {
  return id.endsWith('seats') ? ' 席' : id === 'core-misses-end' ? ' 场' : '%'
}
const visibleMetrics = computed(() => {
  const keys = [
    'core-misses-end',
    'core-blank-half',
    'core-blank-end',
    'new',
    'entry-observed',
    'entry-5',
    'entry-10',
    'entry-20',
    'core-five-end',
    'entry-repeat-seats',
    'entry-all-seats',
  ]
  return keys
    .filter((id) => metrics.value[id])
    .map((id) => {
      const row = metrics.value[id]
      const d = id === 'new' || Math.abs(row[4]) < 0.01 ? 4 : 2
      return {
        id,
        label: metricLabels[id][0],
        old: row[2].toFixed(d) + unit(id),
        next: row[3].toFixed(d) + unit(id),
      }
    })
})
const trade = computed(() =>
  ['entry-observed', 'entry-repeat-seats', 'entry-all-seats'].map((id, i) => {
    const n = metrics.value[id]?.[7] ?? 0
    return {
      title: ['首次获席人数', '重复获席数', '总席位变化'][i],
      n: (n < 0 ? '−' : '+') + comma(Math.abs(n)),
    }
  })
)
function openMetric(id: string) {
  metricId.value = id
  modal.value = 'metric'
}
const detail = computed(() => {
  const id = metricId.value,
    row = metrics.value[id],
    u = unit(id)
  const [label, description] = metricLabels[id]
  const suffix = u === '%' ? ' 个百分点' : u
  return {
    label,
    description,
    row,
    denom: u === ' 席' ? '条路径' : '人',
    delta: signed(row[4]) + suffix,
    lo: signed(row[5]),
    hi: signed(row[6]),
    interpret:
      row[5] <= 0 && row[6] >= 0
        ? '区间包含 0，无法排除抽样波动。'
        : '区间不含 0，本组观察到的差异方向较稳定。',
  }
})
const allArms = computed(() =>
  ['等权', '旧版 · v2', '新版 · 半窗分担', '仅限分', '早期分担', '早期分担与限分', '全窗分担'].map(
    (name, i) => ({
      name,
      value: detail.value.row[i < 3 ? i + 1 : i + 5].toFixed(5) + unit(metricId.value),
    })
  )
)

const actual = ref(false),
  hasDonor = ref(true)
function toggleSource(e: any) {
  hasDonor.value = Boolean(e.detail.value)
  actual.value = false
}
const ranked = computed(() =>
  facts.fixed.map(([oldValue, newValue, d, lo, hi], i) => {
    const base = actual.value ? oldValue : 100 / 3
    const delta = actual.value ? d : hasDonor.value ? [0, -8, 8][i] : 0
    const names = hasDonor.value
      ? ['新人', '上次获席', '连续四次未中']
      : ['新人', '连续两次未中', '连续四次未中']
    return {
      code: ['N', hasDonor.value ? 'R' : 'L2', 'L4'][i],
      name: names[i],
      value: (actual.value ? newValue : base + delta).toFixed(actual.value ? 3 : 4),
      base: base.toFixed(actual.value ? 3 : 4),
      change: delta ? signed(delta, actual.value ? 3 : 0) + ' 个百分点' : '机会不变',
      delta,
      low: signed(lo, 3),
      high: signed(hi, 3),
      left: Math.min(50, 50 + 5 * delta) + '%',
      width: Math.abs(delta) * 5 + '%',
    }
  })
)
const oneNote = computed(() =>
  hasDonor.value
    ? '10 位 L4 共申请 120 分，10 位 R 合计最多分担 80 分。每位 L4 申请 12 分，实际多得 8 个百分点。'
    : '没人分担，所有人各有 1/3 的机会。此配置仅展示理论值。'
)
function slide(e: { detail: { value: number } }) {
  round.value = Number(e.detail.value)
}
function move(delta: number) {
  round.value = Math.max(1, Math.min(group.value.t, round.value + delta))
}
const split = computed(() => {
  const { k, sample } = group.value
  const i = sample[1].findIndex((position, j) => position !== sample[2][j])
  return i === -1 ? 0 : Math.floor(i / k) + 1
})
const sceneCaption = computed(() => {
  if (round.value === 1) return '首场全是新人，同样的随机输入会得到相同结果。'
  if (round.value === split.value) return '这条路径里，旧版和新版的获席序列第一次出现差异。'
  return '仅对照这一场的首轮顺序。总效果请查看万轮对照。'
})
const pathScene = computed(() =>
  group.value.sample.map((sequence, i) => {
    const { c, k } = group.value,
      end = k * round.value
    const held = new Set(sequence.slice(0, end).filter((x) => x > 0 && x <= c))
    const winners = sequence.slice(end - k, end).map((x) => ({
      id: String(Math.abs(x)).padStart(3, '0'),
      kind: x < 0 ? 'arrival' : x <= c ? 'core' : 'mobile',
      label: x < 0 ? '刚换入' : x <= c ? '常驻' : '流动',
    }))
    return { title: methodNames[i], blank: c - held.size, winners }
  })
)
</script>
<style scoped>
.lab-wrap {
  max-width: 724px;
}
.lab-nav {
  display: flex;
  border-bottom: 1px solid var(--line);
  justify-content: space-between;
  gap: 12px;
}
.lab-nav button {
  position: relative;
  flex: 1;
  gap: 0;
  font-size: 0.96em;
  font-weight: 600;
  min-height: 54px;
  line-height: 1.4;
  color: var(--muted);
}
.lab-nav button.active {
  color: var(--teal);
  font-weight: 750;
}
.lab-nav .active:before {
  content: '';
  position: absolute;
  bottom: -1px;
  height: 3px;
  background: var(--teal);
  border-radius: 4px;
  width: 3em;
}
.lab-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  margin: 24px 0 18px;
}
.choose {
  align-items: flex-start;
  flex-direction: column;
  gap: 4px;
  max-width: 100%;
  text-align: left;
}
.lab-help {
  font-size: 0.88em;
  flex-shrink: 0;
}
.more {
  background: #e3ebe2;
  height: 26px;
  width: 26px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
}
.graph-ticket {
  border: none;
  box-shadow:
    0 12px 32px #163c3011,
    0 2px 5px #163c3012;
}
.lab-field,
.sample-head {
  position: relative;
  padding: var(--pad);
  color: #fffcf3;
  overflow: hidden;
  background:
    radial-gradient(ellipse at 100% 0%, #1c6d5c, transparent 62%), linear-gradient(125deg, #103f3d, #113f39);
}
.lab-field {
  isolation: isolate;
  padding-bottom: calc(var(--pad) + 4px);
}
.contour {
  position: absolute;
  top: -26px;
  right: -68px;
  width: 310px;
  height: 250px;
  pointer-events: none;
  z-index: -1;
}
.orbit {
  position: absolute;
  border-radius: 50%;
  border: 1px solid rgba(214, 236, 201, 0.14);
  transform: rotate(-35deg);
}
.small-label {
  font-size: 0.77em;
  letter-spacing: 0.05em;
  font-weight: 550;
  color: #d4e8dc;
  font-variant-numeric: tabular-nums;
}
.lab-switch {
  margin: 14px 0 15px;
  background: #0a3936b3;
  padding: 4px;
  border-radius: 14px;
  gap: 2px;
}
.lab-switch button {
  flex: 1;
  border-radius: 11px;
  font-size: 0.87em;
  color: #d5e9df;
  min-height: 40px;
  white-space: normal;
}
.lab-switch button.active {
  background: #d8ebdc;
  color: #14463b;
  font-weight: 700;
  box-shadow: 0 1px 4px #062c2844;
}
.chart-title {
  font-size: 0.95em;
  color: #f3f5eb;
  font-weight: 550;
}
.result-line {
  margin: 1px 0 20px;
  gap: 6px 16px;
}
.result {
  font-family: Georgia, 'Times New Roman', serif;
  font-size: 3.85em;
  line-height: 1.09;
  color: #ffe2a9;
  letter-spacing: -0.04em;
  font-variant-numeric: lining-nums;
}
.unit {
  font-size: 0.58em;
  margin-left: 4px;
}
.delta {
  font-size: 0.86em;
  color: #ffe2a9;
  font-weight: 550;
}
.chart {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.bar-line {
  display: grid;
  grid-template-columns: 2.3em minmax(20px, 1fr) 5.7em;
  align-items: center;
  gap: 9px;
  font-size: 0.9em;
}
.bar-track,
.bar-fill {
  height: 10px;
  border-radius: 5px;
}
.bar-track {
  background: #ffffff16;
}
.bar-fill {
  transition: width 0.5s cubic-bezier(0.15, 0.72, 0.24, 1);
}
.tone-0 {
  background: #8cb4aa;
}
.tone-1 {
  background: #d7e9dd;
}
.tone-2 {
  background: #f5c578;
}
.value {
  font-family: var(--numeral);
  text-align: right;
  font-weight: bold;
  letter-spacing: 0.02em;
}
.detail-line {
  display: flex;
  padding: 16px var(--pad);
  width: 100%;
  gap: 10px;
  flex-wrap: wrap;
}
.detail-line .caption {
  margin-top: 4px;
}
.detail-table {
  padding: 3px var(--pad);
}
.measure {
  width: 100%;
  text-align: left;
  gap: 8px;
  font-size: 0.91em;
  padding: 13px 0;
}
.measure + .measure {
  border-top: 1px solid var(--line);
}
.measure-body {
  flex: 1;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 3px 12px;
}
.measure-title {
  font-weight: 550;
}
.value-pair {
  gap: 8px;
  flex-wrap: wrap;
}
.cost {
  background: linear-gradient(125deg, #fffcf5, #fcf6e8);
  border-color: #e9dfc9;
}
.count-row {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.trade {
  flex: 1;
  min-width: 5.5em;
}
.number,
.metric-num {
  font-size: 1.52em;
  line-height: 1.3;
  color: #8c501b;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.rule-note {
  padding-top: 16px;
  margin-bottom: 6px;
}
.rule-note .sub {
  margin-top: 5px;
}
.ratio-row {
  display: flex;
  gap: 9px;
  flex-wrap: wrap;
}
.ratio {
  padding: 12px 3px;
  flex: 1;
  flex-direction: column;
  gap: 3px;
  font-size: 0.9em;
  border: 1px solid #dbe3d9;
  border-radius: 14px;
  background: #fffefa;
}
.ratio.active {
  color: var(--teal);
  border-color: #539084;
  background: #e1efe4;
}
.footnote {
  margin: 32px 0 0;
  text-align: center;
}
.interval-card {
  background: #e7f1e9;
  padding: 14px;
  border-radius: 14px;
  margin: 8px 0 14px;
}
.interval-card .item-title {
  font-size: 1em;
  margin: 4px 0;
}
.arm {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 7px 0;
  font-size: 0.94em;
}
.arm + .arm {
  border-top: 1px solid var(--line);
}
.note-pad {
  display: block;
  margin: 10px 0 16px;
}
.rank {
  margin: 22px 0;
}
.metric-num {
  color: var(--teal);
  font-size: 1.2em;
}
.axis {
  margin: 10px 0 9px;
  background: #edf1ec;
  height: 12px;
  border-radius: 7px;
  position: relative;
}
.zero {
  position: absolute;
  left: 50%;
  height: 20px;
  top: -4px;
  width: 1px;
  background: #5e7870;
}
.axis-fill {
  height: 100%;
  position: relative;
  transition:
    width 0.4s ease,
    left 0.4s ease;
}
.axis-fill.minus {
  background: #ba673c;
  border-radius: 7px 0 0 7px;
}
.axis-fill.plus {
  background: #167b69;
  border-radius: 0 7px 7px 0;
}
.axis-note {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  color: var(--muted);
  font-size: 0.82em;
}
.axis-note text:last-child {
  text-align: right;
}
.toggle-source {
  padding: 18px 0 10px;
}
.sample-head {
  padding-bottom: 10px;
}
.sample-index {
  margin: 14px 0 20px;
}
.round-number {
  font-family: Georgia, serif;
  font-size: 2.35em;
  color: #ffe2a9;
  line-height: 1;
}
.step {
  background: #ffffff21;
  border: 1px solid #ffffff33;
}
.shortcuts {
  font-size: 0.83em;
  color: #e2f2e6;
  margin-top: 9px;
}
.shortcuts button {
  min-width: 44px;
}
.outcome {
  margin-top: 16px;
  border-top: 1px solid var(--line);
  padding-top: 12px;
}
.tickets {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin: 9px 0;
}
.position {
  display: flex;
  align-items: center;
  border-radius: 8px;
  background: #e9ecea;
  color: #49615a;
  font-size: 0.82em;
  gap: 8px;
  padding: 7px 11px;
}
.position.arrival {
  background: #faead1;
  color: #8d4c1d;
}
.position.core {
  background: #deeede;
  color: #165844;
}
.place-no {
  font-family: var(--numeral);
  font-size: 1.23em;
  font-weight: 700;
  border-right: 1px dashed currentColor;
  padding-right: 8px;
}
.large .lab-nav,
.large .lab-switch,
.large .toggle-source,
.large .shortcuts {
  flex-wrap: wrap;
}
.large .lab-nav button {
  line-height: 1.2;
  word-break: keep-all;
  min-width: 2.2em;
  padding: 8px 0;
}
.large .tabs button {
  flex-basis: 100%;
}
.large .choose .h1 {
  font-size: 1.14em;
}
.extra .lab-nav button {
  font-size: 0.75em;
}
.extra .lab-help {
  margin-left: auto;
}
.extra .choose .h1 {
  font-size: 1em;
}
.extra .chart-title {
  font-size: 0.88em;
}
.large .lab-switch button {
  min-width: 3.8em;
  padding: 8px;
  flex: auto;
}
.extra .lab-switch button {
  min-width: 100%;
}
.large .result {
  font-size: 2.2em;
}
.large .ratio {
  min-width: 6em;
}
.large .bar-line {
  grid-template-columns: auto 1fr;
}
.large .bar-track {
  grid-column: 1/3;
  grid-row: 2;
}
.large .value {
  grid-column: 2;
  grid-row: 1;
}
.large .lab-head {
  margin: 18px 0 12px;
}
.large .measure-body {
  flex-direction: column;
}
@media (max-width: 415px) {
  .measure-body {
    align-items: flex-start;
    flex-direction: column;
  }
  .result-line {
    align-items: flex-start;
    flex-direction: column;
  }
}
@media (max-width: 480px) {
  .large .lab-nav button {
    flex-direction: column;
  }
  .large .delta {
    font-size: 0.76em;
  }
}
.large .trade {
  min-width: 6.2em;
}
.large .interval-card {
  font-size: 0.88em;
}
.reduce .bar-fill,
.reduce .axis-fill {
  transition: none;
}
@media (min-width: 660px) {
  .lab-nav {
    margin: 12px 0 22px;
  }
  .lab-head {
    margin: 28px 0 22px;
  }
  .lab-nav button {
    min-height: 60px;
    font-size: 1em;
  }
  .lab-switch {
    max-width: 400px;
  }
  .result {
    font-size: 4.3em;
  }
  .result-line {
    gap: 24px;
  }
  .bar-line {
    font-size: 1em;
  }
  .chart {
    gap: 14px;
  }
  .detail-line {
    padding: 21px var(--pad);
  }
  .measure {
    font-size: 1em;
    padding: 16px 0;
  }
  .count-row {
    gap: 18px;
  }
  .number {
    font-size: 1.85em;
  }
  .contour {
    right: -5px;
    top: 2px;
  }
}
@media (max-width: 360px) {
  .lab-nav {
    gap: 5px;
  }
  .lab-nav button {
    font-size: 0.89em;
  }
  .lab-head {
    margin-top: 18px;
  }
  .small-label {
    font-size: 0.73em;
  }
  .lab-switch button {
    font-size: 0.81em;
  }
  .chart {
    gap: 9px;
  }
  .result {
    font-size: 3.3em;
  }
  .result-line {
    margin-bottom: 14px;
    gap: 6px 10px;
  }
  .trade {
    min-width: 6em;
  }
  .ratio-row {
    gap: 6px;
  }
  .ratio {
    font-size: 0.8em;
  }
  .bar-line {
    gap: 6px;
  }
  .measure-body {
    align-items: flex-start;
    flex-direction: column;
  }
}
@media (hover: hover) {
  .measure:hover,
  .detail-line:hover,
  .choose:hover,
  .lab-nav button:hover {
    color: var(--teal);
  }
  .detail-line:hover,
  .ratio:hover {
    background: #edf6ed;
  }
  .step:hover {
    background: #ffffff44;
  }
  .measure:hover .measure-title {
    text-decoration: underline;
    text-underline-offset: 4px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .bar-fill,
  .axis-fill {
    transition: none;
  }
}
</style>
