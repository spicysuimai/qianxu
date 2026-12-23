"""运行后留存原始路径、每路径分子分母、按路径聚类的配对比较表。"""
import numpy as np
import csv,math,json
from simulate import PAIRS, POLICIES, COHORTS, HERE
N=PAIRS
M=len(POLICIES)
rows=[]
def avg_ci(residual,den):
    return 1.96*residual.std(ddof=1)/math.sqrt(N)/den.mean()

def study(c):
    with np.load(HERE/(c+'.npz')) as raw:
        ids=raw['people']
        o=raw['order']
        st=raw['state']
        par=raw['info']
        fork=raw['fork']
        assert raw['policies'].tolist()==list(POLICIES)
    tags={}
    def record(metric,numer,denom,unit='prob'):
        # 每个路径一组分子与分母；汇总为全体观测者之比，路径内相关性保留。
        a=np.asarray(numer,dtype=float)
        b=np.broadcast_to(np.asarray(denom,dtype=float),a.shape)
        assert a.shape==(N,M) and np.all(b.sum(0)>0)
        tags[metric]=np.stack((a,b),axis=2)
        f=1 if unit=='draws' else 100
        avg=f*a.sum(0)/b.sum(0)
        for j,policy in enumerate(POLICIES):
            # 样本均值的路径影响函数，配对时先在路径内相减
            residual=lambda i:(f*a[:,i]-avg[i]*b[:,i])/b[:,i].mean()
            err=1.96/math.sqrt(N)
            se=err*np.std(residual(j),ddof=1)
            idx=b[:,j]>0
            r=dict(cohort=c,metric=metric,policy=policy,unit=unit,
              count=int(b[:,j].sum()),numerator=a[:,j].sum(),nonempty_paths=int(idx.sum()),
              estimate=avg[j],lo=avg[j]-se,hi=avg[j]+se,
              path_mean=np.mean(f*a[idx,j]/b[idx,j]))
            for ref in (0,1):
                d=avg[j]-avg[ref]
                h=err*np.std(residual(j)-residual(ref),ddof=1)
                name=POLICIES[ref]
                r.update({name+'_delta':d,name+'_lo':d-h,name+'_hi':d+h})
            rows.append(r)
    def total(x):
        return x.sum(axis=(1,3))
    win=np.zeros_like(st,dtype=bool)
    np.put_along_axis(win,o[:,:,:,:10]-1,True,axis=3)
    assert np.all(total(win)==o.shape[1]*10)
    D=par[:,:,:,0].astype('int64')
    assert (par[:,:,:,1]<D).all()
    width=par[:,:,:,2:]
    integ=np.take_along_axis(width,st,axis=3)
    assert (integ.sum(3)==D*10).all() and (integ<=D[:,:,:,None]).all()
    assert (300*integ.astype('int64')>=97*D[:,:,:,None])[st==0].all()
    if c=='cyanotype-01':
        for name,mask in (('N',st==0),('L2',st==3),('L4',st==5)):
            record('static_'+name,total(win&mask),total(mask))
        np.savez_compressed(HERE/(c+'-metrics.npz'),**tags)
        return
    # 报名位置 1..30；替换后原人永久离场。以人员编号识别每人的首场，杜绝把换人看作复参加。
    entry=np.ones_like(ids,dtype=bool)
    entry[:,1:]=ids[:,1:]!=ids[:,:-1]
    persons=30 if c=='fixed-12' else 96
    assert np.all(entry.sum((1,2))==persons)
    assert ((st==0)==entry[:,:,None,:]).all()
    assert (np.where(entry[:,1:,None,:],0,np.where(win[:,:-1],1,np.maximum(2,np.minimum(7,st[:,:-1]+1))))==st[:,1:]).all()
    for cc,sl in [('new',slice(None)),('later',slice(1,None))]:
        if cc=='later' and c=='fixed-12': continue
        e=entry[:,sl,None,:]
        exp=e.sum(3)
        count=exp.sum(1)
        record(cc+'_won',total(win[:,sl]&e),count)
        w=width[:,sl,:,0].astype('int64')
        den=D[:,sl]
        diff=(3*w-den)/(3*den)
        record(cc+'_opportunity',((1/3+diff)*exp).sum(1),count)
        record(cc+'_loss',(-diff*exp).sum(1),count)
        record(cc+'_reduced',((diff<0)*exp).sum(1),count)
        record(cc+'_maxed',(((den-3*w)*100==3*den)*exp).sum(1),count)
        if cc=='later':
            print('later maximum loss (pp)',np.max(-diff*100,axis=(0,1)))
    for tier,mask in [('R',st==1),('L1',st==2),('L2',st==3),('L3',st==4),('L4',st==5),('L5',st==6),('L6plus',st==7)]:
        w=width[:,:,:,{'R':1,'L1':2,'L2':3,'L3':4,'L4':5,'L5':6,'L6plus':7}[tier]]
        record(tier+'_opportunity',(mask.sum(3)*w/D).sum(1),total(mask))
        record(tier+'_won',total(win&mask),total(mask))
    # 确定每个新人可观测的连续参场数和首次中签前未中次数，未中者保留完整观察长度。
    tenure=np.ones_like(ids,dtype=np.uint8)
    misses=(~win).astype(np.uint8)
    any6=np.zeros_like(win,dtype=bool)
    for t in range(11,-1,-1):
        if t<11:
            same=~entry[:,t+1]
            tenure[:,t]+=same*tenure[:,t+1]
            misses[:,t]+=(~win[:,t]) * same[:,None,:]*misses[:,t+1]
            any6[:,t]=any6[:,t+1]&same[:,None,:]
        any6[:,t]|=(misses[:,t]>=6)
    e=entry[:,:,None,:]
    full=e&(tenure[:,:,None,:]>=6)
    den=total(full)
    assert np.all(den>0)
    record('observable_6',np.broadcast_to(den,(N,M)),persons)
    record('first_wait6',total(np.minimum(misses,6)*full),den,'draws')
    record('any_miss6',total(any6&full),den)
    for t in range(1,13):
        at=e&(tenure[:,:,None,:]>=t)
        record('miss'+str(t),total((misses>=t)&at),total(at))
        if t<=6: record('same6_miss'+str(t),total((misses>=t)&full),den)
    # 因第12场到达而未满6场，和确实提前退出者分开。
    ends=tenure+np.arange(12)[None,:,None]
    young=entry&(tenure<6)
    for reason,k in [('early_exit',ends<12),('study_end',ends==12)]:
        count=(young&k).sum((1,2))[:,None]
        record(reason,np.broadcast_to(count,(N,M)),persons)
    record('notyet_at_exit',total(e&(misses==tenure[:,:,None,:])),persons)
    if c=='fixed-12':
        wins=win.sum(1)
        for k in range(13):
            record('wins_'+str(k),(wins==k).sum(2),30)
        record('wins_6plus',(wins>=6).sum(2),30)
        record('wait12',total(np.minimum(misses,12)*e),30,'draws')
    # 从等权的共同历史切换策略，按原人而非替补位置追踪。
    for k,cut in enumerate((2,4,6)):
        assert np.array_equal(fork[:,k,0],o[:,cut:cut+6,0,:10])
        old=(ids[:,0]==ids[:,cut-1])&(~win[:,:cut,0].any(axis=1))
        eligible=old&(ids[:,0]==ids[:,cut+5])
        record('c%d_observed'%cut,np.broadcast_to(eligible.sum(1)[:,None],(N,M)),old.sum(1)[:,None])
        y=np.zeros((N,M,6,30),bool)
        np.put_along_axis(y,fork[:,k]-1,True,axis=3)
        assert (y.sum(3)==10).all()
        survive=np.logical_and.accumulate(~y,axis=2)
        select=eligible[:,None,:]
        cnt=select.sum(2)
        for t in range(1,7):
            record('c%d_miss%d'%(cut,t),(survive[:,:,t-1]&select).sum(2),cnt)
        record('c%d_next'%cut,(y[:,:,0]&select).sum(2),cnt)
        record('c%d_wait'%cut,(survive.sum(2)*select).sum(2),cnt,'draws')
        record('c%d_rounds'%cut,((1+survive[:,:,:5].sum(2))*select).sum(2),cnt,'draws')
    np.savez_compressed(HERE/(c+'-metrics.npz'),**tags)
    print(c, 'verified',len(tags),'metrics',int(den.sum()),'complete observations',flush=True)

if __name__=='__main__':
    for cohort in COHORTS: study(cohort)
    with open(HERE/'estimates.csv','w',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    print(len(rows),'rows saved')