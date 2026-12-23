"""离线独立验算。直接读取 raw 下的匿名实验记录，不调用生成器和汇总器。"""
from bisect import bisect_right
from fractions import Fraction as F
from hashlib import sha256
from itertools import accumulate, count, permutations
from json import dumps
from math import lcm
from pathlib import Path
import numpy as np

BASE = Path(__file__).resolve().parent
SAMPLES = (0, 17, 9999)
POINTS = {'L2':2, 'L3':5, 'L4':12, 'L5':24, 'L6':36}
SCHEDULE = (10,10,3,3,1,1,15,15,24,24,10,10)


def digest(*a):
    return sha256(dumps(a, separators=(',', ':')).encode('ascii')).hexdigest()


def roll(key, purpose, step, m):
    if m == 1:
        return 0
    for attempt in count():
        x = int(digest('qx/rng/3', key, purpose, step, attempt), 16)
        quotient, offset = divmod(x, m)
        if quotient < (1 << 256)//m:
            return offset


def shuffled(items, key, purpose):
    out = list(items)
    for step in range(len(out)-1):
        remaining = len(out) - step
        idx = roll(key, purpose, step, remaining)
        out[idx], out[remaining-1] = out[remaining-1], out[idx]
    return out


def tier(outcomes):
    if not outcomes:
        return 'N'
    if outcomes[-1]:
        return 'R'
    run = next((i for i, hit in enumerate(reversed(outcomes)) if hit), len(outcomes))
    return 'L' + str(min(run, 6))


def rates(groups, seats):
    if not groups:
        return []
    n = len(groups)
    k = min(n, seats)
    p = F(k, n)
    # 直接用逐票概率申请和合计可转让概率，绕开整数分值扩分过程。
    step = min(3*p, 3*(1-p)/2)/100
    req = [step * POINTS.get(group, 0) for group in groups]
    demand = sum(req)
    donors = groups.count('R')
    supply = step * 8 * donors
    transfer = min(supply, demand)
    if not transfer:
        return [p]*n
    probs = [p-transfer/donors if group=='R' else p+amt*transfer/demand
             for group, amt in zip(groups, req)]
    assert sum(probs) == k
    assert min(probs) >= F(76,100)*p and max(probs) <= min(F(208,100)*p, p+F(54,100)*(1-p))
    assert all(pr==p for pr, g in zip(probs, groups) if g in ('N','E','L1'))
    return probs


def sample(widths, D, k, u):
    ends = tuple(accumulate(widths))
    assert ends[-1] == k*D
    result = [bisect_right(ends, u+j*D) for j in range(k)]
    assert len(set(result)) == k
    return result


def rank(people, history, seats, key, equal=False):
    if not people:
        return [], None, None
    tickets = range(1, len(people)+1)
    groups = ['E' if equal else tier(history.get(person, ())) for person in people]
    pi = rates(groups, seats)
    D = lcm(*(p.denominator for p in pi))
    pool = shuffled(tickets, key, 'pool')
    widths = [int(pi[t-1] * D) for t in pool]
    u = roll(key, 'offset', 0, D)
    idx = sample(widths, D, min(seats, len(people)), u)
    got = [pool[i] for i in idx]
    waiting = [t for t in pool if t not in got]
    order = shuffled(got, key, 'win') + shuffled(waiting, key, 'wait')
    for t, person in enumerate(people, 1):
        history[person] = history.get(person, ()) + (t in got,)
    return order, D, u


def cases():
    yield 'static-30-10', 30, (10,)
    for mode in ('fixed', 'flow'):
        for n, seats in ((100,1),(100,5),(10,1),(50,5),(40,8),(15,5),(30,10),
                         (90,30),(20,10),(30,20),(20,16),(20,19),(10,10),(5,10)):
            yield f'{mode}-{n}-{seats}', n, (seats,)*12
        yield mode+'-switch', 30, SCHEDULE


def match_case(name, n, slots):
    with np.load(BASE/'raw'/(name+'.npz'), allow_pickle=False) as raw:
        assert raw['seats'].tolist() == list(slots)
        data = {}
        for field in ('moves', 'order', 'info', 'shadow'):
            arr = raw[field]
            assert arr.shape[0] == 10000
            data[field] = arr[list(SAMPLES)]
    mode = name.split('-')[0]
    main, forks, changes = 0, 0, 0
    for j, i in enumerate(SAMPLES):
        people = list(range(1,n+1))
        new_id = count(n+1)
        baseline = {}
        compensated = {}
        if mode == 'static':
            compensated = {person: ((), (True,), (False,)*4)[(person-1)%3] for person in people}
        for t, seats in enumerate(slots, 1):
            if name in ('fixed-30-10','flow-30-10'):
                key = digest('qx/lab/3', mode+'-12', i, t)
                control = digest('qx/turnover/3', i, t)
            else:
                key = digest('qx/ratio/1', name, i, t)
                control = digest('qx/ratio-move/1', name, i, t)
            loc = name, i, t
            if t>1 and mode=='flow':
                m = n//5
                replace = shuffled(range(m+1, n+1), control, 'turnover')[:m]
                assert replace == data['moves'][j,t-2].tolist(), (loc,'moves')
                for pos in replace:
                    people[pos-1] = next(new_id)
                changes += 1
            for which, history in enumerate((baseline, compensated)):
                order, D, u = rank(people, history, seats, key, which==0)
                assert order == data['order'][j,t-1,which].tolist(), (loc,which,'order')
                assert [D,u] == data['info'][j,t-1,which*2:which*2+2].tolist(), (loc,which,'D/U')
                main += 1
            if t == 4:
                alternate = baseline.copy()
            if 5<=t<=10:
                order, _, _ = rank(people, alternate, seats, key)
                assert order == data['shadow'][j,t-5].tolist(), (loc,'shadow')
                forks += 1
    return main, forks, changes


def boundary():
    assert rank([], {}, 10, 'empty') == ([],None,None)
    for n, seats in ((1,1),(5,10),(10,10),(300,300)):
        group = ['R','L6','N']*(n//3) + ['N']*(n%3)
        assert rates(group, seats) == [1]*n
        people = list(range(n))
        start = {i: (True,) if i%2==0 else (False,)*6 for i in people}
        a = rank(people,start.copy(),seats,'check',True)
        b = rank(people,start.copy(),seats,'check')
        assert a == b and set(a[0]) == set(people_i+1 for people_i in people)
    assert rates(['N','L2','L4']*10,10)==[F(1,3)]*30
    assert rates(['N','R','L4']*10,10)==[F(25,75),F(19,75),F(31,75)]*10
    assert rates(['R']*2+['N']*2+['L2','L3'],2)==[F(1,3)+F(x,200) for x in (-7,-7,0,0,4,10)]
    assert rates(['R']+['N']*4+['L1','L2','L2','L6'],3)==[F(1,3)+F(x,1000) for x in (-80,0,0,0,0,0,4,4,72)]
    assert rates(['R']*6+['N']*93+['L6'],1)==[F(82,10000)]*6+[F(1,100)]*93+[F(208,10000)]
    assert rates(['R']*6+['N']*93+['L6'],99)==[F(9891,10000)]*6+[F(99,100)]*93+[F(9954,10000)]
    assert rates(['N','R','L4'],2)==[F(x,75) for x in (50,47,53)]
    assert sample((50,47,53),75,2,21)==[0,1]
    assert sample((50,47,53),75,2,22)==[0,2]
    for widths in permutations((50,47,53)):
        hits = [0]*3
        for u in range(75):
            for i in sample(widths,75,2,u):
                hits[i]+=1
        assert tuple(hits)==widths
    pairs = 0
    for n in range(1,301):
        for k in range(1,n+1):
            p = F(k,n)
            a = min(3*p,3*(1-p)/2)
            # H/r≤8、H/W≤1。逐比例查包络，未遍历所有档位人数向量。
            low = p - a*8/100
            high = p + a*36/100
            assert 0 < F(76,100)*p <= low <= p <= high <= min(F(208,100)*p,1)
            assert low >= p - F(8,100)
            assert high <= p + (1-p)*F(54,100)
            assert (high < 1 if k<n else low==high==1)
            assert (a == 1) == (3*k == n)
            pairs += 1
    return pairs


def run():
    if not __debug__:
        raise RuntimeError('请移除 -O 选项，以便执行断言')
    report = ['focus8-v1 独立离线复核 · Fraction、逐人结算、按累计右端二分定位',
              '路径编号 i = 0、17、9999。每个试验文件共 10,000 条路径，以下为抽样复核。',
              '通过空场、满员及超额名额、无分担者、协议算例和 6 种三票排列 × 75 个起点（450 项）。',
              f'通过 1≤k≤n≤300 共 {boundary():,} 组概率上下界检查。检查最大增减的数学包络，未枚举所有人群组合。',
              '试验名 | 主试验完整排列及分母/起点 | 第 4 场后重放完整排列 | 换人记录']
    tests = list(cases())
    results = []
    for name,n,slots in tests:
        row = match_case(name,n,slots)
        report.append(f'{name} | {row[0]} | {row[1]} | {row[2]}')
        results.append(row)
    main,fork,moves = map(sum,zip(*results))
    assert (len(tests),main,fork,moves)==(31,2166,540,495)
    report.append(f'合计 {len(tests)} 份文件，{len(tests)*len(SAMPLES)} 条抽样路径。主试验 {main:,} 份与重放 {fork} 份完整排列均一致，分母、起点和 {moves} 组换人记录均无差异。')
    (BASE/'audit.txt').write_bytes(('\n'.join(report)+'\n').encode('utf8'))
    print('\n'.join(report))


if __name__=='__main__':
    run()
