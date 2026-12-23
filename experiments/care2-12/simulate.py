"""仅供 30 人争 10 席的合成实验，不能用于正式开奖。Python 3.11 + NumPy。"""
import sys, os, time, hashlib, json, math, multiprocessing as mp
from functools import lru_cache
from pathlib import Path
from array import array
HERE = Path(__file__).resolve().parent
PAIRS = 10000
POLICIES = ('equal','care2','focus4','focus8','focus12','cap8')
COHORTS = ('fixed-12','flow-12','cyanotype-01')
# 索引依次为 N, R, L1, L2, L3, L4, L5, L6+。仅供离线实验。
REQUEST = ((0,)*8,(0,0,0,1,2,3,3,3),*((0,0,0,2,5,12,24,36),)*3,(0,0,0,2,5,16,16,16))
MAX_R = (0,4,4,8,12,8)
NEXT = (2,2,3,4,5,6,7,7)
SPACE = 1<<256
sha = hashlib.sha256
def H(parts):
    return sha(json.dumps(parts,ensure_ascii=True,separators=(',',':')).encode('ascii')).hexdigest()

def integer(key, purpose, step, m, first=None):
    if m==1: return 0
    i=0
    while True:
        x=first if i==0 and first is not None else int(H(['qx/rng/3',key,purpose,step,i]),16)
        if x<SPACE-SPACE%m: return x%m
        i+=1

ENDINGS={p:tuple(('","'+p+'",'+str(j)+',0]').encode('ascii') for j in range(30))
         for p in ('pool','win','wait','turnover','offset')}
def shuffle(key,purpose,start,stop):
    a=list(range(start,stop))
    prefix=b'["qx/rng/3","'+key.encode('ascii')
    suffix=ENDINGS[purpose]
    for j,i in enumerate(range(len(a)-1,0,-1)):
        x=int.from_bytes(sha(prefix+suffix[j]).digest(),'big')
        m=i+1
        h=x%m if x<SPACE-SPACE%m else integer(key,purpose,j,m,x)
        a[i],a[h]=a[h],a[i]
    return a

def inputs(cohort,pair,t):
    key=H(['qx/lab/3',cohort,pair]+([] if cohort=='cyanotype-01' else [t]))
    return (key,shuffle(key,'pool',0,30),shuffle(key,'win',0,10),shuffle(key,'wait',0,20),
            int(H(['qx/rng/3',key,'offset',0,0]),16))

@lru_cache(maxsize=50000)
def widths(policy, counts):
    a,r=counts[:2]
    scores=REQUEST[policy]
    W=sum(num*s for num,s in zip(counts,scores))
    hr=min(W,MAX_R[policy]*r)
    hn=min(W-hr,a) if policy==1 else 0
    if hr+hn==0: return 3,(1,)*8
    # 本试验 p=1/3，所有增减均以百分点为单位。先扩分再仅按在场档位约分。
    u=math.lcm(max(1,a),max(1,r),W)
    den=300*u
    w=[100*u+3*(hr+hn)*s*(u//W) for s in scores]
    if a: w[0]-=3*hn*(u//a)
    if r: w[1]-=3*hr*(u//r)
    assert sum(n*x for n,x in zip(counts,w))==den*10
    assert all(0<=x<=den for x in w)
    assert 300*w[0]>=97*den and (policy==1 or 3*w[0]==den)
    assert 300*w[1]>=(100-3*MAX_R[policy])*den
    g=math.gcd(den,*(v for n,v in zip(counts,w) if n))
    return den//g,tuple(v//g if n else 0 for n,v in zip(counts,w))

def draw(state,policy,rand,full):
    key,pool,win,wait,x=rand
    den,w=widths(policy,tuple(state.count(i) for i in range(8))) if policy else (3,(1,)*8)
    u=integer(key,'offset',0,den,x)
    mark=u
    end=0
    hit=[]
    other=[]
    for i in pool:
        end+=w[state[i]]
        if end>mark:
            hit.append(i)
            mark+=den
        elif full:
            other.append(i)
    assert end==den*10 and len(hit)==10 and mark==u+end
    post=[NEXT[v] for v in state]
    for i in hit: post[i]=1
    first=bytes(hit[j]+1 for j in win)
    if not full: return post,first
    order=first+bytes(other[j]+1 for j in wait)
    assert len(set(order))==30
    return post,order,(den,u,*w)

def batch(args):
    cohort,lo,hi=args
    static=cohort=='cyanotype-01'
    turns=1 if static else 12
    ids=bytearray()
    orders=bytearray()
    history=bytearray()
    params=array('I')
    forks=bytearray()
    for pair in range(lo,hi):
        people=list(range(1,31))
        randoms=[]
        moves=[]
        start=([0,3,5]*10 if static else [0]*30)
        states=[start]*len(POLICIES)
        checkpoints=[]
        for t in range(1,turns+1):
            rot=[]
            if t>1 and cohort=='flow-12':
                kt=H(['qx/turnover/3',pair,t])
                rot=shuffle(kt,'turnover',6,30)[:6]
                for j,i in enumerate(rot):
                    people[i]=31+6*(t-2)+j
            moves.append(rot)
            ids.extend(people)
            rand=inputs(cohort,pair,t)
            randoms.append(rand)
            for policy in range(len(POLICIES)):
                state=states[policy]
                for i in rot: state[i]=0
                history.extend(state)
                post,order,data=draw(state,policy,rand,True)
                states[policy]=post
                orders.extend(order)
                params.extend(data)
            if t in (2,4,6): checkpoints.append(states[0].copy())
        # 同一等权历史下重放，保存六轮获席票号。候补不参与结算。
        for k,cut in enumerate((2,4,6) if not static else ()):
            for policy in range(len(POLICIES)):
                state=checkpoints[k].copy()
                for t in range(cut,cut+6):
                    for i in moves[t]: state[i]=0
                    state,top=draw(state,policy,randoms[t],False)
                    forks.extend(top)
    return lo,hi,bytes(ids),bytes(orders),bytes(history),params.tobytes(),bytes(forks)

def run(workers):
    import numpy as np
    t0=time.monotonic()
    with mp.Pool(workers) as pool:
        for c in COHORTS:
            size=1 if c=='cyanotype-01' else 12
            base=(PAIRS,size)
            dims=base+(len(POLICIES),)
            out=dict(people=np.empty(base+(30,),np.uint8),order=np.empty(dims+(30,),np.uint8),
                     state=np.empty(dims+(30,),np.uint8),info=np.empty(dims+(10,),np.uint32),
                     fork=np.empty((PAIRS,0 if size==1 else 3,len(POLICIES),6,10),np.uint8))
            jobs=[(c,i,min(i+100,PAIRS)) for i in range(0,PAIRS,100)]
            done=0
            for lo,hi,*parts in pool.imap_unordered(batch,jobs):
                for arr,data in zip(out.values(),parts):
                    arr[lo:hi]=np.frombuffer(data,dtype=arr.dtype).reshape(arr[lo:hi].shape)
                done+=hi-lo
                if done%2000==0: print(c,done,round(time.monotonic()-t0,1),'s',flush=True)
            if size>1:
                assert np.all(out['order'][:,:2]==out['order'][:,:2,:1])
                for j,cut in enumerate((2,4,6)):
                    assert np.array_equal(out['fork'][:,j,0],out['order'][:,cut:cut+6,0,:10])
            assert np.all(np.sort(out['order'],axis=-1)==np.arange(1,31))
            np.savez_compressed(HERE/(c+'.npz'),policies=np.array(POLICIES),**out)
            print('saved',c,round(time.monotonic()-t0,1),'s',flush=True)

if __name__=='__main__':
    run(int(sys.argv[1]) if len(sys.argv)>1 else min(5,os.cpu_count() or 1))