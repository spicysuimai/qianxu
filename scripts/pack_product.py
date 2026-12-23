"""Build public, self-contained 0.3.0 archives. Never walk the whole workspace."""
from pathlib import Path, PurePosixPath
from zipfile import ZipFile
from pack_roles import ROOT, DIST, read, txt, launcher, bundle, sha
import json, re, argparse

VERSION = "0.3.0"
DOC = "docs/双模式/"
SPEC = "openspec/changes/build-verifiable-campus-draw/"
BASE = ["src","ceremony","domain","tools","server","tests"]
SOURCE_EXT = {".mjs",".js",".ts",".vue",".css",".md",".html",".jpg",".png",".txt",".cmd",".json"}
MODULES = "build-cloud build-campus build-daily-mobile product-config check-production check-campus check-daily check-mini cloud-pin native-daily-fixture native-daily product-preview check-product-preview check-product-gallery test-daily-online quick-trial trial-node".split()
JOBS = """build build:product build:cloud build:app build:campus build:campus:linked typecheck test test:campus check:config check:app test:native:daily test:binding test:daily:network trial preview:app test:preview test:product-gallery witness observer""".split()

def add_dir(entries,base,ext):
    base=(ROOT/base).resolve()
    assert base.is_relative_to(ROOT)
    for f in sorted(base.rglob('*')):
        if not f.is_file() or f.suffix not in ext: continue
        key=f.relative_to(ROOT).as_posix()
        if any(x in f.parts for x in ('.local','node_modules','uni_modules','.git','__pycache__')): continue
        assert f.resolve().is_relative_to(base) and not f.is_symlink()
        assert not re.search(r"(^|/)(?:config\.json|.*\.private\..*|\.env.*|.*\.local|secret.*|access-.*|key-.*|.*[.]db)",key,re.I),key
        entries[key]=f.read_bytes()

def generated(source):
    root=ROOT/source
    files={}
    for key in json.loads((root/'.qx-generated').read_text(encoding='utf8')):
        name=key.replace('\\','/')
        f=(root/name).resolve()
        assert f.is_relative_to(root) and not PurePosixPath(name).is_absolute() and '..' not in name
        assert f.suffix.lower() in {'.js','.css','.html','.jpg','.png','.txt','.json','.wxml','.wxss'}, name
        assert not name.endswith('private.config.json')
        files[name]=f.read_bytes()
    return files

def gallery_data():
    entries=read([DOC+'界面预览.html',DOC+'截图清单.json'])
    manifest=json.loads(entries[DOC+'截图清单.json'])
    assert len(manifest['entries'])==13
    for row in manifest['entries']:
        key=DOC+'微信截图/'+row['file']
        assert re.fullmatch(r'\d{2}-[\u4e00-\u9fff]+\.png',row['file'])
        data=(ROOT/key).read_bytes()
        assert data[:8]==b'\x89PNG\r\n\x1a\n' and sha(data)==row['sha256']
        entries[key]=data
    return entries

def notices(entries):
    for dep in ('vue','@vue/runtime-dom','@vue/runtime-core','@vue/shared','@vue/reactivity','vue-router','vue-i18n','@dcloudio/uni-h5','@dcloudio/uni-app','@dcloudio/uni-components','@dcloudio/uni-cloud','@dcloudio/uni-mp-weixin','lucide-static','@noble/curves','@noble/hashes'):
        for doc in ('LICENSE','license.md','LICENSE.txt'):
            path=ROOT/'node_modules'/dep/doc
            if path.is_file(): entries['licenses/'+dep+'/'+doc]=path.read_bytes()

def make_photos():
    files={k[len(DOC):]:v for k,v in gallery_data().items()}
    return bundle(files,"双模式截图","签序-微信原图",version=VERSION)

def make_preview(portable=True):
    entries=gallery_data()
    files=generated('.local/campus-tests/unbound/h5')
    assert any(b'fixtureCloud' in contents for contents in files.values())
    entries.update({'preview-app/'+k:v for k,v in files.items()})
    service='uniCloud-aliyun/cloudfunctions/qx-daily/'
    entries.update(read(['scripts/product-preview.mjs','scripts/product-preview.html','tests/support/cloud.mjs','tests/support/daily-round.json',DOC+'见证复核.html',service+'service.js',service+'engine.cjs']))
    entries[service+'package.json']=b'{"private":true,"type":"commonjs"}'
    entries['package.json']=b'{"private":true,"type":"module","version":"0.3.0"}'
    entries['启动双屏试用.cmd']=launcher(r"scripts\product-preview.mjs --open",portable)
    entries['先读我.txt']=txt('签序 · 双屏试用 0.3.0\n\n'+('Windows x64，自带 Node.js。' if portable else '需要本机已安装 Node.js 24 或更高版本。')+"""
请完整解压，双击“启动双屏试用.cmd”，保留服务窗口。浏览器默认访问 http://127.0.0.1:4329/ 。如端口被占用，可在命令行设定 QX_PREVIEW_PORT 后再启动。

① 点“试抽 1 个名额”。同学乙和丙已报名，请在 60 秒内用同学甲领票。等待约 3 分钟，系统读取已约定的真实 Quicknet 轮次。可在报名截止与开奖之间留存匿名名单，开奖后在本机复算。未联网时保持等待。
② 点“查看递补示例”。同学甲原排名第二，在第一名放弃后递补。核验所用的真实信标签名已随包保存，断网也能看。
③ 点“回到签厅”，在发起人一侧创建活动。另一侧自动收到邀请。切换三位测试同学，体验报名、撤回、查签和递补。不会向微信或其他人发送内容。
④ 点“打开独立见证”可以整理申请。试用环境没有外部核准单位。右上角“见证复核”可复算三场签名演练，或离线打开 docs/双模式/见证复核.html。微信原图也可直接打开 docs/双模式/界面预览.html。

本机运行的是浏览器界面和日常抽签服务代码，使用临时账号与内存数据库。不能用于实际名额发放。请不要填入姓名、联系方式、口令等信息。按 Ctrl+C 停止，停止服务时清空本次试用活动。个人浏览器保存的文件或副本需单独管理。
""")
    notices(entries)
    return bundle(entries,"双屏试用","Qianxu-Preview",portable,VERSION)

def make_source():
    entries=read(['index.html','tsconfig.json','vite.config.js','package-lock.json','.gitignore','.prettierrc',
                  'scripts/product-preview.html','scripts/product-gallery.html','scripts/product-gallery.mjs',
                  'docs/双模式小程序.md','docs/分权部署.md',DOC+'见证复核.html',DOC+'接入验收单.md',
                  'docs/quicknet/featured.json','docs/quicknet/核验摘要.json','docs/BLUE01-public.json','uniCloud-aliyun/README.md'])
    entries.update(gallery_data())
    for name in BASE: add_dir(entries,name,SOURCE_EXT)
    for r in ('35044463','35044920'):add_dir(entries,DOC+r,{'.json'})
    for r in ('35040337','35041428','35041371','35045074'):add_dir(entries,'docs/quicknet/'+r,{'.json'})
    for name in ('qx-campus','qx-daily','qx-public'):
        sub='uniCloud-aliyun/cloudfunctions/'+name+'/'
        for f in ('index.obj.js','package.json','service.js','engine.cjs','projection.js','proof.cjs'):
            if (ROOT/sub/f).exists():entries[sub+f]=(ROOT/sub/f).read_bytes()
    for f in (ROOT/'uniCloud-aliyun/database').glob('qx-*.json'):
        if f.name.endswith(('.index.json','.schema.json')):entries[f.relative_to(ROOT).as_posix()]=f.read_bytes()
    entries.update(read(['scripts/'+name+'.mjs' for name in MODULES]))
    add_dir(entries,SPEC,{'.md','.yaml'})
    if (ROOT/'openspec/config.yaml').is_file():entries['openspec/config.yaml']=(ROOT/'openspec/config.yaml').read_bytes()
    package=json.loads((ROOT/'package.json').read_text(encoding='utf8'))
    assert package['version']==VERSION
    package['scripts']={k:package['scripts'][k] for k in JOBS}
    package['scripts'].update({'start':'npm run preview:app','check':'npm run check:app && npm run test:binding && npm run test:product-gallery && npm run test:preview'})
    entries['package.json']=(json.dumps(package,ensure_ascii=False,indent=2)+'\n').encode()
    entries['README.md']="""# 签序 0.3.0　微信双模式小程序工程

先看[双模式说明](docs/双模式小程序.md)、[原图](docs/双模式/界面预览.html)、[云端接入](uniCloud-aliyun/README.md)和[接入验收单](docs/双模式/接入验收单.md)。

- 用 Node.js 24 在本目录运行 `npm ci`。首次安装需要 npm 包源。运行 `npm start` 生成浏览器试用副本，访问 http://127.0.0.1:4329/ 。
- `npm run check` 检查双模式产品、配置路径、图集和本机试用。需要新版 Edge 或 Chromium。也可以运行 `npm run check:config` 单看本地接入状态。
- `wechat-unbound` 是未绑定微信工程，只供检查页面构建，不能直接上线。重新构建请用 `npm run build`，产物在 `dist/campus/unbound/mp-weixin`。课堂版源码仅保留为公用组件和历史检查的依赖，勿把课堂本机地址当成发布入口。
- 配置专用微信、DCloud 账号和 uniCloud 后运行 `npm run build:app`。已绑定目标目录为 `dist/campus/linked/mp-weixin`。代码包不包含账号和服务密钥，不自动上传或发布。
- `src/campus` 为产品页面替换入口，`src/pages/quick` 为独立见证，`src/pages/lab` 为公平实验室。构建入口在 `scripts/build-campus.mjs`。业务云对象位于 `uniCloud-aliyun/cloudfunctions/qx-daily` 与 `qx-campus`。`qx-public` 是历史课堂快照示例，产品不需要部署它。
- [OpenSpec 双模式需求](openspec/changes/build-verifiable-campus-draw/specs/daily-draw/spec.md)与其他设计文档保留原工作区上下文。早期课堂汇报、课程原件和大型实验存档不在此工程包内。外部持钥设备另发独立角色包。
""".encode('utf8')
    unbound=generated('dist/campus/unbound/mp-weixin')
    desc=json.loads(unbound['project.config.json'])
    assert desc.get('appid') in ('touristappid','',None) and desc['setting']['urlCheck']
    assert len(json.loads(unbound['app.json'])['pages'])==6
    code=b''.join(v for k,v in unbound.items() if k.endswith(('.js','.wxml')))
    assert b'qx-daily' in code and b'qx-campus' in code and not any(x in code for x in (b'fixtureCloud',b'native-isolated',b'nativeFixtureCloud',b'127.0.0.1:4318'))
    entries.update({'wechat-unbound/'+k:v for k,v in unbound.items()})
    notices(entries)
    return bundle(entries,'双模式小程序','Qianxu-Product',version=VERSION)

def verify(path):
    with ZipFile(path) as z:
        members=z.namelist()
        prefix=members[0].split('/')[0]+'/'
        assert len({n.casefold() for n in members})==len(members)
        assert all(n.startswith(prefix) and '..' not in n and ':' not in n for n in members)
        sums=z.read(prefix+'SHA256SUMS.txt').decode().splitlines()
        assert len(sums)+1==len(members)
        for line in sums:
            digest,file=line.split('  ',1)
            assert sha(z.read(prefix+file))==digest,file
    assert path.with_suffix('.zip.sha256').read_text(encoding='utf8').startswith(sha(path.read_bytes()))

if __name__=='__main__':
    ap=argparse.ArgumentParser()
    ap.add_argument('item',choices=['source','preview','gallery','all'],nargs='?',default='all')
    args=ap.parse_args()
    if args.item in ('gallery','all'):verify(make_photos())
    if args.item in ('source','all'):verify(make_source())
    if args.item in ('preview','all'):verify(make_preview(True))
