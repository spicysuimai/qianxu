"""Independent audit using participation and success bitmasks. Run with folder argument."""
import sys, csv, math
from pathlib import Path
import numpy as np
root=Path(sys.argv[1])
with (root/'estimates.csv').open(encoding='utf-8-sig',newline='') as f:
    expected={(r['cohort'],r['metric'],r['policy']): r for r in csv.DictReader(f)}
modes=['equal','care2','focus8']
count=0
errors=[]
maxerror=0
rows=[]
def mask(persons):
    # Input is path by round by individuals. Round one is the least-significant bit.
    a,b,_=persons.shape
    out=np.zeros((a,person_limit+1),dtype=np.uint16)
    for t in range(b):
        out[np.arange(a)[:,None],persons[:,t,:]]|=1<<t
    return out[:,1:]
# Lookup tables independent of stored winners and state.
first_bit=np.array([i&-i for i in range(4096)],dtype=np.uint16)
spans=np.array([i.bit_count() for i in range(4096)])
six=np.array(['111111' in format(i,'012b') for i in range(4096)])
trunc=np.array([min(6,(i&-i).bit_length()-1) if i else 6 for i in range(4096)])
for cohort in ('fixed-12','flow-12'):
    with np.load(root/f'{cohort}.npz') as f:
        people=f['people'];order=f['order'];fork=f['fork'];info=f['info'];policies=list(f['policies'])
    n,rounds,seats=people.shape
    person_limit=int(people.max())
    assert len(people)==10000 and person_limit in (30,96)
    attendance=mask(people)
    assert np.all(spans[attendance].sum(axis=1)==12*30)
    entry=first_bit[attendance]
    assert np.all(entry>0)
    assert np.all((attendance//entry)==(1<<spans[attendance])-1)
    eligible=spans[attendance]>=6
    def getwins(ranking,roster):
        return mask(np.take_along_axis(roster,ranking[:,:,:10]-1,axis=2))
    eqwins=getwins(order[:,:,policies.index('equal')],people)
    eligible4=(attendance&15==15)&(eqwins&15==0)
    valid4=eligible4&(attendance&1023==1023)
    saved={}
    ones=np.ones(n,dtype=int)
    validCount=valid4.sum(1)
    obsCount=eligible.sum(1)
    for name in modes:
        i=policies.index(name)
        wins=getwins(order[:,:,i],people)
        assert np.all(spans[wins].sum(1)==120)
        earliest=trunc[wins//entry]
        missed=attendance^wins
        from4=getwins(fork[:,1,i],people[:,4:10])
        if name=='equal':
            assert np.array_equal(from4,(wins>>4)&63)
        tail=trunc[from4]
        v={}
        v['miss6']=(obsCount,((earliest==6)&eligible).sum(1))
        v['any_miss6']=(obsCount,six[missed].sum(1))
        v['first_wait6']=(obsCount,(earliest*eligible).sum(1))
        v['c4_observed']=(eligible4.sum(1),validCount)
        for h in range(1,7): v['c4_miss'+str(h)]=(validCount,((tail>=h)&valid4).sum(1))
        v['c4_wait']=(validCount,(tail*valid4).sum(1))
        v['c4_rounds']=(validCount,(np.minimum(6,tail+1)*valid4).sum(1))
        v['c4_next']=(validCount,((tail==0)&valid4).sum(1))
        if cohort=='flow-12':
            D=info[:,1:,i,0].astype('int64'); N=info[:,1:,i,2].astype('int64')
            assert np.all(3*N<=D)
            v['later_reduced']=(ones*66,6*(3*N<D).sum(1))
            v['later_maxed']=(ones*66,6*(300*N==97*D).sum(1))
            v['later_loss']=(ones*66,(6*(D-3*N)/(3*D)).sum(1))
            v['later_opportunity']=(ones*66,(6*N/D).sum(1))
            v['later_won']=(ones*66,(earliest[:,30:]==0).sum(1))
            v['new_reduced']=(ones*96,v['later_reduced'][1])
        saved[name]=v
    for name in modes:
        for metric,(den,num) in saved[name].items():
            count+=1
            exp=expected[cohort,metric,name]
            scale=100 if exp['unit']=='prob' else 1
            mu=int(den.sum())
            x=sum(num)/mu*scale
            actual={'estimate':x,'count':mu,'numerator':num.sum(),'nonempty_paths':(den>0).sum(),'path_mean':np.mean(num[den>0]/den[den>0])*scale}
            for comparison in ('','equal_','care2_'):
                if comparison:
                    refden,refnum=saved[comparison[:-1]][metric]
                    assert np.all(den==refden)
                    target=num-refnum
                else: target=num
                mean=target.sum()/mu*scale
                error=(target*scale-mean*den)/mu
                half=1.96*np.linalg.norm(error)*math.sqrt(n/(n-1))
                if comparison: actual[comparison+'delta']=mean
                actual[comparison+'lo']=mean-half
                actual[comparison+'hi']=mean+half
            for field,val in actual.items():
                discrepancy=abs(float(exp[field])-val)
                maxerror=max(maxerror,discrepancy)
                if discrepancy>1e-8: errors.append([cohort,metric,name,field,val,float(exp[field])])
            rows.append(dict(cohort=cohort,metric=metric,policy=name,**actual))
            if metric in ('miss6','any_miss6','first_wait6','c4_miss6','c4_wait','c4_rounds','later_reduced','later_loss'):
                print(cohort,name,metric,mu,num.sum(),x)
out=Path(__file__).with_name('independent_metrics.csv')
with out.open('w',encoding='utf-8',newline='') as fp:
    writer=csv.DictWriter(fp,fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
print(count,'rows checked',len(errors),'mismatches','max error',maxerror)
for e in errors[:10]: print(e)
assert not errors