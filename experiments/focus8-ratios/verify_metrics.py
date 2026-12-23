"""离线统计复核。只读 raw/*.npz 与 summary.csv，按人重建 12 位出席和获席记录。"""
from pathlib import Path
import csv
import math
import numpy as np

ROOT = Path(__file__).resolve().parent
OUT = ROOT / 'verify_metrics.txt'
N = 10_000
PATH = np.arange(N)[:, None]
LENGTH = np.array([x.bit_count() for x in range(4096)])
ENTRY = np.array([x & -x for x in range(4096)], dtype=np.uint16)
SIX = np.array(['111111' in format(x, '012b') for x in range(4096)])
WAIT6 = np.array([min(6,(x & -x).bit_length()-1) if x else 6 for x in range(4096)])
SCORE = [np.array([(0,0,2,5,12,24,36)[min(6,t-((2**t-1)^x).bit_length())]
                   for x in range(2**t)]) for t in range(12)]


def rebuild(file):
    with np.load(file, allow_pickle=False) as raw:
        order, seats, moves, shadow = (raw[k] for k in ('order','seats','moves','shadow'))
    rows, T, modes, n = order.shape
    assert (rows, modes)==(N,2) and T in (1,12)
    assert (np.sort(order,axis=-1)==np.arange(1,n+1)).all()
    k = np.minimum(n, seats)
    p = k/n
    if T==1:
        # 静态票号按 1=N、2=R、3=L4 轮排。
        assert file.stem=='static-30-10'
        return {'static_'+s: (n//3,*[((order[:,0,m,:k[0]]-1)%3==idx).sum(1) for m in (0,1)])
                for idx,s in enumerate(('N','R','L4'))}

    assert (np.sort(shadow,axis=-1)==np.arange(1,n+1)).all()
    churn = moves.shape[2]
    if churn:
        assert (np.diff(np.sort(moves,axis=-1).astype(int),axis=-1)>0).all()
        assert moves.min()>=1 and moves.max()<=n
    distinct = n+(T-1)*churn
    occupied = np.broadcast_to(np.arange(n),(N,n)).copy()
    present, base, focus, fork = [np.zeros((N,distinct),dtype=np.uint16) for _ in range(4)]
    r, repeat, demand = [np.zeros((N,T),dtype=np.int64) for _ in range(3)]
    for t in range(T):
        if t>0:
            start=n+(t-1)*churn
            occupied[PATH,moves[:,t-1]-1]=np.arange(start,start+churn)
        flag=1<<t
        if t>0:
            r[:,t]=((focus[PATH,occupied] & (flag//2))!=0).sum(1)
        demand[:,t]=SCORE[t][present[PATH,occupied]^focus[PATH,occupied]].sum(1)
        present[PATH,occupied] |= flag
        for rank,success in ((order[:,t,0],base),(order[:,t,1],focus)):
            winners=occupied[PATH,rank[:,:k[t]]-1]
            if t>0 and success is focus:
                repeat[:,t]=((focus[PATH,winners] & (flag//2))!=0).sum(1)
            success[PATH,winners] |= flag
        if 4<=t<10:
            branch=occupied[PATH,shadow[:,t-4,:k[t]]-1]
            fork[PATH,branch] |= flag

    assert (LENGTH[present].sum(1)==n*T).all()
    assert (present>0).all()
    assert (present//ENTRY[present]==(1<<LENGTH[present])-1).all()
    for success in (base,focus,fork):
        assert (success & ~present==0).all()
        assert (LENGTH[success].sum(1)==(k[4:10].sum() if success is fork else k.sum())).all()
    counts=LENGTH[present]
    ok=counts>=6
    first=ENTRY[present]
    early=(~ok)&(present<2048)
    full=present==4095
    # 首四次等权均未获席，且同一人从第 1 场持续参加至第 10 场。
    paired=((present & 1023)==1023)&((base & 15)==0)
    metrics={
        'six_complete':(distinct,ok.sum(1),ok.sum(1)),
        'early_exit':(distinct,early.sum(1),early.sum(1)),
        'early_study_end':(distinct,(~ok&~early).sum(1),(~ok&~early).sum(1)),
        'never_by_last_visit':(distinct,(base==0).sum(1),(focus==0).sum(1)),
        'new_p':(distinct,k[0]+churn*p[1:].sum(),k[0]+churn*p[1:].sum()),
        'added_p':(distinct-n,churn*p[1:].sum(),churn*p[1:].sum()),
    }
    if not churn:
        base_count=LENGTH[base]
        focus_count=LENGTH[focus]
        for w in range(13):
            metrics['wins_'+str(w)]=(distinct,(base_count==w).sum(1),(focus_count==w).sum(1))
    for success,branch in ((base,base),(focus,fork)):
        new=((first & success)>0)
        wait=WAIT6[success//first]
        if success is focus:
            focus_wait=wait
        after=WAIT6[(branch>>4)&63]
        for key,den,num in (
            ('new_won',distinct,new.sum(1)),
            ('added_won',distinct-n,new[:,n:].sum(1)),
            ('miss6',ok.sum(1),((wait==6)&ok).sum(1)),
            ('wait6',ok.sum(1),(wait*ok).sum(1)),
            ('any6',ok.sum(1),SIX[present ^ success].sum(1)),
            ('miss12',full.sum(1),(full&(success==0)).sum(1)),
            ('c4_another6',paired.sum(1),(paired&(after==6)).sum(1)),
            ('c4_wasted',paired.sum(1),(paired*after).sum(1)),
            ('c4_rounds',paired.sum(1),(paired*np.minimum(6,after+1)).sum(1)),
            ('c4_next',paired.sum(1),(paired&(after==0)).sum(1))
        ):
            metrics.setdefault(key,[den]).append(num)

    # 从上场实际获席者重新建立 R，按申请总量和上限中较小一方调剂。
    # 只使用首轮获席日志，不用主模型提供的概率、状态或计算结果。
    step=np.minimum(6*k,3*(n-k))/(200*n)
    take=np.minimum(8*r,demand)*step
    supply=8*r*step
    would=r*p
    assert (take<=supply+1e-12).all() and (take<=0.24*would+1e-12).all()
    # 按首次参场批次做条件修正。只在此前仍未获席的路径上扣除本场多出的机会，
    # 并乘以此后各场均未中的等权概率。这里的辅助估计与观测频率分别保留。
    model=np.zeros(N)
    gain=np.zeros(N)
    per_point=np.divide(take,demand,where=demand!=0,out=np.zeros_like(take))
    for start in range(7 if churn else 1):
        cohort=slice(0,n) if start==0 else slice(n+(start-1)*churn,n+start*churn)
        assert (first[:,cohort]==1<<start).all()
        selected=ok[:,cohort]
        model+=np.prod(1-p[start:start+6])*selected.sum(1)
        for j,s in enumerate((2,5,12,24),start=2):
            t=start+j
            active=(selected&(focus_wait[:,cohort]>=j)).sum(1)
            gain+=s*active*per_point[:,t]*np.prod(1-p[t+1:start+6])
    metrics['model_miss6']=(ok.sum(1),model,model-gain)
    metrics.update({
        'R_probability':(r.sum(1),would.sum(1),(would-take).sum(1)),
        'R_frequency_vs_p':(r.sum(1),would.sum(1),repeat.sum(1)),
        'funded_after_first2':(10,0,(take[:,2:]>0).sum(1)),
        'transferred_seats':(12,0,take.sum(1)),
        'capacity_seats':(12,0,supply.sum(1))
    })
    if file.stem.endswith('switch'):
        for t in range(T):
            metrics[f't{t+1}_transfer']=(1,0,take[:,t])
            metrics[f't{t+1}_R']=(r[:,t],would[:,t],would[:,t]-take[:,t])
    return metrics


def estimate(key,vals):
    unit='draws' if key in ('wait6','c4_rounds','c4_wasted','transferred_seats','capacity_seats') or key.endswith('_transfer') else 'percent'
    scale=1 if unit=='draws' else 100
    den,a,b=[np.broadcast_to(np.asarray(x,dtype=float),(N,)) for x in vals]
    count=int(den.sum())
    output=dict(unit=unit,paths=N,nonempty=int((den>0).sum()),count=count,sum_equal=a.sum(),sum_focus=b.sum())
    if not count:
        assert not (a.any() or b.any())
        return dict(output,equal='',focus='',delta='',lo='',hi='')
    mu=scale*(b-a).sum()/count
    influence=(scale*(b-a)-mu*den)/count
    h=1.96*math.sqrt((influence**2).sum()*N/(N-1))
    return dict(output,equal=scale*a.sum()/count,focus=scale*b.sum()/count,delta=mu,lo=mu-h,hi=mu+h)


def verify():
    with (ROOT/'summary.csv').open(encoding='utf-8-sig',newline='') as f:
        data=list(csv.DictReader(f))
    lookup={(x['case'],x['metric']):x for x in data}
    assert len(data)==len(lookup)
    files=sorted((ROOT/'raw').glob('*.npz'))
    assert set(f.stem for f in files)=={k[0] for k in lookup}
    covered=set()
    bad=[]
    error_sum=error_rate=0
    header=['focus8-v1 · 按人员编号独立复算',
            '输入为 raw/*.npz 的 seats、moves、order、shadow。未读取主计算脚本、预汇总数组或其派生概率。',
            '以人员为列重建 12 位出席与获席记录，逐场检查票号完整、名额守恒、换人不继承和实际调剂上限。',
            '比较每路径分子、分母的汇总值和差值。配对区间按独立路径聚类，含分母为零的路径。',
            '四连未中后的对照限首四场均未中且前十场持续参场者。六场内等待含截断，另列未中次数。',
            'model_miss6 的补偿修正按首次参场批次和此前一直未中人数计算，与直接观测分开比对。',
            '容许的绝对误差为分子合计 1e-7，其余统计量 1e-9。无样本时保留空值。',
            '']
    lines=[]
    for f in files:
        metrics=rebuild(f)
        start=len(bad)
        for key,vals in metrics.items():
            ix=f.stem,key
            covered.add(ix)
            actual=estimate(key,vals)
            ref=lookup[ix]
            for field,v in actual.items():
                if isinstance(v,str):
                    if ref[field]!=v: bad.append((ix,field,ref[field],v))
                else:
                    if not ref[field]:
                        bad.append((ix,field,'',v))
                        continue
                    diff=abs(float(ref[field])-v)
                    if field.startswith('sum_'):
                        tol=1e-7
                        error_sum=max(diff,error_sum)
                    else:
                        tol=1e-9
                        error_rate=max(diff,error_rate)
                    if not math.isfinite(diff) or diff>tol: bad.append((ix,field,ref[field],v))
        line=f'{f.stem:20} {len(metrics):2} 行，差异 {len(bad)-start}'
        lines.append(line)
        print(line,flush=True)
    skipped=set(lookup)-covered
    foot=['',f'共 {len(files)} 组，独立复算 {len(covered)}/{len(lookup)} 行，超出容差的字段 {len(bad)} 个。',
          f'分子最大绝对误差 {error_sum:.3g}，其他数值最大绝对误差 {error_rate:.3g}。']
    if skipped:
        foot.append('未核对项 '+','.join(sorted({key for _,key in skipped})))
    foot+=list(map(str,bad[:20]))
    OUT.write_text('\n'.join(header+lines+foot)+'\n',encoding='utf8')
    print(*foot,sep='\n')
    assert not bad

if __name__=='__main__':
    verify()
