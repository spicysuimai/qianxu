<template>
  <view class="screen qx-real" :class="styleKey" :style="styleVars">
    <Bar title="公开验签" badge="日常抽签" />
    <view class="wrap narrow">
      <Snapshot :error="err" :loading="!event" :slow="slow" @retry="update" />
      <view v-if="event" class="fade">
        <view class="ticket">
          <view class="live-cover"
            ><image class="fit" src="/static/beacon.jpg" mode="aspectFill" /><view class="live-type"
              ><text class="eyebrow">DRAND　/　QUICKNET</text
              ><text class="h1 mono"># {{ event.round }}</text></view
            ></view
          >
          <view class="ticket-main"
            ><text class="h2 serif">{{ event.title }}</text
            ><text class="caption mono">{{ event.id }} · {{ stageText(event) }}</text>
            <view class="facts"
              ><text>{{ event.seats }} 个名额</text><text>{{ event.count }} 人报名</text
              ><text>{{ modeText(event.mode) }}</text></view
            >
          </view>
          <view class="tear" /><view class="ticket-foot">
            <text class="item-title" :class="conflict ? 'danger-text' : 'teal'">{{ verdict }}</text>
            <text class="hint">日常场由平台管理身份、名单和变更，未经独立见证。复算只核对所提供的材料。</text>
          </view>
        </view>
        <view class="box pad daily-lead">
          <view class="row spread gap wraprow"
            ><text class="h2">本机核对</text
            ><button class="link" :disabled="busy" @tap="update">重新检查<QIcon name="refresh-cw" /></button
          ></view>
          <view v-for="(s, i) in steps" :key="s.title" class="real-line">
            <view class="row gap spread wraprow"
              ><text class="item-title">{{ i + 1 }}　{{ s.title }}</text
              ><text class="state-tag" :class="{ quiet: !s.ok }">{{ s.state }}</text></view
            >
            <text class="sub daily-lead">{{ s.note }}</text>
          </view>
          <text class="alert" v-if="conflict">{{ conflict }}</text>
          <button v-if="paper" class="btn wide daily-lead" @tap="download">
            <QIcon name="download" color="#fff" />导出公开{{ event.beacon ? '结果' : '名单' }}
          </button>
          <button v-if="canPin" class="link wide" @tap="pin">
            在本机留存{{ event.beacon ? '本次结果' : '封存名单' }}
          </button>
          <text class="caption" v-if="prior">{{ prior }}</text>
        </view>
        <view class="box pad">
          <text class="item-title">对照原始材料</text>
          <button v-for="c in hashes" :key="c.t" class="line-link" @tap="copy(c.v)">
            <view class="grow"
              ><text>{{ c.t }}</text
              ><text class="caption mono">{{ short(c.v) }}</text></view
            ><QIcon name="copy" />
          </button>
          <text class="hint">复制完整值，和自己事前保存的材料比对。转发分享卡只会打开活动。</text>
        </view>
        <button class="link wide real-bottom" @tap="nav('event', event.id)">
          查看活动票根<QIcon name="arrow-right" />
        </button>
      </view>
    </view>
  </view>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { onLoad, onShareAppMessage } from '@dcloudio/uni-app'
import Bar from '../../components/Bar.vue'
import Snapshot from '../../components/Snapshot.vue'
import QIcon from '../../components/Icon.vue'
import { styleKey, styleVars, useRefresh, copy, msg, nav, save, reason } from '../../services/state'
import { short, stamp } from '../../services/format'
import { room, daily, roomShare, stageText, modeText, type Room } from '../../services/daily'
import { proofReader } from '../../services/mobile-reader'
const event = ref<Room>(),
  verdict = ref(''),
  conflict = ref(''),
  paper = ref(''),
  compared = ref(false),
  prior = ref(''),
  canPin = ref(false)
let id = '',
  n = 0
onLoad((o) => {
  id = String(o?.id || '')
})
onShareAppMessage(() => roomShare(event.value))
const hashes = computed(() => {
  const e = event.value!
  return [
    { t: '规则摘要', v: e.rules },
    { t: '名单摘要', v: e.seal },
    { t: '信标签名', v: e.beacon?.signature || '' },
    { t: '原始次序摘要', v: e.orderHash },
  ].filter((x) => x.v)
})
const steps = computed(() => {
  const e = event.value!,
    ok = compared.value,
    drawn = ok && !!e.beacon
  return [
    {
      title: '规则与名额',
      state: ok ? '一致' : '已公布',
      ok,
      note:
        '截止 ' + stamp(e.close, 'sec') + '，约定 ' + stamp(e.target, 'sec') + ' 取第 ' + e.round + ' 轮。',
    },
    {
      title: '封存名单',
      state: ok ? '已核对' : e.seal ? '待核对' : '未封存',
      ok,
      note: e.seal
        ? e.roster.length + ' 张有效票，按匿名票号和档位重算摘要。'
        : '截止后可保存本场名单，开奖时再次比对。',
    },
    {
      title: '随机信标',
      state: drawn ? '签名有效' : e.beacon ? '待核对' : '未取得',
      ok: drawn,
      note: '依据内置的 Quicknet 公钥核对约定轮次。',
    },
    {
      title: '结果与递补',
      state: drawn ? '复算一致' : '待复算',
      ok: drawn,
      note: drawn
        ? e.order.length + ' 个位置逐一比对，含 ' + e.changes.length + ' 笔权益变更。'
        : '取得信标后在本机重算原序和当前候补。',
    },
  ]
})
const key = () => 'qx-daily:proof:' + id
const { slow, err, busy, update } = useRefresh(async () => {
  const seq = ++n
  const e = await room(id)
  if (seq !== n) return
  event.value = e
  paper.value = ''
  conflict.value = ''
  prior.value = ''
  compared.value = false
  canPin.value = false
  if (!e.seal) {
    verdict.value = e.phase === 'cancelled' ? '活动已取消，无开奖结果' : '规则已公布，等候截止'
    return
  }
  verdict.value = '正在本机复算…'
  const reply = await daily<{ text: string }>('getProof', id)
  if (seq !== n) return
  try {
    const bundle = JSON.parse(reply.text)
    if (
      bundle.id !== id ||
      !bundle ||
      bundle.kind !== 'daily' ||
      bundle.certified !== false ||
      JSON.stringify(bundle) !== reply.text
    )
      throw Error('原始材料与当前场次不符')
    paper.value = reply.text
    const old = uni.getStorageSync(key())
    const result = proofReader().replay(bundle, old ? JSON.parse(old) : undefined)
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
    if (
      ![
        'title',
        'location',
        'note',
        'cover',
        'mode',
        'series',
        'prev',
        'seats',
        'rules',
        'open',
        'close',
        'target',
        'round',
        'settle',
        'seal',
        'updated',
      ].every((k) => (e as any)[k] === bundle[k]) ||
      e.count !== bundle.roster.length ||
      !same(
        e.roster.map((x) => [x.id, x.tier]),
        bundle.roster
      ) ||
      !same(e.beacon, bundle.beacon || null) ||
      !same(result.order || [], e.order) ||
      !same(result.holders || [], e.holders) ||
      !same(result.waiting || [], e.waiting) ||
      !same(bundle.changes || [], e.changes) ||
      e.orderHash !== (bundle.orderHash || '')
    )
      throw Error('活动页面与材料时点或内容不一致，请刷新核对。')
    if (old) prior.value = '本机留存的旧材料与本次记录相符。'
    canPin.value = !old
    compared.value = true
    verdict.value = result.status
  } catch (e) {
    verdict.value = '暂未通过本机核对'
    conflict.value = reason(e)
  }
}, 0)
function pin() {
  if (!canPin.value || !paper.value || !compared.value) return
  try {
    if (uni.getStorageSync(key())) {
      void update()
      return
    }
    uni.setStorageSync(key(), paper.value)
    canPin.value = false
    prior.value = '已留存。下次打开时自动核对，不会覆盖旧材料。'
  } catch {
    msg('存储空间不足，请手动导出。')
  }
}
function download() {
  const current = event.value
  const data = paper.value
  if (!data || !current) return
  // The WeChat sandbox overwrites a previous file if its path is reused.
  // Keep pre-draw evidence and each distinct result even after a promotion.
  const stage = current.beacon ? 'result-' + current.changes.length : 'roster'
  let suffix = ''
  try {
    const reader = proofReader()
    suffix = reader.sha(reader.utf8(data))
  } catch {
    // An older device must still be able to export without BigInt.
    suffix = 'copy-' + current.version + '-' + Date.now()
  }
  save(data, id + '-' + stage + '-' + suffix)
}
</script>
