<template>
  <view class="screen inner" :class="styleKey" :style="styleVars">
    <Bar title="验签" />
    <view class="wrap">
      <Snapshot :error="err" :slow="slow" :loading="!report" @retry="update" />
      <view v-if="ev && report" class="fade">
        <view class="proof-lead row gap">
          <Plate :cover="ev.cover" tile />
          <view class="grow"
            ><text class="h2">{{ ev.title }}</text
            ><text class="sub">{{ ev.id }} · {{ ev.count }} 人争 {{ ev.seats }} 席</text></view
          >
          <button class="circle" aria-label="重新核验" @tap="update">
            <QIcon name="refresh-cw" :size="19" />
          </button>
        </view>
        <view class="two-up checks">
          <view class="col">
            <view :key="sample" class="conclusion" :class="failed ? 'bad' : report.ok ? 'ok' : 'pause'">
              <view v-if="report.ok && !failed" class="emboss"
                ><image src="/static/stamp.png" mode="aspectFit"
              /></view>
              <QIcon
                v-else
                :name="failed ? 'circle-x' : 'clock-3'"
                :color="failed ? '#a13c24' : '#7b5d24'"
                :size="59"
              />
              <text class="serif statement">{{
                failed
                  ? '核验未通过'
                  : report.ok
                    ? '凭证与顺位一致'
                    : ev.phase === 'sealed'
                      ? '已封存，等待预定信标'
                      : '材料尚未齐全'
              }}</text>
              <text class="sub">{{
                failed
                  ? conflict
                  : report.ok
                    ? '核对了全部 ' + report.order.length + ' 个原始位置'
                    : report.summary
              }}</text>
              <text class="caption">{{
                sample ? '已改动副本 · 原件未改动' : '模拟见证 · 仅供本机演示'
              }}</text>
            </view>
            <button v-if="sample" class="btn wide return" @tap="select('')">重新核验原件</button>
            <button v-if="!sample && report.order?.length" class="line-link" @tap="openReplay('')">
              <QIcon name="list-ordered" /><view class="grow"
                ><text>逐票回放</text><text class="sub">看一张票如何落到原始顺位</text></view
              ><QIcon name="chevron-right" />
            </button>
            <button v-if="ev.roster.length" class="line-link" @tap="sheet = 'list'">
              <QIcon name="ticket" /><text class="grow">{{
                ev.order.length ? '查看完整顺位' : '查看封存名单'
              }}</text
              ><QIcon name="chevron-right" />
            </button>
            <button class="line-link" @tap="sheet = 'experiment'">
              <QIcon name="flask-conical" /><view class="grow"
                ><text>试着修改一份副本</text><text class="sub">换票、改种子或调换候补位置</text></view
              ><QIcon name="chevron-right" />
            </button>
          </view>
          <view class="col">
            <view class="group-head first row spread"
              ><text class="h2">核验过程</text
              ><text class="sub">{{ sample ? '副本实验' : '原始凭证' }} · {{ passed }} 项一致</text></view
            >
            <view
              v-for="(v, i) in report.steps"
              :key="i"
              class="proof-step"
              :class="{ fault: v.status === 'fail' }"
            >
              <button class="line-link" @tap="expanded = expanded === i ? -1 : i">
                <QIcon
                  :name="v.status === 'pass' ? 'circle-check' : v.status === 'fail' ? 'circle-x' : 'clock-3'"
                  :color="v.status === 'fail' ? '#b73e29' : v.status === 'pass' ? '#075d56' : '#786233'"
                />
                <view class="grow"
                  ><text>{{ v.title }}</text
                  ><text class="sub">{{ v.summary }}</text></view
                >
                <QIcon :name="expanded === i ? 'chevron-up' : 'chevron-down'" :size="18" />
              </button>
              <view v-if="expanded === i" class="proof-details fade"
                ><text class="bold">{{ stateNames[v.status] || v.status }}</text>
                <view v-for="(d, j) in v.details" :key="j"
                  ><text class="caption">{{ d.label }}</text
                  ><button class="hash" @tap="copy(String(d.value))">{{ detail(d.value) }}</button></view
                >
              </view>
            </view>
            <view v-if="!sample && checks.length" class="paper client">
              <text class="bold">本机摘要复算</text>
              <view class="hashes"
                ><text v-for="x in checks" :key="x.name" :class="x.pass ? 'teal' : 'danger-text'"
                  >{{ x.name }} {{ x.pass ? '一致' : '冲突' }}</text
                ></view
              >
              <text class="caption"
                >本机重算公开材料的摘要。签名与全序由本机演示服务复算，未核实独立控制关系。</text
              >
            </view>
            <view v-if="report.changes?.summary" class="paper client">
              <text class="bold">递补记录</text
              ><text class="sub">{{
                report.changes.summary.replace(
                  /\d{4}-\d\d-\d\dT[\d:.]+Z/,
                  report.changes.asOf ? stamp(report.changes.asOf, 'sec') + ' 北京时间' : '对应时点'
                )
              }}</text>
              <text class="caption">仅核对到所给记录的时点。当前席位须与登记方最新进度核对。</text>
            </view>
            <text class="hint"
              >真实核验需要独立取得受信配置、事前留存的封存名单以及指定轮信标。演示包只用于课堂演练。</text
            >
          </view>
        </view>
      </view>
    </view>
    <view v-if="ev" class="dock"
      ><view class="dock-inner">
        <button class="link dock-assist" @tap="nav('lab')">
          <QIcon name="chart-no-axes-column-increasing" />实验室
        </button>
        <button class="btn grow" :disabled="busy" @tap="sheet = 'export'">
          <QIcon name="download" color="#ffffff" :size="19" />换设备复算
        </button>
      </view></view
    >
    <Sheet v-if="sheet === 'experiment'" title="修改副本" @close="sheet = ''">
      <text class="sub">仅在隔离副本中更改一项。原始凭证、报名和席位不会变化。</text>
      <button v-for="v in experiments" :key="v[0]" class="line-link" @tap="select(v[0])">
        <text class="grow">{{ v[1] }}</text
        ><QIcon name="chevron-right" />
      </button>
    </Sheet>
    <Sheet v-if="ev && sheet === 'list'" title="匿名票与顺位" @close="sheet = ''">
      <Roster :ev="ev" :replay="!!report?.order?.length && !sample" @replay="openReplay" />
    </Sheet>
    <Sheet
      v-if="ev && report?.replay && current && sheet === 'trace'"
      title="逐票回放"
      ok="查找另一张票"
      @ok="sheet = 'list'"
      @close="sheet = ''"
    >
      <view class="copy">
        <view class="row spread gap"
          ><text class="h2 mono">{{ current.ticketId }}</text
          ><text class="state-tag">{{ current.tier }} · {{ current.fraction }}</text></view
        >
        <view class="receipt-hero">
          <text class="caption">原始第 {{ position }} 位</text
          ><text class="serif h1">{{
            position <= ev.seats ? '首轮中签' : '候补第 ' + (position - ev.seats) + ' 位'
          }}</text>
        </view>
        <text class="bold">01　有没有中签</text>
        <text>本票占据区间 [{{ current.left }}, {{ current.right }})，左端算本票，右端归下一票。</text>
        <view class="scale-track"
          ><view class="scale-fill" :style="band" /><view
            v-for="t in dots"
            :key="t"
            class="scale-point"
            :style="{ left: t + '%' }"
        /></view>
        <text class="sub"
          >{{
            current.point == null
              ? '没有取点落在本票区间内。'
              : '第 ' + current.point + ' 个整数位置落在本票区间内。'
          }}
          从 {{ report.replay.U }} 开始，每隔 {{ report.replay.D }} 取一点，共
          {{ report.replay.points.length }} 个。</text
        >
        <text class="bold">02　为什么排在第 {{ position }} 位</text>
        <text
          >初洗序号 {{ report.replay.pool.indexOf(current.ticketId) + 1 }}。中签票与候补票分组独立洗牌。{{
            position <= ev.seats
              ? '本票在中签组排第 ' + position + '。'
              : ev.seats + ' 个席位 + 候补第 ' + (position - ev.seats) + ' = 原始第 ' + position + ' 位。'
          }}</text
        >
        <text class="sub">递补只按候补组顺序推进，不再次加权。以下为本场抽取键 K。</text>
        <button class="hash" @tap="copy(report.replay.K)">{{ report.replay.K }}</button>
      </view>
    </Sheet>
    <Sheet
      v-if="sheet === 'export'"
      title="保存公开材料"
      ok="导出原始凭证包"
      @ok="download"
      @close="sheet = ''"
    >
      <view class="copy">
        <text>只导出匿名票与公开证明，不包含私人回执。材料来自当前演示场，副本实验的改动不会写回。</text>
        <text class="bold">在另一台电脑独立核对</text>
        <text
          >连同核验工具和说明保留原始文件。在项目目录断网执行下方命令，检查返回的四步记录与每一张票的顺序。</text
        >
        <button class="hash" @tap="copy(command)">{{ command }}</button>
        <text class="caption">演示材料使用本地密钥与模拟信标。即使逐位相符，也无法证明存在独立见证。</text>
      </view>
    </Sheet>
  </view>
</template>
<script setup lang="ts">
import { ref, computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import Bar from '../../components/Bar.vue'
import Plate from '../../components/Plate.vue'
import Roster from '../../components/Roster.vue'
import QIcon from '../../components/Icon.vue'
import Sheet from '../../components/Sheet.vue'
import Snapshot from '../../components/Snapshot.vue'
import type { Draw, Verify } from '../../services/types'
import {
  styleKey,
  styleVars,
  prefs,
  copy,
  nav,
  api,
  ensureSession,
  useRefresh,
  save,
  msg,
  reason,
} from '../../services/state'
import { idOf, stamp } from '../../services/format'
import { bindings } from '../../services/check'
const id = ref(''),
  ev = ref<Draw>(),
  report = ref<Verify>(),
  sheet = ref(''),
  expanded = ref(-1),
  sample = ref(''),
  ticket = ref('')
const checks = ref<{ name: string; pass: boolean }[]>([])
const passed = computed(() => report.value?.steps?.filter((v) => v.status === 'pass').length || 0)
const failed = computed(
  () =>
    !!report.value?.steps.some((v) => v.status === 'fail') ||
    report.value?.changes?.status === 'fail' ||
    checks.value.some((v) => !v.pass)
)
const conflict = computed(() =>
  checks.value.some((v) => !v.pass) ? '本机摘要与凭证不符' : report.value?.summary
)
const current = computed(() => report.value?.replay?.intervals?.find((x) => x.ticketId === ticket.value))
const position = computed(() => (report.value?.order || []).indexOf(ticket.value) + 1)
const size = computed(() => Number(report.value?.replay?.D) * Number(report.value?.replay?.points?.length))
const band = computed(() =>
  current.value
    ? {
        left: (100 * Number(current.value.left)) / size.value + '%',
        width: (100 * Number(current.value.width)) / size.value + '%',
      }
    : {}
)
const dots = computed(() => (report.value?.replay?.points || []).map((p) => (100 * Number(p)) / size.value))
const command = computed(() => 'node tools/verify/verify.mjs --bundle ' + id.value + '-public.json')
const stateNames: Record<string, string> = {
  pass: '已核对',
  fail: '发现冲突',
  missing: '缺少材料',
  skipped: '未检查',
}
const experiments = [
  ['ticket', '替换一个票号'],
  ['tier', '改动一份档位'],
  ['seats', '更换名额'],
  ['seed', '替换种子原文'],
  ['order', '交换两个位置'],
  ['witness', '减少见证人'],
  ['time', '改动留档时刻'],
  ['beacon', '更换信标轮次'],
  ['changes', '改动递补记录'],
]
function detail(x: string | number) {
  return typeof x === 'string' && /^\d{4}-\d\d-\d\dT/.test(x)
    ? stamp(Date.parse(x), 'sec') + ' 北京时间'
    : String(x)
}
let auto = '',
  revision = 0
onLoad((q) => {
  id.value = idOf(q)
  auto = String(q?.ticket || '')
})
const { busy, err, slow, update } = useRefresh(async () => {
  const n = ++revision,
    c = sample.value
  await ensureSession()
  const url = 'events/' + id.value
  const [event, proof, raw] = await Promise.all([
    api<Draw>(url),
    api<Verify>(url + '/verify' + (c ? '?tamper=' + c : '')),
    c ? null : api(url + '/proof'),
  ])
  if (revision !== n) return
  ev.value = event
  report.value = proof
  checks.value = raw ? bindings(raw, proof, id.value) : []
  expanded.value = proof.steps.findIndex((s) => s.status === 'fail' || s.status === 'missing')
  if (auto) {
    const t = auto
    auto = ''
    openReplay(t)
  }
}, 0)
async function select(v: string) {
  sample.value = v
  sheet.value = ''
  report.value = undefined
  checks.value = []
  uni.pageScrollTo({ scrollTop: 0, duration: 0 })
  await update()
  if (err.value && v) {
    const bad = err.value
    sample.value = ''
    await update()
    msg(bad)
  }
}
function openReplay(t: string) {
  ticket.value =
    t || (!prefs.project && ev.value?.my?.rank ? ev.value.my.ticketId : report.value?.order[0] || '')
  if (!current.value) return msg('没有可回放的票')
  sheet.value = 'trace'
}
async function download() {
  try {
    save(await api('events/' + id.value + '/proof'), id.value + '-public')
  } catch (e) {
    msg(reason(e))
  }
}
</script>
<style>
.proof-lead {
  margin: 4px 0 22px;
}
.proof-lead .sub {
  margin-top: 4px;
}
.conclusion {
  padding: 28px 20px;
  border-radius: 20px;
  text-align: center;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-direction: column;
  background: linear-gradient(140deg, #dceee2, #eaf2e8);
  color: #075d56;
  margin-bottom: 9px;
}
.conclusion.bad {
  background: #fce9df;
  color: #a13c24;
}
.conclusion.pause {
  background: #f5efdf;
  color: #735624;
}
.bad .sub {
  color: #8b3624;
}
.statement {
  font-size: 1.57em;
  line-height: 1.4;
  margin-top: 5px;
}
.emboss image {
  width: 84px;
  height: 84px;
  display: block;
  animation: ink 0.18s ease-out;
}
.proof-step + .proof-step {
  border-top: 1px solid #dbe0d8;
}
.proof-step.fault .line-link,
.proof-step.fault .sub {
  color: #a13824;
}
.proof-details {
  display: flex;
  flex-direction: column;
  padding: 4px 0 20px;
  gap: 13px;
  color: #345951;
  font-size: 0.94em;
}
.client {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.hashes {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 14px;
  font-size: 0.84em;
}
.return {
  margin: 15px 0;
}
.scale-track {
  height: 28px;
  background: #e6eee7;
  border-radius: 5px;
  position: relative;
  margin: 8px 2px;
}
.scale-fill,
.scale-point {
  position: absolute;
  height: 100%;
  background: #2b8d77;
  border-radius: 2px;
  min-width: 2px;
}
.scale-point {
  width: 2px;
  height: 40px;
  top: -6px;
  background: #b84228;
}
@media (min-width: 900px) {
  .checks.two-up {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  }
  .checks .conclusion {
    padding: 50px 24px;
  }
  .statement {
    font-size: 1.9em;
  }
}
</style>
