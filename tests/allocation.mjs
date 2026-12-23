import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { tierFor, probabilities, allocate } from '../domain/allocation.mjs'
// Only tests use the verifier. Neither implementation imports the other.
import { allocate as independentDraw } from '../tools/verify/order.mjs'

const key = '0'.repeat(64)
const id = index => 'QX-' + String(index + 1).padStart(3, '0')
const tickets = tiers => tiers.map((tier, i) => ({ticketId:id(i), tier}))
const sample = (tiers, seats = 1, mode = 'care') => ({tickets:tickets(tiers), seats, mode, key})
const past = (length, wonAt = [], n = 100, seats = 1) =>
  Array.from({length}, (_, i) => ({n, seats, won:wonAt.includes(length - i)}))
const tier = (history, n = 100, seats = 1, mode = 'care') => tierFor({history, n, seats, mode})
const hash = arr => crypto.createHash('sha256').update(JSON.stringify(arr)).digest('hex')
const repeated = (n, tier) => Array(n).fill(tier)

test('分档先看身份和模式，稀缺和常规分支使用最终有效人数', () => {
  assert.equal(tier([]), 'N')
  assert.equal(tier(past(1,[1],1), 5, 10), 'R')
  assert.equal(tier(past(100,[1,2,3]), 100, 1, 'equal'), 'E')
  assert.equal(tier(past(11,[2,10,11],10), 50, 5), 'M')
  assert.equal(tier(past(11,[2,10,11],10), 49, 5), 'L1')
  assert.equal(tier(past(6,[],9), 10), 'L3') // current rare draw, empty history window
  assert.equal(tier(past(6,[],9), 9), 'L6')
  assert.equal(tier(past(1,[1],9), 10), 'R')
  assert.deepEqual([1,2,3,4,5,6,7].map(x => tier(past(x),3)),
    ['L1','L2','L3','L4','L5','L6','L6'])
})

test('从最近到最远，R 优先于 M，M 优先于 S；完整与半窗边界均含等号', () => {
  for (const w of [100,20,10]) {
    const at = (...wins) => tier(past(w + 1, wins, w))
    assert.equal(at(1,2),'R')
    assert.equal(at(2,w),'M')
    assert.equal(at(w-1,w),'M')
    assert.equal(at(2,w + 1),'S')
    assert.equal(at(w/2),'S')
    assert.equal(at(w/2 + 1),'P')
    assert.equal(at(w),'P')
    assert.equal(at(w+1),'L6')
  }
  assert.equal(tier(past(100,[100],200)), 'S') // 100/200 is still in half
  assert.equal(tier(past(101,[101],200)), 'L6') // hard limit 100 appearances
  assert.equal(tier(past(101,[50,101],200)), 'S')
  assert.equal(tier(past(100,[1,3],200)), 'R')
})

test('按每场实际机会累计，既不跳过超限场也不按记录条数平分', () => {
  function history(percent, wins) {
    return percent.map((seats,i) => ({n:100,seats,won:wins.includes(i+1)})).reverse()
  }
  assert.equal(tier(history([10,10,10,10,6,5,1],[6])), 'P')
  assert.equal(tier(history([10,10,10,10,6,4,1],[6])), 'S')
  assert.equal(tier(history([10,10,11,2,2],[2,4,5])), 'S')
  assert.equal(tier(history([10,10,11,2,2],[4,5])), 'L3')
  assert.equal(tier(history([...Array(9).fill(10),9,2,1],[2,12])), 'S')
  assert.equal(tier(history([...Array(9).fill(10),9,1,1],[2,11])), 'M')
  // A floating-point sum of ten 1/20 terms can be just below the exact boundary.
  assert.equal(tier(past(10,[],20)), 'L6')
  assert.equal(tier(past(50,[],259)), 'L3')
  assert.equal(tier(past(65,[],259)), 'L4')
  assert.deepEqual([1,2,3,6,24,25,49,50,101].map(x => tier(past(x))),
    ['L1','L2','L3','L3','L3','L4','L4','L6','L6'])
  assert.deepEqual([1,2,3,4,5,6].map(x => tier(past(x,[],10))),
    ['L1','L2','L3','L4','L5','L6'])
})

test('缺失、矛盾和格式错误的历史不能按新人处理，旧记录也须核对', () => {
  for (const history of [undefined,null,'',{},new Array(1),[null],[{}],
    [{n:1,seats:2,won:false}], [{n:10,seats:1}], [{n:10,seats:1,won:0}],
    [{n:100,seats:1,won:false,score:1}], [undefined,...past(101,[1])]]) {
    assert.throws(() => tier(history))
    assert.throws(() => tier(history, 100, 1, 'equal'))
  }
  for (const invalid of [0,-1,301,1.5,NaN,Infinity,'1',false,null]) {
    assert.throws(() => tier([],invalid))
    assert.throws(() => tier([],100,invalid))
    assert.throws(() => tier([{seats:invalid,n:100,won:true}]))
    assert.throws(() => tier([{seats:1,n:invalid,won:true}]))
    assert.throws(() => allocate(sample(['R'],invalid)))
  }
  assert.throws(() => tier([],100,1,'CARE'))
})

test('封存名单只接受合法档位、票号、模式与唯一的 32 字节抽取键', () => {
  for (const bad of ['','a'.repeat(63),'a'.repeat(65),'A'.repeat(64),'g'.repeat(64),
    key+'\n',null,12,undefined]) assert.throws(() => allocate({...sample(['N']),key:bad}))
  for (const bad of ['E','M','S','P','L0','L7','n','R ',1,null]) {
    assert.throws(() => allocate(sample([bad])))
    assert.throws(() => probabilities(sample([bad])))
  }
  for (const bad of ['QX-000','QX-301','QX-01','QX-001 ','qx-001','QX-001\n',1,null]) {
    assert.throws(() => allocate({...sample([]), tickets:[{ticketId:bad,tier:'N'}]}))
  }
  for (const pool of [null,{},new Array(3),tickets(repeated(301,'N')),
    [{ticketId:id(0),tier:'N',probability:1}], [...tickets(['N']),...tickets(['R'])]]) {
    assert.throws(() => allocate({...sample([]), tickets:pool}))
  }
  assert.throws(() => allocate(sample(['N'],1,'equal')))
  assert.throws(() => probabilities(sample([],1,'other')))
})

test('空池返回完整空回放，单票和超额名额的最简概率为 1/1', () => {
  for (const mode of ['equal','care']) {
    assert.deepEqual(probabilities(sample([],1,mode)),{})
    assert.deepEqual(allocate(sample([],1,mode)),{
      order:[], D:'1', U:'0', pool:[], intervals:[], points:[],
      swaps:{pool:[],win:[],wait:[]},rejects:{pool:0,offset:0,win:0,wait:0}
    })
  }
  const single=allocate(sample(['N']))
  assert.deepEqual(single.intervals,[
    {ticketId:id(0),tier:'N',fraction:'1/1',width:'1',left:'0',right:'1',point:'0'}
  ])
  const all=allocate(sample(['R','L2','N'],300))
  assert.deepEqual(all.points,['0','1','2'])
  assert.ok(all.intervals.every(x => x.fraction==='1/1' && x.width==='1'))
  assert.equal(all.swaps.win.length,2)
  assert.deepEqual(all.swaps.wait,[])
})

test('有余量、无来源、无申请与近全中均按精确分数处理', () => {
  const input = sample(['R','R','N','N','L2','L3'],2)
  const values=probabilities(input)
  for (const [i, expected] of [179/600,179/600,1/3,1/3,53/150,23/60].entries()) {
    assert.equal(values[id(i)],expected)
  }
  for (const list of [['N','L2','L6'],['N','R','L1']]) {
    assert.ok(allocate(sample(list)).intervals.every(row=>row.fraction==='1/3'))
  }
  const fixed=allocate(sample([...repeated(10,'N'),...repeated(10,'R'),...repeated(10,'L4')],10))
  assert.equal(fixed.D,'75')
  for (const row of fixed.intervals) assert.equal(row.width,{N:'25',R:'19',L4:'31'}[row.tier])
  const crowded=probabilities(sample([...repeated(93,'N'),...repeated(6,'R'),'L6'],99))
  assert.equal(crowded[id(0)],.99)
  assert.equal(crowded[id(94)],.9891)
  assert.equal(crowded[id(99)],.9954)
})

test('100 争 1 的半窗断言，名单顺序不影响精确回放', () => {
  const input=sample([...repeated(94,'N'),'R','M','S','P','L1','L6'])
  input.tickets.forEach(Object.freeze)
  Object.freeze(input.tickets)
  const result=allocate(input)
  assert.equal(result.D,'2500')
  assert.deepEqual(result,allocate({...input,tickets:input.tickets.toReversed()}))
  const pr=probabilities(input)
  for (const row of result.intervals) {
    const expected = ['R','M','S'].includes(row.tier) ? 19 : row.tier==='L6' ? 43 : 25
    assert.equal(row.width, String(expected))
    assert.equal(pr[row.ticketId], expected/2500)
    assert.equal(row.fraction, expected===25 ? '1/100' : expected+'/2500')
  }
  assert.throws(() => allocate({...input,seats:11}))
})

test('三票手算逐一起点覆盖，紧邻接缝的两个起点对应不同末席，原位交换留痕', t => {
  for (const [hex,offset,second] of [['8e',21,1],['18',22,2]]) {
    const draw=allocate({...sample(['N','R','L4'],2),key:hex.padStart(64,'0')})
    assert.deepEqual(draw.swaps.pool,[{i:2,j:2},{i:1,j:1}])
    assert.equal(draw.D,'75')
    assert.equal(draw.U,String(offset))
    assert.deepEqual(draw.points,[String(offset),String(offset+75)])
    assert.deepEqual(draw.intervals.map(row=>[row.left,row.right]),[['0','50'],['50','97'],['97','150']])
    assert.deepEqual(draw.order.slice(0,2).sort(),[id(0),id(second)])
    assert.equal(draw.intervals[second].point,String(offset+75))
    assert.equal(draw.intervals[3-second].point,null)
  }
  // Feed each possible starting point exactly once, keeping the ticket order fixed.
  // Scoped to this test. The regular draw API never accepts a caller-specified offset.
  let origin = 0
  const wins = [0, 0, 0]
  t.mock.method(crypto, 'createHash', () => ({
    update(message) {
      const [, , purpose, step] = JSON.parse(message)
      const word = purpose === 'pool' ? 2 - step : purpose === 'offset' ? origin : 0
      return { digest: () => word.toString(16).padStart(64, '0') }
    }
  }))
  for (; origin < 75; origin++) {
    const draw = allocate(sample(['N', 'R', 'L4'], 2))
    assert.equal(draw.U, String(origin))
    assert.deepEqual(draw.pool, [id(0),id(1),id(2)])
    const chosen = draw.order.slice(0,2).sort()
    const expected = origin < 22 ? [id(0),id(1)] : origin < 50 ? [id(0),id(2)] : [id(1),id(2)]
    assert.deepEqual(chosen, expected)
    for (let i = 0; i < 3; i++) if (chosen.includes(id(i))) wins[i]++
  }
  assert.deepEqual(wins, [50,47,53])
})

test('拒绝不足一组的尾部，在相同用途和步骤下重试，m=1 不读随机输入', t => {
  // Synthetic 256-bit words, scoped to this one test. Never injected by the API.
  const calls=[]
  t.mock.method(crypto,'createHash',algorithm=>{
    assert.equal(algorithm,'sha256')
    return {update(message) {
      const [tag, k, purpose, step, attempt] = JSON.parse(message)
      assert.equal(tag,'qx/rng/3')
      assert.equal(k,key)
      calls.push([purpose,step,attempt])
      const reject = step===0 && attempt===0
      const m = purpose==='pool' ? 10 : purpose==='offset' ? 10 : purpose==='win' ? 3 : 7
      const x = reject ? ((1n<<256n)/BigInt(m))*BigInt(m) : 9n
      return {digest:()=>x.toString(16).padStart(64,'0')}
    }}
  })
  const out=allocate(sample(repeated(10,'E'),3,'equal'))
  assert.equal(out.U,'9')
  assert.deepEqual(out.rejects,{pool:1,offset:1,win:1,wait:1})
  assert.equal(calls.length,9+1+2+6+4)
  calls.length=0
  allocate(sample(['E'],1,'equal'))
  assert.deepEqual(calls,[])
})

function assertReplay(input) {
  const actual = allocate(input)
  assert.deepEqual(actual,independentDraw(input))
  const ids=input.tickets.map(x=>x.ticketId).sort()
  const k=Math.min(input.seats,ids.length),D=BigInt(actual.D)
  assert.deepEqual(actual.order.toSorted(),ids)
  assert.equal(actual.points.length,k)
  assert.deepEqual(actual.pool,actual.intervals.map(x=>x.ticketId))
  assert.deepEqual(actual.points,Array.from({length:k},(_,i)=>String(BigInt(actual.U)+D*BigInt(i))))
  let cursor=0n
  const projected=probabilities(input)
  for (const row of actual.intervals) {
    const [a,b]=row.fraction.split('/').map(BigInt)
    assert.equal(projected[row.ticketId],Number(a)/Number(b))
    assert.equal(BigInt(row.width)*b,a*D)
    assert.equal(BigInt(row.left),cursor)
    cursor += BigInt(row.width)
    assert.equal(BigInt(row.right),cursor)
    assert.equal(row.point!==null,actual.order.indexOf(row.ticketId)<k)
    if(row.point!==null) assert.ok(BigInt(row.left)<=BigInt(row.point) && BigInt(row.point)<cursor)
    assert.ok(a<=b && a*100n*BigInt(ids.length)>=76n*b*BigInt(k))
    if(row.tier==='N') assert.equal(a*BigInt(ids.length),b*BigInt(k))
  }
  assert.equal(cursor, BigInt(k)*D)
  return actual
}

test('独立验证端的七份封存样例逐字段互操作', () => {
  const read = name => JSON.parse(readFileSync(new URL('../tools/verify/fixtures/'+name+'.json',import.meta.url),'utf8'))
  const expected=read('expected')
  for(const name of ['empty','one','all','equal','care','rare','maximum']) {
    const {receipt:{M,R}}=read(name)
    const input={tickets:M.map(([ticketId,tier])=>({ticketId,tier})),seats:R[5],mode:R[6],key:expected[name].K}
    const trace=assertReplay(input)
    for(const k of ['D','U','order']) assert.deepEqual(trace[k],expected[name][k])
  }
})

test('跨档位、稀缺门槛与最大容量的合成样例均与独立端一致', () => {
  for(const n of [3,9,10,11,29,30,49,50,99,100,101,199,299,300]) {
    for(const seats of new Set([1,Math.max(1,Math.floor(n/10)),Math.floor(n/10)+1,Math.floor(n/3),n-1,n,300])) {
      const grades=['N','R','L1','L2','L3','L4','L5','L6']
      if(10*seats<=n) grades.push('S','M','P')
      const tiers=Array.from({length:n},(_,i)=>grades[(i*7+n)%grades.length])
      const input={...sample(tiers,seats),key:hash(['synthetic',n,seats])}
      assertReplay(input)
    }
  }
})

test('复现静态 30 人争 10 席的万轮有序名单，包括 20 个候补位置', () => {
  // experiments/focus8-ratios/raw/static-30-10.npz: order[:,0,1,:] as uint8.
  const input=sample(Array.from({length:30},(_,i)=>['N','R','L4'][i%3]),10)
  const digest=crypto.createHash('sha256')
  const hits=[0,0,0]
  for(let i=0;i<10000;i++) {
    const K=hash(['qx/ratio/1','static-30-10',i,1])
    const {order}=allocate({...input,key:K})
    const positions=order.map(x=>Number(x.slice(3)))
    for(const pos of positions.slice(0,10)) hits[(pos-1)%3]++
    digest.update(Buffer.from(positions))
  }
  assert.deepEqual(hits,[33324,25041,41635])
  assert.equal(digest.digest('hex'),'9d23d61a6b54b5d9083b9953a6d111cbfa14212638d6af49acf47e3d0d9a3428')
})

// These digests were read from the independent, pre-existing Python archives.
// experiments/dmmf-flow/{name}.npz: winners[17,:,5,:] as uint8 in round order.
const paths=[
  ['fixed-100-1',100,0,'cd1f0825f2c1312122cb61b1fb86e0bac7ea7d63c04614eb8d21b553f366bef7'],
  ['flow-100-1',20,20,'e460e07ba0aa0b9d51876bb6d513461ec4263f154befba28e72dceddc61b6346'],
  ['flow-100-5',20,20,'77cbd93e2cfade8f3aa36504364339fc9458a22fd84f3f8cd2931e9c6c6c2a98'],
  ['flow-50-5',10,10,'c2a2699a45a26249d621be4003a29ee85b06db212d37d87bcabbc03a1fafe9a7'],
  ['slow-100-1',20,5,'e867b847f25a953e9b04a502c7625ba1cf35882999d090235d33237e7684d4e5'],
  ['fast-100-1',20,40,'e6464d00dbb02e08cc3bd26fc788a6e76826f65ffd5713b6eddd1819793ad3b5'],
  ['open-100-1',0,20,'c27d195f2ccecb4dd61bb7116db27ae6918bec4fd46b29e60959353d38c4107d'],
  ['check-100-1',20,20,'834d010b67007fada2295cd3373626d53add1ec4bceada6d0a24fd5613e033e8']
]

function arrivals(name,t,n,core,m) {
  if(!m || t===1) return []
  const key=hash(['qx/ratio-move/1',name,17,t])
  const slots=Array.from({length:n-core},(_,i)=>core+i)
  for(let end=slots.length-1;end>0;--end) {
    const step=slots.length-1-end, span=BigInt(end+1)
    const word=BigInt('0x'+hash(['qx/rng/3',key,'turnover',step,0]))
    // None of the archived turnover draws on these paths exhausted attempt 0.
    assert.ok(word < ((1n<<256n)/span)*span)
    const index=Number(word%span)
    ;[slots[end],slots[index]]=[slots[index],slots[end]]
  }
  return slots.slice(0,m)
}

for (const [name,core,m,expected] of paths) {
  test('逐人结算与实验归档一致 · '+name, () => {
    const [n,seats]=name.split('-').slice(1).map(Number)
    const history=Array.from({length:n},()=>[])
    const positions=[]
    for(let t=1;t<=2*n/seats;++t) {
      for(const j of arrivals(name,t,n,core,m)) history[j]=[]
      const tiers=history.map(rows=>tier(rows,n,seats))
      const input={...sample(tiers,seats),key:hash(['qx/ratio/1',name,17,t])}
      const {order}=allocate(input)
      const winners=order.slice(0,seats).map(x=>Number(x.slice(3)))
      positions.push(...winners)
      history.forEach((rows,i)=>rows.push({n,seats,won:winners.includes(i+1)}))
    }
    assert.equal(crypto.createHash('sha256').update(Buffer.from(positions)).digest('hex'),expected)
  })
}