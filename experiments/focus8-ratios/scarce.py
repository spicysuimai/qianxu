"""Longer observation of original paired paths. Uses the same t schedule; no new selection of inputs."""
from simulate import BASE, RUNS, keys, shuffle, draw, digest
import csv, time, sys, multiprocessing as mp
def job(params):
    name,n,k,T,lo,hi=params
    moving=name.startswith('flow')
    m=n//5; b=bytearray()
    for pair in range(lo,hi):
        a=[0]*n
        f=[0]*n
        for t in range(1,T+1):
            K,X=keys(name,pair,t)
            if t>1 and moving:
                for idx in shuffle(X,'turnover',m,n)[:m]:
                    a[idx]=f[idx]=0
            # No wait-list promotions in this experiment. Only the first k positions are used.
            rand=(shuffle(K,'pool',0,n),shuffle(K,'win',0,k),[],K,int(digest(['qx/rng/3',K,'offset',0,0]),16))
            a,wa,_,_=draw(a,n,k,rand,True)
            f,wf,_,_=draw(f,n,k,rand)
            b.extend(wa); b.extend(wf)
    return lo,hi,b
def main():
    import numpy as np
    start=time.monotonic(); rows=[]
    with mp.Pool(int(sys.argv[1]) if len(sys.argv)>1 else 5) as pool:
        for n,k in [(50,5),(100,5),(100,1)]:
            for c in ['fixed','flow']:
                name=f'{c}-{n}-{k}'
                core=n if c=='fixed' else n//5
                T=2*n//k
                arr=np.empty((RUNS,T,2,k),'u1')
                for a,b,data in pool.imap_unordered(job,[(name,n,k,T,i,i+100) for i in range(0,RUNS,100)]):
                    arr[a:b]=np.frombuffer(data,dtype='u1').reshape(arr[a:b].shape)
                with np.load(BASE/'raw'/(name+'.npz')) as z:
                    assert np.array_equal(z['order'][:,:,:,:k],arr[:,:12])
                first=np.full((RUNS,2,n),T+1,dtype='u2')
                for t in reversed(range(T)):
                    np.put_along_axis(first,arr[:,t]-1,t+1,axis=2)
                np.savez_compressed(BASE/'stats'/(name+'-long.npz'),winners=arr,core=core,first=first[:,:,:core])
                for horizon in [T//2,T]:
                    for tag,values in [('miss',(first[:,:,:core]>horizon)*100),('wasted',np.minimum(first[:,:,:core]-1,horizon))]:
                        avg=values.mean(2)
                        delta=avg[:,1]-avg[:,0]
                        ci=1.96*delta.std(ddof=1)/np.sqrt(RUNS)
                        rows.append(dict(case=name,rounds=horizon,tracked=core*RUNS,metric=tag,equal=avg[:,0].mean(),
                          focus=avg[:,1].mean(),delta=delta.mean(),lo=delta.mean()-ci,hi=delta.mean()+ci))
                print(name,T,round(time.monotonic()-start,2),'s',flush=True)
                with open(BASE/'scarce.csv','w',encoding='utf-8-sig',newline='') as f:
                    w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader();w.writerows(rows)
if __name__=='__main__':main()