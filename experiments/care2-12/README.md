# 签序 · 离线抽签对照实验

[阅读图文报告](实验报告.html)　[阅读文字版](实验报告.md)　[统计表](estimates.csv)　[延长跟踪](extended.csv)　[协议](../../openspec/changes/build-verifiable-campus-draw/verification.md)

本目录为本地合成研究。严禁用作正式开奖或代替验签。结果版本 lab/3，2026-12-21。仅针对 30 人 10 席。没有联网读取、用户账户或小程序代码。当前方案是 care2，其他四种补偿均是实验比较。

## 原样复跑

实验机为 Windows、Python 3.11.0、NumPy 2.4.6。建议在本目录的副本中运行，脚本会覆盖该副本的同名结果。报告是当次快照，不自动修改。工作进程数默认 5，可传 1。以下命令从副本目录执行。

```powershell
python simulate.py 5
python analyze.py
python extended.py 5
python crosscheck.py
python verify_metrics.py .
```

- `simulate.py` 按固定实验输入产生三组逐场记录。场内先按票号升序再洗牌，区间采样用整数，D 仅取出现的档位所需的最小公分母。完整排列的两个组各自再独立洗牌。条件重放只需首轮获席结果。
- `analyze.py` 导出 `estimates.csv`，每路径分子、分母见各组 `-metrics.npz`。均值按参与者合并，区间按路径聚类。每个 metric 下各分组使用相同的配对计划。单位 prob 的 estimate 为百分数、delta 为百分点，draws 为场数或未中次数。delta 等于本政策减对照，lo、hi 是相应近似 95% 区间。numerator 为未乘 100 的分子合计。path_mean 另给非空路径等权均值。
- `extended.py` 使用原 t 序列向后延长，只跟踪持续参加者。按等权的第 2、4、6 场结算截面，延伸到对应样本全部中签，限 120 场，触限报错。逐人核对前六场与 fork 一致。输出 `extended.csv`。mean 包含中签场，saved 是对照减本政策，正值表示少等，p90 是 90% 样本达到首次中签的场次。
- `independent.py` 与 `crosscheck.py` 通过逐人历史、Fraction 和二分定位，独立复算两类人群各 25 对路径全 12 场。对照 `audit.jsonl`。索引 0–19、99、499、1111、4072、9999。
- `verify_metrics.py` 从每个人的参场和中签记录独立汇总三种主要规则的 96 个比较项，输出 `independent_metrics.csv`，逐项与原表核对。文件校验值见 `SHA256SUMS.txt`。压缩文件复算可比较各数组，文件摘要用于识别本次留存版本。

## 数据字典

`fixed-12.npz`、`flow-12.npz` 各 10,000 条路径，12 场。另有 `cyanotype-01.npz`，每条只含 1 场静态人群。数组按 NumPy 常规从 0 索引，内容中的票号和人员编号从 1 开始。与正式产品的匿名材料隔离。

| 数组 | 维度与解释 |
|---|---|
| policies | equal、care2、focus4、focus8、focus12、cap8。实验顺序固定 |
| people | 路径 × 场次 × 30 个位置，以人员编号追踪，换人不继承历史 |
| state | 路径 × 场次 × 政策 × 30 个位置。模拟内部状态值 0–7 为 N、R、L1、L2、L3、L4、L5、L6+。等权全部同率，care2 的 L4 及以上同率 |
| info | 路径 × 场次 × 政策 × 10 整数，依次为 D、U、前述 8 档宽度。仅在场档位有意义。宽度除以 D 即为精确概率 |
| order | 路径 × 场次 × 政策 × 30 名次。值为票号。前 10 人中签，其余候补 |
| fork | 路径 × 历史切点 2、4、6 × 政策 × 后续 6 场 × 10 个中签票号。主实验与这些共同起点的重放分开 |
| T | 位于两份 -extended.npz 中。路径 × 历史切点 × 政策 × 初始位置。0 为未纳入，非零为到下次首中的场数。每条路径的流动组只纳入位置 1–6 |
| 各指标 | 位于 -metrics.npz，维度为路径 × 政策 × 两列，依次为该路径的分子与分母 |

主要字段包括 `miss6`（首次参场起六场全未中）、`any_miss6`（在已观察到的期间经历过至少一次六连未中，分母为观察满六场的人）、`first_wait6`（首次参场起六场内中签前落空次数）、`later_*`（不含第一场的流动新增者）、`R_opportunity`（最近已获席档本轮平均概率）、`c4_wait`（四连未中后六场内额外落空次数）、`c4_rounds`（同样对象，含中签场，六场封顶）、`c4_miss6`（又六场都未中）。流动组 `early_exit` 是六场前被替换的人，`study_end` 是观察不足六场且仍在场的人。

## 输入与候选参数

主试验的实验输入与抽样顺序见[协议第 5 节](../../openspec/changes/build-verifiable-campus-draw/verification.md)，原始配置见[公平实验室](../../openspec/changes/build-verifiable-campus-draw/fairness-lab.md)。每个额外候选与两种主规则共用随机输入。候选只从上一场获席者的概率中调剂，不使用新人机会。具体申请量和上限见[实验报告](实验报告.md)。未按实验效果更换样本或删除任何路径。