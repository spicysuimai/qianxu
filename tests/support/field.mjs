import { join } from 'node:path'
import { mkdtempSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createVault, random } from '../../ceremony/vault.mjs'
import { Books } from '../../ceremony/db.mjs'
import { roles } from '../../ceremony/chain.mjs'
import { admit, makePolicy, approve } from '../../ceremony/policy.mjs'
import { hash } from '../../server/proof-core.mjs'
import { Board } from '../../ceremony/board.mjs'
import { Registrar, codeHash } from '../../ceremony/registry.mjs'
import { Witness } from '../../tools/witness/signer.mjs'
export const genesis = 1692803367000
export const defaults = (base, env = 'demo') => ({
  title: '蓝晒课 · 公开见证',
  site: '测试工坊 · 102',
  unit: 'studio',
  slot: 'winter-morning',
  purpose: '课堂票务',
  eligibility: '仅允许在册测试成员报名',
  cover: 'fern',
  seats: 2,
  series: 'autumn',
  mode: 'care',
  open: base + 5000,
  close: base + 25000,
  review: base + 35000,
  bind: base + 65000,
  plan: base + (env === 'live' ? 366000 : 96000),
  settle: base + 450000,
  start: base + 580000,
})
export function field({
  env = 'demo',
  base = genesis + 5000000,
  mandate = {},
  origins = env === 'live'
    ? { registry: 'https://r.example.org', board: 'https://b.example.org' }
    : { registry: 'http://127.0.0.1:4323', board: 'http://127.0.0.1:4324' },
  people = 5,
  realTime = false,
  root = mkdtempSync(join(tmpdir(), 'qx-field-')),
} = {}) {
  let time = base
  const clock = realTime ? Date.now : () => time
  const keys = {},
    db = {},
    passwords = {},
    users = [],
    nodes = {}
  for (const role of env === 'live' ? [...roles, 'authority'] : roles) {
    const dir = join(root, role)
    const password = random()
    passwords[role] = password
    keys[role] = createVault(dir, { env, holder: 'test-' + role, role }, password)
    db[role] = new Books(dir, keys[role].card, { init: true })
    const Ctor =
      role === 'board' ? Board : role === 'registry' ? Registrar : role === 'authority' ? null : Witness
    if (Ctor) nodes[role] = new Ctor(db[role], keys[role], clock)
  }
  const { registry, board } = nodes
  const cards = roles.map((k) => keys[k].card)
  const admin = random()
  const accounts = [{ subject: 'owner', role: 'host', credential: codeHash(admin) }]
  for (let i = 0; i < people; i++) {
    const token = random()
    users.push(token)
    accounts.push({ subject: 'member-' + i, role: 'student', credential: codeHash(token) })
  }
  function approveOne(m, at = clock()) {
    const policy = makePolicy({ env, cards, origins, mandate: m, validFrom: at })
    const { rid } = policy.trust
    const anchors = { fingerprint: hash(policy.trust), rid }
    if (env === 'live') {
      anchors.approval = approve(keys.authority, policy, random(), at)
      anchors.authorityKey = keys.authority.card.key
    }
    for (const role of ['registry', 'board']) admit(db[role], keys[role].card, policy, anchors, at)
    return { policy, anchors, rid, m }
  }
  const initial = approveOne({ ...defaults(base, env), ...mandate })
  const { rid, m, anchors } = initial
  const register = (room = rid, items = accounts) => {
    const o = registry.provision(room, items)
    registry.opened(room, board.register(room, o))
  }
  const act = (code, action = 'join', note = '', room = rid) => {
    const challenge = registry.challenge(room, code, action, note)
    return registry.confirm(room, code, challenge.nonce)
  }
  const lock = (room = rid) => {
    const packet = registry.draft(room),
      lock = board.reserve(room, packet)
    registry.reserved(room, lock)
    return packet
  }
  async function endorse(role, submit = true) {
    const packet = await registry.packet(rid, role)
    const view = await nodes[role].review(packet, anchors)
    const endorsement = await nodes[role].sign(
      packet,
      anchors,
      { suffix: view.C.slice(-8), checks: [true, true, true, true] },
      board
    )
    if (submit) board.witness(rid, endorsement)
    return endorsement
  }
  return {
    root,
    nodes,
    keys,
    db,
    clock,
    users,
    admin,
    accounts,
    cards,
    origins,
    passwords,
    ...initial,
    register,
    act,
    approveOne,
    lock,
    endorse,
    set(t) {
      if (realTime) throw Error('禁止快进')
      time = t
    },
    close() {
      for (const d of Object.values(db)) d.close()
    },
  }
}
