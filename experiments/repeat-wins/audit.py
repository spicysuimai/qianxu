"""Repeat-winner experiment audit. No dependency on simulators or summary tables."""
from bisect import bisect_right
from collections import Counter
from fractions import Fraction as F
from hashlib import sha256
from itertools import accumulate, count
import json
from math import lcm
from pathlib import Path
import sys

import numpy as np

HERE = Path(__file__).resolve().parent
CHECK = (0, 17, 9999)
MODES = ('equal', 'focus8', 'short', 'half', 'cycle', 'cycle_zero')
CASES = [(f'{c}-{n}-{k}', n, k, 2 * n // k)
         for n, k in [(100, 1), (100, 5), (50, 5)] for c in ('fixed', 'flow')]
SCORE = {'L2': 2, 'L3': 5, 'L4': 12, 'L5': 24, 'L6': 36}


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


def category(past, label, n, k):
    if not past:
        return 'N'
    if label == 'equal':
        return 'E'
    if past[-1]:
        return 'R'
    if label != 'focus8':
        divisor = {'short': 5, 'half': 2, 'cycle': 1, 'cycle_zero': 1}[label]
        width = n // (divisor*k)
        wins = sum(past[-width:]) if width else 0
        if wins >= 2:
            return 'R'
        if label == 'cycle_zero' and wins == 1:
            return 'neutral'
    gap = next((i for i, hit in enumerate(reversed(past)) if hit), len(past))
    return 'L' + str(min(gap, 6))


def rates(tiers, k):
    n = len(tiers)
    p = F(k, n)
    unit = min(3*p, 3*(1-p)/2)/100
    groups = Counter(tiers)
    claims = {g: unit*SCORE.get(g, 0) for g in groups}
    demand = sum(claims[g]*size for g, size in groups.items())
    give = min(unit*8*groups['R'], demand)
    amounts = {g: p for g in groups}
    if give:
        for g in groups:
            amounts[g] += -give/groups['R'] if g == 'R' else give*claims[g]/demand
    assert sum(amounts[g]*size for g, size in groups.items()) == k
    for g, prob in amounts.items():
        assert max(F(76, 100)*p, p-F(8, 100)) <= prob <= min(p+F(54, 100)*(1-p), F(208, 100)*p)
        if g == 'R':
            assert prob <= p
        elif g not in SCORE:
            assert prob == p
        else:
            assert prob >= p
    return amounts


def check_intervals():
    for _, n, k, _ in CASES:
        for label, f in [('short', 5), ('half', 2), ('cycle', 1), ('cycle_zero', 1)]:
            w = n//(k*f)
            group = lambda *past: category(past, label, n, k)
            assert group() == 'N' and group(False) == 'L1'
            assert group(True, True) == 'R' and group(False, True) == 'R'
            if w >= 3:
                inside = [True, True]+[False]*(w-2)
                assert group(*inside) == 'R'
                assert group(*inside, False) != 'R'
                assert group(*inside, False) == ('neutral' if label=='cycle_zero' else 'L'+str(min(6,w-1)))
            assert group(True, *([False]*w)) == 'L'+str(min(w,6))
    assert rates(['N']*100, 1)['N'] == F(1, 100)
    assert rates(['N']*98+['R','L6'], 1)['R'] == F(76, 10000)
    assert rates(['N']*98+['R','L6'], 1)['L6'] == F(124, 10000)
    assert rates(['R']*5+['N']*94+['L6'], 1)['L6'] == F(208, 10000)


def inspect(name, n, k, turns):
    moving = name.startswith('flow')
    m = n//5 if moving else 0
    with np.load(HERE/(name+'.npz'), allow_pickle=False) as data:
        assert tuple(data['labels']) == MODES
        winners, moves = data['winners'], data['moves']
    assert winners.shape == (10000, turns, len(MODES), k)
    assert moves.shape == (10000, turns-1, m)
    with np.load(HERE.parent/'focus8-ratios'/'stats'/(name+'-long.npz')) as control:
        assert np.array_equal(control['winners'], winners[:, :, :2])
    with np.load(HERE.parent/'focus8-ratios'/'raw'/(name+'.npz')) as control:
        assert np.array_equal(control['moves'], moves[:, :11])
    res = Counter()
    low, high = F(1), F(0)
    for i in CHECK:
        people = list(range(1, n+1))
        fresh = count(n+1)
        histories = [{} for _ in MODES]
        for t in range(1, turns+1):
            if moving and t > 1:
                seed = digest('qx/ratio-move/1', name, i, t)
                changed = permuted(range(m+1, n+1), seed, 'turnover')[:m]
                assert changed == moves[i, t-2].tolist(), (name, i, t, 'moves')
                for pos in changed:
                    people[pos-1] = next(fresh)
                res['changes'] += 1
                res['replaced'] += m
            key = digest('qx/ratio/1', name, i, t)
            pool = permuted(range(1, n+1), key, 'pool')
            for j, label in enumerate(MODES):
                journal = histories[j]
                groups = [category(journal.get(pid, ()), label, n, k) for pid in people]
                q = rates(groups, k)
                den = lcm(*(pr.denominator for pr in q.values()))
                widths = {g: pr.numerator*(den//pr.denominator) for g, pr in q.items()}
                for pid, g in zip(people, groups):
                    if pid not in journal:
                        assert g == 'N' and widths[g]*n == k*den
                        res['new'] += 1
                        if t>1:
                            res['later'] += 1
                    else:
                        assert g != 'N'
                low, high = min(low, min(q.values())), max(high, max(q.values()))
                ends = list(accumulate(widths[groups[ticket-1]] for ticket in pool))
                assert ends[-1] == k*den
                u = number(key, 'offset', 0, den)
                chosen = [pool[bisect_right(ends, u+r*den)] for r in range(k)]
                assert len(set(chosen)) == k
                expected = permuted(chosen, key, 'win')
                actual = winners[i, t-1, j].tolist()
                assert expected == actual, (name, i, t, label, expected, actual)
                for ticket, pid in enumerate(people, 1):
                    journal.setdefault(pid, []).append(ticket in chosen)
                res['orders'] += 1
                res['seats'] += k
                res['tickets'] += n
        for journal in histories:
            assert len(journal)==n+m*(turns-1)
            assert sum(sum(h) for h in journal.values())==k*turns
    assert res['new']==len(CHECK)*len(MODES)*(n+(turns-1)*m)
    return res, low, high


def main():
    if not __debug__:
        raise RuntimeError('须开启全部断言，不能传入 -O。')
    check_intervals()
    lines = ['独立抽查 · 近期重复获席调剂',
             '仅使用试验存档、既有实验输入协议与人次历史。未调用主模拟器或汇总器。',
             '每组核对路径 0、17、9999。六种规则沿各自获席结果独立结算，按人保留逐场记录。',
             '以精确分数重算每票概率，累计右端二分命中，获席组按独立随机域再洗牌。',
             '通过新人与首次落空、窗口首尾计入和过期、上次获席与重复分担资格重叠、调剂上限边界检查。',
             '各场景 10,000 条路径的两条对照组获席票号与旧长程存档逐位一致，前 12 场换人记录与原始存档逐位一致。',
             '场景 | 获席序列 | 获席票位 | 换人批次 | 换入人数 | 票次 | 新人票次 | 抽查最小及最大单票概率']
    total, rare = Counter(), Counter()
    selected = [args for args in CASES if len(sys.argv)==1 or args[0] in sys.argv[1:]]
    for args in selected:
        name = args[0]
        r, low, high = inspect(*args)
        total.update(r)
        if name.endswith('-100-1'):
            rare.update(r)
            assert low >= F(76, 10000)
        line = name+' | '+' | '.join(str(r[col]) for col in ('orders','seats','changes','replaced','tickets','new'))
        line += f' | {float(low):.6%} 至 {float(high):.6%}'
        lines.append(line)
        print(line, flush=True)
    if len(selected) != len(CASES):
        return
    assert (total['orders'],total['seats'],total['changes'],total['tickets']) == (9360,18000,771,900000)
    assert (rare['orders'], rare['tickets'], rare['new'], rare['later']) == (7200,720000,75240,71640)
    lines += [f"共核对 {len(CASES)*len(CHECK)} 条路径，{total['orders']:,} 份获席序列、{total['seats']:,} 个获席票位、{total['changes']:,} 组换人记录，均通过。",
              f"六方案合计检查 {total['tickets']:,} 票次，其中 {total['new']:,} 张新人票均为 k/n。每场总概率为 k，每票至少保留等权的 76%。",
              f"100 争 1 抽查 {rare['tickets']:,} 票次，含六方案共 {rare['new']:,} 张新人票（其中 {rare['later']:,} 张为后续换入），新人均为 1%，任何票均不低于 0.76%。",
              '同一人跨方案为多张票次。新人逐票概率与抽签推导为抽样核对，对照组与旧版排名为全路径核对。未复核候补排序或正式开奖。']
    (HERE/'audit.txt').write_bytes(('\n'.join(lines)+'\n').encode('utf-8'))
    print('\n'.join(lines[-4:]))


if __name__ == '__main__':
    main()
