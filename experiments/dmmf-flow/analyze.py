"""Aggregate paired, path-clustered estimates. Entry cohorts exclude the initial panel."""
from pathlib import Path
from run import HERE,CASES,LABELS,R
import csv,sys,time
import numpy as np
A=len(LABELS)
rows=np.arange(R)[:,None,None]
arms=np.arange(A)[None,:,None]
def stats(case):
    name,n,k,T,c,m=case
    H=T//2
    with np.load(HERE/(name+'.npz')) as z:
        assert list(z['labels'])==list(LABELS)
        wins=z['winners'].astype(np.int16)-1
        moves=z['moves']
    if name=='flow-50-5':
        assert np.array_equal(wins[:,:,1],wins[:,:,2]) and np.array_equal(wins[:,:,3],wins[:,:,4])
    records=[]
    def add(label,x,den=None,scale=1):
        if den is None: den=np.ones_like(x)
        den=np.broadcast_to(den,x.shape)
        if (den.sum(0)==0).any(): return
        rate=x.sum(0)/den.sum(0)
        mean=scale*rate
        infl=scale*(x-rate*den)/den.mean(0)
        for j,arm in enumerate(LABELS):
            data=[name,label,arm,int(den[:,j].sum()),float(x[:,j].sum()),mean[j]]
            for b in [0,1]:
                d=mean[j]-mean[b]
                ci=1.96*(infl[:,j]-infl[:,b]).std(ddof=1)/np.sqrt(R)
                data.extend([d,d-ci,d+ci])
            records.append(data)
    def cells():return np.zeros((R,A),dtype=np.int32)
    def col():return np.zeros((R,1),dtype=np.int32)
    received=np.zeros((R,A,n),np.int16)
    first=np.zeros_like(received)
    start=np.ones((R,n),np.int16)
    hits=cells()
    entrants=cells()
    repeat=cells()
    horizons=(2,5,10,20)
    obs={h:col() for h in horizons}
    success={h:cells() for h in horizons}
    for t in range(1,T+1):
        if m and t>1:
            ix=moves[:,t-2].astype(np.int16)-1
            np.put_along_axis(start,ix,t,axis=1)
        top=wins[:,t-1]
        idx=(rows,arms,top)
        entered=start[rows,top]
        fresh=first[idx]<entered
        first[idx]=np.where(fresh,t,first[idx])
        if c: received[idx]+=1
        if m and t>1:
            later=entered>1
            hits+=(entered==t).sum(2)
            entrants+=(fresh & later).sum(2)
            repeat+=(~fresh & later).sum(2)
            for h in horizons:
                if t<=h:continue
                i,p=np.nonzero(start==t-h+1)
                if not len(i):continue
                obs[h][:,0]+=np.bincount(i,minlength=R)
                positive=first[i,:,p]>=t-h+1
                for j in range(A):
                    success[h][:,j]+=np.bincount(i[positive[:,j]],minlength=R)
        if c and t in (H,T):
            suffix='half' if t==H else 'end'
            total=received[:,:,:c]
            when=np.where(first[:,:,:c],first[:,:,:c],T+1)
            assert ((total==0)==(when>t)).all()
            add('core-blank-'+suffix,(total==0).sum(2),np.full((R,1),c),100)
            add('core-misses-'+suffix,(np.minimum(when-1,t)).sum(2),np.full((R,1),c))
            add('core-variance-'+suffix,total.var(2))
            add('core-mean-'+suffix,total.sum(2),np.full((R,1),c))
            add('core-five-'+suffix,(total>=5).sum(2),np.full((R,1),c),100)
            if t==T:
                den=(when>H).sum(2)
                add('core-blank-after-half',(when>T).sum(2),den,100)
                add('core-misses-after-half',np.maximum(when-1-H,0).sum(2),den)
    if m:
        new=np.full((R,1),(T-1)*m)
        add('new',hits,new,100)
        add('entry-observed',entrants,new,100)
        add('entry-repeat-seats',repeat)
        add('entry-all-seats',entrants+repeat)
        for h in horizons:
            add('entry-'+str(h),success[h],obs[h],100)
    out=HERE/(name+'.csv')
    with out.open('w',encoding='utf8',newline='') as f:
        wr=csv.writer(f)
        wr.writerow('case,metric,arm,denominator,sum,mean,vs_equal,lo_equal,hi_equal,vs_v2,lo_v2,hi_v2'.split(','))
        wr.writerows(records)
    print(name,flush=True)
    for metric in ('core-blank-end','core-misses-after-half','entry-observed','entry-5','entry-10','new'):
        a=[r for r in records if r[1]==metric]
        if a:print(metric,a[0][3],*[round(r[5],5) for r in a],flush=True)
def merge():
    files=[HERE/(case[0]+'.csv') for case in CASES]
    if all(f.exists() for f in files):
        (HERE/'metrics.csv').write_bytes(files[0].read_bytes()+b''.join(f.read_bytes().split(b'\n',1)[1] for f in files[1:]))
if __name__=='__main__':
    for case in CASES:
        if len(sys.argv)==1 or case[0] in sys.argv[1:]:
            stats(case)
    merge()