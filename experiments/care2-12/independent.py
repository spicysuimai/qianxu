from fractions import Fraction as Rat
from itertools import accumulate, count
from bisect import bisect_right
from hashlib import sha256
from math import lcm
import json
from pathlib import Path

tests=tuple(range(20))+(99,499,1111,4072,9999)
tickets=tuple(range(1,31))

def H(*a):
    return sha256(json.dumps(a,separators=(',',':')).encode('utf8')).hexdigest()

def pick(k, domain, step, m):
    if m==1: return 0
    for attempt in count():
        q,r=divmod(int(H("qx/rng/3",k,domain,step,attempt),16),m)
        if q < (1<<256)//m:
            return r

def fy(xs, key, domain):
    out=list(xs)
    for step,i in enumerate(range(len(out)-1,0,-1)):
        j=pick(key,domain,step,i+1)
        out[i],out[j]=out[j],out[i]
    return out

def chance(hist,people,model):
    # tuple of per-person chronological wins, length zero for first occurrence
    tier=[]
    for person in people:
        seq=hist.get(person,[])
        if model=='equal':
            tier.append("E")
        elif len(seq)==0:
            tier.append("N")
        elif seq[-1]:
            tier.append("R")
        else:
            misses=next((i for i,outcome in enumerate(reversed(seq)) if outcome),len(seq))
            tier.append("L"+str(min(misses,4)))
    n,r=tier.count("N"),tier.count("R")
    scores=dict(L2=1,L3=2,L4=3)
    demand=sum(scores.get(t,0) for t in tier)
    recent=min(demand,4*r)
    new=min(n,demand-recent)
    transfer={
        "N":-Rat(new,n or 1),"R":-Rat(recent,r or 1),
        **{t:Rat((recent+new)*u,demand or 1) for t,u in scores.items()}
    }
    p=Rat(10,len(people))
    step=min(p*Rat(3,100),Rat(1,100),(1-p)/6)
    probs=[p+step*transfer.get(t,0) for t in tier]
    assert sum(probs)==10 and all(0<=x<=1 for x in probs)
    D=lcm(*(x.denominator for x in probs))
    return tier,D,[int(x*D) for x in probs]

def ceremony(key,people,history,model):
    tier,D,widths=chance(history,people,model)
    pool=fy(tickets,key,"pool")
    U=pick(key,"offset",0,D)
    ends=list(accumulate(widths[pos-1] for pos in pool))
    wins=[pool[bisect_right(ends,U+j*D)] for j in range(10)]
    assert len(set(wins))==10
    others=[pos for pos in pool if pos not in wins]
    final=fy(wins,key,"win")+fy(others,key,"wait")
    assert sorted(final)==list(tickets)
    for pos,person in enumerate(people,1):
        history.setdefault(person,[]).append(pos in wins)
    return dict(D=D,U=U,order=final,people_order=[people[pos-1] for pos in final],tier=tier,widths=widths)

def run():
    destination=Path(__file__).with_name("audit.jsonl")
    with destination.open('w',encoding='utf8',newline='\n') as handle:
        for cohort in ["fixed-12","flow-12"]:
            for pair in tests:
                histories={'equal':{},'care2':{}}
                people=list(tickets)
                nextperson=count(31)
                for t in range(1,13):
                    if cohort=='flow-12' and t>=2:
                        kturn=H("qx/turnover/3",pair,t)
                        replacements=fy(range(7,31),kturn,'turnover')[:6]
                        for pos in replacements:
                            people[pos-1]=next(nextperson)
                    key=H("qx/lab/3",cohort,pair,t)
                    out=dict(cohort=cohort,pair=pair,t=t,key=key,people=people)
                    for model,hist in histories.items():
                        out[model]=ceremony(key,people,hist,model)
                    if t<=2: assert out["equal"]["order"]==out["care2"]["order"]
                    handle.write(json.dumps(out,separators=(',',':'))+'\n')
                for hist in histories.values():
                    assert len(hist)==(30 if cohort=='fixed-12' else 96)
                    assert sum(sum(x) for x in hist.values())==120
    print(destination, 'records',len(destination.read_text().splitlines()), sha256(destination.read_bytes()).hexdigest())

if __name__=="__main__":
    run()