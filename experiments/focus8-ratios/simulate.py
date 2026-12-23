"""Offline study only. Input indices are public, deterministic lab cases, not formal draws."""
from pathlib import Path
import hashlib, json, math, time, os, sys, multiprocessing as mp
from functools import lru_cache
from array import array
BASE=Path(__file__).resolve().parent
RUNS=10000
CASES=[(30,10),(100,1),(100,5),(10,1),(50,5),(40,8),(15,5),(90,30),(20,10),(30,20),(20,16),(20,19),(10,10),(5,10)]
SWITCH=(10,10,3,3,1,1,15,15,24,24,10,10)
SCORES=(0,0,0,2,5,12,24,36) # N,R,L1..L6
NEXT=(2,2,3,4,5,6,7,7)
LIMIT=1<<256
sha=hashlib.sha256
def plan():
    yield 'static-30-10',30,(10,)
    for n,s in CASES:
        for m in ('fixed','flow'):
            yield f'{m}-{n}-{s}',n,(s,)*12
    for m in ('fixed','flow'):
        yield m+'-switch',30,SWITCH

def digest(a):
    return sha(json.dumps(a,separators=(',',':')).encode('ascii')).hexdigest()
def keys(name,i,t):
    if name in ('fixed-30-10','flow-30-10'):
        return digest(['qx/lab/3',name[:name.index('-')]+'-12',i,t]),digest(['qx/turnover/3',i,t])
    return digest(['qx/ratio/1',name,i,t]),digest(['qx/ratio-move/1',name,i,t])

REJECT=tuple(LIMIT-LIMIT%m if m else 0 for m in range(301))
TAIL=tuple((str(j)+',0]').encode('ascii') for j in range(300))
def uniform(key,use,step,m,x):
    if m==1: return 0
    j=0
    while x>=LIMIT-LIMIT%m:
        j+=1
        x=int(digest(['qx/rng/3',key,use,step,j]),16)
    return x%m
def shuffle(key,use,lo,hi):
    p=list(range(lo,hi))
    h=sha(('["qx/rng/3","'+key+'","'+use+'",').encode('ascii'))
    for step,j in enumerate(range(hi-lo-1,0,-1)):
        src=h.copy()
        src.update(TAIL[step])
        x=int.from_bytes(src.digest(),'big')
        i=x%(j+1) if x<REJECT[j+1] else uniform(key,use,step,j+1,x)
        p[i],p[j]=p[j],p[i]
    return p
@lru_cache(maxsize=150000)
def widths(n,k,c):
    r=c[1]
    W=sum(a*b for a,b in zip(c,SCORES))
    H=min(W,8*r)
    A=min(6*k,3*(n-k))
    if not H*A:
        g=math.gcd(k,n)
        return n//g,(k//g,)*8
    # alpha=A/(2n), r and W positive. Only present denominators enter the gcd.
    v=math.lcm(W,r)
    D=200*n*v
    nums=[200*k*v+A*H*s*(v//W) for s in SCORES]
    nums[1]=200*k*v-A*H*(v//r)
    assert sum(a*b for a,b in zip(c,nums))==k*D
    assert nums[1]*100*n>=76*k*D and nums[0]*n==nums[2]*n==k*D
    assert 0<=min(nums)<=max(nums)<=D and (k==n or max(nums)<D)
    assert (max(nums)-200*k*v)*100*n<=min(108*k,54*(n-k))*D
    g=math.gcd(D,*(x for a,x in zip(c,nums) if a))
    return D//g,tuple(x//g if a else 0 for a,x in zip(c,nums))

def draw(state,n,k,rand,equal=False):
    pool,win,wait,key,x=rand
    if equal:
        g=math.gcd(n,k)
        D,w=n//g,(k//g,)*8
    else:
        D,w=widths(n,k,tuple(state.count(j) for j in range(8)))
    u=uniform(key,'offset',0,D,x)
    pos=u
    end=0
    yes=[];no=[]
    for j in pool:
        end+=w[state[j]]
        if end>pos:
            yes.append(j)
            pos+=D
        else:
            no.append(j)
    assert end==k*D and len(yes)==k and pos==u+end
    post=[NEXT[z] for z in state]
    for j in yes: post[j]=1
    order=bytes(yes[j]+1 for j in win)+bytes(no[j]+1 for j in wait)
    return post,order,D,u

def batch(args):
    name,n,seats,beg,stop=args
    flow=name.startswith('flow')
    static=name.startswith('static')
    m=n//5
    rank=bytearray();fork=bytearray();moves=bytearray()
    meta=array('Q')
    for i in range(beg,stop):
        eq=([0,1,5]*10 if static else [0]*n)
        focus=eq.copy()
        for t,s in enumerate(seats,1):
            k=min(s,n)
            key,kt=keys(name,i,t)
            if flow and t>1:
                rot=shuffle(kt,'turnover',m,n)[:m]
                moves.extend(j+1 for j in rot)
                for j in rot:
                    eq[j]=focus[j]=0
                    if 5<=t<=10: shadow[j]=0
            inputs=(shuffle(key,'pool',0,n),shuffle(key,'win',0,k),shuffle(key,'wait',0,n-k),
                key,int(digest(['qx/rng/3',key,'offset',0,0]),16))
            eq,oe,de,ue=draw(eq,n,k,inputs,True)
            focus,of,df,uf=draw(focus,n,k,inputs)
            rank.extend(oe);rank.extend(of)
            meta.extend((de,ue,df,uf))
            if t==4: shadow=eq.copy()
            if 5<=t<=10:
                shadow,fs,_,_=draw(shadow,n,k,inputs)
                fork.extend(fs)
    return beg,stop,bytes(rank),moves,meta.tobytes(),fork

def run(workers,only=()):
    import numpy as np
    t0=time.monotonic()
    with mp.Pool(workers) as pool:
        for name,n,seats in plan():
            if only and name not in only: continue
            turns=len(seats)
            out=dict(order=np.empty((RUNS,turns,2,n),'u1'),
                moves=np.empty((RUNS,turns-1,n//5 if name.startswith('flow') else 0),'u1'),
                info=np.empty((RUNS,turns,4),'u8'),
                shadow=np.empty((RUNS,6 if turns==12 else 0,n),'u1'))
            args=[(name,n,seats,i,min(i+100,RUNS)) for i in range(0,RUNS,100)]
            for a,b,*blobs in pool.imap_unordered(batch,args):
                for target,blob in zip(out.values(),blobs):
                    target[a:b]=np.frombuffer(blob,target.dtype).reshape(target[a:b].shape)
            assert np.all(np.sort(out['order'],axis=-1)==np.arange(1,n+1))
            assert np.all(np.sort(out['shadow'],axis=-1)==np.arange(1,n+1))
            if turns==12: assert np.array_equal(out['order'][:,:2,0],out['order'][:,:2,1])
            if name in ('fixed-30-10','flow-30-10'):
                old=BASE.parent/'care2-12'/(name.split('-')[0]+'-12.npz')
                if old.exists():
                    with np.load(old) as z:
                        assert np.array_equal(z['order'][:,:,[0,3]],out['order'])
                        assert np.array_equal(z['fork'][:,1,3],out['shadow'][:,:,:10])
                        print('prior 30/10 verified',name,flush=True)
            if min(seats)>=n: assert np.array_equal(out['order'][:,:,0],out['order'][:,:,1])
            np.savez_compressed(BASE/'raw'/(name+'.npz'),seats=np.array(seats),**out)
            print(name,round(time.monotonic()-t0,1),'s',flush=True)
if __name__=='__main__':
    (BASE/'raw').mkdir(exist_ok=True)
    run(int(sys.argv[1]) if len(sys.argv)>1 else 5,sys.argv[2:])