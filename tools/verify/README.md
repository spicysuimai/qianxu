# 签序 · 离线核验

0.2.0 提供独立的命令行复算工具和[离线复核台](../observer/index.html)。它只读取文件，不连接后台，不读取数据库，也不导入服务端模块。应用和工具都要遵循[验签协议](../../openspec/changes/build-verifiable-campus-draw/verification.md)。可在断网电脑上使用 Node.js 24 运行。

**本机演示不能证明真实独立性。** 工具会区分普通教学签名、使用真实 Quicknet 的同机联调和具备额外机构预核准输入的外部场。单靠整包或应用提供的公钥无法认证外部独立性。实际持钥关系、资格审查和线下履约要分别核实。演练一致的退出码是 8，`certified: false`。

## 自带实测样本

在项目目录运行 `npm run observer`，或完整解压免安装包并双击启动离线复核台。可直接选择“仅用三份材料”和“复核完整样本”，再选 QX-023。两个结果均为原始第 11 名，只有完整包另附 QX-020 放弃后的递补证明。示例退出码为 2 与 8。离线 GUI 可以在本人可信设备上额外比对私有回执、`projection.json` 和 `supplements.json`。个人核对结果不随公开报告导出。见[操作说明](../guides/verify.md)。

```powershell
node tools/verify/verify.mjs --bundle docs/quicknet/35040337/bundle.json --trace QX-023
node tools/verify/verify.mjs --trust docs/quicknet/35040337/trust.json --receipt docs/quicknet/35040337/receipt.json --beacon docs/quicknet/35040337/beacon.json --trace QX-023
```

外部场另需从独立渠道获得 `--rid`、`--fingerprint`、`--authority-key` 和 `--approval` 四个输入。批准签名必须明确绑定本场、事前审核记录、规则、复核工具版本及开放前的时点。机构密钥不得兼作登记、公告、见证或托管密钥。参见[职责和交接](../../docs/分权部署.md)。

## 复算一张票

在仓库根目录执行。本版命令行工具需要同一版本的 verify、reader、order、quicknet、control 五个模块和锁文件固定的依赖。跨设备使用时，建议分发完整的离线复核台压缩包。

```powershell
node tools/verify/verify.mjs --bundle tools/verify/fixtures/care.json --trace QX-017
```

核对自己的演示活动时，把样例路径换成登记簿下载的公开凭证。可加 `--rid BLUE01` 核对活动编号。已有事前独立取得的信任配置指纹时，再加 `--fingerprint` 和 64 位小写十六进制 SHA-256。指纹必须从外部另行取得。把待验包里的值原样抄回去不能补足来源证据。工具本身的来源和摘要也须另行确认。

支持分文件输入。第一条命令可在没有平台结果时重建排名，第二条会额外比对种子、平台声明和当前席位。

```powershell
node tools/verify/verify.mjs --trust trust.json --receipt receipt.json --beacon beacon.json
node tools/verify/verify.mjs --trust trust.json --receipt receipt.json --beacon beacon.json --reveal reveal.json --draw draw.json --changes changes.json --trace QX-017
```

合并包按原始键顺序用无缩进 UTF-8 JSON 表示 `trust`。单独的 `trust.json` 按原始字节核对，分拆时不能增加 BOM、空格或尾换行。每份文件上限 1 MiB，合并包上限 6 MiB。重复字段、非整数、未知角色、越界票号等均拒绝处理。私有回执、真实身份、密钥与跨场映射不属于输入。

## 阅读结果

- `replay` 给出规则摘要 G、种子承诺 S、名单指纹 F、封存承诺 C、信标签名摘要 Z、抽取键 K、公分母 D、起点 U 和全序摘要 J。另有精确概率、首次洗牌、左闭右开区间、落点、换位、各域拒绝次数和最终票序。
- `trace` 的名次从 1 起，初洗下标和换位下标从 0 起。`point: null` 表示该票的区间没有覆盖首轮落点。
- `reveal` 与 `claim` 分开检查。信标与封存材料正确时，原文丢失、原文不符或平台顺序错误仍可重建应有顺位。信标或封存验证失败时停止生成顺位。
- `changes` 只证明所附记录核对到的时点。缺少最新外部进度时，不能仅凭本地旧文件认定当前席位。未附变更记录不影响原序结论。

| 退出码 | 含义 |
|---|---|
| 0 | 核对了独立渠道提供的机构预审核签名，且所给材料与应有原序及声明一致。须另核实真实人员分管和最新权益 |
| 8 | 演示或实网联调场原序和平台声明一致。可选的变更材料如有附上也已通过 |
| 2 | 缺受信材料、封存、种子原文或平台声明，只能给出部分结论 |
| 3 | 材料存在冲突或签名无效 |
| 4 | 文件、输入参数、活动编号或协议版本不适用 |
| 5 | 原序通过，变更记录异常 |
| 6 | 已封存，尚无指定轮的有效信标 |
| 7 | 登记方和公告簿已签认逾期未成立或截止前取消 |

对本工具，演示成功的退出码是 **8**。在 PowerShell 中用 `$LASTEXITCODE` 读取。不接受 `--witnessed` 或任何手动提升认证级别的参数。

## 复查材料与实现

可快进的普通演示包使用 Ed25519，由 Node.js 原生库签发。每个包的 `trust.keys` 固定四名模拟见证人、登记方、公告簿和模拟信标的不同公钥。`demo-ed25519` 的网络标识为 `H(["qx/demo-network/2",beaconPublicKey])`。签名消息为 `["qx/sign/2","beacon","beacon",["qx/demo-beacon/2",chainHash,round]]`。按签名字节计算 Z。此消息和密钥不会被 Quicknet 检查器接受。模拟时点按预定轮号排程，程序能够快进，不具有真实未来不可预测性。

[fixtures](fixtures) 存储一次性教学样例的公开原件。样例由本地模拟角色签发，测试阶段用独立脚本算出预期抽取结果，不留存私钥。[expected.json](fixtures/expected.json) 记录这些原件的 SHA-256、摘要、起点和逐票原序。运行以下测试会同时调用独立读包工具与应用验签器，并逐一核对两边的精确分数、区间、洗牌换位、落点和变更状态。

```powershell
node --test tests/proof.mjs
```

| 样例 | 名单与结果 |
|---|---|
| empty、one、all | 空池、单人、5 人争 10 席 |
| equal | 30 人争 10 席，统一等权 |
| care | 30 人争 10 席，N、R、L4 各 10 人。候补首位退出后，一位中签者放弃，按原序递补 |
| rare | 10 人争 1 席，N 五人，其余 R、M、S、P、L6 各一人 |
| maximum | 300 人争 1 席，混合各档位 |

## 单独核对 Quicknet 历史轮

以下两个命令只做历史轮的只读互操作。实际新场由单独部署的公告簿读取指定未来轮，见[实网记录](../../docs/实网验收.md)。按仓库锁文件预装 `@noble/curves@1.9.7` 后可以断网执行。它不向任何场次写入信标，不用历史轮代替未来轮，也不会把模拟场升级成正式场。

```powershell
node tools/verify/quicknet.mjs 1000 tools/verify/fixtures/quicknet-1000.json
node tools/verify/quicknet.mjs 1001 tools/verify/fixtures/quicknet-1001.json
```

按 [drand 规范](https://docs.drand.love/docs/specification/)和 [Quicknet 参数](https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/info)固定链和公钥。使用库内 BLS 短签名验证，按签名字节自行计算随机值。样例来自官方中继的[第 1000 轮](https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/1000)与[第 1001 轮](https://api.drand.sh/52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971/public/1001)。单独信标检查器的成功码为 0，失败码为 3。
