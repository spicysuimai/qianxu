"""Execute clean, isolated copies. No contact with real participants.
--online enters a wall-clock Quicknet demonstration and temporarily stops registration.
Only role processes can read their own keys. No private data is logged or retained.
"""
from pathlib import Path
from contextlib import ExitStack
from tempfile import TemporaryDirectory
from urllib.request import Request, build_opener, ProxyHandler
from urllib.error import HTTPError
from zipfile import ZipFile
from hashlib import sha256
from subprocess import Popen, PIPE, run, STDOUT
import secrets, json, time, os, argparse, socket, shutil, re
from pack_roles import DIST, VERSION, NAMES, FEATURED, ROOT, ROLE_VERSIONS

names = {**NAMES,'trial':'实网体验','classroom':'离线演示'}
opener = build_opener(ProxyHandler({}))
env = {k:v for k,v in os.environ.items() if k in (
         'SystemRoot','SYSTEMROOT','WINDIR','TMP','TEMP','USERPROFILE','LOCALAPPDATA','HOME','PATH','Path','TMPDIR')}
env['QX_LOCAL_STDIN']='1'
checked = {}
clock = lambda:int(time.time()*1000)
digest = lambda data:sha256(data).hexdigest()


def save(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf8')
    return path


def load(path):
    return json.loads(path.read_bytes())


def get(origin,path,body=None,token='',status=200):
    headers={'Origin':origin,'Content-Type':'application/json'}
    if token:
        headers['Authorization']='Bearer '+token
    data=json.dumps(body,ensure_ascii=False,separators=(',',':')).encode() if body is not None else None
    try:
        with opener.open(Request(origin+path,headers=headers,data=data),timeout=12) as resp:
            assert resp.status==status
            raw=resp.read()
            return json.loads(raw) if resp.headers.get_content_type()=='application/json' else raw
    except HTTPError as err:
        if status==err.code:
            return err.code
        raise RuntimeError(f'{path} returned {err.code}: '+str(json.loads(err.read()).get('error'))[:130]) from None


def until(condition,deadline=None):
    deadline=deadline or clock()+10000
    while clock()<deadline:
        try:
            result=condition()
            if result:return result
        except OSError:
            pass
        time.sleep(.35)
    raise RuntimeError('timed out waiting for expected role state')


def wait_for(time_ms):
    time.sleep(max(0,(time_ms-clock()+60)/1000))


def free():
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        return s.getsockname()[1]


def unpack(temp,role,portable,tag=None):
    name='签序-'+names[role]+('-Win64' if portable else '')+'-'+ROLE_VERSIONS.get(role, VERSION)+'.zip'
    source=DIST/name
    assert digest(source.read_bytes())==source.with_suffix('.zip.sha256').read_text(encoding='utf8').split()[0]
    with ZipFile(source) as z:
        assert z.testzip() is None
        directory=temp/(tag or role)
        z.extractall(directory)
        root=directory/z.namelist()[0].split('/')[0]
    lines=(root/'SHA256SUMS.txt').read_text(encoding='utf8').splitlines()
    for line in lines:
        checksum,rel=line.split('  ',1)
        assert digest((root/rel).read_bytes())==checksum,rel
    assert len(lines)+1==sum(p.is_file() for p in root.rglob('*'))
    if portable:
        assert (root/'runtime/node.exe').is_file()
    assert not list(root.rglob('vault.json')) and not list(root.rglob('*.sqlite*'))
    checked[name]={'files':len(lines)+1,'sha256':digest(source.read_bytes())}
    return root


def exe(directory):
    portable=directory/'runtime/node.exe'
    return str(portable if portable.exists() else shutil.which('node'))


def invoke(directory,*args,pw=None,expect=0):
    output=run([exe(directory),*map(str,args)],input=(pw or '')+'\n',text=True,encoding='utf8',cwd=directory,
                stdout=PIPE,stderr=STDOUT,env=env,timeout=20)
    assert output.returncode==expect, (args[0],output.returncode,output.stdout[:380])
    return output.stdout.strip()


def stop(child):
    if child.poll() is None:
        child.terminate()
        child.wait(timeout=7)


def service(stack,directory,*args,pw=None,custom=None):
    child=Popen([exe(directory),*map(str,args)],env={**env,**(custom or {})},cwd=directory,text=True,encoding='utf8',
                stdin=PIPE,stdout=PIPE,stderr=STDOUT)
    stack.callback(stop,child)
    child.stdin.write((pw or '')+'\n')
    child.stdin.close()
    return child


def launch_witness(stack,kit,directory):
    child=service(stack,kit,'tools/witness/start.mjs',directory)
    for line in child.stdout:
        if line.startswith('http://127.0.0.1:'):
            origin,token=line.strip().split('/#')
            assert b'witness.js' in get(origin,'/')
            def api(action,payload=None,status=200):
                return get(origin,'/'+action,payload or {},token,status)
            return api
    raise RuntimeError('witness service stopped before launch')


def smoke(temp,portable):
    with ExitStack() as stack:
        for name in names:
            kit=unpack(temp,name,portable)
            if name=='verify':
                assert not (kit/'server').exists() and not (kit/'ceremony/office.mjs').exists()
                folder='docs/quicknet/'+str(FEATURED['round'])+'/'
                report=json.loads(invoke(kit,'tools/verify/verify.mjs','--bundle',folder+'bundle.json','--trace','QX-017',expect=8))
                assert report['trace']['rank']==FEATURED['rank'] and report['toolMatches']
                bare=json.loads(invoke(kit,'tools/verify/verify.mjs','--trust',folder+'trust.json','--receipt',folder+'receipt.json',
                           '--beacon',folder+'beacon.json',expect=2))
                assert bare['replay']['J']==report['replay']['J']==FEATURED['J']
                runner=service(stack,kit,'tools/observer/start.mjs')
                origin=next(s.strip() for s in runner.stdout if s.startswith('http://127.0.0.1:'))
                assert get(origin,'/version')['hash']==FEATURED['toolHash']
                assert len(get(origin,'/'))>2000
                stop(runner)
            if name=='witness':
                assert not (kit/'ceremony/registry.mjs').exists() and not (kit/'server/index.mjs').exists()
                api=launch_witness(stack,kit,temp/'new-witness')
                assert api('status')['toolHash']==FEATURED['toolHash']
                pw=secrets.token_hex(24)
                api('init',{'role':'w1','env':'live','holder':'test-owner','password':pw},400)
                card=api('init',{'role':'w1','env':'demo','holder':'test-owner','password':pw})['card']
                assert api('lock')['locked'] and api('unlock',{'password':pw})['card']==card
            if name=='office':
                assert FEATURED['toolHash'] in invoke(kit,'ceremony/office.mjs','manifest')
                pw=secrets.token_hex(24)
                vault=temp/'board'
                invoke(kit,'ceremony/office.mjs','init',vault,'board','demo','public-board',pw=pw)
                assert load(vault/'card.json')['role']=='board'
                port=free()
                child=service(stack,kit,'ceremony/office.mjs','serve',vault,port,pw=pw)
                until(lambda:get('http://127.0.0.1:'+str(port),'/health')['role']=='board')
                stop(child)
            if name in ('classroom','trial'):
                port=free()
                child=service(stack,kit,'scripts/serve.mjs',custom={'PORT':str(port),'QX_OFFLINE':str(int(name=='classroom'))})
                origin='http://127.0.0.1:'+str(port)
                until(lambda:get(origin,'/api/health')['version']==VERSION)
                assert len(get(origin,'/api/state')['events'])==8
                assert get(origin,'/api/quicknet')['canStart']==(name=='trial')
                assert get(origin,'/api/quicknet/'+FEATURED['rid'])['report']['replay']['J']==FEATURED['J']
                assert len(get(origin,'/'))>150
                stop(child)
            print('OK',name,'portable' if portable else 'slim',flush=True)
def online(temp,portable):
    tape=[]
    def log(step,**more):
        event={'at':clock(),'step':step,**more}
        print(event,flush=True)
        tape.append(event)
    with ExitStack() as stack:
        reg=unpack(temp,'office',portable,'register-service')
        board=unpack(temp,'office',portable,'bulletin-service')
        observer=unpack(temp,'verify',portable,'observer')
        cards=temp/'cards'
        cards.mkdir()
        clients={}
        secrets_by_role={}
        for i in range(1,5):
            role='w'+str(i)
            kit=unpack(temp,'witness',portable,role)
            api=launch_witness(stack,kit,temp/('vault-'+role))
            password=secrets.token_hex(24)
            secrets_by_role[role]=password
            card=api('init',dict(env='demo',role=role,holder='custodian-'+role,password=password))['card']
            save(cards/(role+'.json'),card)
            clients[role]=api
        origins={}
        ports={}
        vault={}
        office='ceremony/office.mjs'
        prep='ceremony/prepare.mjs'
        for role,kit in [('registry',reg),('board',board)]:
            ports[role]=free()
            origins[role]='http://127.0.0.1:'+str(ports[role])
            vault[role]=temp/('vault-'+role)
            secrets_by_role[role]=secrets.token_hex(24)
            invoke(kit,office,'init',vault[role],role,'demo','custodian-'+role,pw=secrets_by_role[role])
            shutil.copyfile(vault[role]/'card.json',cards/(role+'.json'))
        def admin(kit,role,action,*args):
            return invoke(kit,office,action,vault[role],*args,pw=secrets_by_role[role])
        def launch(kit,role):
            proc=service(stack,kit,office,'serve',vault[role],ports[role],pw=secrets_by_role[role])
            until(lambda:get(origins[role],'/health')['role']==role)
            return proc
        # The only role that sees a participant's synthetic entry bearer is the test registrar.
        roster=[{'role':'host','subject':'owner'}]+[{'role':'student','subject':'test-person-'+str(i)} for i in range(12)]
        admin(reg,'registry','issue',save(temp/'list.json',roster),temp/'codes.json')
        codes=load(temp/'codes.json')
        event=temp/'event.json'
        config=temp/'public.json'
        approved=temp/'approved'
        invoke(board,prep,'template','demo',event)
        data=load(event)
        data['origins']=origins
        start=clock()
        m=data['mandate']
        m.update(dict(slot='unpacked-'+str(start),title='独立端解压联调',seats=1,mode='care',
            eligibility='本场仅限合成身份',open=start+11500,close=start+27000,
            review=start+31000,bind=start+66500,plan=start+99000,settle=start+134000,start=start+480000))
        invoke(board,prep,'assemble',save(event,data),cards,config)
        invoke(board,office,'compose',config,approved)
        raw=(approved/'trust.json').read_bytes()
        trust=load(approved/'trust.json')
        assert trust['toolHash']==FEATURED['toolHash']
        rid=trust['rid']
        T=digest(raw)
        assert T in invoke(reg,prep,'preview',approved/'policy.json')
        for role,kit in [('registry',reg),('board',board)]:
            admin(kit,role,'pin',approved/'policy.json',T)
        bulletin=launch(board,'board')
        admin(reg,'registry','register',rid,temp/'codes.json')
        registrar=launch(reg,'registry')
        def b(part):return get(origins['board'],'/b/'+rid+'/'+part)
        def submit(action,value):return get(origins['board'],'/submit/'+rid+'/'+action,value)
        def r(op,body=None,code=''):return get(origins['registry'],'/r/'+rid+'/'+op,body,code)
        def action(code,which):
            challenge=r('challenge',{'action':which,'note':''},code)
            return r('confirm',{'nonce':challenge['nonce']},code)
        s=b('summary')
        target=s['targetAt']
        assert s['T']==T
        log('registered',rid=rid,T=T,round=s['round'],target=target,portable=portable)
        wait_for(m['open'])
        for row in codes[1:]:action(row['code'],'join')
        assert r('public')['count']==12
        log('accepted',count=12)
        wait_for(m['review'])
        until(lambda:b('summary')['lock'],m['bind'])
        for role,api in clients.items():
            packet=r('packet-'+role)
            params={'rid':rid,'fingerprint':T,'packet':json.dumps(packet,ensure_ascii=False,separators=(',',':'))}
            result=api('review',params)
            view=result['view']
            assert view['T']==T and len(view['rates'])==12 and all(x['fraction']=='1/12' for x in view['rates'])
            signature=api('sign',{'reviewId':result['reviewId'],'checks':[True]*4,'suffix':view['C'][-8:]})
            api('submit',{'rid':rid,'C':signature['C']})
            api('lock')
        signed=b('sealed')
        assert len(signed['receipt']['witnesses'])==3 and b('summary')['extra']==['w4']
        assert 'beacon' not in signed and 'reveal' not in signed
        assert signed['receipt']['posted'][0][3]<=m['bind']
        log('complete-seal',C=signed['receipt']['C'],posted=signed['receipt']['posted'][0][3])
        stop(registrar)
        assert clock()<target
        log('registry-offline')
        wait_for(target)
        until(lambda:b('summary')['received'],m['settle']+10000)
        original=b('bundle')
        assert 'draw' not in original and 'reveal' not in original
        def replay(bundle,expected):
            file=save(temp/'public-bundle.json',bundle)
            return json.loads(invoke(observer,'tools/verify/verify.mjs','--bundle',file,'--rid',rid,'--fingerprint',T,expect=expected))
        bare=replay({**signed,'beacon':original['beacon']},2)
        assert bare['replay']['order'] and len(bare['replay']['order'])==12
        log('replay-while-registry-offline',J=bare['replay']['J'])
        w=clients['w1']
        w('unlock',dict(password=secrets_by_role['w1']))
        proof=w('reveal',dict(rid=rid,beacon=json.dumps(original['beacon'])))
        submit('disclose',proof)
        result=b('bundle')
        assert result['reveal']==proof and 'draw' not in result
        assert replay(result,2)['replay']['J']==bare['replay']['J']
        log('escrow-recovered',matching=True)
        registrar=launch(reg,'registry')
        until(lambda:b('summary')['announced'],m['settle']+12500)
        assert b('bundle')['draw']['order']==bare['replay']['order']
        log('registrar-recovered')
        if clock()<m['settle']-2200:
            winner=int(bare['replay']['order'][0].split('-')[1])
            action(codes[winner]['code'],'release')
            until(lambda:b('summary')['seq']==1,m['settle']+10000)
            log('promoted',ticket=bare['replay']['order'][1])
        wait_for(m['settle'])
        until(lambda:b('summary')['status']=='closed',clock()+18000)
        final=b('bundle')
        report=replay(final,8)
        assert report['replay']['J']==bare['replay']['J']
        assert not report['certified'] and report['changes']['final']
        assert report['changes']['seq']==1
        message=r('receipt',code=codes[winner]['code'])
        material=save(temp/'own-local-check.json',dict(
            sources=dict(bundle=json.dumps(final,ensure_ascii=False,separators=(',',':'))),
            projection=json.dumps(b('projection')),supplements=json.dumps(b('supplements')),
            personal=json.dumps(message)))
        test="import {evaluate} from './tools/observer/start.mjs';import {readFileSync} from 'node:fs';const x=evaluate(JSON.parse(readFileSync(process.argv[1])));if(x.code!==8||!x.personalCheck?.includes('1/12'))process.exit(1);console.log('match')"
        assert invoke(observer,'--input-type=module','-e',test,material)=='match'
        log('own-private-check',exact='1/12',matches=True)
        log('closed',J=report['replay']['J'],seq=report['changes']['seq'],certified=False)
        dest=ROOT/'docs'/'quicknet'/str(s['round'])
        dest.mkdir(exist_ok=False)
        for part,value in {'timeline':tape,'bundle':final,'projection':b('projection'),'supplements':b('supplements'),'heads':b('heads'),**final}.items():
            save(dest/(part+'.json'),value)
        stop(registrar);stop(bulletin)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--portable',action='store_true')
    parser.add_argument('--online',action='store_true')
    args=parser.parse_args()
    for portable in ([False,True] if args.portable else [False]):
        with TemporaryDirectory(prefix='qx-check-') as folder:
            smoke(Path(folder),portable)
    if args.online:
        with TemporaryDirectory(prefix='qx-independent-') as folder:
            online(Path(folder),args.portable)
    (ROOT/'.local').mkdir(exist_ok=True)
    save(ROOT/'.local'/('kits-win.json' if args.portable else 'kits-slim.json'),checked)
