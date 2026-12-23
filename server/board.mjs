// Deliberately self-contained. No client script, identity, session or remote fonts.
const escaped = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const clock = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
const stages = { open:'开放报名',review:'截止核对',sealed:'已封存',drawn:'已开奖',closed:'已结束',failed:'未成立',cancelled:'已取消' }
const captions = {open:'发布承诺',sealed:'截止封存',drawn:'原始排名',closed:'最终席位',cancelled:'取消凭证',failed:'逾期凭证'}
export function boardPage(e, versions) {
  const {id} = e
  const anchor = '/api/events/'+id+'/proof?download=1'
  const files = ['trust','receipt']
  if (e.phase === 'drawn' || e.phase === 'closed') files.push('beacon','reveal','draw','changes')
  const fileLinks = files.map(file => '<a href="'+anchor+'&amp;part='+file+'" download>'+file+'.json</a>').join('　')
  const rows = versions.filter(x=>x.stage!=='change').map(x=>
    '<li><span>' + captions[x.stage] + ' <small>' + clock.format(x.at) + '</small></span><a href="' +
    anchor + '&amp;stage=' + x.stage + '" download>下载原件 ↓</a></li>').join('')
  const note = e.cancellation ? '取消原因 · '+e.cancellation : e.timeline.at(-1).detail
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${id} · 签序模拟登记簿</title><style>
*{box-sizing:border-box}body{margin:0;background:#e8edf0;color:#133f60;font:16px/1.7 "PingFang SC","Microsoft YaHei",sans-serif}
main{width:min(94%,660px);margin:5vh auto;padding:clamp(18px,5vw,44px);background:#fffdf7;box-shadow:0 10px 35px #17395d12}
header,li{display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap}
header{color:#135696;font-weight:bold;letter-spacing:1px}header b{color:#95500f;letter-spacing:0;font-size:.85em}
h1{font:600 clamp(24px,6vw,34px)/1.4 "Noto Serif SC","Songti SC","SimSun",serif;margin:18px 0 6px;overflow-wrap:anywhere}h2{font-size:16px;margin:26px 0 0}
code{overflow-wrap:anywhere;display:block;background:#f0f4f6;font-size:.92em;line-height:1.65;padding:12px}
a{color:#005caa;text-underline-offset:4px;padding:6px 0}.download{display:block;background:#104f87;color:#fff;text-decoration:none;text-align:center;border-radius:8px;padding:12px 16px}
ol{list-style:none;padding:0}li{padding:10px 0;border-top:1px dashed #abc5d4}small,footer{color:#47647a;font-size:14px}
footer{border-top:1px solid #abc5d4;margin-top:26px;padding-top:15px}p{overflow-wrap:anywhere}
</style></head><body><main>
<header><span>签序　/　登记簿</span><b>本机模拟见证</b></header>
<h1>${escaped(e.title)}</h1><small>${id}　·　${stages[e.phase]}　·　${e.count == null ? '名单未封存' : e.count+' 张有效票'}　·　${e.seats} 席</small>
<p>${escaped(note)}</p>
<a class="download" href="${anchor}" download>下载最新公开凭证包　↓</a>
<h2>公开存档　<small>北京时间</small></h2><ol>${rows}</ol>
<h2>分文件下载</h2><p>${fileLinks}</p>
<h2>种子承诺</h2><code>${e.commitment}</code>
${e.sealHash ? '<h2>封存摘要　<small>'+e.witnesses+' 份模拟签认</small></h2><code>'+e.sealHash+'</code>' : ''}
<footer>演示信标第 ${e.round} 轮　·　${clock.format(e.targetAt)}<br>本页可脱离小程序查看。登记、见证与信标均由同一台演示电脑模拟。下载的凭证只供教学复算，无正式发放效力。</footer>
</main></body></html>`
}
