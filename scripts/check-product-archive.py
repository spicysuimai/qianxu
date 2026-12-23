"""Exercise an extracted Windows portable copy on a private port without opening a user's browser."""
import os,sys,subprocess,time,json,socket
from check_product_release import prepare_preview
from pathlib import Path
from urllib.request import build_opener, ProxyHandler

root=Path(__file__).resolve().parents[1]
app=prepare_preview()
assert app.is_dir() and not (app/'node_modules').exists()
assert (app/'runtime/node.exe').is_file()
assert (app/'scripts/product-preview.mjs').is_file()
with socket.socket() as s:
    s.bind(('127.0.0.1',0))
    port=s.getsockname()[1]
env={k:v for k,v in os.environ.items() if k in ['SystemRoot','SYSTEMROOT','WINDIR','PATH','Path','TMP','TEMP','USERPROFILE','LOCALAPPDATA','HOME','BROWSER']}
env.update(QX_PREVIEW_PORT=str(port), QX_CHECK_INSTANCE='http://127.0.0.1:'+str(port),NODE_PATH='',NODE_OPTIONS='')
p=subprocess.Popen([str(app/'runtime/node.exe'),'scripts/product-preview.mjs'],cwd=app,env=env,
       stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW)
try:
    opener=build_opener(ProxyHandler({}))
    for _ in range(160):
        if p.poll() is not None: raise RuntimeError(p.stdout.read().decode('utf8',errors='replace')[:680])
        try:
            with opener.open(env['QX_CHECK_INSTANCE']+'/health',timeout=1) as r:
                body=json.load(r)
            assert body=={'name':'qianxu-local-preview','version':'0.3.0','bound':False}
            break
        except OSError:
            time.sleep(.1)
    else: raise RuntimeError('did not start')
    print('Extracted Win64 runtime online, no node_modules.',flush=True)
    with opener.open(env['QX_CHECK_INSTANCE']+'/%E7%95%8C%E9%9D%A2%E9%A2%84%E8%A7%88.html') as r: assert r.read().count(b'<figure>')==13
    subprocess.run(['node','scripts/check-product-preview.mjs']+(['--online'] if '--online' in sys.argv else []),cwd=root,env=env,timeout=324,check=True)
    print('Portable application full browser QA passed.',flush=True)
finally:
    if p.poll() is None:
        p.terminate()
        p.wait(timeout=10)
