"""Rebuild person-level episodes from positions, then independently check the CSV and paired CIs."""
from collections import defaultdict
import csv
from math import sqrt
import numpy as np
from audit import CASES, MODES, HERE


def rebuild(winners, swaps, n, k, T, c, m):
    paths, _, arms, _ = winners.shape
    # Each arrival has its own consecutive id and a known last observed round.
    size = n + (T-1)*m
    birth = np.r_[np.ones(n, int), np.repeat(np.arange(2, T+1), m)]
    desk = np.broadcast_to(np.arange(n), (paths,n)).copy()
    end = np.full((paths,size),T,np.int16)
    p = np.arange(paths)[:,None]
    ids = np.empty(winners.shape, np.int16)
    for t in range(T):
        if t and m:
            slots = swaps[:,t-1]-1
            end[p,desk[p,slots]] = t
            desk[p,slots] = n+(t-1)*m+np.arange(m)
        ids[:,t] = desk[p[:,None],winners[:,t]-1]
    assert ((end-birth+1).sum(axis=1)==T*n).all()
    out = defaultdict(list)
    h = T//2
    for a in range(arms):
        ids_a = ids[:,:,a].reshape(paths,T*k)
        times = np.repeat(np.arange(1,T+1),k)
        first = np.full_like(end,T+1)
        np.minimum.at(first,(p,ids_a),times)
        assert ((first==T+1)|((first>=birth)&(first<=end))).all()
        def emit(label,x,den=1,scale=1):
            out[label].append((x,np.broadcast_to(den,(paths,)),scale))
        if c:
            first_c=first[:,:c]
            for t,tag in [(h,'half'),(T,'end')]:
                hits=np.zeros((paths,c+1),int)
                np.add.at(hits,(p,np.minimum(c,ids_a[:,:t*k])),1)
                hits=hits[:,:c]
                emit('core-blank-'+tag,(first_c>t).sum(1),c,100)
                emit('core-misses-'+tag,np.minimum(first_c-1,t).sum(1),c)
                emit('core-mean-'+tag,hits.sum(1),c)
                emit('core-variance-'+tag,(hits**2).mean(1)-hits.mean(1)**2)
                emit('core-five-'+tag,(hits>=5).sum(1),c,100)
            d=(first_c>h).sum(1)
            emit('core-blank-after-half',(first_c>T).sum(1),d,100)
            emit('core-misses-after-half',np.maximum(first_c-h-1,0).sum(1),d)
        if m:
            first_e=first[:,n:]
            start=birth[n:]
            span=end[:,n:]-start+1
            any_win=(first_e<=T).sum(1)
            all_seats=(ids_a>=n).sum(1)
            emit('new',(first_e==start).sum(1),size-n,100)
            emit('entry-observed',any_win,size-n,100)
            emit('entry-all-seats',all_seats)
            emit('entry-repeat-seats',all_seats-any_win)
            for days in [2,5,10,20]:
                mask=span>=days
                emit('entry-'+str(days),(mask&(first_e-start<days)).sum(1),mask.sum(1),100)
    return out


def verify(name,settings,rows):
    with np.load(HERE/(name+'.npz'),allow_pickle=False) as data:
        wins,swaps=data['winners'],data['moves']
        assert tuple(data['labels'])==MODES
    chunks=defaultdict(list)
    for lo in range(0,len(wins),200):
        end=lo+200
        for label,arms in rebuild(wins[lo:end],swaps[lo:end],*settings).items():
            chunks[label].append((np.stack([x for x,d,s in arms],axis=1),
                                  np.stack([d for x,d,s in arms],axis=1),arms[0][2]))
    matched=0
    for label,pieces in chunks.items():
        x=np.concatenate([r[0] for r in pieces])
        d=np.concatenate([r[1] for r in pieces])
        scale=pieces[0][2]
        if not d.sum():
            continue
        rate=scale*x.sum(0)/d.sum(0)
        influence=(scale*x-d*rate)/d.mean(0)
        for j,arm in enumerate(MODES):
            actual=rows.pop((name,label,arm))
            wanted=[d[:,j].sum(),x[:,j].sum(),rate[j]]
            for index in [0,1]:
                diff=rate[j]-rate[index]
                error=1.96*np.std(influence[:,j]-influence[:,index],ddof=1)/sqrt(len(wins))
                wanted.extend([diff,diff-error,diff+error])
            assert np.allclose(wanted,actual,rtol=1e-10,atol=1e-10),(name,label,arm)
            matched+=1
    return matched


if __name__=='__main__':
    if not __debug__:
        raise RuntimeError('请启用断言。')
    with (HERE/'metrics.csv').open(encoding='utf-8') as f:
        data=list(csv.reader(f))[1:]
    lookup={tuple(r[:3]):list(map(float,r[3:])) for r in data}
    assert len(lookup)==len(data)
    report=['独立统计复核。以换人位置还原每个个体的入场、离场和首次获席，按路径重算各组分子、分母、均值、配对差与近似 95% 区间。']
    for key,settings in CASES.items():
        count=verify(key,settings,lookup)
        report.append(f'{key}  10,000 条路径 · {count} 行通过')
        print(report[-1],flush=True)
    assert not lookup
    report.append(f'统计表 {len(data)} 行全部通过。复核依据为已存获席序列和换人位置，未重抽获席结果。')
    (HERE/'metrics-audit.txt').write_bytes(('\n'.join(report)+'\n').encode('utf-8'))
