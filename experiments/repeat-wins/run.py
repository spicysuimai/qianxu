"""离线合成试验。沿用已归档 focus8 的公开实验输入和 order3 整数抽样，只记录获席人。"""
from pathlib import Path
import sys, multiprocessing as mp, time
from itertools import accumulate
from bisect import bisect_right
from functools import lru_cache
import math
HERE=Path(__file__).resolve().parent
PRIOR=HERE.parent/'focus8-ratios'
sys.path.insert(0,str(PRIOR))
from simulate import keys,shuffle,digest,uniform,draw,widths,NEXT
R=10000
LABELS=('equal','focus8','short','half','cycle','cycle_zero')
CASES=((100,1,200),(100,5,40),(50,5,20))
def jobs():
    for n,k,T in CASES:
        for group in ('fixed','flow'): yield f'{group}-{n}-{k}',n,k,T

def run_part(params):
    name,n,k,T,lo,hi=params
    move=name.startswith('flow')
    m=n//5
    spans=(0,n//(5*k),n//(2*k),n//k,n//k)
    result=bytearray()
    turnover=bytearray()
    for pair in range(lo,hi):
        base=[[0]*n for _ in spans]
        last=[[-999]*n for _ in spans]
        prev=[[-999]*n for _ in spans]
        for t in range(1,T+1):
            K,Z=keys(name,pair,t)
            positions=shuffle(Z,'turnover',m,n)[:m] if move and t>1 else ()
            if positions: turnover.extend(i+1 for i in positions)
            rand=(shuffle(K,'pool',0,n),shuffle(K,'win',0,k),[],K,int(digest(['qx/rng/3',K,'offset',0,0]),16))
            # Equal and focus8-v1 are regenerated, then compared to archived trajectories.
            if k==1:
                result.append(rand[0][uniform(K,'offset',0,n,rand[-1])]+1)
            else:
                result.extend(draw([0]*n,n,k,rand,True)[1])
            for mode,w in enumerate(spans):
                b=base[mode]; L=last[mode]; V=prev[mode]
                for j in positions:
                    b[j]=0; L[j]=V[j]=-999
                cutoff=t-w
                if mode==0:
                    st=b
                elif mode==4:
                    st=[1 if v>=cutoff or z==1 else (2 if l>=cutoff else z)
                        for z,v,l in zip(b,V,L)]
                else:
                    st=[1 if v>=cutoff else z for z,v in zip(b,V)]
                if k==1:
                    den,weights=widths(n,1,tuple(st.count(v) for v in range(8)))
                    pos=uniform(K,'offset',0,den,rand[-1])
                    ends=list(accumulate(map(weights.__getitem__,map(st.__getitem__,rand[0]))))
                    assert ends[-1]==den
                    top=(rand[0][bisect_right(ends,pos)]+1,)
                else:
                    top=draw(st,n,k,rand)[1]
                result.extend(top)
                upd=list(map(NEXT.__getitem__,b))
                for j in top:
                    idx=j-1
                    V[idx]=L[idx]; L[idx]=t; upd[idx]=1
                base[mode]=upd
    return lo,hi,result,turnover

def experiment(workers):
    import numpy as np
    start=time.monotonic()
    with mp.Pool(workers) as pool:
        for name,n,k,T in jobs():
            blocks=[(name,n,k,T,j,j+100) for j in range(0,R,100)]
            arr=np.empty((R,T,len(LABELS),k),dtype='uint8')
            moves=np.empty((R,T-1,n//5 if name.startswith('flow') else 0),dtype='uint8')
            done=0
            for a,b,raw,rot in pool.imap_unordered(run_part,blocks):
                arr[a:b]=np.frombuffer(raw,dtype='uint8').reshape(arr[a:b].shape)
                moves[a:b]=np.frombuffer(rot,dtype='uint8').reshape(moves[a:b].shape)
                done+=b-a
                if done%2000==0: print(name,done,round(time.monotonic()-start,1),flush=True)
            assert np.all((arr>=1)&(arr<=n)) and (np.diff(np.sort(arr,axis=-1),axis=-1)>0).all()
            with np.load(PRIOR/'stats'/(name+'-long.npz')) as old:
                assert np.array_equal(old['winners'],arr[:,:,:2])
            with np.load(PRIOR/'raw'/(name+'.npz')) as old:
                assert np.array_equal(old['moves'],moves[:,:11])
            np.savez_compressed(HERE/(name+'.npz'),labels=np.array(LABELS),winners=arr,moves=moves)
            print('saved and matched',name,round(time.monotonic()-start,1),flush=True)
if __name__=='__main__': experiment(int(sys.argv[1]) if len(sys.argv)>1 else 6)