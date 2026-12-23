"""补充跟踪。延长主实验使用的 t 序列，固定组30人、流动组固定6人均追至实际首中。"""
from pathlib import Path
import numpy as np
import csv,multiprocessing as mp,sys,time
from simulate import PAIRS, POLICIES, HERE, inputs, shuffle, draw, H
M=len(POLICIES)
LIMIT=120
def batch(args):
    cohort,lo,snap,mask=args
    result=np.zeros((len(mask),3,M,30),dtype='uint8')
    for b in range(len(mask)):
        pair=lo+b
        future={}
        for j,cut in enumerate((2,4,6)):
            track=np.flatnonzero(mask[b,j]).tolist()
            if not track: continue
            for policy in range(M):
                pending=set(track)
                state=snap[b,j].tolist()
                for elapsed in range(1,LIMIT+1):
                    t=cut+elapsed
                    if t not in future:
                        changes=shuffle(H(['qx/turnover/3',pair,t]),'turnover',6,30)[:6] if cohort=='flow-12' else ()
                        future[t]=(changes,inputs(cohort,pair,t))
                    rot,rand=future[t]
                    for pos in rot: state[pos]=0
                    state,top=draw(state,policy,rand,False)
                    for x in top:
                        if x-1 in pending:
                            result[b,j,policy,x-1]=elapsed
                            pending.remove(x-1)
                    if not pending: break
                assert not pending, '有人未中，不能丢弃或按达限日冒充中签'
    return lo,result

def experiment(c,pool,rows):
    with np.load(HERE/(c+'.npz')) as data:
        st=data['state'][:,:,0]
        fork=data['fork']
    fixed=30 if c=='fixed-12' else 6
    # st 在本轮抽取前已处理完替换。第一轮重复清除替换位置的状态仍为 N。
    snap=st[:,[2,4,6]]
    mask=np.zeros((PAIRS,3,30),bool)
    for j,cut in enumerate((2,4,6)):
        mask[:,j,:fixed]=(snap[:,j,:fixed]==cut+1)
    jobs=((c,i,snap[i:i+100],mask[i:i+100]) for i in range(0,PAIRS,100))
    T=np.zeros((PAIRS,3,M,30),dtype='uint8')
    for i,out in pool.imap_unordered(batch,jobs): T[i:i+len(out)]=out
    assert ((T>0)==mask[:,:,None,:]).all()
    for pos in range(fixed):
        win=fork==pos+1
        first=win.any(4)
        short=np.where(first.any(3),first.argmax(3)+1,7)
        assert np.array_equal(np.minimum(T[:,:,:,pos],7),np.where(mask[:,:,None,pos],short,0))
    np.savez_compressed(HERE/(c+'-extended.npz'),T=T,policies=np.array(POLICIES))
    for j,cut in enumerate((2,4,6)):
        den=mask[:,j].sum(1)
        assert den.sum()>0
        a=T[:,j].sum(2)
        means=a.sum(0)/den.sum()
        for k,policy in enumerate(POLICIES):
            v=T[:,j,k][mask[:,j]]
            z=(a[:,k]-means[k]*den)/den.mean()
            se=z.std(ddof=1)/np.sqrt(PAIRS)
            row=dict(cohort=c,prior_misses=cut,policy=policy,count=int(den.sum()),draws=int(v.sum()),
                     mean=means[k],lo=means[k]-1.96*se,hi=means[k]+1.96*se,
                     p50=int(np.quantile(v,0.5,method='inverted_cdf')),p90=int(np.quantile(v,0.90,method='inverted_cdf')),
                     p95=int(np.quantile(v,0.95,method='inverted_cdf')),worst_observed=int(v.max()),
                     still_after_6=int((v>6).sum()))
            for ref in (0,1):
                zr=(a[:,ref]-means[ref]*den)/den.mean()
                margin=1.96*(z-zr).std(ddof=1)/np.sqrt(PAIRS)
                diff=means[ref]-means[k]
                name=POLICIES[ref]
                row.update({name+'_saved':diff,name+'_lo':diff-margin,name+'_hi':diff+margin})
            rows.append(row)
        print(c,'prior',cut,'n=',den.sum(),'mean waiting',means.round(5),'max',T[:,j].max(),flush=True)

if __name__=='__main__':
    rows=[]
    with mp.Pool(int(sys.argv[1]) if len(sys.argv)>1 else 5) as pool:
        for c in ('fixed-12','flow-12'): experiment(c,pool,rows)
    with open(HERE/'extended.csv','w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)