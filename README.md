# 签序 · 公平抽签

**[打开在线抽签](https://spicysuimai.github.io/qianxu/)**　·　[首页二维码](docs/web/qr.png)　·　[六项验收](scripts/remote/check-course.mjs)　·　[独立复算](tools/daily/verify.mjs)　·　[分配算法](domain/allocation.mjs)　·　[实验记录](experiments/dmmf-flow)　·　[AI 使用记录](AI_LOG.md)

在电脑上发起活动，同学用手机扫码报名。每个人都会收到自己的签号，截止后可以保存当时的名单，开奖后可以用公开数据重新计算排名。

![签序 H5 首页，电脑浏览器实测](docs/web/home.png)

## 试一次抽签

1. 进入 **签厅 → 发起抽签**，填写活动名、名额和截止时间。演示时可以选 1 分钟报名、1 个名额。
2. 发布后点 **分享活动**，让参与者扫码或打开活动链接。首页链接用来发起活动，每场活动有自己的报名链接。
3. 参与者报名后记下票号。截止前可撤回，截止后名单锁定。抽签前点 **核对并保存名单**，下载封存文件。
4. 截止约两分钟后查看结果。系统等待预先指定的 drand Quicknet 轮次，网络延迟时继续等同一轮。开奖后可查签、放弃名额、查看按原排名递补的记录。

| 报名票根 | 核对结果 | 候补递补 |
| --- | --- | --- |
| <img src="docs/web/ticket.png" width="246" alt="参加活动后获取匿名票号"> | <img src="docs/web/check.png" width="246" alt="比对封存名单并复算"> | <img src="docs/web/promoted.png" width="246" alt="按原候补顺序递补"> |

以上来自公开 H5 的测试场，参与者使用独立浏览器会话和移动视口。扫码打开[首页](https://spicysuimai.github.io/qianxu/)可以新建活动。要参加指定活动，请向发起人索取该场的二维码。

<a href="https://spicysuimai.github.io/qianxu/"><img src="docs/web/qr.png" width="164" alt="手机扫码打开签序首页"></a>

## 能核验什么

- 日常场把规则、名单摘要和将来的公开信标轮次一起锁定。结果公开后，复算器校验信标签名、顺序和递补记录。提前保存的文件用于检查开奖前后名单是否一致。
- 等权模式下每人一票。补偿模式只使用同一系列的历史，首场等权，新人保留基准机会。可以在公平实验室查看模拟结果。
- 公开网页按浏览器凭据去重。换浏览器、清除网站数据或退出无痕窗口会丢失原身份。请用原浏览器查签。活动名和公开名单可由持有链接的人查看，勿填写学号、手机号等隐私。
- 日常场的登记仍由平台管理，无法单靠复算证明每名参与者身份唯一或所有报名都被收录。重要名额需要外部登记、独立公告与见证人。线上 [见证演练](https://spicysuimai.github.io/qianxu/witness) 用于回放，实际机构尚未接入。

安装 Node.js 24，下载源码后在项目根目录执行。两个 JSON 文件分别来自开奖后的公开结果和开奖前自行保存的封存名单。

```sh
npm ci
node tools/daily/verify.mjs 结果.json 自存名单.json
```

## 开发与验收

```sh
npm run build:web
npm run test:web
npm test
```

- `build:web` 编译 uni-app H5 与服务端，在 `dist/github-pages` 输出公开网站，在 `cloud-web/worker/index.js` 生成 Worker，按顺序生成 `cloud-web/drizzle/` 中的两份 SQL 迁移。独立部署时使用空的 D1 数据库并绑定为 `DB`，应用迁移后由同一个 Worker 提供页面和 API。GitHub Pages 上的页面需要连接 `qianxu-draw.satinyfjord.chatgpt.site` 的公开 API，云端用 D1 保存活动数据。自建静态站时需同时更新 [前端 API 地址](scripts/remote/browser.mjs) 和 [服务端允许的来源](scripts/remote/worker.mjs)。
- `test:web` 用内存 SQLite 模拟 D1，以已保存的真实信标签名核验并发报名、重复请求和六项验收场景。此测试不会向线上写数据。
- 开发者调试可运行 `npm run preview:web`，另开终端运行 `npm run test:web:browser`。需要 Edge 或 Chromium，路径可用 `BROWSER` 指定。加 `-- --online` 会等待真实信标，约需三分钟。
- 微信小程序另用 `npm run build:product` 生成未绑定工程。正式接入要求独立微信 AppID 和 uniCloud 空间，见 [接入说明](uniCloud-aliyun/README.md)。在线 H5 可直接使用。

| 代码入口 | 内容 |
| --- | --- |
| [src/campus](src/campus) · [src/pages](src/pages) | uni-app、Vue 3、TypeScript 页面 |
| [scripts/remote](scripts/remote) | 公网 H5 构建、浏览器身份、Worker 与 D1 |
| [qx-daily](uniCloud-aliyun/cloudfunctions/qx-daily/service.js) · [domain](domain) | 报名、封存、分配和递补 |
| [tools/daily](tools/daily) · [tools/verify](tools/verify) | 独立复算工具 |
| [ceremony](ceremony) · [分权部署](docs/分权部署.md) | 独立登记、见证与公告 |
| [OpenSpec](openspec/changes/build-verifiable-campus-draw) | 需求、设计与验收规范 |

仓库保留实验脚本和汇总，省略可再生成的大型模拟数组、个人配置、课堂原件与部署凭据。第三方许可见 [third-party-notices](third-party-notices) 和 [Lucide 许可](src/static/LUCIDE-LICENSE.txt)。
