"""Independent, person-level replay of the synthetic turnover experiment."""
from bisect import bisect_right
from collections import Counter
from fractions import Fraction as F
from functools import lru_cache
from hashlib import sha256
from itertools import accumulate, count
import json
from math import lcm
from pathlib import Path
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
CHECK = (0, 17, 9999)
MODES = ('equal', 'v2', 'priority', 'early', 'balance', 'near', 'wide')
# n, k, number of rounds, permanent participants, replacements after round one
CASES = {
    'flow-100-1': (100, 1, 200, 20, 20),
    'fixed-100-1': (100, 1, 200, 100, 0),
    'flow-100-5': (100, 5, 40, 20, 20),
    'flow-50-5': (50, 5, 20, 10, 10),
    'slow-100-1': (100, 1, 200, 20, 5),
    'fast-100-1': (100, 1, 200, 20, 40),
    'open-100-1': (100, 1, 200, 0, 20),
    'check-100-1': (100, 1, 200, 20, 20),
}
ARCHIVED = ('flow-100-1', 'fixed-100-1', 'flow-100-5', 'flow-50-5')
POINTS = (0, 0, 2, 5, 12, 24, 36)
HALF = F(1, 2)
QUARTER = F(1, 4)


def digest(*items):
    return sha256(json.dumps(items, separators=(',', ':')).encode('ascii')).hexdigest()


def number(key, use, step, m):
    if m == 1:
        return 0
    for j in count():
        candidate = int(digest('qx/rng/3', key, use, step, j), 16)
        q, x = divmod(candidate, m)
        if q < (1 << 256) // m:
            return x


def permuted(items, key, use):
    out = list(items)
    for step in range(len(out)-1):
        left = len(out)-step
        i = number(key, use, step, left)
        out[left-1], out[i] = out[i], out[left-1]
    return out


@lru_cache(None)
def windows(length, p):
    # Constant ratios only. Include all attended rounds, even winning ones.
    full = half = 0
    amount = F(0)
    for _ in range(min(length, 100)):
        if amount+p > 1:
            break
        amount += p
        full += 1
        if amount <= HALF:
            half += 1
    return full, half, amount


def classify(past, arm, p):
    # Return historical class, donor status, and individual claim separately.
    if arm == 'equal':
        return ('E', False, 0)
    if not past:
        return ('N', False, 0)
    if past[-1]:
        return ('R', True, 0)
    width, recent, budget = windows(len(past), p)
    wins = sum(past[-width:])
    if wins >= 2:
        return ('M', True, 0)
    if wins == 1:
        extra = {'early': budget <= HALF, 'balance': budget <= HALF,
                 'near': any(past[-recent:]), 'wide': True}
        return ('S' if extra.get(arm, False) else 'P', extra.get(arm, False), 0)
    streak = next((i for i, won in enumerate(reversed(past)) if won), len(past))
    tier = min(streak, 6)
    claim = POINTS[tier]
    if arm in ('priority', 'balance', 'near', 'wide'):
        if budget < QUARTER:
            claim = min(claim, 5)
        elif budget < HALF:
            claim = min(claim, 12)
    return ('L'+str(POINTS.index(claim, 1)), False, claim)


def rates(groups, p, k):
    unit = min(3*p, 3*(1-p)/2)/100
    donors = sum(size for (_, donor, _), size in groups.items() if donor)
    demand = sum(points*size for (_, _, points), size in groups.items())
    transfer = unit*min(demand, 8*donors)
    q = {}
    for group in groups:
        tier, donor, points = group
        assert not (donor and points)
        if donor:
            assert tier in ('R', 'M', 'S')
            prob = p-transfer/donors
            assert p-unit*8 <= prob <= p
        elif points:
            assert tier in ('L2', 'L3', 'L4', 'L5', 'L6')
            prob = p+transfer*points/demand
            assert p <= prob <= p+unit*points
        else:
            assert tier in ('E', 'N', 'P', 'L1')
            prob = p
        assert F(76, 100)*p <= prob <= min(F(208, 100)*p, p+F(54, 100)*(1-p)) < 1
        q[group] = prob
    assert sum(q[g]*size for g, size in groups.items()) == k
    return q


def boundaries():
    for length in (100, 20, 10):
        p = F(1, length)
        for arm in MODES[1:]:
            def c(*past):
                return classify(past, arm, p)
            assert c() == ('N', False, 0)
            assert c(0) == ('L1', False, 0)
            assert c(1, 1) == ('R', True, 0)
            assert c(1, 1, *([0]*(length-2))) == ('M', True, 0)
            def once(extra):
                return ('S' if extra else 'P', extra, 0)
            assert c(1, 1, *([0]*(length-1))) == once(arm=='wide')
            assert c(1, *([0]*length)) == ('L6', False, 36)
            prefix = [1]+[0]*(length//2-1)
            assert c(*prefix) == once(arm in ('early','balance','near','wide'))
            assert c(*prefix, 0) == once(arm=='wide')
            assert c(0, *prefix) == once(arm in ('near','wide'))
    for arm in MODES[1:]:
        points = [classify([0]*j, arm, F(1, 100))[2] for j in (2,3,6,24,25,49,50,100)]
        if arm in ('v2', 'early'):
            assert points == [2,5,36,36,36,36,36,36]
        else:
            assert points == [2,5,5,5,12,12,36,36]
    newborn, single, repeat, long = ('N', False, 0), ('R', True, 0), ('M', True, 0), ('L6', False, 36)
    p = F(1,100)
    q = rates(Counter({newborn:98, single:2}), p, 1)
    assert q[single] == q[newborn] == p
    q = rates(Counter({newborn:97, single:1, repeat:1, long:1}), p, 1)
    assert q[newborn] == p and q[single] == q[repeat] == F(76,10000) and q[long] == F(148,10000)
    short = ('S',True,0)
    q = rates(Counter({newborn:94, single:1, repeat:1, short:1, ('P',False,0):1, ('L1',False,0):1, long:1}),p,1)
    assert q[single] == q[repeat] == q[short] == F(19,2500)
    assert q[long] == F(43,2500)
    assert [classify([0]*j,'near',p)[0] for j in (6,24,25,49,50)] == ['L3','L3','L4','L4','L6']


def archive(name, n, k, turns, core, m):
    with np.load(HERE/(name+'.npz'), allow_pickle=False) as data:
        assert tuple(data['labels']) == MODES
        wins, moves = data['winners'], data['moves']
    assert wins.shape == (10000, turns, len(MODES), k)
    assert moves.shape == (10000, turns-1, m)
    assert wins.dtype == moves.dtype == np.uint8
    assert 1 <= wins.min() <= wins.max() <= n
    if m:
        assert core < moves.min() <= moves.max() <= n
    if name == 'flow-50-5':
        assert np.array_equal(wins[:,:,1],wins[:,:,2]) and np.array_equal(wins[:,:,3],wins[:,:,4])
    for a in range(0, 10000, 500):
        for x in (wins[a:a+500], moves[a:a+500]):
            if x.shape[-1]>1:
                y = np.sort(x, axis=-1)
                assert np.all(y[...,1:] > y[...,:-1])
    if name in ARCHIVED:
        with np.load(HERE.parent/'repeat-wins'/(name+'.npz'), allow_pickle=False) as old:
            arms = list(old['labels'])
            oldwins = old['winners']
            for a, label in enumerate(('equal','cycle_zero')):
                assert np.array_equal(wins[:,:,a], oldwins[:,:,arms.index(label)])
            assert np.array_equal(moves, old['moves'])
    return wins, moves


def inspect(name, n, k, turns, core, m):
    p = F(k,n)
    wins, moves = archive(name, n, k, turns, core, m)
    counts, frequency = Counter(), {arm:Counter() for arm in MODES}
    low, high = F(1), F(0)
    for path in CHECK:
        people = list(range(1,n+1))
        person_id = count(n+1)
        histories = {arm:{} for arm in MODES}
        for t in range(1,turns+1):
            if t>1 and m:
                seed = digest('qx/ratio-move/1', name, path, t)
                swap = permuted(range(core+1,n+1), seed, 'turnover')[:m]
                assert swap == moves[path,t-2].tolist(), (name,path,t,'moves')
                for pos in swap:
                    people[pos-1] = next(person_id)
                counts['changes'] += 1
                counts['replaced'] += m
            assert len(set(people)) == n
            key = digest('qx/ratio/1', name, path, t)
            pool = permuted(range(1,n+1), key, 'pool')
            for index, arm in enumerate(MODES):
                book = histories[arm]
                groups = [classify(book.get(pid, ()), arm, p) for pid in people]
                sizes = Counter(groups)
                q = rates(sizes, p, k)
                for (tier, donor, _), size in sizes.items():
                    frequency[arm][tier] += size
                den = lcm(*(x.denominator for x in q.values()))
                widths = {g: x.numerator*(den//x.denominator) for g,x in q.items()}
                fresh = 0
                for pid,g in zip(people,groups):
                    if pid not in book:
                        assert g[0] == ('E' if arm=='equal' else 'N')
                        assert widths[g]*n == k*den
                        fresh += 1
                    else:
                        assert g[0] != 'N'
                assert fresh == (n if t==1 else m)
                counts['new'] += fresh
                low, high = min(low, min(q.values())), max(high, max(q.values()))
                ends = list(accumulate(widths[groups[pos-1]] for pos in pool))
                assert ends[-1] == k*den
                start = number(key, 'offset', 0, den)
                selected = [pool[bisect_right(ends, start+j*den)] for j in range(k)]
                assert len(set(selected)) == k
                ordered = permuted(selected, key, 'win')
                actual = wins[path,t-1,index].tolist()
                assert ordered == actual, (name,path,t,arm,ordered,actual)
                for pos,pid in enumerate(people,1):
                    book.setdefault(pid, []).append(pos in selected)
                counts.update(orders=1, seats=k, tickets=n)
        for book in histories.values():
            assert len(book) == n + m*(turns-1)
            assert sum(sum(h) for h in book.values()) == k*turns
    for arm, f in frequency.items():
        assert sum(f.values()) == len(CHECK)*turns*n
        if arm in ('v2','priority'):
            assert not f['S']
        if arm == 'wide':
            assert not f['P']
    return counts, frequency, low, high


def main():
    if not __debug__:
        raise RuntimeError('必须启用断言。')
    boundaries()
    selected = list(dict.fromkeys(sys.argv[1:])) or list(CASES)
    total, rare = Counter(), Counter()
    distribution = {arm:Counter() for arm in MODES}
    lines = ['流动组离线实验独立核对',
             '未导入模拟器与统计脚本。每组抽查路径 0、17、9999，按人逐场记录，七种方案按各自结果独立结算。',
             '逐票按精确分数重算窗口、分档、调剂和概率，核对整数区间总宽、二分落点、获席组再洗牌后的票号及换人次序。',
             '边界样例通过。核对新人与首次未中、R 优先、M 移出、S 与 P 的切换、1/4 与 1/2 两侧的限分档、全窗口上限、无需求与同额分担。',
             '八组均逐批检查 10,000 条路径的获席票号与换人记录范围、同场无重复、常驻位置不更换。',
             '有旧档的四组 flow-100-1、fixed-100-1、flow-100-5、flow-50-5 全路径逐场核对等权、v2 的有序获席票号及完整换人记录，与 repeat-wins 的 equal、cycle_zero 一致。',
             '场景 | 获席序列 | 获席票位 | 换人批次 | 换入人数 | 票次 | 新人票次 | 抽查最低至最高概率']
    for name in selected:
        c, data, low, high = inspect(name, *CASES[name])
        total.update(c)
        for arm in MODES:
            distribution[arm].update(data[arm])
        if name.endswith('-100-1'):
            rare.update(c)
            assert low >= F(76, 10000)
        row = name+' | '+' | '.join(str(c[a]) for a in ('orders','seats','changes','replaced','tickets','new'))
        row += f' | {float(low):.6%} 至 {float(high):.6%}'
        print(row, flush=True)
        lines.append(row)
    if set(selected) != set(CASES):
        return
    assert [total[x] for x in ('orders','seats','changes','replaced','tickets','new')] == [26460,31500,3159,65595,2625000,474915]
    assert rare['new']==451395 and rare['tickets']==2520000
    lines += ['抽查档位汇总。S 指各候选中额外分担的单次获席者，P 指中性单次获席者。L 档按最终申请分列示。等权组另依历史核对新人。',
              '方案 | E | N | R | M | S | P | L1 | L2 | L3 | L4 | L5 | L6']
    for arm,f in distribution.items():
        lines.append(arm+' | '+' | '.join(str(f[g]) for g in 'E N R M S P L1 L2 L3 L4 L5 L6'.split()))
    lines += [f"共抽查 {len(CASES)*len(CHECK)} 条路径，{total['orders']:,} 份获席序列、{total['seats']:,} 个获席票位和 {total['changes']:,} 批换人，均通过。",
              f"七方案共核对 {total['tickets']:,} 票次，其中 {total['new']:,} 张新人票均为 k/n。各场概率和均为 k，任一票至少保留等权的 76%。",
              f"100 争 1 共核对 {rare['tickets']:,} 票次，含 {rare['new']:,} 张新人票，首轮机会均为 1%。全体单票不低于 0.76%。",
              '每个方案分别计票。档案仅存获席票号和换人位置，概率和档位由抽查独立重建。未复核候补全序、变额历史、递补或正式开奖。']
    (HERE/'audit.txt').write_bytes(('\n'.join(lines)+'\n').encode('utf-8'))
    print('\n'.join(lines[-4:]))


if __name__ == '__main__':
    main()
