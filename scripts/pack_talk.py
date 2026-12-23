"""Build the portable product talk, only from approved slides, notes and offline screens."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED
from xml.etree.ElementTree import fromstring
import json
import re

root = Path(__file__).resolve().parents[1]
folder = root / 'docs' / '课堂汇报'
dist = root / 'dist'
sources = [folder / ('签序_课堂汇报.' + ext) for ext in ('ppt', 'pptx', 'pdf')]
sources += [folder / ('签序_5分钟讲稿与答辩.' + ext) for ext in ('pdf', 'md')]
tour = dist / '签序-小程序演示.html'
assert sources[0].read_bytes().startswith(bytes.fromhex('d0cf11e0a1b11ae1'))
for file, pages in [(sources[2], 18), (sources[3], 2)]:
    pdf = file.read_bytes()
    assert pdf.startswith(b'%PDF') and b'%%EOF' in pdf[-128:]
    assert len(re.findall(rb'/Type\s*/Page\b',pdf)) == pages, file
script = sources[4].read_text(encoding='utf8')
assert '摄影夜谈' in script and 'QX-030' in script and 'QX-001' in script
assert re.search(r'17\s*页',script) and re.search(r'18\s*页',script)
assert not any(s in script for s in ('QX-023', '35040081'))
with ZipFile(sources[1]) as z:
    assert z.testzip() is None
    for part in ('slides/slide','notesSlides/notesSlide'):
        assert len([x for x in z.namelist() if re.fullmatch('ppt/'+part+r'\d+\.xml',x)]) == 18
    def content(name):
        return ''.join(t.text or '' for t in fromstring(z.read(name)).iter() if t.tag.endswith('}t'))
    checks = ['校园活动抽签小程序','汇报目录','项目背景与需求分析','系统架构与开发技术','数据库设计与访问权限',
              '签厅与活动检索','活动创建与发布','活动报名与个人票根','报名管理与消息通知','名单核对与开奖公示',
              '席位放弃与候补递补','投屏展示与隐私保护','公开验签与逐票回放','连续未中补偿与新人保护',
              '系统测试与 AI 辅助纠错','阶段成果与后续计划','致谢与答疑','课程验收用例与本地结果']
    figures=[]
    tables=[]
    assert any(b'slidenum' in z.read(n) for n in z.namelist() if n.endswith('.xml'))
    assert any(b'type="title"' in z.read(n) for n in z.namelist() if n.startswith('ppt/slideLayouts/'))
    for i, token in enumerate(checks,1):
        path = f'ppt/slides/slide{i}.xml'
        text = content(path)
        assert token in text, (i,token)
        notes=content(f'ppt/notesSlides/notesSlide{i}.xml')
        assert len(notes)>50 and 'Notes' in notes and 'Sources' in notes
        if 6<=i<=12:
            assert b'<p:pic>' in z.read(path) and '核心功能展示' in text
        if i==2:
            assert all(f'第 {p} 页' in text for p in (3,4,6,13,15)),text
        if i==5:assert 'qx-public-events' in text
        if i==14:assert '9.57%' in text and '13.27%' in text
        assert not any(w in text for w in ('QX-023','35040081','QX-020','单击此处','此处填写'))
        figures.extend(int(x) for x in re.findall(r'图\s*(\d+)\u3000',text))
        if b'<a:tbl>' in z.read(path):
            assert f'表 {len(tables)+1}' in text
            tables.append(i)
    assert figures==list(range(1,25)),figures
    assert tables==[4,5,16,18],tables
    images = {sha256(z.read(n)).digest() for n in z.namelist() if n.startswith('ppt/media/')}
    basis = root / '.local' / 'native-product'
    if basis.exists():
        matches = {sha256(f.read_bytes()).digest() for f in basis.glob('*.png')} & images
        assert len(matches) == 24, len(matches)
        print('原生截图已逐字节核对',len(matches))
    for name in z.namelist():
        if name.endswith('.rels'):
            assert not any(rel.get('TargetMode') == 'External' for rel in fromstring(z.read(name)))
print('正文及致谢 17 页 + 附录 1 页，讲解备注 18 份、讲稿 2 页')
def bundle(name, files):
    target = dist / f'签序-{name}-20261223.zip'
    staging = target.with_suffix('.tmp.zip')
    with ZipFile(staging,'w',compression=ZIP_DEFLATED,compresslevel=6) as z:
        for file in files:
            z.write(file,arcname=file.name)
    with ZipFile(staging) as z:
        assert z.testzip() is None
        assert z.namelist() == [file.name for file in files]
        assert all(z.read(file.name) == file.read_bytes() for file in files)
    if target.exists() and target.read_bytes()==staging.read_bytes():
        staging.unlink()
    else:
        staging.replace(target)
    print(target.name,len(files),target.stat().st_size,sha256(target.read_bytes()).hexdigest())
bundle('课堂汇报',sources)
html = tour.read_text(encoding='utf8')
frames = json.loads(html.split('<script type="application/json" id="data">',1)[1].split('</script>',1)[0])['frames']
assert len(frames) == 25 and [frames[0]['stem'],frames[-1]['stem']] == ['01-home','19-public']
assert all(f['image'].startswith('data:image/png;base64,') for f in frames)
assert not re.search('https?://|BEGIN PRIVATE KEY|wx[a-fA-F0-9]{16}',html)
bundle('讲台随身包',sources+[tour])
