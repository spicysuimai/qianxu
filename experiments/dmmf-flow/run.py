"""Offline paired simulation only. No accounts or live draw. Exact order3 integer widths."""
from pathlib import Path
import multiprocessing as mp
from itertools import accumulate
from bisect import bisect_right
import sys,time
HERE=Path(__file__).resolve().parent
OLD=HERE.parent/'repeat-wins'
sys.path.insert(0,str(HERE.parent/'focus8-ratios'))
from simulate import keys,digest,shuffle,draw,uniform,widths
R=10_000
# name, n, seats, length, constant positions, number replaced per round
CASES=[
 ('flow-100-1',100,1,200,20,20),
 ('fixed-100-1',100,1,200,100,0),
 ('flow-100-5',100,5,40,20,20),
 ('flow-50-5',50,5,20,10,10),
 ('slow-100-1',100,1,200,20,5),
 ('fast-100-1',100,1,200,20,40),
 ('open-100-1',100,1,200,0,20),
 ('check-100-1',100,1,200,20,20),
]
LABELS=('equal','v2','priority','early','balance','near','wide')
def batch(job):
    (case,n,k,T,core,m),lo,hi=job
    w=n//k
    assert n==k*w and w<=100
    full=[min(7,g+1) if g else 0 for g in range(T+1)]
    # 0, 1, 2, 3, 4, 5, 6, 7 map to N, source, neutral, 2, 5, 12, 24, 36 points
    scaled=[min(v,4 if g*4<w else 5 if g*2<w else 7) for g,v in enumerate(full)]
    history=[(j*2<=w) for j in range(T+1)]
    result=bytearray()
    turnover=bytearray()
    for path in range(lo,hi):
        # Every current individual has attended all rounds since entry in these synthetic panels.
        entered=[1]*n
        last=[[-999]*n for _ in range(6)]
        prev=[[-999]*n for _ in range(6)]
        for t in range(1,T+1):
            K,Z=keys(case,path,t)
            if m and t>1:
                swap=shuffle(Z,'turnover',core,n)[:m]
                turnover.extend(j+1 for j in swap)
                for j in swap:
                    entered[j]=t
                    for a,b in zip(last,prev): a[j]=b[j]=-999
            pool=shuffle(K,'pool',0,n)
            seed=int(digest(['qx/rng/3',K,'offset',0,0]),16)
            rand=(pool,shuffle(K,'win',0,k),[],K,seed)
            if k==1: result.append(pool[uniform(K,'offset',0,n,seed)]+1)
            else: result.extend(draw([0]*n,n,k,rand,True)[1])
            before=t-w
            recent=t-w//2
            ages=[t-j for j in entered]
            for a,(L,V) in enumerate(zip(last,prev)):
                score=scaled if a in (1,3,4,5) else full
                # incumbent v2, priority only, early only, combined, last half-cycle, all prior winners
                bound=(t-1 if a<4 else recent if a==4 else before)
                early=a in (2,3)
                st=[1 if l>=bound or v>=before or (early and l>=before and history[g])
                    else (2 if l>=before else score[min(g,t-1-l)]) for l,v,g in zip(L,V,ages)]
                if k==1:
                    den,weights=widths(n,k,tuple(st.count(z) for z in range(8)))
                    x=uniform(K,'offset',0,den,seed)
                    ends=list(accumulate(map(weights.__getitem__,map(st.__getitem__,pool))))
                    assert ends[-1]==den
                    ix=pool[bisect_right(ends,x)]
                    result.append(ix+1)
                    V[ix]=L[ix]; L[ix]=t
                else:
                    top=draw(st,n,k,rand)[1]
                    result.extend(top)
                    for j in top:
                        ix=j-1
                        V[ix]=L[ix]; L[ix]=t
    return lo,hi,result,turnover

def run(workers,selected):
    import numpy as np
    start=time.monotonic()
    with mp.Pool(workers) as pool:
        for case in CASES:
            name,n,k,T,c,m=case
            if selected and name not in selected:continue
            wins=np.empty((R,T,len(LABELS),k),dtype=np.uint8)
            moves=np.empty((R,T-1,m),dtype=np.uint8)
            jobs=[(case,j,j+100) for j in range(0,R,100)]
            done=0
            for a,b,raw,turnover in pool.imap_unordered(batch,jobs):
                wins[a:b]=np.frombuffer(raw,dtype=np.uint8).reshape(wins[a:b].shape)
                moves[a:b]=np.frombuffer(turnover,dtype=np.uint8).reshape(moves[a:b].shape)
                done+=b-a
                if done%2500==0: print(name,done,round(time.monotonic()-start,1),flush=True)
            assert wins.min()>=1 and wins.max()<=n
            if k>1: assert (np.diff(np.sort(wins,axis=-1).astype(int),axis=-1)>0).all()
            if (OLD/(name+'.npz')).exists():
                with np.load(OLD/(name+'.npz')) as old:
                    assert np.array_equal(old['winners'][:,:,0],wins[:,:,0])
                    assert np.array_equal(old['winners'][:,:,5],wins[:,:,1])
                    assert np.array_equal(old['moves'],moves)
                    print('matched archive',name,flush=True)
            if m: assert moves.min()>c and moves.max()<=n
            np.savez_compressed(HERE/(name+'.npz'),labels=np.array(LABELS),winners=wins,moves=moves)
            print('saved',name,round(time.monotonic()-start,1),flush=True)
if __name__=='__main__':
    run(int(sys.argv[1]) if len(sys.argv)>1 else 7,sys.argv[2:])