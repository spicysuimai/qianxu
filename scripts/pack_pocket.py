"""Read-only classroom verifier. Allowlist excludes user settings and test IDs."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from hashlib import sha256
import json, re

ROOT=Path(__file__).resolve().parents[1]
DIST=ROOT/'dist'
WX=DIST/'pocket'/'mp-weixin'
DEST=DIST/'签序-断网验签小程序-0.2.0.zip'
files={}
wx_files=['app.js','app.json','app.wxss','project.config.json','common/assets.js','common/vendor.js','common/pocket-core.js','static/mark.png','static/beacon.jpg']
wx_files+=[f'pages/pocket/{p}' for p in ['bridge.js','index.js','index.json','index.wxml','index.wxss','records.js']]
for name in wx_files:
    data=(WX/name).read_bytes()
    if name.endswith(('.js','.json')):
        assert not re.search(rb'wx[a-fA-F0-9]{16}|BEGIN PRIVATE KEY|X-QX-Pair|127\.0\.0\.1:4318|qx-campus|loginByWeixin|QX_LOCAL_STDIN',data)
    files['mp-weixin/'+name]=data
config=json.loads(files['mp-weixin/project.config.json'])
assert config.get('appid','') in ('','touristappid')
assert config['setting']['urlCheck'] and not config['setting']['es6'] and not config['setting']['minified']
assert json.loads(files['mp-weixin/app.json'])['pages']==['pages/pocket/index']
for lib in ['vue','@vue/runtime-dom','@vue/runtime-core','@vue/shared','@vue/reactivity','@noble/curves','@noble/hashes','@dcloudio/uni-app','@dcloudio/uni-mp-weixin','@dcloudio/uni-components']:
    for file in ('LICENSE','license.md'):
        path=ROOT/'node_modules'/lib/file
        if path.is_file():
            files['licenses/'+lib+'/'+file]=path.read_bytes()
files['签序-断网查签.html']=(DIST/'签序-断网查签.html').read_bytes()
files['先读我.txt']=('''签序　/　断网验签　0.2.0

只想在课堂上演示时，解压后直接用新版 Edge 或 Chrome 打开“签序-断网查签.html”。
文件内有三场匿名实测原件，不需要账号、云空间、服务器或联网。
微信开发者工具可以导入 mp-weixin 文件夹。它只用占位标识。
如微信要求测试号，请在自己的工具中配置。不要把带个人标识的工程转发给他人。
微信端请保留当前编译设置，使用支持原生 BigInt 的运行环境。
若设备无法进行大整数运算，请改在新版浏览器中打开同包 HTML。

建议的 20 秒操作
一　默认 QX-023 原始第 11 位，QX-020 放弃后按序递补。
二　点“副本实验”，点“只用三份材料”。30 个名次重建，未核对原文、平台声明及权益。
三　点“交换两名候补”，公示比对失败。点“重新核验原件”，核对恢复。

“主应用停机”回放第 35041428 轮，“登记处停机”回放第 35041371 轮。
课堂主讲的摄影夜谈是另一场模拟活动，请勿跨场比较票号。
在“原件核对”可保存本场原始公开包，或仅保存受信配置、完整签收和原轮信标。
三份材料打在一个 JSON 文件中。导出的文件永远来自原件，不包含副本实验的改动。
本工具只验证随包的课程演练，独立复核其他活动请使用离线复核台。
三场均使用真实 Quicknet 信标，登记、公告和见证角色仍在同一台机器演练。
无真实用户、真实发放或外部见证认证。模拟器已验证，真机未验收。''').replace('\n','\r\n').encode('utf-8-sig')
with ZipFile(DEST,'w',compression=ZIP_DEFLATED) as z:
    for name,data in files.items():
        entry=ZipInfo(name,(2026,12,22,16,55,0))
        entry.compress_type=ZIP_DEFLATED
        z.writestr(entry,data)
with ZipFile(DEST) as z:
    assert z.testzip() is None and sorted(z.namelist())==sorted(files)
    assert all(z.read(k)==v for k,v in files.items())
sha=sha256(DEST.read_bytes()).hexdigest()
Path(str(DEST)+'.sha256').write_text(sha+'  '+DEST.name+'\n',encoding='utf8')
print(DEST.name,len(files),DEST.stat().st_size,sha)
