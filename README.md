# 签序 · 公平抽签

**[打开在线抽签](https://spicysuimai.github.io/qianxu/)**　·　[首页二维码](docs/web/qr.png)　·　[六项验收](scripts/remote/check-course.mjs)　·　[独立复算台](https://spicysuimai.github.io/qianxu/verify/)　·　[分配算法](domain/allocation.mjs)　·　[实验记录](experiments/dmmf-flow)　·　[AI 使用记录](AI_LOG.md)

打开网页就能发起活动，同学用手机扫码报名。需要跨设备管理时，先注册签序账号。每个人都会收到自己的签号，截止后可以保存当时的名单，开奖后可以用公开数据重新计算排名。

![签序 H5 首页，电脑浏览器实测](docs/web/home.png)

## 试一次抽签

1. 游客可以直接操作。要在别的电脑或手机继续管理，先点 **登录 / 注册 → 注册账号**，再点 **发起抽签**，填写活动名、名额和截止时间。演示时可以选 1 分钟报名、1 个名额。
2. 发布后点 **分享活动**，参与者在签厅点 **扫一扫** 对准活动二维码，或点 **从相册选择** 读入截图。识别只打开活动，须本人点「我要报名」并确认。也可打开邀请链接或手动输入编号。首页码用于打开签厅，报名用的是每场独有的活动码。
3. 选择「一人一码」时，发起人须通过「管理资格码」按名单私发个人码，参与者先绑定再报名。「自由报名」不需要资格码。报名后记下票号。截止前可撤回，截止后名单锁定。抽签前点 **核对并保存名单**，下载封存文件。
4. 截止约两分钟后查看结果。系统等待预先指定的 drand Quicknet 轮次，网络延迟时继续等同一轮。开奖后可查签、放弃名额、查看按原排名递补的记录。

| 报名票根 | 核对结果 | 候补递补 |
| --- | --- | --- |
| <img src="docs/web/ticket.png" width="246" alt="参加活动后获取匿名票号"> | <img src="docs/web/check.png" width="246" alt="比对封存名单并复算"> | <img src="docs/web/promoted.png" width="246" alt="按原候补顺序递补"> |

以上来自公开 H5 的测试场，参与者使用独立浏览器会话和移动视口。扫码打开[首页](https://spicysuimai.github.io/qianxu/)可以新建活动。要参加指定活动，请向发起人索取该场的二维码。

<a href="https://spicysuimai.github.io/qianxu/"><img src="docs/web/qr.png" width="164" alt="手机扫码打开签序首页"></a>

### 如何演示扫码

把[已开奖的三人场邀请截图](docs/web/invite.png)保存到手机或电脑。进入签厅 → 扫一扫 → 从相册选择，选中原图即可观察递补记录。实时相机需要浏览器授权，图片和视频在设备本地识别。不会自动打开二维码里的外部网址。扫码只处理签序邀请和活动编号，与私下发放的资格码分开。

## 登录与跨设备

- 用户名支持 4 至 24 位英文字母、数字和下划线，不区分大小写。密码长度为 10 至 64 位，请使用独立密码。目前不接收手机号或邮箱，也没有自助找回密码服务。
- 在签厅、我的签或活动页登录同一账号即可继续管理活动或找回票根。首次注册不会把游客记录合入账号，退出后返回该浏览器的原游客身份。游客可在「我的身份与换机」备份恢复码，切勿公开。
- 服务端对注册和登录限频，账号和首个会话事务写入。令牌有效期七天，数据库仅保存令牌摘要。联网退出撤销本次会话，其他设备可继续使用。网络中断时退出只能清除本机登录。建议公共电脑使用独立临时窗口，操作完成后联网退出并关闭窗口。
- 登录用于连续识别账号。重要名额还需要有人审查资格。使用资格码时，发起人负责按真实名单逐一分发。

## 能核验什么

- 发布时公开种子承诺、规则和将来的信标轮次，截止后封存匿名名单。开奖时揭示种子，按原轮有签名的随机数计算顺位。用[独立复算台](https://spicysuimai.github.io/qianxu/verify/)载入事前名单和结果，检查原文、签名、全部顺序和递补。页面在浏览器内读取文件。
- 等权模式下每人一票。补偿模式只使用同一系列的历史，首场等权，新人保留基准机会。可以在公平实验室查看模拟结果。
- 同一身份每场一票。活动名和匿名名单可由持有链接的人查看，勿填写学号、手机号等隐私。
- 日常场的登记仍由平台管理，无法单靠复算证明每名参与者身份唯一或所有报名都被收录。重要名额需要外部登记、独立公告与见证人。线上 [见证演练](https://spicysuimai.github.io/qianxu/witness) 用于回放，实际机构尚未接入。

安装 Node.js 24，下载源码后在项目根目录执行。两个 JSON 文件分别来自开奖后的公开结果和开奖前自行保存的封存名单。

```sh
npm ci
node tools/daily/verify.mjs docs/web/35063494/result-1.json docs/web/35063494/roster.json
```

[第 35063494 轮公开测试](https://spicysuimai.github.io/qianxu/#/pages/event/index?id=DF9690558067B8A11)使用三张测试票。原顺序为 QX-002、QX-001、QX-003。QX-002 放弃后 QX-001 递补。事前名单和变更前后两份公告在 [35063494](docs/web/35063494/) 目录。

### 命题 7 公网对照组

12 月 23 日在正式 H5 的同一套云接口上，以隔离的测试身份验证两场抽签。报名请求由测试程序提交，人数均为测试身份数。另一个三人场使用桌面及移动视口在浏览器逐步操作。

| 活动 | 结果 | 公开文件 |
| --- | --- | --- |
| [30 人争 10 席](https://spicysuimai.github.io/qianxu/#/pages/event/index?id=D13DA49E56506A8BA) | 10 人中签、20 人按序候补。同身份报名三次只入池一次。第 31 张票截止前撤回，截止后撤回请求遭拒 | [封存名单](docs/web/35063627/30/roster.json) · [结果](docs/web/35063627/30/result.json) |
| [5 人争 10 席](https://spicysuimai.github.io/qianxu/#/pages/event/index?id=DDF3A4C6D3305454B) | 5 人全部中签、无候补 | [封存名单](docs/web/35063627/5/roster.json) · [结果](docs/web/35063627/5/result.json) |

两份匿名名单及种子承诺在[开奖前的提交](https://github.com/spicysuimai/qianxu/tree/a1b90772f2c5993e9a9a0d3c7c2bf78e4249ee48/docs/web/35063627)中公开。北京时间 10:49:14 和 10:49:15 匿名下载并与原件逐字节比对。预定信标为 10:50:45 的第 35063627 轮。本次在 10:50:52 手动触发[既定的后台任务](https://github.com/spicysuimai/qianxu/actions/runs/51231964835)，不传人选或轮次。两场均在 10:51:05 由云端完成，10:52:05 起再读取结果。正常定时调度仍可能延迟。

运行 `node scripts/remote/check-published.mjs` 离线核验上述三场事前名单、全部排名和放弃递补，并对改动种子、名单和随机值的副本验证拒绝。文件能证明所收取材料之间的一致性。报名次数、撤回尝试和读取时间另据运行记录，不能仅凭结果反推。公开仓库由项目方控制，不是独立见证。

## 开发与验收

```sh
npm run build:web
npm run test:web
npm run test:web:identity
node scripts/remote/check-published.mjs
npm test
npm run build:campus
node scripts/check-course-cloud.mjs --built
```

- `build:web` 编译 uni-app H5 与服务端，在 `dist/github-pages` 输出公开网站，在 `cloud-web/worker/index.js` 生成 Worker，按顺序生成 `cloud-web/drizzle/` 中的四份 SQL 迁移。独立部署时使用空的 D1 数据库并绑定为 `DB`，应用迁移后由同一个 Worker 提供页面和 API。GitHub Pages 上的页面需要连接 `qianxu-draw.satinyfjord.chatgpt.site` 的公开 API，云端用 D1 保存活动数据。自建静态站时需同时更新 [前端 API 地址](scripts/remote/browser.mjs) 和 [服务端允许的来源](scripts/remote/worker.mjs)。
- `test:web` 用内存 SQLite 模拟 D1，以已保存的真实信标签名核验并发报名、重复请求和六项验收场景。此测试不会向线上写数据。
- 执行 `npm run test:web:identity` 可以验证账号、令牌撤销、事务回滚、资格码、并发和队列唤醒。定时任务见 [GitHub Actions](.github/workflows/draw-pulse.yml)。任务可能延迟，打开活动也能按同一轮次推进。
- 开发者调试可运行 `npm run preview:web`，另开终端运行 `npm run test:web:browser`。需要 Edge 或 Chromium，路径可用 `BROWSER` 指定。加 `-- --online` 会等待真实信标，约需三分钟。另可运行 `npm run test:web:account` 和 `npm run test:web:gate` 测试本机注册和资格码。`npm run test:web:scan` 使用模拟视频流和真实 PNG 测试扫码，检查相机释放、外域拒绝和手动输入。
- 微信小程序另用 `npm run build:product` 生成未绑定工程。正式接入要求独立微信 AppID 和 uniCloud 空间，见 [接入说明](uniCloud-aliyun/README.md) 和 [课程技术核查](docs/web/uniCloud接入与验收.md)。在线 H5 可直接使用。

| 代码入口 | 内容 |
| --- | --- |
| [src/campus](src/campus) · [src/pages](src/pages) | uni-app、Vue 3、TypeScript 页面 |
| [scripts/remote](scripts/remote) | 公网 H5 构建、浏览器身份、Worker 与 D1 |
| [qx-daily](uniCloud-aliyun/cloudfunctions/qx-daily/service.js) · [domain](domain) | 报名、封存、分配和递补 |
| [tools/daily](tools/daily) · [tools/verify](tools/verify) | 独立复算工具 |
| [ceremony](ceremony) · [分权部署](docs/分权部署.md) | 独立登记、见证与公告 |
| [OpenSpec](openspec/changes/build-verifiable-campus-draw) | 需求、设计与验收规范 |

仓库保留实验脚本和汇总，省略可再生成的大型模拟数组、个人配置、课堂原件与部署凭据。第三方许可见 [third-party-notices](third-party-notices) 和 [Lucide 许可](src/static/LUCIDE-LICENSE.txt)。
