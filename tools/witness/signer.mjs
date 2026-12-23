import { examine } from './review.mjs'
import { validateSignature } from '../verify/verify.mjs'
import { verifyQuicknet } from '../verify/quicknet.mjs'
import { random } from '../../ceremony/vault.mjs'
import { check, hash, same, isTime } from '../../server/proof-core.mjs'

export const checklist = [
  '已从站外渠道核对唯一资源、身份、四名见证人、配置和工具指纹',
  '已核对资格结论、历史批次、本人授权及每一份异议处理记录',
  '已逐票核对截止名单、档位、首轮分数和实际名额',
  '已核对未来轮、见证截止，保管好加密原文且不会提前公布',
]
export class Witness {
  constructor(db, key, clock = Date.now) {
    check(/^w[1-4]$/.test(key.card.role), '必须使用专属见证密钥')
    this.db = db
    this.key = key
    this.clock = clock
  }
  async review(packet, anchors) {
    const view = await examine(packet, this.key, anchors)
    const now = this.clock(),
      previous = this.db.get('lock/' + view.rid)
    check(
      !previous || (previous.C === view.C && previous.T === view.T),
      '见证端已锁定同一资源的不同稿件，拒绝签认'
    )
    return { ...view, now, canSign: now >= view.lockedAt && now <= view.bind, locked: !!previous, checklist }
  }
  async sign(packet, anchors, confirmation, channel) {
    const view = await this.review(packet, anchors)
    const { rid, C, T, role, lockedAt, bind, canSign } = view
    check(canSign, '未到签认时间或签认已截止')
    check(
      confirmation?.suffix === C.slice(-8) && same(confirmation?.checks, [true, true, true, true]),
      '请完整核对四项内容并输入本稿封存承诺末八位'
    )
    const nonce = random()
    const attestation = await channel.statusNonce(rid, { role, nonce, C })
    check(Array.isArray(attestation) && attestation.length === 2, '公告簿未确认唯一稿件')
    const [message, proof] = attestation
    validateSignature(packet.trust.keys, 'board', message, proof)
    check(
      isTime(message[6]) &&
        message[6] >= lockedAt &&
        message[6] <= bind &&
        same(message, ['qx/nonce/2', rid, T, C, role, nonce, message[6], hash(packet.lock)]),
      '公告簿挑战不是本次请求'
    )
    // A separate durable transaction precedes signing. On process loss a retry
    // may finish the identical C. A restored copy still needs a fresh board lock.
    this.db.write(this.clock, (at) => {
      check(
        at >= lockedAt && at <= bind && Math.abs(at - message[6]) <= 15000,
        '签认超时或设备时钟偏差超过 15 秒'
      )
      const existing = this.db.get('lock/' + rid)
      if (existing) check(existing.C === C && existing.T === T, '本机拒签异稿')
      else
        this.db.add('lock/' + rid, {
          C,
          T,
          role,
          at,
          encrypted: packet.encrypted,
          round: view.round,
          targetAt: view.targetAt,
          S: view.S,
          receipt: attestation,
        })
    })
    return this.db.write(this.clock, (at) => {
      const lock = this.db.get('lock/' + rid)
      check(lock?.C === C && lock.T === T && at <= bind, '未锁稿或已错过签认时间')
      const key = 'signed/' + rid
      if (this.db.has(key)) return this.db.get(key)
      const signature = this.key.attest(['qx/witness/2', rid, C])
      return this.db.add(key, { rid, C, signature })
    })
  }
  async reveal(rid, beacon) {
    const state = this.db.get('lock/' + rid)
    check(
      state && this.db.has('signed/' + rid) && this.clock() >= state.targetAt,
      '本机未签认或预定信标尚未到达'
    )
    const { version, ...proof } = beacon
    check(version === 2, '缺原轮信标文件')
    verifyQuicknet(state.round, proof)
    const { seed } = await this.key.open(state.encrypted, [rid, state.T, state.C, state.role])
    check(hash(['qx/seed/2', rid, seed]) === state.S, '托管原文校验失败')
    return { version: 2, rid, C: state.C, seed }
  }
}
