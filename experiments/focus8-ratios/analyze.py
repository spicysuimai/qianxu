"""Offline analysis. One cluster = one paired path; percentages use percentage points for differences."""
from pathlib import Path
import csv
import numpy as np
from simulate import BASE, RUNS, plan
rows=[]
def evaluate(name,n,seats):
    points={}
    f=np.load(BASE/'raw'/(name+'.npz'))
    assert np.array_equal(seats,f['seats'])
    order,moves,shadow=f['order'],f['moves'],f['shadow']
    T=len(seats)
    K=np.minimum(np.array(seats),n)
    P=K/n
    a=np.minimum(3*P,1.5*(1-P))
    fresh=np.ones((RUNS,T,n),bool)
    fresh[:,1:]=False
    if moves.size:
        assert (moves>n//5).all() and (np.diff(np.sort(moves,axis=2),axis=2)>0).all()
        np.put_along_axis(fresh[:,1:],moves-1,True,axis=2)
    hits=np.zeros((RUNS,T,2,n),bool)
    for t,k in enumerate(K):
        np.put_along_axis(hits[:,t],order[:,t,:,:k]-1,True,axis=-1)
    assert (hits.sum(3)==K[None,:,None]).all()
    assert np.all(fresh.sum((1,2))==n+(T-1)*moves.shape[2])
    def rec(metric,x,y,den,scale=100):
        x,y,den=[np.broadcast_to(np.asarray(v,dtype=float),(RUNS,)) for v in (x,y,den)]
        points[metric]=np.stack([x,y,den],axis=1)
        r=dict(case=name,metric=metric,unit='percent' if scale==100 else 'draws',paths=RUNS,
               nonempty=int((den>0).sum()),count=int(den.sum()),sum_equal=x.sum(),sum_focus=y.sum())
        if den.sum():
            ex=scale*x.sum()/den.sum()
            fy=scale*y.sum()/den.sum()
            diff=fy-ex
            err=(scale*(y-x)-diff*den)/den.mean()
            margin=1.96*err.std(ddof=1)/np.sqrt(RUNS)
            r.update(equal=ex,focus=fy,delta=diff,lo=diff-margin,hi=diff+margin)
        rows.append(r)
    if T==1:
        for j,label in enumerate(('N','R','L4')):
            group=hits[:,0,:,j::3].sum(2)
            rec('static_'+label,group[:,0],group[:,1],10)
        assert (f['info'][:,0,2]==75).all()
        np.savez_compressed(BASE/'stats'/(name+'.npz'),**points)
        return
    old=np.zeros((RUNS,n),np.uint8)
    boost=np.zeros((RUNS,T,n),float)
    scores=np.array([0,0,0,2,5,12,24,36],np.int64)
    since=np.zeros((RUNS,T),int)
    capacity=np.zeros((RUNS,T),float)
    donors=np.zeros((RUNS,T),int)
    donation=np.zeros((RUNS,T),float)
    ractual=np.zeros((RUNS,T),int)
    for t in range(T):
        old[fresh[:,t]]=0
        recent=old==1
        s=scores[old]
        r=recent.sum(1)
        w=s.sum(1)
        h=np.minimum(w,8*r)
        den=200*n
        num=min(6*K[t],3*(n-K[t]))
        due=num*h/den
        gain=(s*(due/np.maximum(1,w))[:,None])
        loss=(recent*(due/np.maximum(1,r))[:,None])
        assert (gain[fresh[:,t]]==0).all() and (loss[fresh[:,t]]==0).all()
        assert (loss<=0.24*P[t]+1e-14).all() and (P[t]+gain<=1+1e-14).all()
        assert np.max(np.abs(gain.sum(1)-loss.sum(1)))<1e-11
        boost[:,t]=gain
        donors[:,t]=r
        donation[:,t]=due
        capacity[:,t]=a[t]*8*r/100
        since[:,t]=(w>0)&(r>0)&(num>0)
        ractual[:,t]=(recent&hits[:,t,1]).sum(1)
        old=np.where(hits[:,t,1],1,np.maximum(2,np.minimum(old+1,7))).astype(np.uint8)
    rec('R_probability',(donors*P).sum(1),(donors*P-donation).sum(1),donors.sum(1))
    rec('R_frequency_vs_p',(donors*P).sum(1),ractual.sum(1),donors.sum(1))
    rec('funded_after_first2',0,since[:,2:].sum(1),T-2)
    rec('transferred_seats',0,donation.sum(1),T,1)
    rec('capacity_seats',0,capacity.sum(1),T,1)
    for i,lab in [(0,'new'),(1,'added')]:
        sel=fresh[:,i:]
        count=sel.sum((1,2))
        newhits=(hits[:,i:]&sel[:,:,None,:]).sum((1,3))
        mass=(sel.sum(2)*P[i:]).sum(1)
        rec(lab+'_won',newhits[:,0],newhits[:,1],count)
        rec(lab+'_p',mass,mass,count)
    # 每次换人先切断旧记录，杜绝把新人的观测当成前人的经历。
    tenure=np.ones_like(fresh,dtype='u1')
    misses=(~hits).astype('u1')
    any6=np.zeros_like(hits)
    for t in reversed(range(T)):
        if t<T-1:
            keep=~fresh[:,t+1,:]
            tenure[:,t]+=keep*tenure[:,t+1]
            misses[:,t]+=(~hits[:,t])*keep[:,None,:]*misses[:,t+1]
            any6[:,t]=keep[:,None,:]&any6[:,t+1]
        any6[:,t]|=misses[:,t]>=6
    complete=fresh&(tenure>=6)
    count=complete.sum((1,2))
    rec('six_complete',count,count,fresh.sum((1,2)))
    young=fresh&(tenure<6)
    early=(young&(tenure+np.arange(T)[None,:,None]<T)).sum((1,2))
    rec('early_exit',early,early,fresh.sum((1,2)))
    young_end=(young&(tenure+np.arange(T)[None,:,None]==T)).sum((1,2))
    assert np.all(early+young_end+count==fresh.sum((1,2)))
    rec('early_study_end',young_end,young_end,fresh.sum((1,2)))
    none=(fresh[:,:,None,:]&(misses==tenure[:,:,None,:])).sum((1,3))
    rec('never_by_last_visit',none[:,0],none[:,1],fresh.sum((1,2)))
    if name.startswith('fixed'):
        won=hits.sum(1)
        for quantity in range(T+1):
            nums=(won==quantity).sum(2)
            rec('wins_'+str(quantity),nums[:,0],nums[:,1],n)
    for metric,data,scale in [('miss6',misses>=6,100),('wait6',np.minimum(misses,6),1),('any6',any6,100)]:
        nums=(data*complete[:,:,None,:]).sum((1,3))
        rec(metric,nums[:,0],nums[:,1],count,scale)
    nums=(misses[:,0]>=12).sum(2)
    rec('miss12',nums[:,0],nums[:,1],(tenure[:,0]>=12).sum(1))
    # 已知每轮抽前概率的辅助估计。把存活到第 j 场的机会增量乘以其后等权未中的概率。
    base=np.zeros(RUNS);gain=np.zeros(RUNS)
    for i in range(T-5):
        valid=complete[:,i,:]
        base+=valid.sum(1)*np.prod(1-P[i:i+6])
        for j in range(2,6):
            at=valid&(misses[:,i,1,:]>=j)
            gain+=(boost[:,i+j]*at).sum(1)*np.prod(1-P[i+j+1:i+6])
    rec('model_miss6',base,base-gain,count)
    # 共同等权历史切点；切点前4次皆未中且全程参满10场，规则只在第5场开始分岔。
    shadowhit=np.zeros((RUNS,6,n),bool)
    for j in range(6):
        np.put_along_axis(shadowhit[:,j],shadow[:,j,:K[j+4]]-1,True,axis=1)
    valid=(tenure[:,0]>=10)&~hits[:,:4,0].any(1)
    left=np.logical_and.accumulate(~np.stack([hits[:,4:10,0],shadowhit],2),axis=1)
    for lab,x,scale in [('c4_another6',left[:,-1],100),('c4_wasted',left.sum(1),1),
                        ('c4_rounds',1+left[:,:5].sum(1),1),('c4_next',~left[:,0],100)]:
        v=(x*valid[:,None,:]).sum(2)
        rec(lab,v[:,0],v[:,1],valid.sum(1),scale)
    if 'switch' in name:
        for j in range(T):
            rec(f't{j+1}_transfer',0,donation[:,j],1,1)
            rec(f't{j+1}_R',donors[:,j]*P[j],donors[:,j]*P[j]-donation[:,j],donors[:,j])
    np.savez_compressed(BASE/'stats'/(name+'.npz'),**points)
    print(name,'OK',int(count.sum()),'complete',flush=True)

if __name__=='__main__':
    (BASE/'stats').mkdir(exist_ok=True)
    for case in plan(): evaluate(*case)
    with open(BASE/'summary.csv','w',encoding='utf-8-sig',newline='') as f:
        wr=csv.DictWriter(f,fieldnames=list(rows[0]))
        wr.writeheader();wr.writerows(rows)