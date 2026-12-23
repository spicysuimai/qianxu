"""计算各自滚动历史上的首中等待与获席分布。区间按整条路径配对聚类。"""
import csv, numpy as np
from run import HERE, LABELS, R, jobs
rows=[]
def collect(name,metric,x,den=None):
    # 同一条路径的所有人、所有场次作为一个观测单位。比率采用一阶线性化。
    if den is None: den=np.ones_like(x)
    avg=x.sum(0)/den.sum(0)
    infl=(x-den*avg)/den.mean(0)
    for j,arm in enumerate(LABELS):
        out=[name,metric,arm,avg[j]]
        for q in (0,1):
            d=avg[j]-avg[q]
            h=1.96*(infl[:,j]-infl[:,q]).std(ddof=1)/np.sqrt(len(x))
            out.extend((d,d-h,d+h))
        rows.append(out)
def analyze(name,n,k,T):
    flow=name.startswith('flow')
    c=n//5 if flow else n
    H=T//2
    with np.load(HERE/(name+'.npz')) as z:
        assert list(z['labels'])==list(LABELS)
        w=z['winners'].astype(int)-1
        moves=z['moves']
    first=np.full((R,len(LABELS),n),T+1,np.int16)
    for t in reversed(range(T)): np.put_along_axis(first,w[:,t],t+1,2)
    first=first[:,:,:c]
    count=np.zeros((R,len(LABELS),n),np.int16)
    newhits=np.zeros(count.shape[:2],int)
    for t in range(T):
        if flow and t:
            rot=moves[:,t-1].astype(int)-1
            assert (rot>=c).all() and (np.diff(np.sort(rot,axis=1),axis=1)>0).all()
            isnew=np.zeros((R,n),bool)
            np.put_along_axis(isnew,rot,True,axis=1)
            newhits+=isnew[np.arange(R)[:,None,None],w[:,t]].sum(2)
            np.put_along_axis(count,rot[:,None,:],0,axis=2)
        count[np.arange(R)[:,None,None],np.arange(len(LABELS))[None,:,None],w[:,t]]+=1
        if t+1 in (H,T):
            z=count[:,:,:c]
            assert ((z==0)==(first>t+1)).all()
            suffix='-half' if t+1==H else '-end'
            collect(name,'unserved'+suffix,(z==0).mean(2)*100)
            collect(name,'misses'+suffix,(np.minimum(first-1,t+1)).mean(2))
            for h in (2,3,5):
                collect(name,'atleast'+str(h)+suffix,(z>=h).mean(2)*100)
            collect(name,'variance'+suffix,z.var(2))
            if t+1==H and not flow:
                # 仅对 cycle 和 cycle_zero，这才是下场实际额外分担人。
                m=(z>=2).sum(2)-(np.take_along_axis(z,w[:,t],axis=2)>=2).sum(2)
                collect(name,'potential_M_full_window',m)
    at_risk=(first>H)
    den=at_risk.sum(2)
    collect(name,'misses-after-half',np.maximum(0,first-1-H).sum(2),den)
    collect(name,'unserved-after-half',(first>T).sum(2)*100,den)
    if flow:
        collect(name,'newcomer-rate',newhits*100/((T-1)*c))
        collect(name,'newcomer-count',newhits)
for job in jobs(): analyze(*job)
with (HERE/'metrics.csv').open('w',encoding='utf-8',newline='') as f:
    wr=csv.writer(f)
    wr.writerow('case,metric,arm,mean,vs_equal,lo_equal,hi_equal,vs_focus8,lo_focus8,hi_focus8'.split(','))
    wr.writerows(rows)
for case,metric,arm,mean,*ci in rows:
    if arm=='cycle_zero' and (metric in ['unserved-end','newcomer-rate'] or case.endswith('-1') and metric in ['unserved-half','misses-end','potential_M_full_window','misses-after-half','unserved-after-half','variance-end','atleast5-end']):
        print(case,metric,' '.join(f'{x:.5f}' for x in [mean-ci[0],mean-ci[3],mean,*ci[3:]]))