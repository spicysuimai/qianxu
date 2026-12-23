"""从 metrics.csv 离线渲染分析页，无网络或外部字体。"""
from pathlib import Path
from decimal import Decimal, ROUND_HALF_UP
import csv
base=Path(__file__).resolve().parent
lookup={}
for row in csv.DictReader((base/'metrics.csv').open(encoding='utf-8')):
    lookup[row['case'],row['metric'],row['arm']]=row
def val(case,metric,arm='cycle_zero',field='mean'):
    return float(lookup[case,metric,arm][field])
def fmt(v,d=2):
    return format(Decimal(str(round(v,10))).quantize(Decimal(1).scaleb(-d),rounding=ROUND_HALF_UP),'f')
def number(case,m,a='cycle_zero',d=2):
    return fmt(val(case,m,a),d)
def interval(case,m,comp='focus8',d=2):
    return '［'+ '，'.join(fmt(val(case,m,field=k+'_'+comp),d) for k in ['lo','hi'])+'］'
def table(head,rs):
    return '<div class="scroll" tabindex="0"><table><thead><tr>'+''.join('<th>'+v+'</th>' for v in head.split('|'))+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+s+'</td>' for s in r)+'</tr>' for r in rs)+'</tbody></table></div>'
style="""
:root{color-scheme:light;--ink:#123739;--teal:#00695d;--m:#496864;--line:#d9e3db;--iv:#faf9f4}
*{box-sizing:border-box}
body{background:var(--iv);color:var(--ink);font:16px/1.85 "Microsoft YaHei","PingFang SC",sans-serif;margin:0;font-variant-numeric:tabular-nums}
header{color:#fffdf6;background:#103f3d;border-bottom:5px solid #d5a563}
.cap,main{width:min(100% - 64px,1040px);margin:auto}
.cap{padding:34px 0 38px}
.brand{display:flex;align-items:center;justify-content:space-between;color:#d1e5db;font:14px/1.5 "Microsoft YaHei",sans-serif;letter-spacing:.1em}
.brand b{font-weight:600;color:#fff8e7}.brand small{font-size:13px;letter-spacing:.04em}
h1,h2{font-family:"Noto Serif SC","SimSun",serif}h1{margin:25px 0 10px;font-size:clamp(29px,4.4vw,48px);line-height:1.35;letter-spacing:.035em}
.cap p{color:#dbece5;margin:6px 0 0;max-width:60em;line-height:1.9}.cap strong{color:#ffdb9f}
main{padding:30px 0 60px}a{color:var(--teal);text-underline-offset:4px}
h2{font-size:clamp(24px,3.2vw,32px);margin:40px 0 14px;line-height:1.4;padding-top:23px;border-top:1px solid #cddbd0}
h3{margin:25px 0 5px}p,li{max-width:62em}blockquote{margin:16px 0 22px;border-left:4px solid #96b6a8;padding:4px 16px;background:#e9f1ea;color:#3a5b56;font-size:14px}
blockquote p{margin:5px 0;max-width:none}.twins{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px}.chart{background:white;border:1px solid var(--line);border-radius:15px;padding:16px 23px 19px}
.chart h3{margin:0;font-size:19px}.hint{font-size:13px;color:var(--m);margin-top:1px}.group{margin-top:13px;font-size:14px;font-weight:bold;color:var(--ink)}
.row{display:grid;grid-template-columns:60px 1fr 64px;align-items:center;gap:9px;font-size:14px;line-height:1.98}
.row strong{text-align:right;font-family:Arial,sans-serif;font-size:15px}.track{background:#f0f3ef;border-radius:2px}
.bar{display:block;height:10px;border-radius:2px}.row:nth-of-type(odd){color:#324c4a}
section{scroll-margin:14px}.scroll{overflow-x:auto;border:1px solid var(--line);border-radius:10px;background:white;margin:16px 0 20px}
table{font-size:14px;width:100%;white-space:nowrap;border-collapse:collapse}th,td{text-align:right;padding:10px 10px;border-bottom:1px solid #e0e7e0}th{background:#e4eee6;font-weight:bold;color:#24544b}
tr:last-child td{border-bottom:0}th:first-child,td:first-child{text-align:left}tbody tr:nth-child(even){background:#f7f9f5}
strong{color:#03574d}ul{padding-left:20px}li{margin:10px 0}
@media(max-width:850px){.twins{grid-template-columns:1fr}.cap,main{width:calc(100% - 34px)}.cap{padding:22px 0}h1{font-size:clamp(24px,6.7vw,32px)}.brand small{font-size:10px}.brand{font-size:12px}.cap p{font-size:15px}.chart{padding:14px 16px}.row{grid-template-columns:56px 1fr 55px}th,td{padding:8px}.scroll{border-radius:6px}td:first-child,th:first-child{position:sticky;left:0;background:#edf3ec;max-width:135px;white-space:normal;min-width:95px}main{padding-top:20px}.hint{line-height:1.5}}
@media print{*{print-color-adjust:exact}body{font-size:11pt}.cap,main{width:100%}.scroll{overflow:visible}table{font-size:9pt;white-space:normal}th,td{padding:6px}h2,h3{break-after:avoid}tr,.chart{break-inside:avoid}.twins{grid-template-columns:1fr 1fr}.chart{padding:10px}header{background:white;color:var(--ink)}.cap p,.cap strong,.brand,.brand b{color:var(--ink)}}

.row{grid-template-columns:105px 1fr 67px}.chart .bar{height:12px}.row:last-child strong{color:#00695d}
.chart h3{font-size:18px}.brand b{letter-spacing:.04em}.scroll:focus{outline:2px solid var(--teal)}td:last-child{font-variant-numeric:tabular-nums}a{overflow-wrap:anywhere}
@media(max-width:510px){.row{grid-template-columns:100px 1fr 54px;gap:5px;font-size:13px}.chart{padding:14px}.row strong{font-size:14px}.brand{display:block}.brand small{display:block;margin-top:4px;font-size:12px}}
"""
page=['''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>签序 · 近期多次中签能让出多少机会</title><style>'''+style+'''</style>
<header><div class="cap"><div class="brand"><b>签序　／　公平性实验　03</b><small>2026.12.22　·　合成数据　·　focus8-v2</small></div>
<h1>100 人争 1 席，<span style="display:inline-block">谁能少等几场？</span></h1><p>把补偿来源扩展到近期多次中签者，并将补偿集中给近期零获席者。固定人群连续参加 200 场仍未中的比例从 <strong>13.35% 降到 10.45%</strong>。流动组的常驻者从 <strong>13.24% 降到 12.55%</strong>。<strong style="white-space:nowrap">新人首轮仍有 1%。</strong></p></div></header>
<main><div class="twins">''']
put=page.append
arms=['equal','focus8','short','half','cycle','cycle_zero']
names=['完全等权','旧版 · 上次','回看 20 次','回看 50 次','回看 100 次','新版 · 未中优先']
for case,title in [('fixed-100-1','固定组 · 全部 100 人'),('flow-100-1','流动组 · 20 名常驻者')]:
    put(f'<section class="chart"><h3>{title}</h3><div class="hint">200 场后仍未中比例　／　横轴由 0 到 15%</div>')
    for i,(arm,label) in enumerate(zip(arms,names)):
        v=val(case,'unserved-end',arm)
        color=['#839899','#bc8750','#80af9e','#65a695','#428e81','#00695d'][i]
        put(f'<div class="row"><span>{label}</span><div class="track"><i class="bar" style="width:{v/15*100:.3f}%;background:{color}"></i></div><strong>{fmt(v)}%</strong></div>')
    put('</section>')
put('''</div>
<p>两张图中标为“回看”的三行都保留上次获席者，再加入窗口内至少中过两次的人，同一人只分担一次。新版采用 100 次窗口，并让窗口内只中过一次、上次没中的人保持等权。每组 10,000 条配对路径。流动组每场换入 20 名新人，另有 20 名常驻者。</p>
<h2>01　机会从哪里来</h2>
<p>固定组第 101 场，新版平均有 26.25 名此前多次获席、本次额外加入分担的人，再加上第 100 场的获席者。每人最多从 1% 降到 0.76%。补偿只发给近 100 次未获席且已连续落空至少两次的人。没有足够需求就少扣，无人能分担就等权。</p>
<p>例如 10 人各让 0.24 个百分点，40 位同档申请者各多 0.06 个百分点。其余 50 人仍为 1%，总和恰好 100%。近期只中过一次的人即使后来连续落空数十次，也可能暂时无法获得补偿。</p>
<blockquote>在所有人等权、每场独立的参照情形，回看 w 次时，至少中两次的人数期望为 100 × [1 − 0.99<sup>w</sup> − 0.01w × 0.99<sup>w−1</sup>]。回看 10 次约 0.43 人，100 次约 26.42 人。这里包括上一场的获席者，和上文新版的额外分担人数口径不同。</blockquote>
<h2>02　已经连落空 100 场的人，还要等多久</h2>''')
cases=['fixed-100-1','flow-100-1']
groups=['固定','流动常驻']
rs=[]
for case,g in zip(cases,groups):
    for arm,l in [('equal','等权'),('focus8','旧版'),('cycle_zero','新版')]:
        rs.append([g+' · '+l,number(case,'unserved-half',arm)+'%',number(case,'misses-after-half',arm)+' 场',number(case,'unserved-after-half',arm)+'%',number(case,'atleast5-end',arm)+'%'])
put(table('人群与方案|前 100 场全未中|此后平均再落空|此后仍全未中|全部人中获席 ≥5 次',rs))
put('''<p>中间两列只看各方案前 100 场全未中的人。随后 100 场内，到首次获席前平均再落空的次数，固定组少 4.79 场，流动常驻者少 0.91 场。下一场就中记为 0，一直未中记为 100。末列回到全部被跟踪者，统计完整 200 场。</p>
<p>从首场开始跟踪所有人，同样把观察期末仍未中者记满 200 次，固定组平均首中前落空从 85.61 次降到 82.24 次，流动常驻者从 85.54 次降到 84.56 次。每个方案会产生不同的未中人群，以上均为分组均值，无法推断某个人提前了几场。</p>
<h2>03　名额比例换了，还管用吗</h2>
<p>本场等权机会不高于 10% 时，按本人同系列历史从近到远累计等权机会，达到一席即止，最多 100 次。若下一条会使总和超过 1，或该条的等权机会超过 10%，就在该条前停止。下表三个比例始终固定，分别回看 100、20、10 次，观察期均为回看长度的两倍。</p>''')
rs=[]
for n,k,t in [(100,1,200),(100,5,40),(50,5,20)]:
    for pref,g in zip(['fixed','flow'],groups):
        c=f'{pref}-{n}-{k}'
        m='unserved-end'
        rs.append([f'{n} 争 {k} · '+g,str(t)]+[number(c,m,a)+'%' for a in ['equal','focus8','cycle_zero']]+[fmt(val(c,m,field='vs_focus8')),interval(c,m)])
put(table('人群|场次|等权未中|旧版未中|新版未中|差值|95% 配对区间',rs))
put('''<p class="hint">未中指观察期内一次也没中。差值按新版减旧版计算，单位为百分点。流动组只在 20% 常驻者中计算，离场者无完整观察期。场次不同，不能直接横向解释为某一比例必然更优。</p>
<h2>04　逐位新人的机会有没有减少</h2>
<p>按定义，新人不申请也不分担。先固定其概率为 k/n，后续只在老参与者之间等额转移。每票占据长度与概率成正比的区间，均匀起点每隔一个单位取一票，恰好选 k 人。给定本场有效名单和此前历史，每位新人被选中的概率仍精确为 k/n。</p>''')
rs=[]
for n,k,t in [(100,1,200),(100,5,40),(50,5,20)]:
    c=f'flow-{n}-{k}'
    total=(t-1)*(n//5)*10000
    rs.append([f'{n} 争 {k}',str(k*100//n)+'%',f'{total:,}',f"{round(val(c,'newcomer-count')*10000):,}"]+[number(c,'newcomer-rate',a,5)+'%' for a in ['equal','cycle_zero']]+[interval(c,'newcomer-rate','equal',5)])
put(table('流动组|理论概率|换入新人票次|新版获席|等权实测|新版实测|差值 95% 区间',rs))
put('''<p class="hint">排除首次开场，分母为每个方案的后续换入票次。差值单位为百分点，比较新版和等权。实测比例有随机波动。精确保护来自抽前概率，不能用实测相近代替证明。首轮机会和日后候补递补分开。</p>
<h2>05　如何解读和复算</h2>
<ul><li>六组各 10,000 条配对路径。相同随机输入与换人计划，六种方案各自结算，不重用其他版本的获席历史。所有人从空历史开始。模拟没有弃权、递补、虚假身份或策略性退场。</li>
<li>按整条路径聚类，以配对差均值加减 1.96 倍标准误构造近似 95% 区间。数据也用于选择方案，区间未做多重比较校正。没有验证真实用户行为、变额场长期效果或 10% 分界是否最优。</li>
<li>两条对照轨迹逐位匹配旧档。独立重放抽查 9,360 份获席名单共 900,000 票次，98,100 张新人票概率均为 k/n。完整候补顺序未在此重放。</li></ul>
<p>多轮获益思路参考 <a href="https://arxiv.org/abs/2310.08881">Fikioris 等的动态公平分配研究</a>。<a href="https://arxiv.org/pdf/2103.05827#page=18">Heidari 等第 18 页</a>讨论历史补偿与新人参与。具体窗口、上限和分档由本项目设定。</p>
<p><a href="README.md">复现说明</a>　·　<a href="metrics.csv">全量指标 CSV</a>　·　<a href="audit.txt">独立复核记录</a>　·　<a href="../../openspec/changes/build-verifiable-campus-draw/签序开发手册.html#lab">规则与文献</a></p></main></html>''')
(base/'实验报告.html').write_bytes(('\n'.join(page)+'\n').encode('utf-8'))