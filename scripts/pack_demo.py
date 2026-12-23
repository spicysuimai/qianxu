"""Portable classroom demo with an optional real-network, synthetic-only driver."""
from pack_roles import ROOT, SAMPLE, VERSION, FEATURED, VERIFIER, WITNESS, OFFICE, ART, read, txt, deps, bundle, launcher
import argparse

def assemble(online=False, portable=False):
    assert (ROOT / 'dist/build/h5/index.html').is_file(), "请先执行 npm run build:h5"
    paths = VERIFIER + ['scripts/launch.mjs','scripts/serve.mjs','domain/allocation.mjs',
        'docs/BLUE01-public.json','docs/quicknet/featured.json',SAMPLE+'bundle.json',SAMPLE+'supplements.json',
        'ceremony/chain.mjs','ceremony/http.mjs']
    paths += [p.relative_to(ROOT).as_posix() for p in (ROOT/'server').glob('*.mjs')
              if p.name not in {'phone.mjs','export.mjs'}]
    if online:
        paths += [f for f in OFFICE if f != 'ceremony/office.mjs']
        paths += [x for x in WITNESS if x.endswith(('review.mjs','signer.mjs','history.mjs'))] + ART
        paths += ['scripts/trial-node.mjs','scripts/quick-trial.mjs','ceremony/web/site.js','ceremony/web/index.html']
    paths += [p.relative_to(ROOT).as_posix() for p in (ROOT/'dist/build/h5').rglob('*')
              if p.suffix in {'.html','.js','.css','.svg','.png','.jpg','.txt','.webp'}]
    entries = read(paths)
    entries.update(deps(jose=online,drand=online))
    name = '实网体验' if online else '离线演示'
    port = 4318 if online else 4319
    guide = f"""签序　｜　{name}　{VERSION}

完整解压到可写目录。{'自带 Windows x64 运行时。' if portable else '需要 Node.js 24。'}无需 npm 安装。
Windows 双击“双击启动.cmd”，或在此目录执行 node scripts/classroom.mjs。
浏览器打开 http://127.0.0.1:{port}/ 。保持终端运行，结束时按 Ctrl+C。
首次启动创建隔离演示库，后续保留记录。再次分享时请只发送原始压缩包。

一　从签厅点“发起活动”，选择票面，填入地点和 10 个席位，预览、发布。若想演示多人报名，可加入 29 位模拟同学。
二　切回同学身份，报名、撤回、恢复原票，在“我的签”查通知。推进演示时钟，核对截止名单和票号，查看中签或候补顺位。
三　体验放弃和递补，从票根进入验签回放。活动重新创建时顺位会重新产生，请按当场结果讲解。投屏前，可在“我的签”中隐藏私人信息。
四　如需补充实网演练，打开“公开见证”，查第 {FEATURED["round"]} 轮的 {FEATURED["promoted"]}，在“取证复算”保存公开材料。此处的签号与摄影夜谈相互独立。
"""
    if online:
        guide += """
五　点击“开始实网联调”并确认，约 40 秒内前往独立登记处，进入体验身份，确认报名并保存回执。不要输入任何个人资料。关闭主页面后演练进程仍继续运行。
六　实网联调只向预先固定的 drand 中继请求原轮信标。网络不通时保留原轮和已取得的公开材料。单次练习约 2 分半，取证超时后不改轮。结束时本轮临时登记和公告地址关闭，公开结果留在本机。
"""
    else:
        guide += "\n仅回放已保存的真实 Quicknet 材料。查看外部原件需另行联网。发起新一轮请使用实网体验版。\n"
    guide += "\n所有身份、见证与席位仅为课程演示。未认证外部独立性。正式机构及见证人请使用独立端，不要在演练设备上导入正式密钥。\n"
    entries['先读我.txt'] = txt(guide)
    entries['双击启动.cmd'] = launcher(r'scripts\classroom.mjs',portable)
    entries['scripts/classroom.mjs'] = f"""
import {{fileURLToPath}} from 'node:url'
process.chdir(fileURLToPath(new URL('../',import.meta.url)))
process.env.PORT='{port}'
process.env.QX_OFFLINE='{"0" if online else "1"}'
process.env.QX_HOME='.local/demo'
process.env.QX_TRIAL_DIR='.local/quicknet'
delete process.env.QX_TRUST_DIR
await import('./launch.mjs')
""".encode()
    for dep in ('vue','@vue/runtime-dom','@vue/runtime-core','@vue/shared','@vue/reactivity','vue-router','vue-i18n',
                '@dcloudio/uni-h5','@dcloudio/uni-app','@dcloudio/uni-components','lucide-static'):
        for copy in ('LICENSE','license.md'):
            path = ROOT/'node_modules'/dep/copy
            if path.is_file():
                entries[f'licenses/{dep}/{copy}'] = path.read_bytes()
    return bundle(entries,name,"Qianxu-trial" if online else "Qianxu",portable)

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--portable",action="store_true")
    parser.add_argument("--online",action="store_true")
    args=parser.parse_args()
    assemble(args.online)
    if args.portable:
        assemble(args.online,True)
