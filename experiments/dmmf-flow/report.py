"""Render the offline, fully local decision report from the checked metrics."""
from pathlib import Path
import csv
from decimal import Decimal, ROUND_HALF_UP
import json

base=Path(__file__).resolve().parent
records={}
with (base/'metrics.csv').open(encoding='utf-8') as f:
    for r in csv.DictReader(f):
        records[r['case'],r['metric'],r['arm']]=r
assert len(records)==973
cases={'check-100-1':'100 争 1 · 独立复测','flow-100-1':'100 争 1 · 主样本',
       'fixed-100-1':'100 争 1 · 全员固定','slow-100-1':'100 争 1 · 每场换 5 人',
       'fast-100-1':'100 争 1 · 每场换 40 人','open-100-1':'100 争 1 · 无常驻',
       'flow-100-5':'100 争 5 · 每场换 20 人','flow-50-5':'50 争 5 · 每场换 10 人'}
labels={'equal':'等权','v2':'历史版 v2','priority':'仅限分','early':'早期分担',
        'balance':'早期分担与限分','near':'半窗 v3','wide':'全窗分担'}
rates={
 'core-blank-end':('常驻者全程未中','%',4),
 'core-misses-end':('常驻者首次中签前平均未中次数','次',3),
 'core-misses-after-half':('前半程未中者后半程平均再落空次数','次',3),
 'core-blank-after-half':('前半程未中者后半程仍未中','%',4),
 'core-mean-end':('常驻者人均获席','席',4),
 'core-five-end':('常驻者至少中五次','%',4),
 'entry-observed':('换入者观察期至少中一次','%',5),
 'new':('换入者首场中签率','%',5),
 'entry-5':('换入者前 5 场至少中一次','%',5),
 'entry-10':('换入者前 10 场至少中一次','%',5),
 'entry-20':('换入者前 20 场至少中一次','%',5),
 'entry-all-seats':('每路径换入者总获席','席',4),
 'entry-repeat-seats':('每路径换入者重复获席','席',4)}
CHECK='check-100-1'
MAIN='flow-100-1'
def num(v,d=4,signed=False):
    x=Decimal(str(round(float(v),10))).quantize(Decimal(1).scaleb(-d),rounding=ROUND_HALF_UP)
    return (('+' if x>0 and signed else '')+format(abs(x) if not x else x,'f')).replace('-','−')
def val(c,m,a='near',column='mean'):
    return records[c,m,a][column]
def show(c,m,a='near',d=None):
    return num(val(c,m,a),rates[m][2] if d is None else d)+rates[m][1]
def delta(c,m,a='near',d=None,ref='v2'):
    return num(val(c,m,a,'vs_'+ref),rates[m][2] if d is None else d,True)
def ci(c,m,a='near',d=None,ref='v2'):
    d=rates[m][2] if d is None else d
    return '［'+'，'.join(num(val(c,m,a,t+'_'+ref),d,True) for t in ('lo','hi'))+'］'
def table(head,rows,name):
    def row(values):
        return '<tr>' + ''.join(f'<th scope="row">{x}</th>' if i==0 else f'<td>{x}</td>' for i,x in enumerate(values)) + '</tr>'
    return f'<div class="scroll" role="region" tabindex="0" aria-label="{name}"><table><thead><tr>'+''.join('<th scope="col">'+x+'</th>' for x in head.split('|'))+'</tr></thead><tbody>'+''.join(row(x) for x in rows)+'</tbody></table></div>'
def card(c):
    m='core-blank-end'
    body=''.join(f'<div class="bar {a}"><span>{labels[a]}</span><div><b style="width:{float(val(c,m,a))/15*100:.4f}%"></b></div><strong>{show(c,m,a)}</strong></div>' for a in ('equal','v2','near'))
    return f'<div class="chart"><h3>{cases[c]}</h3>{body}<p class="note">相对 v2 变化 {delta(c,m)} 个百分点<br>95% 区间 {ci(c,m)}</p></div>'
def comparisons(c):
    body=[]
    for m in ('core-misses-end','core-misses-after-half','new','entry-observed','entry-5','entry-10','entry-repeat-seats','entry-all-seats'):
        title,unit,d=rates[m]
        limit=f"{int(val(c,m,column='denominator')):,}"
        body.append([title,limit,show(c,m,'v2'),show(c,m),delta(c,m),ci(c,m)])
    return table('指标|v3 分母|历史版 v2|半窗 v3|配对差|近似 95% 区间',body,cases[c]+'明细')
def bundle():
    data={}
    for c in cases:
        data[c]={}
        for m in rates:
            if (c,m,'near') not in records:continue
            lines=[]
            for a,caption in labels.items():
                prefix='<b class="accent">'+caption+'</b>' if a=='near' else caption
                lines.append([prefix,f"{int(val(c,m,a,'denominator')):,}",show(c,m,a),delta(c,m,a),ci(c,m,a),delta(c,m,a,ref='equal'),ci(c,m,a,ref='equal')])
            data[c][m]=table('方案|分母|估计值|较 v2|95% 区间|较等权|95% 区间',lines,cases[c]+rates[m][0])
    return data

skin="""
:root{--navy:#103c40;--teal:#066f65;--line:#d4dfd8;--sand:#f8f7f0;--white:#fffef9;--rust:#8d401f;--dim:#496164;--gold:#e3b476;color-scheme:light}
*{box-sizing:border-box}
html{scroll-padding-top:70px}
body{margin:0;color:var(--navy);background:var(--sand);font:16px/1.78 "Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;font-variant-numeric:tabular-nums}
a{color:var(--teal);text-underline-offset:4px}
a:hover{color:var(--rust)}
.wrap,main{width:min(1110px,calc(100% - 80px));margin:auto}
header{background-color:#0d383d;color:#fffef5;background-image:radial-gradient(ellipse at 86% 6%,#195c58 0,transparent 60%);border-bottom:4px solid var(--gold)}
.top{display:flex;justify-content:space-between;align-items:center;padding:23px 0 19px;border-bottom:1px solid #ffffff3b;letter-spacing:2px;font-weight:700}
.tag{font-size:12px;color:#cae6da;letter-spacing:1.5px}
.hero{display:grid;grid-template-columns:1fr 260px;gap:16px;align-items:center;padding:38px 0 30px}
.kicker,.section{font-size:13px;letter-spacing:2px;font-weight:700;color:var(--teal)}
.kicker{color:#ffce8b}
h1,h2,h3,p{margin:0}
h1,h2{font-family:"Songti SC","SimSun",serif;font-weight:700;letter-spacing:.02em;text-wrap:balance}
h1{font-size:clamp(36px,4.35vw,58px);line-height:1.35;margin:12px 0 16px}
.hero p{max-width:680px;color:#e2efe9;font-size:17px;line-height:1.85}
.hero svg{width:100%;height:auto;overflow:visible}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);padding:18px 0 32px;border-top:1px solid #ffffff40}
.tiles>div{padding:0 8%}
.tiles>div:first-child{padding-left:0}
.tiles>div+div{border-left:1px solid #ffffff40}
.tiles small{color:#dfebe4;font-size:14px;display:block}
.tiles strong{display:block;font-family:Georgia,"Times New Roman",serif;font-weight:400;font-size:clamp(34px,4vw,53px);line-height:1.3;color:#fff;margin:2px 0 6px}
.tiles strong span{font-size:.42em;font-family:system-ui,sans-serif;margin-left:7px}
.tiles>div:last-child strong{color:#ffd194}
nav{background:#fffef9ed;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:4;backdrop-filter:blur(10px)}
nav div{display:flex;gap:30px;overflow-x:auto;white-space:nowrap}
nav a{display:inline-block;text-decoration:none;color:var(--navy);font-size:14px;font-weight:700;padding:13px 0 11px;border-bottom:3px solid transparent}
nav a:hover{border-bottom-color:var(--teal)}
section{padding:48px 0 42px;border-bottom:1px solid var(--line)}
h2{font-size:clamp(26px,3vw,36px);line-height:1.42;margin:6px 0 15px}
h3{font-size:19px;line-height:1.5}
p+p,section>p,.chart p{margin-top:12px}
section>p{max-width:920px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin:24px 0}
.chart{border:1px solid var(--line);border-radius:16px;padding:24px;background:var(--white)}
.bar{display:grid;grid-template-columns:76px 1fr 88px;gap:10px;align-items:center;margin:13px 0;font-size:14px}
.bar div{border-radius:0 3px 3px 0;height:18px;background:#edf1ea}
.bar b{height:100%;display:block;background:#a2b6af;border-radius:0 3px 3px 0}
.bar strong{text-align:right}
.bar.v2 b{background:#a6784a}
.bar.near b{background:var(--teal)}
.bar.near,.accent{color:var(--teal);font-weight:700}
.note,figcaption{font-size:14px;color:var(--dim)}
.quote{background:#edeedc;border-left:4px solid #a66a34;border-radius:0 12px 12px 0;padding:18px 23px;margin:22px 0 0}
.quote b{color:var(--rust)}
.scroll{overflow:auto;border:1px solid var(--line);border-radius:12px;background:var(--white);margin:17px 0}
table{border-collapse:separate;border-spacing:0;width:100%;font-size:14px;white-space:nowrap}
th,td{padding:11px 14px;text-align:right;border-bottom:1px solid #e2e9e2}
th:first-child{position:sticky;left:0;text-align:left;background:var(--white);box-shadow:1px 0 var(--line);white-space:normal;min-width:115px}
thead th,thead th:first-child{background:#e4eee8;font-weight:700}
tbody th{font-weight:500}
tr:last-child>*{border-bottom:0}
tbody tr:hover>*,tbody tr:focus-within>*{background:#eaf4ee}
details{margin-top:20px}
summary{cursor:pointer;font-weight:700;color:var(--teal)}
:focus-visible{outline:3px solid #bb7432;outline-offset:3px}
.filter{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-end;margin:20px 0 10px}
label{display:grid;gap:5px;color:var(--dim);font-size:14px;font-weight:600;flex:1;min-width:210px}
select{font:inherit;font-size:15px;max-width:100%;min-width:0;min-height:45px;padding:10px 12px;border:1px solid #809e93;border-radius:8px;background:var(--white);color:var(--navy)}
.rule{display:grid;grid-template-columns:75px 1fr;gap:18px;margin-top:18px;padding-top:18px;border-top:1px dashed #bacbc4}
.rule>strong{color:var(--teal);font:27px/1.18 Georgia,serif}
.rule div b{display:block}
.rule p{font-size:15px;margin-top:3px;color:var(--dim)}
.refs{display:flex;gap:7px 24px;flex-wrap:wrap;margin-top:20px;font-size:15px}
footer{font-size:14px;padding:22px 0 34px;color:var(--dim)}
@media(max-width:880px){.wrap,main{width:calc(100% - 42px)}.hero{grid-template-columns:1fr 180px}.grid{grid-template-columns:1fr}.chart{padding:19px}.tiles>div{padding:0 4%}.tiles small{font-size:13px}.scroll{border-radius:8px}}
@media(max-width:640px){.wrap,main{width:calc(100% - 34px)}.top{font-size:14px;letter-spacing:.6px}.tag{font-size:11px;letter-spacing:0}.hero{display:block;padding:29px 0 22px}.hero svg{display:none}.hero p{font-size:15px}h1{font-size:clamp(30px,8.8vw,40px)}.tiles{display:block;padding:0 0 8px}.tiles>div,.tiles>div+div{display:grid;grid-template-columns:1fr auto;align-items:center;padding:11px 0;gap:1px 6px;border-left:none}.tiles>div+div{border-top:1px solid #ffffff26}.tiles strong{grid-column:2;grid-row:1/3;font-size:30px;margin:0}.tiles small:last-child{font-size:12px}.bar{grid-template-columns:62px 1fr 78px;font-size:13px;gap:7px}.bar div{height:14px}.chart{padding:15px}section{padding:31px 0 30px}.grid{gap:12px}body{font-size:15px}nav div{gap:23px}nav a{font-size:13px}th,td{padding:10px 9px;font-size:13px}th:first-child{max-width:110px;min-width:95px}.quote{padding:14px}.filter{display:grid;grid-template-columns:100%}.rule{grid-template-columns:53px 1fr;gap:10px}.rule>strong{font-size:21px}.filter label{min-width:0}}
@media print{body{font-size:10pt;background:white}header,.tiles strong,.hero p,.kicker,.tag,.tiles small,.tiles>div:last-child strong{background:white;color:var(--navy)}.hero{display:block}nav,.hero svg,.filter{display:none}.wrap,main{width:100%}section,.hero{padding:16px 0}.grid{grid-template-columns:1fr 1fr}th,td{padding:5px 3px;font-size:8pt}.scroll{overflow:visible}table{white-space:normal}.chart,.scroll,.quote,h2,.rule{break-inside:avoid}h2{break-after:avoid}*{print-color-adjust:exact}a{color:inherit}}
@media(max-width:640px){nav div{justify-content:space-between;gap:6px}nav a{font-size:12px}h1 span{display:block}#compare .scroll tbody th{min-width:125px}#compare .scroll tbody th:first-child{word-break:keep-all}#compare #analysis th:first-child{min-width:96px}}
@media(max-width:368px){nav a{font-size:11px}nav div{gap:3px}}
"""
# 100 positions in the illustration. The outline marks the replaceable part of the roster.
art='<svg viewBox="0 0 260 260" aria-hidden="true"><g transform="rotate(7 130 130)"><rect x="9" y="11" width="242" height="238" rx="22" fill="#ffffff08" stroke="#86b5a5"/><path d="M9 68H251" stroke="#8eb4a3" stroke-dasharray="4 5"/>'
for i in range(100):
    x,y=31+22*(i%10),30+22*(i//10)
    color='#f4c985' if i<20 else '#86d3bf' if i>=80 else '#54877f'
    art+=f'<circle cx="{x}" cy="{y}" r="5.5" fill="{color}"/>'
art+='<circle cx="141" cy="118" r="13" stroke="#fff" stroke-width="2" fill="none"/><circle cx="141" cy="118" r="6" fill="#fff"/></g></svg>'
data=bundle()
doc=f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>签序 · 流动人群的半窗调剂试验</title><style>{skin}</style></head>
<body id="top"><header><div class="wrap">
<div class="top"><span>签序　/　公平性实验室</span><span class="tag">03　·　2026.12.22</span></div>
<div class="hero"><div><div class="kicker">100 人争 1 席　/　每场换入 20 人</div>
<h1>少等几场，<span>谁让出机会？</span></h1>
<p>独立复测中，常驻者平均少落空 4.74 次。新加入者首次抽签仍有 1% 机会。换入人群里至少中过一次的人更多，合计拿到的席位却略少。</p></div>{art}</div>
<div class="tiles">
<div><small>常驻者 200 场仍未中</small><strong>9.482<span>%</span></strong><small>旧版为 12.3735%</small></div>
<div><small>换入者中首次获席的人数变化</small><strong>+6,198<span>人</span></strong><small>按 3,980 万名换入者统计</small></div>
<div><small>换入者全部获席数变化</small><strong>−1,678<span>席</span></strong><small>每条路径平均少 0.1678 席</small></div>
</div></div></header>
<nav aria-label="报告目录"><div class="wrap"><a href="#outcome">复测结果</a><a href="#trade">换入者</a><a href="#compare">方案对照</a><a href="#rule">分担规则</a><a href="#proof">数据复核</a></div></nav>
<main><section id="outcome"><div class="section">01　/　等待</div><h2>持续参与 200 场，约一成人仍未中</h2>
<p>每组各 10,000 条配对路径。每条路径的 100 人中，20 人始终在场。从第二场起，另外 80 个位置每次随机换入 20 名从未参与的人。每种方案都使用自己的获席历史。下图只跟踪每组 20 万名常驻者，横轴均从 0 到 15%。</p>
<div class="grid">{card(MAIN)}{card(CHECK)}</div>
<p>主样本用来选方案。<a href="selection.md">记下选择和复测指标</a>后，更换独立实验名重新模拟，继续用原定的半窗方案 near。两组都观察到常驻者长期未中的比例下降，换入者观察期内首次获席的比例小幅上升。</p>
<div class="quote"><b>等待从哪一场算起？</b>　从第一次参加算到首次中签前，未中到期末的记 200 次。复测从 84.33 次降至 79.59 次。另看前 100 场都未中的人，余下 100 场平均再落空从 61.41 次降到 57.13 次。后者比较两批不同的人，不能说每个人一定提前了 4.28 场。</div>
</section>
<section id="trade"><div class="section">02　/　换入者</div><h2>多了第一次，少了重复获席</h2>
<p>复测中，两种规则使用相同的 3,980 万名换入者。自第二场起，每个新身份计一次，观察至换出或期末。首场原有的 80 个流动位置不计入换入者。</p>
<div class="grid"><div class="chart"><h3>第一次获席</h3><p>旧版 1,538,008 人，半窗 1,544,206 人。覆盖率增加 <b>0.01557 个百分点</b>，相当于每万名换入者约多 1.56 人首次获席。</p></div>
<div class="chart"><h3>第二次及以后获席</h3><p>旧版 42,140 席，半窗 34,264 席，减少 <b>7,876 席</b>。扣除新增的 6,198 个首次获席，换入者合计少 1,678 席。</p></div></div>
<h3>独立复测明细</h3>
{comparisons(CHECK)}
<p class="note">差值与区间按半窗减 v2 计算。百分率之差用百分点，其余用次数或席位。前半程未中者的 v2 分母为 71,349，半窗为 65,217。较宽表格可左右滑动。</p>
<details><summary>展开主样本的同口径数据</summary>{comparisons(MAIN)}<p class="note">前半程未中者的 v2 分母为 71,858，半窗为 65,145。</p></details>
<div class="quote"><b>满 10 场的效果仍不确定。</b>　复测里观察满 5 场的人，前 5 场至少中一次的比例增加 0.04636 个百分点。观察满 10 场的人，对应增幅约 0.04379 个百分点，区间跨过零。满 5 场、满 10 场分别要求有足够的实际参场记录。不能把早早离场的人算作连续失败。</div>
</section>
<section id="compare"><div class="section">03　/　八组万轮对照</div><h2>换人越快，结果会怎样？</h2>
<p>下表使用相同的半窗规则。换入者覆盖率按各自实际观察长度计算。快换组中，很多人只来一两场，不能用它和慢换组的覆盖率直接比较规则优劣。</p>
{table('样本|常驻未中率|较 v2，百分点|换入者覆盖率|较 v2，百分点|换入者席位差 / 路径',[
[title]+([show(c,'core-blank-end'),delta(c,'core-blank-end')] if not c.startswith('open') else ['—','—'])+([show(c,'entry-observed'),delta(c,'entry-observed'),delta(c,'entry-all-seats')] if not c.startswith('fixed') else ['—','—','—']) for c,title in cases.items()],'八组半窗结果')}
<p class="note">100 争 1 跟踪 200 场，100 争 5 跟踪 40 场，50 争 5 跟踪 20 场。固定组没有换入者，无常驻组不计算常驻指标。每组每个方案均有一万条路径。</p>
<p>100 争 5、50 争 5 和慢换组都出现换入者中首次获席的人更多、总席位更少的情况。快换组里实际留满 10 场的人相对少，覆盖率变化约 −0.126 个百分点，区间跨零。</p>
<div class="filter"><label>模拟场景<select id="sample">{''.join('<option value="'+key+'">'+name+'</option>' for key,name in cases.items())}</select></label>
<label>观察指标<select id="metric"><option>常驻者全程未中</option></select></label></div>
<div id="analysis" aria-live="polite">{data[CHECK]['core-blank-end']}</div>
<p class="note" id="unit">差值和区间用百分点。每组仅显示有观察样本的指标。</p>
<p>历史版只让上次获席者和近期至少中两次的人分担。仅限分组收紧早期未中者的申请分。早期分担组让入场后累计等权机会不超过半席的单次获席者也分担。组合方案同时限分。半窗和全窗也限分，但只看那次获席距离现在有多近。</p>
<p><b>为什么没有选全窗？</b> 主样本中，wide 的常驻未中率更低，达到 8.6075%。代价是只中过一次的人可能连续分担 100 次参场。选定的 near 把这段时间限制在半窗，本例为 50 次。这是对再次参与机会的取舍。</p>
</section>
<section id="rule"><div class="section">04　/　个人机会</div><h2>一张票的变化，可以提前算清楚</h2>
<p>下列数值假设始终是 100 人争 1 席。每场封存后，再由当场的实际分担人数和申请总分决定个人概率。常驻身份和未来参场长度都不进入公式。</p>
<div class="rule"><strong>1%</strong><div><b>第一次参加</b><p>新人首轮严格等权。复测的样本频率为 0.99904%，一次模拟的频率允许波动。第一次获席之前，每场抽前机会至少是当场等权值。</p></div></div>
<div class="rule"><strong>5 / 12</strong><div><b>尚未获席的申请人</b><p>累计机会不足四分之一席时，申请最多 5 分。达到四分之一席、尚未到半席时最多 12 分。此前连续未中 6、25、50 次且从未获席，实际申请依次是 5、12、36 分。分数只决定如何分配当场可用的概率。</p></div></div>
<div class="rule"><strong>50</strong><div><b>刚获席一次</b><p>获席后再次参场，第 1 至 50 次可能分担，最低机会是 0.76%。第 51 至 100 次若仍只有这一次获席，维持 1%。近 100 次中已获席两次或更多的人仍可能分担。没有需求就不扣减。</p></div></div>
<div class="rule"><strong>10%</strong><div><b>人数或名额改变</b><p>只有本场基线不超过 10% 才启用窗口。按本人的实际参场从近向远累计历史等权机会，最多 100 次，超过一席或遇到单场基线超过 10% 即停。半窗取最近累计不超过半席的连续段。其余场次沿用原始分数，只由上次获席者分担。</p></div></div>
<div class="quote"><b>还要看尚未中签者的代价。</b>　若 97 名新人、一名上次获席者、两名从未获席且分别等了 6 次和 60 次的人同场，旧版两位申请者都是 1.12%。如今分别为 1.02927% 和 1.21073%。等了 6 次的人仍高于等权，却比旧版少 0.09073 个百分点。</div>
</section>
<section id="proof"><div class="section">05　/　证据与边界</div><h2>哪些经过复核，哪些仍待验证</h2>
<p>全量核对八组 80,000 条路径的票位、换人范围与同场重复。四个有旧档的场景，等权和 v2 的有序获席记录、换入位置均与旧档逐位一致。每组另抽路径 0、17、9999，独立重算 26,460 份有序获席名单，共 2,625,000 票次，其中 474,915 张新人票均严格等权。</p>
<p>另按换人位置重建每个独立身份，重算全部 973 行统计。每条路径是独立单位，按路径配对，比例以分子分母线性化计算标准误。近似 95% 区间仅描述模拟误差，未做多重比较校正。</p>
<p><a href="https://arxiv.org/pdf/2310.08881#page=7">Fikioris、Banerjee 与 Tardos 的算法 1</a>用预设份额与累计获配次数确定单席优先权。<a href="https://arxiv.org/pdf/2310.08881#page=10">备注 3.3</a>指出因人群变化重启 m 次会带来 O(m) 额外误差。此处借鉴累计获益视角，半窗与新人逐票等权由本项目另行定义。</p>
<p>模拟假设换人与结果独立，离开后不回流。只记录初始获席，未测试变额历史、递补、完整候补顺序或正式开奖。真实人群可能因前轮结果决定去留。本报告不作为产品验收凭据。</p>
<div class="refs"><a href="README.md">复算说明</a><a href="selection.md">选型记录</a><a href="metrics.csv">下载统计表</a><a href="audit.txt">逐票抽查</a><a href="metrics-audit.txt">统计复核</a><a href="SHA256SUMS.txt">文件摘要</a><a href="../../openspec/changes/build-verifiable-campus-draw/签序开发手册.html#lab">开发手册</a></div>
</section><footer>签序　·　离线合成试验　 /　 focus8-v3　·　order3　　　 <a href="#top">回到页首 ↑</a></footer></main>"""
payload=json.dumps([data,rates],ensure_ascii=False,separators=(',',':'))
script="""
const [panels, names] = DATASET;
const sample = document.getElementById('sample'), metric = document.getElementById('metric');
function showGroup() {
  const panel = panels[sample.value], last=metric.value;
  metric.replaceChildren();
  for (const id of Object.keys(panel)) {
    const o = document.createElement('option');
    o.value=id; o.textContent=names[id][0]; metric.appendChild(o);
  }
  if (last in panel) metric.value=last;
  showMetric();
}
function showMetric() {
  document.getElementById('analysis').innerHTML=panels[sample.value][metric.value];
  const u=names[metric.value][1];
  document.getElementById('unit').textContent='差值和区间用'+(u==='%'?'百分点':u)+'。仅显示本组有观察样本的指标。';
}
sample.addEventListener('change',showGroup);
metric.addEventListener('change',showMetric);
showGroup();
"""
doc+='<script>'+script.replace('DATASET',payload)+'</script></body></html>'
(base/'实验报告.html').write_bytes(doc.encode('utf-8'))
print(len(doc),'characters')
