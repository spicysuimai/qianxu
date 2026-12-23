import sys,re,html,base64,urllib.parse
from pathlib import Path
from markdown_it import MarkdownIt
parse=MarkdownIt('commonmark',{'html':False}).enable('table')
root=Path('openspec/changes/build-verifiable-campus-draw')
dest=root/'签序开发手册.html'
s=dest.read_text('utf8').replace('v2 规划稿　12.21','v2 规划稿　12.22')
files=dict(zip('start fair proposal exp design verify lab tasks deliver'.split(),['README.md','fairness.md','proposal.md','experience.md','design.md','verification.md','fairness-lab.md','tasks.md','acceptance.md']))
files.update({k:f'specs/{name}/spec.md' for k,name in zip('ir pd dl dv wf ux cd'.split(),'independent-registration public-draw draw-lifecycle draw-verification weighted-fairness mobile-experience course-delivery'.split())})
links={v:'#'+k for k,v in files.items()}
links['visual-board.html']='#visual'
labels={'Why':'项目出发点','What Changes':'产品功能','Capabilities':'能力范围','New Capabilities':'新增能力','Modified Capabilities':'既有能力','Impact':'影响范围','Context':'背景与约束','Goals / Non-Goals':'目标与范围','Decisions':'设计决策','Risks / Trade-offs':'风险与取舍','Migration Plan':'部署与回退','Purpose':'目的','ADDED Requirements':'新增需求'}
processed=[]
def render(m):
 k=m[2]
 processed.append(k)
 src=(root/files[k]).read_text('utf8')
 body=parse.render(src)
 for old,new in links.items():
  body=body.replace('href="'+old+'"','href="'+new+'"')
 for old,new in labels.items():
  body=body.replace('>'+old+'<','>'+new+'<')
 body=body.replace('<li>[x] ', '<li class="task"><span aria-hidden="true">☑</span> ').replace('<table>','<div class="table" tabindex="0"><table>').replace('</table>','</table></div>').replace('<li>[ ] ', '<li class="task"><span aria-hidden="true">□</span> ').replace('Requirement: ','').replace('Scenario: ','情形 · ')
 body=body.replace(' SHALL ','必须').replace(' MUST ','必须').replace('<strong>WHEN</strong>','<strong>当</strong>').replace('<strong>THEN</strong>','<strong>则</strong>').replace('<strong>AND</strong>','<strong>且</strong>')
 if k=='start':
  body=body.replace('签序　｜　一张可以自己核对的票','签序｜一张可以自己核对的票').replace('　·　',' · ')
  hero=base64.b64encode((root/'visual-preview.png').read_bytes()).decode()
  body,num=re.subn(r'<p><img[^>]+visual-preview.png.*?</p>',lambda _: '<a class="hero" href="#visual"><img alt="签厅、候补票根与验签三屏概念图" src="data:image/png;base64,'+hero+'"></a>',body)
  assert num==1
 return m[1]+body+m[3]
s=re.sub(r'(<article id="([^"]+)"><div class="kicker">.*?</div>).*?(<div class="tail">.*?</article>)',render,s,flags=re.S)
assert set(processed)==set(files)
board=(root/'visual-board.html').read_text('utf8')
s,num=re.subn('srcdoc="[^"]*"',lambda m:'srcdoc="'+html.escape(board,quote=True)+'"',s,count=1)
assert num==1
s=s.replace('加权公平性实验','补偿算法与公平性实验')
ids=set(re.findall('<article id="([^"]+)"',s))
for link in set(re.findall(r'href="([^"]+)"',s)):
 if link.startswith('#'): assert link[1:] in ids,link
 elif not link.startswith('http'): assert (root/urllib.parse.unquote(link.split('#')[0])).exists(),link
scenarios=sum(x.read_text('utf-8').count('#### Scenario:') for x in (root/'specs').glob('*/spec.md'))
requirements=sum(x.read_text('utf-8').count('### Requirement:') for x in (root/'specs').glob('*/spec.md'))
assert f'{requirements} 条需求、{scenarios} 个场景' in s
assert len(ids)==17 and s.count('class="task"')==60 and s.count('情形 · ')==scenarios and s.count('focus8-v3')>=8 and 'order2' not in s
print('verified',len(ids),len(processed),s.count('class="task"'),s.count('情形 · '),len(s))
dest.write_bytes(s.encode('utf8'))
