<template>
  <view class="pocket" :style="{ paddingTop: inset + 'px' }">
    <view v-if="inset" class="safe-cap" :style="{ height: inset + 'px' }" aria-hidden="true" />
    <view class="bound">
      <view class="top row">
        <view class="brand row"
          ><image class="mark" src="/static/mark.png" mode="aspectFit" /><text class="word">签序</text
          ><text class="divider">离线验签</text></view
        >
        <view class="state row"
          ><view class="dot" />{{ busy ? '本机复算中' : error ? '暂未核对' : '本机已复算' }}</view
        >
      </view>
      <view class="rounds">
        <button
          v-for="(s, i) in records"
          :key="s.round"
          class="round"
          :class="{ on: current === i }"
          :aria-pressed="current === i"
          :disabled="busy"
          @tap="choose(i)"
        >
          <text>{{ s.title }}</text
          ><text class="num small">{{ s.round }}</text>
        </button>
      </view>
      <view v-if="error" class="panel fail" role="alert"
        ><text class="title">未完成复算</text><text class="desc">{{ error }}</text
        ><button class="main" @tap="choose(current)">重试</button></view
      >
      <view v-if="busy && !result" class="panel loading"
        ><text class="title">正在核对签收原件</text
        ><text class="desc">验明预定信标后，将在本机重建中签和候补顺序。</text></view
      >
      <view v-if="result" class="layout">
        <view class="left">
          <view class="ticket">
            <view class="hero">
              <image class="art" src="/static/beacon.jpg" mode="aspectFill" />
              <view class="overlay">
                <text class="eyebrow">DRAND　/　QUICKNET</text>
                <text class="roundno">{{ record.round }}</text>
                <text class="signed">预定轮次 · 签名已核对</text>
              </view>
            </view>
            <view class="ticket-body">
              <view class="row between wrap"
                ><text class="title">{{ current === 2 ? '蓝晒体验' : '蓝晒工作坊' }}</text
                ><text class="tag">已结算</text></view
              >
              <text class="details"
                >{{ result.order.length }} 人报名　·　{{ result.seats }} 个席位　·　{{
                  result.mode === 'care' ? '未中补偿' : '等权抽签'
                }}</text
              >
              <view class="seam"><view class="cut first" /><view class="cut last" /></view>
              <view class="row between wrap facts"
                ><view
                  ><text class="muted">目标轮时间 · 北京</text
                  ><text class="large">{{ stamp(result.replay.targetAt) }}</text></view
                >
                <view
                  ><text class="muted">签收领先</text><text class="large teal">{{ lead }} 秒</text></view
                ></view
              >
            </view>
          </view>
          <view class="summary">
            <text class="strong">{{ context.note }}</text>
            <text class="desc">{{ context.detail }}</text>
          </view>
        </view>
        <view class="right">
          <view class="tabs">
            <button
              v-for="(v, i) in tabs"
              :key="v"
              class="tab"
              :class="{ on: tab === i }"
              :aria-pressed="tab === i"
              @tap="switchTab(i)"
            >
              {{ v }}
            </button>
          </view>
          <view v-if="tab === 0" class="panel">
            <view class="row between wrap"
              ><text class="title">查一张票</text
              ><text class="muted">仅限本场 {{ result.order.length }} 张票</text></view
            >
            <view class="row field">
              <text class="prefix">QX-</text
              ><input
                class="search"
                aria-label="输入票号或末三位"
                placeholder="输入票号或末三位"
                :value="query"
                maxlength="8"
                @input="input"
              />
              <button class="clear" @tap="query = ''">清除</button>
            </view>
            <view class="chips row wrap">
              <button
                v-for="v in suggestions"
                :key="v"
                :class="['pill', activeKey === v ? 'selected' : '']"
                @tap="showTicket(v)"
              >
                {{ v }}
              </button>
            </view>
            <view v-if="focus" class="verdict">
              <view class="row between wrap">
                <text class="strong num">{{ focus.id }}</text>
                <text class="tag">{{ focus.status }}</text>
              </view>
              <text class="verdict-line">原始第 {{ focus.rank }} 位</text>
              <text class="detail">{{ focus.first }}　·　首轮机会 {{ focus.fraction }}</text>
              <view class="meter" aria-hidden="true">
                <view
                  v-for="v in result.order"
                  :key="v"
                  class="tick"
                  :class="{ hit: v === focus.id, within: result.order.indexOf(v) < result.seats }"
                />
              </view>
              <text class="meta">{{ focus.note }}</text>
              <text class="desc"
                >档位 {{ focus.tier }}　·　抽取区间 [{{ focus.left }}, {{ focus.right }})　·　{{
                  focus.hit
                }}</text
              >
            </view>
            <view v-else class="summary"
              ><text class="strong">{{ query ? '本场没有这张票' : '选择一张票查看' }}</text
              ><text class="desc">票号按场次独立编号。也可以从下方完整排名中选择。</text></view
            >
            <button class="line row between" :aria-expanded="expanded" @tap="expanded = !expanded">
              <text>{{ expanded ? '收起完整排名' : '展开完整排名' }}</text
              ><text class="teal">{{ expanded ? '−' : '＋' }}</text>
            </button>
            <view v-if="expanded" class="ledger">
              <view class="recordrow legend"
                ><text>原位</text><text>票号</text><text>首轮机会</text><text>终态</text></view
              >
              <button
                v-for="item in ledger"
                :key="item.id"
                class="recordrow"
                :class="{ active: item.id === activeKey }"
                @tap="pick(item.id)"
              >
                <text>{{ item.rank }}</text
                ><text class="num">{{ item.id }}</text
                ><text>{{ item.fraction }}</text
                ><text>{{ item.brief }}</text>
              </button>
            </view>
          </view>
          <view v-else-if="tab === 1" class="panel">
            <view class="row between wrap"
              ><text class="title">核对凭证</text><text class="tag">原序已重建</text></view
            >
            <view v-for="(step, i) in result.steps" :key="step.title" class="step">
              <view class="seal">✓</view>
              <view class="fill"
                ><text class="strong">{{ step.title }}</text
                ><text class="desc">{{ step.summary }}</text>
                <text v-if="i === 0 && result.additional.length" class="desc"
                  >另有 {{ result.additional.join('、') }} 补签，原始签收保持不变。</text
                >
              </view>
            </view>
            <view class="summary"
              ><text class="strong">{{ result.changes.summary }}</text
              ><text class="desc"
                >完整顺序与后续席位变更分别核对。{{
                  result.changes.seq ? '已逐笔重放每次放弃和递补。' : '本场没有递补。'
                }}</text
              ></view
            >
            <button class="line row between" @tap="hashes = !hashes">
              <text>{{ hashes ? '收起核对详情' : '查看摘要与起点' }}</text
              ><text class="teal">{{ hashes ? '−' : '＋' }}</text>
            </button>
            <view v-if="hashes" class="digest">
              <view v-for="v in digestRows" :key="v[0]"
                ><text class="muted">{{ v[0] }}</text
                ><text class="mono" user-select>{{ v[1] }}</text></view
              >
            </view>
            <view class="row exports">
              <button class="main" @tap="download('bundle')">保存完整原件</button>
              <button class="main light" @tap="download('partial')">保存三份材料</button>
            </view>
            <text v-if="downloadHint" class="desc">{{ downloadHint }}</text>
          </view>
          <view v-else class="panel">
            <text class="title">改一份副本，看看会怎样</text>
            <text class="desc">从同一份原件重新开始。所有修改只在本地副本上进行。</text>
            <view class="experiments">
              <button
                v-for="e in demos"
                :key="e.id"
                :disabled="busy"
                class="demo"
                :class="{ picked: action === e.id }"
                @tap="experiment(e.id)"
              >
                {{ e.title }}
              </button>
            </view>
            <view
              class="test-output"
              :class="{ bad: probe && probe.code >= 3 && probe.code <= 5 }"
              aria-live="polite"
            >
              <text class="strong">{{ busy ? '正在本机复算…' : outcome.title }}</text>
              <text v-if="!busy" class="desc">{{ outcome.explain }}</text>
              <view v-if="probe && !busy" class="statuses">
                <view v-for="s in probe.steps" :key="s.title" class="row between"
                  ><text>{{ s.title }}</text
                  ><text :class="{ red: s.status === 'fail' }">{{ statusNames[s.status] }}</text></view
                >
                <view class="row between"
                  ><text>变更日志</text
                  ><text :class="{ red: probe.changes.status === 'fail' }">{{
                    statusNames[probe.changes.status]
                  }}</text></view
                >
              </view>
              <text v-if="probe && probe.replay.J && !busy" class="mono" user-select
                >J　{{ probe.replay.J }}</text
              >
            </view>
            <button class="main reset" :disabled="busy" @tap="experiment('original')">重新核验原件</button>
          </view>
        </view>
      </view>
      <view class="bottom"
        ><text>签序　/　课堂公开演练</text><text>真实 Quicknet 信标 · 同机持钥 · 未认证外部独立性</text></view
      >
    </view>
  </view>
</template>
<script setup>
import { computed, ref, shallowRef, onMounted } from 'vue'
import { getEngine, saveFile, topInset, backToTop } from './bridge.js'
import records from './records.js'
const tabs = ['逐票查询', '原件核对', '副本实验']
const statusNames = { pass: '一致', fail: '冲突', missing: '材料不全', skipped: '未检查' }
const roundContext = [
  {
    note: '为什么第 11 名也能拿到席位？',
    detail: 'QX-020 放弃后，QX-023 按原顺序递补。两张票对应同一笔变更。',
  },
  {
    note: '主应用停机时，能算出排名吗？',
    detail: '目标轮到达前 51.710 秒关闭主应用。用三份材料重建 31 个位置，恢复后逐位一致。',
  },
  {
    note: '登记处停机时，谁来揭示原文？',
    detail: '名单先封存。见证端验明原轮后恢复托管原文。12 人都是新人，首轮机会均为 1/12。',
  },
]
const actions = [
  [
    'three',
    '只用三份材料',
    '只用受信配置、完整签收和原轮信标。缺少原文与公示，仍能得到相同顺序。当前席位须另核对变更。',
  ],
  ['swap', '交换两名候补', '改动的是公示顺序。前面三步仍一致，公示签名和原序比对不能通过。'],
  ['list', '替换一个票号', '即使总人数不变，新名单也与公告簿签收的稿件不符，本机不继续抽取。'],
  ['round', '改用相邻轮号', '把文件中的轮号加一，已经偏离报名前固定的唯一目标轮。'],
  ['hidden', '隐藏种子原文', '原始名次没有改变，种子仍未揭示。未完成揭示不能说所有步骤都通过。'],
  ['seed', '改动种子原文', '改动后与封存时的承诺冲突。程序仍能独立算出应有的原序。'],
  ['tail', '移除递补记录', '日志笔数与签收的终态不一致，只能确认原序，当前权益暂缓采信。'],
]
const inset = topInset()
const current = ref(0),
  tab = ref(0),
  busy = ref(true),
  error = ref(''),
  result = shallowRef(null),
  probe = shallowRef(null),
  action = ref(''),
  query = ref('023'),
  expanded = ref(false),
  hashes = ref(false),
  downloadHint = ref('')
const record = computed(() => records[current.value])
const context = computed(() => roundContext[current.value])
const demos = computed(() =>
  actions.filter(([id]) => id !== 'tail' || result.value.changes.seq).map(([id, title]) => ({ id, title }))
)
const stamp = (t) => new Date(t + 28800000).toISOString().slice(5, 19).replace('T', ' ').replace('-', '/')
const lead = computed(() => ((result.value.replay.targetAt - result.value.replay.postedAt) / 1000).toFixed(3))
const activeKey = computed(() => {
  const q = query.value.trim().toUpperCase().replace(/^QX-?/, '')
  return /^\d{1,3}$/.test(q) ? 'QX-' + q.padStart(3, '0') : ''
})
const ledger = computed(() => {
  const { order, replay, changes, seats } = result.value
  return order.map((id, i) => {
    const line = replay.intervals.find((v) => v.ticketId === id)
    const released = changes.events.find((e) => e.ticketId === id),
      promoted = changes.events.find((e) => e.promotedId === id)
    const queue = changes.waiting.indexOf(id)
    const holding = changes.seated.includes(id)
    const status = holding ? (promoted ? '递补持席' : '持席') : released ? '已放弃' : '候补中'
    const note = promoted
      ? promoted.ticketId + ' 放弃，' + id + ' 递补。'
      : released
        ? id + ' 放弃，' + (released.promotedId ? released.promotedId + ' 递补。' : '空席未递补。')
        : queue >= 0
          ? '递补期已结束，结束时为候补第 ' + (queue + 1) + ' 位。'
          : '首轮中签，递补截止时仍保有席位。'
    return {
      id,
      rank: i + 1,
      status: queue >= 0 ? '未获席' : status,
      brief: queue >= 0 ? '未获席' : status,
      first: i < seats ? '首轮中签' : '原候补第 ' + (i + 1 - seats) + ' 位',
      note,
      tier: line.tier,
      fraction: line.fraction,
      left: line.left,
      right: line.right,
      hit: line.point == null ? '未命中' : '命中点 ' + line.point,
    }
  })
})
const focus = computed(() => ledger.value.find((row) => row.id === activeKey.value))
const suggestions = computed(() =>
  [
    ...new Set([
      record.value.ticket,
      result.value.order[0],
      result.value.order[result.value.seats],
      result.value.order[result.value.order.length - 1],
    ]),
  ].slice(0, 3)
)
const digestRows = computed(() => {
  const { replay: r, rid, t, hash } = result.value
  return [
    ['登记编号', rid],
    ['本包所附配置指纹 T', t],
    ['规则 G', r.G],
    ['种子承诺 S', r.S],
    ['名单 F', r.F],
    ['封存 C', r.C],
    ['信标 Z', r.Z],
    ['抽取键 K', r.K],
    ['公分母 D / 起点 U', r.D + ' / ' + r.U],
    ['原始顺序 J', r.J],
    ['完整包 SHA-256', hash],
  ]
})
const outcome = computed(() => {
  const r = probe.value
  if (!r) return { title: '原始材料已保留', explain: '可以先点“只用三份材料”，再试着交换两个候补。' }
  const a = actions.find((v) => v[0] === action.value)
  const same =
    !!r.replay.J &&
    r.replay.J === result.value.replay.J &&
    r.order.length === result.value.order.length &&
    r.order.every((v, i) => v === result.value.order[i])
  const text = same ? r.order.length + ' 个名次逐位一致' : '未生成新排名'
  if (action.value === 'original')
    return { title: '原件复核通过', explain: text + '。同机演练不具备外部认证。' }
  if (r.code === 2) return { title: text, explain: a[2] }
  const bad = r.steps.find((s) => s.status === 'fail')
  return { title: (bad ? bad.title : '权益变更') + ' · 检出冲突', explain: a[2] }
})
function switchTab(i) {
  tab.value = i
  backToTop()
}
function input(e) {
  query.value = String(e.detail?.value ?? e.target?.value ?? '')
    .toUpperCase()
    .replace(/^QX-?/, '')
}
function showTicket(id) {
  query.value = id.slice(3)
}
function pick(id) {
  showTicket(id)
  expanded.value = false
  backToTop()
}
function choose(i) {
  current.value = i
  showTicket(records[i].ticket)
  expanded.value = false
  hashes.value = false
  tab.value = 0
  error.value = ''
  probe.value = null
  action.value = ''
  result.value = null
  busy.value = true
  downloadHint.value = ''
  setTimeout(() => {
    try {
      result.value = getEngine().replay(records[i])
    } catch (e) {
      error.value = e?.message || '请用支持大整数的新版浏览器打开。'
    } finally {
      busy.value = false
    }
  }, 35)
}
function experiment(id) {
  if (busy.value) return
  busy.value = true
  action.value = id
  probe.value = null
  setTimeout(() => {
    try {
      const checked = getEngine().replay(record.value, id)
      const expected = { three: 2, swap: 3, list: 3, round: 3, hidden: 2, seed: 3, tail: 5, original: 8 }[id]
      if (
        !expected ||
        checked.code !== expected ||
        checked.certified ||
        (checked.replay.J && checked.replay.J !== result.value.replay.J)
      )
        throw Error('副本结果异常，请重新核对原件')
      probe.value = checked
    } catch (e) {
      error.value = e?.message || '无法核对副本'
      result.value = null
    } finally {
      busy.value = false
    }
  }, 30)
}
async function download(which) {
  const { raw, round } = record.value
  const { trust, receipt, beacon } = JSON.parse(raw)
  try {
    downloadHint.value = await saveFile(
      'Qianxu-' + round + '-' + which + '.json',
      which === 'bundle' ? raw : JSON.stringify({ trust, receipt, beacon })
    )
  } catch {
    downloadHint.value = '无法保存，请检查本机可用空间。'
  }
}
onMounted(() => choose(0))
</script>
<style>
page,
body {
  margin: 0;
  background: #f6f5ef;
  color: #102f32;
}
.pocket {
  background: #f6f5ef;
  color: #102f32;
  min-height: 100vh;
  font:
    16px/1.58 'PingFang SC',
    'Microsoft YaHei',
    system-ui,
    sans-serif;
  --green: #005e55;
  --muted: #526966;
  --paper: #fffef9;
  --border: #e0e3d9;
}
.pocket view,
.pocket div,
.pocket button,
.pocket input {
  box-sizing: border-box;
}
.pocket button {
  padding: 0;
  margin: 0;
  text-align: left;
  color: inherit;
  font: inherit;
  background: transparent;
  border: 0;
  border-radius: 0;
  line-height: 1.5;
  cursor: pointer;
  min-width: 0;
}
.pocket button::after {
  border: none;
}
.pocket button[disabled] {
  cursor: wait;
  opacity: 0.65;
}
.pocket button:focus-visible,
.pocket input:focus-visible {
  outline: 3px solid #d17727;
  outline-offset: 2px;
}
.pocket text,
.pocket span {
  display: block;
}
.safe-cap {
  position: fixed;
  z-index: 20;
  left: 0;
  right: 0;
  top: 0;
  background: #f6f5ef;
  pointer-events: none;
}
.bound {
  margin: auto;
  width: 90%;
  max-width: 1090px;
}
.row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.between {
  justify-content: space-between;
}
.wrap {
  flex-wrap: wrap;
}
.top {
  justify-content: space-between;
  padding: 27px 0 20px;
  border-bottom: 1px solid #d9dfd7;
}
.mark {
  width: 36px;
  height: 36px;
  display: block;
}
.word,
.roundno,
.title,
.verdict-line,
.large {
  font-family: Georgia, 'Songti SC', 'SimSun', serif;
  font-weight: 700;
}
.word {
  font-size: 30px;
  line-height: 1;
}
.divider {
  font-size: 16px;
  border-left: 1px solid #b2c4ba;
  padding-left: 15px;
  margin-left: 6px;
  font-weight: 600;
  color: var(--green);
}
.state {
  font-size: 14px;
  gap: 7px;
  color: var(--green);
  font-weight: 600;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #0b8575;
  box-shadow: 0 0 0 4px #dfebe5;
}
.rounds {
  display: flex;
  gap: 12px;
  align-items: stretch;
  padding: 21px 0;
}
.pocket .round {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: center;
  padding: 11px 20px;
  border-radius: 13px;
  background: #edece5;
  color: #385952;
  font-size: 15px;
  font-weight: 600;
}
.num,
.mono {
  font-family: Consolas, Menlo, monospace;
  font-variant-numeric: tabular-nums;
}
.small {
  font-size: 13px;
  letter-spacing: 0.03em;
  opacity: 0.88;
}
.pocket .round.on,
.pocket .main {
  background: #045e56;
  color: white;
}
.pocket .round:hover,
.pocket .main:hover {
  box-shadow: inset 0 0 0 2px #449c90;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 0.96fr) minmax(0, 1.04fr);
  gap: 32px;
  align-items: start;
}
.ticket,
.panel {
  border-radius: 23px;
  border: 1px solid #e0e2d8;
  background: var(--paper);
  box-shadow: 0 6px 24px #16322d08;
  overflow: hidden;
}
.hero {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  height: 211px;
  background: #10363c;
  color: #fff8e9;
}
.art {
  position: absolute;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  inset: 0;
  top: 0;
  left: 0;
}
.overlay {
  position: absolute;
  left: 6.5%;
  top: 23%;
  z-index: 1;
}
.eyebrow {
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.16em;
  color: #ffe8b4;
}
.roundno {
  font-size: clamp(42px, 4.75vw, 62px);
  letter-spacing: 0.015em;
  line-height: 1.23;
  color: #fff8e5;
}
.signed {
  font-size: 14px;
  color: #fff3d6;
  margin-top: 3px;
}
.ticket-body {
  padding: 26px 6.5%;
}
.title {
  font-size: 26px;
  line-height: 1.42;
}
.tag {
  display: inline-block;
  font-weight: 700;
  color: var(--green);
  font-size: 14px;
  background: #deeee4;
  padding: 4px 10px;
  border-radius: 8px;
}
.details {
  font-size: 16px;
  color: var(--muted);
  margin-top: 6px;
}
.seam {
  position: relative;
  border-top: 1px dashed #c7d7cc;
  margin: 25px -7.5%;
}
.cut {
  height: 20px;
  width: 20px;
  background: #f6f5ef;
  border-radius: 50%;
  position: absolute;
  top: -11px;
  border: 1px solid #e1e4d8;
}
.first {
  left: -11px;
}
.last {
  right: -11px;
}
.muted {
  font-size: 14px;
  color: var(--muted);
}
.large {
  font-size: 22px;
  font-variant-numeric: tabular-nums;
}
.teal {
  color: var(--green);
}
.summary,
.test-output {
  background: #e7efe9;
  padding: 18px 21px;
  border-radius: 16px;
  margin-top: 20px;
}
.strong {
  font-size: 17px;
  line-height: 1.5;
  font-weight: 650;
}
.desc {
  color: #47635e;
  font-size: 15px;
  line-height: 1.7;
  margin-top: 5px;
}
.tabs {
  padding: 5px;
  background: #e4e9e2;
  border-radius: 15px;
  display: flex;
  gap: 4px;
  margin-bottom: 15px;
}
.pocket .tab {
  flex: 1;
  text-align: center;
  padding: 10px 0;
  font-weight: 620;
  font-size: 15px;
  color: #47635f;
  border-radius: 11px;
}
.pocket .tab.on {
  background: var(--paper);
  color: var(--green);
  box-shadow: 0 2px 5px #213e3320;
}
.panel {
  padding: 25px 28px;
}
.fail,
.loading {
  margin: 32px 0;
}
.fail .main {
  margin-top: 20px;
}
.field {
  border: 1px solid #d8ded6;
  background: #f7f8f3;
  padding: 0 15px;
  border-radius: 12px;
  margin: 15px 0 11px;
  font-size: 17px;
  min-height: 54px;
}
.field:focus-within {
  box-shadow: 0 0 0 2px #3b8d7a61;
  border-color: #368c7c;
}
.prefix {
  font-family: Consolas, monospace;
  color: #35655c;
}
.pocket .search {
  flex: 1;
  min-width: 0;
  color: #173733;
  background: transparent;
  font-size: 17px;
  line-height: 1.4;
  border: 0;
  padding: 0;
  width: 100%;
  font-family: Consolas, monospace;
  outline: none;
  height: 40px;
}
.pocket .clear,
.pocket .pill {
  font-size: 14px;
  color: var(--green);
  padding: 7px 0;
  font-weight: 600;
}
.pocket .pill {
  font-family: Consolas, monospace;
  border: 1px solid #dbe3dc;
  padding: 7px 13px;
  border-radius: 10px;
}
.pocket .pill.selected,
.pocket .pill:hover {
  border-color: #367c70;
  background: #eef6f0;
}
.verdict {
  margin-top: 20px;
  padding: 21px 23px;
  background: #e3efe8;
  border-radius: 16px;
}
.verdict .tag {
  background: #cfe4d7;
  color: #005049;
}
.verdict-line {
  font-size: 32px;
  line-height: 1.3;
  color: var(--green);
  margin: 9px 0 3px;
}
.detail {
  font-size: 16px;
  color: #254d47;
}
.meta {
  font-weight: 600;
  font-size: 15px;
  margin-top: 6px;
}
.meter {
  display: flex;
  align-items: center;
  gap: 3px;
  height: 23px;
  margin: 14px 0;
}
.tick {
  flex: 1;
  background: #bbcfc5;
  border-radius: 3px;
  height: 12px;
}
.tick.within {
  background: #589c8a;
}
.tick.hit {
  background: #ad4a22;
  height: 23px;
}
.pocket .line {
  display: flex;
  width: 100%;
  padding: 14px 0 2px;
  margin-top: 19px;
  border-top: 1px solid var(--border);
  font-size: 16px;
  font-weight: 650;
  color: var(--green);
}
.pocket .recordrow {
  font-size: 14px;
  display: grid;
  grid-template-columns: 0.6fr 1fr 1.15fr 1fr;
  align-items: center;
  gap: 3px;
  padding: 13px 5px;
  width: 100%;
  border-bottom: 1px solid var(--border);
  font-variant-numeric: tabular-nums;
}
.pocket .recordrow.active,
.pocket .recordrow:hover {
  background: #e2eee6;
  color: var(--green);
  font-weight: bold;
}
.pocket .legend {
  font-size: 13px;
  color: var(--muted);
  margin-top: 10px;
}
.step {
  display: flex;
  gap: 14px;
  align-items: flex-start;
  padding: 16px 0;
  border-bottom: 1px solid var(--border);
}
.fill {
  flex: 1;
  min-width: 0;
}
.seal {
  width: 25px;
  height: 25px;
  text-align: center;
  border-radius: 50%;
  color: #086254;
  background: #ddede1;
  font-weight: 700;
}
.mono {
  display: block;
  font-size: 13px;
  line-height: 1.65;
  word-break: break-all;
  color: #345651;
  margin-top: 6px;
}
.digest {
  margin-top: 10px;
  padding: 14px 0;
}
.digest .muted {
  font-size: 14px;
  font-weight: 650;
  color: var(--green);
  margin-top: 13px;
}
.exports {
  margin-top: 17px;
}
.pocket .main {
  font-size: 15px;
  font-weight: 650;
  text-align: center;
  flex: 1;
  padding: 13px 10px;
  border-radius: 12px;
}
.pocket .light {
  color: var(--green);
  background: #e5eee8;
}
.experiments {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
  margin: 19px 0;
}
.pocket .demo {
  text-align: center;
  border: 1px solid #ccdcd3;
  color: #134d43;
  font-size: 15px;
  font-weight: 600;
  background: #f5f7f1;
  border-radius: 12px;
  padding: 11px 5px;
}
.pocket .demo.picked,
.pocket .demo:hover {
  border-color: var(--green);
  background: #deeee4;
}
.statuses {
  font-size: 14px;
  padding-top: 9px;
}
.statuses .row {
  padding: 5px 0;
  border-top: 1px solid #0c51431c;
}
.test-output.bad,
.fail {
  background: #f9ebe2;
}
.test-output.bad .strong,
.red {
  color: #983d1d;
}
.pocket .reset {
  display: block;
  width: 100%;
  margin-top: 16px;
}
.bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 5px;
  color: #52665e;
  font-size: 14px;
  margin: 30px 0 0;
  padding: 18px 0 30px;
  border-top: 1px solid #ccd6cc;
}
@media (max-width: 880px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
    gap: 17px;
  }
  .bound {
    max-width: 555px;
  }
  .pocket .round {
    flex-direction: column;
    flex: 1;
    gap: 2px;
    padding: 9px 2px;
    font-size: 14px;
  }
  .rounds {
    gap: 8px;
    padding: 15px 0;
  }
  .small {
    font-size: 12px;
  }
  .hero {
    height: clamp(142px, 38.5vw, 215px);
  }
  .roundno {
    font-size: clamp(36px, 10vw, 55px);
  }
  .top {
    padding: 14px 0;
  }
  .word {
    font-size: 25px;
  }
  .mark {
    width: 30px;
    height: 30px;
  }
  .divider {
    margin-left: 1px;
    padding-left: 11px;
    font-size: 15px;
  }
  .state {
    font-size: 13px;
  }
  .ticket-body {
    padding: 17px 6%;
  }
  .title {
    font-size: 23px;
  }
  .details,
  .detail {
    font-size: 15px;
  }
  .large {
    font-size: 20px;
  }
  .muted {
    font-size: 13px;
  }
  .seam {
    margin: 16px -7%;
  }
  .summary,
  .test-output {
    margin-top: 14px;
    padding: 14px 17px;
  }
  .summary .strong,
  .strong {
    font-size: 16px;
  }
  .summary .desc,
  .desc {
    font-size: 14px;
  }
  .tabs {
    margin-bottom: 13px;
  }
  .panel {
    padding: 19px;
  }
  .verdict {
    padding: 18px;
  }
  .verdict-line {
    font-size: 28px;
  }
  .bottom {
    font-size: 13px;
  }
  .eyebrow {
    font-size: 11px;
  }
  .signed {
    font-size: 13px;
  }
  .pocket .pill {
    font-size: 13px;
    padding: 6px 10px;
  }
}
@media (max-width: 380px) {
  .bound {
    width: 92%;
  }
  .pocket .round {
    font-size: 13px;
  }
  .divider {
    font-size: 14px;
  }
  .panel {
    padding: 15px;
  }
  .pocket .tab,
  .pocket .demo {
    font-size: 14px;
  }
  .title {
    font-size: 21px;
  }
  .pocket .pill {
    padding: 6px 8px;
  }
  .row {
    gap: 7px;
  }
  .large {
    font-size: 18px;
  }
  .verdict {
    padding: 14px;
  }
  .verdict-line {
    font-size: 25px;
  }
  .pocket .recordrow {
    font-size: 13px;
  }
  .meter {
    gap: 2px;
  }
  .pocket .main {
    padding: 13px 5px;
    font-size: 13px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .verdict,
  .test-output {
    animation: rise 0.24s ease-out;
  }
  .pocket button {
    transition:
      background-color 0.16s,
      color 0.16s,
      transform 0.16s;
  }
  .pocket button:active {
    transform: scale(0.984);
  }
  @keyframes rise {
    from {
      opacity: 0.2;
      transform: translateY(4px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
}
</style>
