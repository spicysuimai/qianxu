"""Package only the unaltered screenshots and original artwork for the presentation."""
import argparse
import json
import re
from xml.etree.ElementTree import fromstring as xml
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from hashlib import sha256
from posixpath import normpath, dirname, join
from collections import defaultdict
from PIL import Image

root = Path(__file__).resolve().parents[1]
dist = root / 'dist'
target = dist / '签序-汇报素材.zip'
out = root / 'docs' / '汇报素材'
index_name = '00_素材索引.html'
groups = json.loads((root/'scripts/report-media.json').read_text(encoding='utf8'))
parser = argparse.ArgumentParser()
parser.add_argument('--pptx', default='docs/课堂汇报/签序_课堂汇报.pptx')
parser.add_argument('--preview',action='store_true')
opt = parser.parse_args()
if opt.preview:
    out = root/'.local/media-preview'
    target = root/'.local/media-preview.zip'
def digest(data):
    return sha256(data).hexdigest()

def make_index(z):
    """Join each image back to the slide that actually embeds it, including layout art."""
    ref = defaultdict(list)
    media = {n:digest(z.read(n)) for n in z.namelist() if n.startswith('ppt/media/') and n.endswith(('.jpeg','.png','.jpg'))}
    def related(part):
        d,b=part.rsplit('/',1)
        p=f'{d}/_rels/{b}.rels'
        if p not in z.namelist():
            return {}
        return {r.get('Id'):normpath(join(dirname(part), r.get('Target'))).lstrip('/')
                for r in xml(z.read(p)) if not r.get('TargetMode')=='External'}
    slides=[k for k in z.namelist() if re.fullmatch(r'ppt/slides/slide[0-9]+\.xml',k)]
    slides.sort(key=lambda k:int(re.search(r'(\d+)\.',k)[1]))
    if not opt.preview:
        assert len(slides)==18, len(slides)
    for page,name in enumerate(slides,1):
        seen=set()
        def inspect(p):
            if p in seen or p not in z.namelist():return
            seen.add(p)
            doc=xml(z.read(p))
            rel=related(p)
            pics=[]
            alt={}
            layouts={}
            for path in rel.values():
                if path.startswith('ppt/slideLayouts/') and path.endswith('.xml'):
                    layout=xml(z.read(path))
                    for obj in layout.findall('.//{*}sp'):
                        ph=obj.find('.//{*}ph')
                        if ph is not None:layouts[ph.get('idx')]=obj
            for pic in doc.findall('.//{*}pic'):
                blip=pic.find('.//{*}blip')
                if blip is None:continue
                k=blip.attrib.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
                media_id=media.get(rel.get(k))
                if media_id is None:continue
                nonvisual=pic.find('.//{*}cNvPr')
                if nonvisual is not None and nonvisual.get('descr'):alt[nonvisual.get('descr').strip()]=media_id
                pos=pic.find('.//{*}xfrm/{*}off')
                size=pic.find('.//{*}xfrm/{*}ext')
                if pos is not None and size is not None:
                    center=int(pos.get('x'))+int(size.get('cx'))/2
                    below=int(pos.get('y'))+int(size.get('cy'))
                    pics.append((center,below,media_id))
            figure_by_image={}
            for shape in doc.findall('.//{*}sp'):
                label=''.join(n.text or '' for n in shape.findall('.//{*}t')).strip()
                found=re.match(r'^图\s*(\d+)(?:\D|$)',label)
                if not found or not pics:continue
                caption=label[found.end():].strip()
                if caption and caption in alt:
                    figure_by_image[alt[caption]]=int(found[1])
                    continue
                ph=shape.find('.//{*}ph')
                if ph is not None and shape.find('.//{*}xfrm') is None:
                    shape=layouts.get(ph.get('idx'),shape)
                a=shape.find('.//{*}xfrm/{*}off'); b=shape.find('.//{*}xfrm/{*}ext')
                if a is None or b is None:continue
                center=int(a.get('x'))+int(b.get('cx'))/2
                top=int(a.get('y'))
                x,y,pid=min(pics,key=lambda item:abs(item[0]-center)+abs(item[1]-top))
                if abs(x-center)<1300000 and abs(y-top)<1600000:
                    figure_by_image[pid]=int(found[1])
            for r in rel.values():
                if r in media:
                    use=[page,figure_by_image.get(media[r])]
                    if use not in ref[media[r]]:ref[media[r]].append(use)
                elif r.startswith(('ppt/slideLayouts/', 'ppt/slideMasters/')) and r.endswith('.xml'):
                    inspect(r)
        inspect(name)
    return ref, set(media.values())
with ZipFile(root/opt.pptx) as z:
    assert z.testzip() is None
    usage, embedded = make_index(z)
    if not opt.preview:
        assert len(usage)>8, '请用正式汇报稿生成素材包'
saved={}
entries=[]
hashes=set()
screen_count=0
for seq,group in enumerate(groups,1):
    folder = f'{seq:02d}_'+group['title']
    for fn,title in group['items']:
        src=root/group['dir']/fn
        assert src.suffix in ('.png','.jpg','.jpeg')
        data=src.read_bytes();h=digest(data)
        assert h not in hashes,fn
        hashes.add(h)
        with Image.open(src) as im:
            w,hgt=im.size
            im.load()
            assert im.format in ['PNG','JPEG']
        screen=seq<=8
        screen_count+=int(screen)
        if screen:
            assert w==991 and hgt==2144
            assert b'BEGIN PRIVATE KEY' not in data
        where=usage.get(h,[])
        tag=''
        if where and screen and where[0][1]:
            tag=f'P{where[0][0]:02d}_图{where[0][1]:02d}_'
        dest=folder+f'/{len(entries)+1:02d}_'+tag+title+src.suffix
        saved[dest]=data
        entries.append(dict(id=len(entries)+1,group=seq,section=group['title'],label=title,
                            file=dest,width=w,height=hgt,refs=sorted(usage.get(h,[])),
                            screen=screen,keywords=group['note']))
unmatched=embedded-hashes
if unmatched:
    print('Deck media without originals',list(unmatched))
    if not opt.preview:raise AssertionError('请把正式稿所用的每张图片补入素材表。')
assert screen_count==51 and len(entries)==65
ref_screens=[e for e in entries if e['screen'] and e['refs']]
if not opt.preview:
    assert len(ref_screens)==24
    assert sorted(num for e in ref_screens for page,num in e['refs'])==list(range(1,25))
    assert all(e['refs'] for e in entries if e['group']==10)
model={'groups':[{k:g[k] for k in ('title','note')} for g in groups], 'entries':entries}
body=(root/'scripts/report-media.template.html').read_text(encoding='utf8')
body=body.replace('__MODEL__',json.dumps(model,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c'))
saved[index_name]=body.encode('utf8')
out.mkdir(parents=True,exist_ok=True)
target.parent.mkdir(parents=True,exist_ok=True)
stage=target.with_suffix('.ready.zip')
with ZipFile(stage,'w',compression=ZIP_DEFLATED,compresslevel=5) as z:
    for path,buf in sorted(saved.items()):
        dst=out/path
        dst.parent.mkdir(parents=True,exist_ok=True)
        if not dst.exists() or digest(dst.read_bytes())!=digest(buf):
            dst.write_bytes(buf)
        z.write(dst,arcname=path)
with ZipFile(stage) as z:
    assert z.testzip() is None and sorted(z.namelist())==sorted(saved)
    assert all(z.read(n)==saved[n]==(out/n).read_bytes() for n in saved)
    assert not any('..' in n or ':' in n or n.startswith('/') for n in z.namelist())
stage.replace(target)
print('截图',screen_count,'其中正式稿采用',len(ref_screens),'其余素材',len(entries)-screen_count,'合计',len(entries))
print('PPT 对应页及图号',[(e['id'],e['refs']) for e in entries if e['refs']])
print(target.name,target.stat().st_size,digest(target.read_bytes()))
