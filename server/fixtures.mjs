import { HOUR, MINUTE, DAY } from './store.mjs'

// Curated events are ordinary demo ceremonies. Winner names, order and seeds
// are never prescribed. Each persisted data directory gets one first run.
const catalog = [
  ['BLUE01','蓝晒工作坊','fern','芙蓉湖畔 · 艺术工坊 102','用蕨叶、玻璃与日光留下一张普鲁士蓝的校园植物标本。提供全部材料，欢迎第一次接触蓝晒的同学。','equal',10,29,'open',16],
  ['WOOD02','冬日木刻藏书票','print','艺术学院 · 版画教室','从一张小稿出发，刻下自己的阅读印记。临摹、刻版、上墨与手工拓印，纸张和工具由工坊备齐。','care',6,23,'open',20],
  ['SEA003','海岸声音采集计划','sea','白城沙滩 · 木栈道入口','跟随海岸线记录潮水与城市的声音。请携带耳机与充满电的手机，集合后分组出发。','equal',8,14,'open',32],
  ['LEAF04','蕨类标本夜谈','fern','生命科学学院 · 标本室','夜色降临后打开植物标本柜，观察孢子囊群，在纸上记录叶脉的分叉。','care',3,35,'sealed',6],
  ['INK005','活字与纸的下午','print','图书馆 · 古籍修复室','用活字排出一行短诗，试印在不同纤维的纸张上。请按票根提示到场。','equal',10,30,'drawn',-3],
  ['WAVE06','日落观潮手记','sea','演武大桥 · 观景平台','以速写与文字记录傍晚潮汐，为自然观察手册补上最后一页。','care',4,18,'drawn',-6],
  ['BOOK07','旧书装帧小组','print','图书馆 · 研修室 3','沿折痕穿针，给一小叠旧书页装上新的封面。','equal',8,12,'closed',-48],
  ['PINE08','松针植物拓印','fern','植物园 · 研习教室','收集不同季节的枝叶纹理，拓出掌心大小的图谱。','equal',12,9,'closed',-72]
]

function history(db, series, count) {
  function fill(actor, wins) {
    for (let i=0;i<wins.length;i++) {
      db.run('INSERT INTO history VALUES (?,?,?,?,?,?)',series,actor,'sample-'+i,50,5,Number(wins[i]))
    }
  }
  const records = [[],[1],[0],[0,0],[0,0,0,0],[1,0,0],[1,1,0],[1,0,0,0,0,0],[0,0,0,0,0,0]]
  for (let i=1;i<=count;i++) fill('sim-'+i, records[i % records.length])
  fill('student',[0,0,0,0])
  fill('peer',[1,0,0])
}

export function seedExamples(app, now) {
  for (const [id,title,cover,location,description,mode,seats,count,stage,delay] of catalog) {
    const past = stage === 'closed'
    const drawn = stage === 'drawn' || past
    const clock = now + delay * HOUR
    const close = stage === 'open' ? clock : drawn ? clock - HOUR : now - 10*MINUTE
    const plan = stage === 'open' ? clock + HOUR : clock
    const settle = past ? plan + HOUR : plan + DAY
    const start = settle + 2*HOUR
    const open = Math.min(now - 30*MINUTE,close - HOUR)
    const e = app.publish({title,cover,mode,location,description,seats,close,plan,settle,start},open,{
      id, history:mode === 'care' ? (db,series)=>history(db,series,count) : undefined
    })
    e.fixture = true
    const includePerson = stage !== 'open'
    const first = Math.min(16,count - (includePerson ? 1 : 0))
    app.fill(e,first,open + MINUTE)
    if (includePerson) app.enroll(e,'student','join',open + 2*MINUTE)
    if (e.count < count) app.fill(e,count-e.count,open + 3*MINUTE)
    app.db.save(e)
    if (stage !== 'open') app.tick(e,e.review)
    if (drawn) app.tick(e,e.targetAt)
    if (past) app.tick(e,e.settle)
  }
}
