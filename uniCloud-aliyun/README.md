# 签序 0.3.0 · 微信小程序云端接入

正式产品有六个小程序页面、两个云对象和十张业务表。此目录未绑定或上传到特定空间。下半部分的课堂只读快照使用第十一张表，正式发布不需要它。先看[双模式使用与验收](../docs/双模式小程序.md)。适用于阿里云 uniCloud。

## 日常抽签 qx-daily

日常抽签在平台直接办理。客户端仅提交表单、活动编号、动作、票的版本和请求号。登录会话签发的 uid 是唯一身份依据。公开投影不带账号、核销码、本人回执和个人历史。私有码由持席人主动出示。平台负责资格、时钟、报名和变更，无法单凭平台自述证明开发者独立性。

| 接口 | 作用 |
|---|---|
| `account`、`mine` | 返回会话对应的本机存储分区标识或个人列表。客户端不得指定待查账号 |
| `create` | 发起或接续唯一已结束的系列。锁定名额、方式、时间、目标轮次与递补截止 |
| `act` | 本人报名、撤回、放弃或退出候补。发起人可在截止前说明原因并取消活动，或在开奖后核销 |
| `getRoom`、`getProof` | 已知编号可查公开内容，登录时详情另加本人信息。封存后可以导出匿名复算材料 |
| `_timing` | 云端扫描到期活动。按约定轮次取得 Quicknet 并验签，失联原轮重试。详情查询也可补推进 |

私有集合 `qx-daily-rooms` 存活动快照，`qx-daily-mine` 存账号活动索引，`qx-daily-ops` 保证同请求重试不会重复办理，`qx-daily-trails` 为同一系列的实际参抽者推进历史。上线前确认四张表的权限和索引。截止前每一笔报名或撤回都会重算名单摘要。原排序、持席与候补分开记录，核销不重排。

## 独立见证 qx-campus

小程序经 [uni-id](https://doc.dcloud.net.cn/uniCloud/uni-id/summary.html) 登录后，云对象用 `uni-id-common.checkToken` 取得账号及角色。客户端不能指定自己的身份或角色。受信配置来自管理员事前核对的公开目录，云端没有登记、公告、托管、见证或机构的签名密钥。外部机构确认真实动作，云端仅保留意向和可核实的公示快照。

| 入口 | 权限和含义 |
|---|---|
| `listPublic`、`getPublic`、`getFile`、`getReceipt`、`getBeacon`、`getDraw`、`getChanges` | 访客只读已登记活动及可公开文件。拒绝用户指定的外部 URL。 |
| `account`、`getCommand`、`getMine`、`getNotices` | 只返回本账号的授权范围、请求历史与提示，不代查外部私人档案。 |
| `join`、`withdraw`、`appeal`、`release`、`leaveWaitlist` | 登录后登记本人意向。提交成功仅表示云端已收，必须到独立登记处确认、保存回执。 |
| `publish`、`cancel` | 另需 `qx-host` 角色。云端不能自行创建新资源、修改名额、核准取消或占用席位。 |
| `_timing` | 要求触发来源 `timing`。只向预先固定的 HTTPS 公告地址查询，验证后再写入。 |

## 用本机复查

在项目根目录运行下列命令。两份核验代码由 esbuild 从受限入口生成，勿手改 `proof.cjs` 或 `engine.cjs`。`--fixture` 只在临时目录替换客户端会话实现。

```powershell
npm ci
npm run check:config
npm run check:app
npm run test:binding
```

[构建脚本](../scripts/build-campus.mjs)在临时目录取独立副本，生成签厅、活动详情、发起、验签、公平实验室和独立见证六页。产物位于 `dist/campus/unbound`，拒绝带入课堂调试地址、配对口令入口或本地替身。`.local/campus-tests` 仅供本机测试，不能发布。

## 隔离空间联调顺序

1. 在隔离的测试空间使用项目对应的 微信 AppID 和 DCloud 应用。用 HBuilderX 导入官方 [uni-id-pages](https://ext.dcloud.net.cn/plugin?id=8577) 所需的登录云端依赖，使用 [uni-id-co 的微信登录](https://doc.dcloud.net.cn/uniCloud/uni-id/cloud-object.html) 和 [uni-id-common](https://doc.dcloud.net.cn/uniCloud/uni-id/cloud-common.html) 验证账号。当前小程序自带页面，无需用插件登录页替换签厅。按 [uni-id 配置说明](https://doc.dcloud.net.cn/uniCloud/uni-id/summary.html) 部署其账户表与依赖。在云端 uni-config-center 的 uni-id 配置中设置当前应用和微信小程序授权信息，核对允许登录的应用和方式。AppSecret、token 签名材料只在受控的云端配置。专用测试账号不复用生产档案。云对象 package.json 默认指向根目录 uni_modules，如安装在 src/uni_modules，须重新关联两个云对象的 uni-id-common 公共模块。只有见证意向的发起人权限要求额外的 qx-host 角色。
2. 先部署上方四套日常业务表和索引，再部署 `database` 下的六套见证 [Schema](https://doc.dcloud.net.cn/uniCloud/schema.html) 和[索引](https://doc.dcloud.net.cn/uniCloud/db-index.html)。客户端读写权限全部关闭。`qx-pins` 保管受信目录，`qx-heads` 保存当前指针，`qx-evidence` 保留已核对的公示，`qx-commands` 和 `qx-notices` 保留本人记录，`qx-audit` 写审计。另一个 `qx-public-events` 集合只用于下方模拟快照。
3. 按[分权部署](../docs/分权部署.md)由独立主体形成正式 `live-` 资源和站外事前批准。核对机构公钥、完整配置指纹、角色分管、时间及工具来源后，用 `node scripts/cloud-pin.mjs 已核准.pin.json 只读记录.jsonl` 生成新文件，再由管理员单独导入 `qx-pins`。不得从当前应用页面抄回公钥作为来源证明。`try-` 与模拟数据不会升级为正式场。
4. 部署 [qx-daily](cloudfunctions/qx-daily/index.obj.js) 和 [qx-campus](cloudfunctions/qx-campus/index.obj.js) 与经核对的依赖，确认平台支持配置的 [Node.js 运行时](https://doc.dcloud.net.cn/uniCloud/cf-functions.html)和[定时触发器](https://doc.dcloud.net.cn/uniCloud/trigger.html)。两个包内的配置均为每分钟一次，package.json 按文档填写七段 `0 * * * * * *`，阿里云控制台显示六段。上传时核对触发器确实创建成功。日常任务每批最多 6 场，见证任务每批最多 4 场，均至多 8 批。以下地址约束适用于见证同步。网络请求在事务外执行，写入前在[短事务](https://doc.dcloud.net.cn/uniCloud/cf-database.html)内再比对版本和摘要。只允许已核准域名的公开 IPv4 HTTPS 默认端口，不跟随跳转。中断保留上次可读证据，冲突暂停覆盖，不能倒退或改轮。
5. 在隔离终端由部署工具注入微信端 `QX_CAMPUS_APPID`、`QX_DCLOUD_APPID` 及实际空间的客户端配置 `UNI_CLOUD_PROVIDER` 或 `UNI_CLOUD_SPACES`。配置是单元素 JSON 数组，保留阿里云空间客户端所需字段。禁止放入微信或管理端密钥。执行 `npm run build:app` 和 `npm run check:config -- --strict`，确认 `dist/campus/linked/mp-weixin` 的 URL 校验已开启，并核对合法域名和服务空间。构建命令不包含上传、发布或提交。
6. 日常场先用两台手机和不同账号走发布、转发、报名、撤回、截止、自动开奖、递补、现场一次核销、导出与离线复算。验证服务器能访问指定 drand 镜像，有临时故障时等待固定轮次。见证场再验证未登录、学生、他人和发起人边界，再进行双机同请求重试、切账号丢弃旧响应、停机恢复、无人访问定时扫描、过期快照与截尾检测。记录时刻、场次、操作、脱敏结果及独立复核人。登记处未确认时保留“待确认”，不增加有效票数或改变权益。

## 课堂演示的匿名只读快照

这份模板把本地模拟登记簿中的公开列表投影到一个独立的 uniCloud 集合，供另一台演示设备按页读取。不会上传任何文件，不包含 AppID、云空间凭据或账户材料。当前未连接云空间，页面仍使用本机 API，云端读写和真机表现尚待联调。

### 本地检查

在项目目录完成一次本机演示后，运行 `node server/export.mjs public-demo.jsonl`。命令读取 `npm start` 所用的 `.local/demo`，也支持 `QX_HOME`。只读打开 SQLite，按场次编号生成每行一条的 JSON。目标路径已存在即停止，避免覆盖已留存材料。导出前核对活动标题和地点均为可公开的合成内容。

快照只有场次、公开日期、地点、阶段、计数、模式、承诺摘要与模拟标记。快照时点为导出时的本机时间，场次时钟可被快进，不能用本机时间推断已结算。公开快照无原始种子、证明包、实名映射、私人票根或逐场历史，不能用于领取席位、独立验签或认证真实结果。

### 云端模板

- `database/qx-public-events.schema.json` 定义独立演示集合。按 [DCloud 数据库权限约定](https://doc.dcloud.net.cn/uniCloud/schema.html)，普通客户端的读、计数和写操作全部关闭。管理权限仍需由空间使用者单独保护。
- `cloudfunctions/qx-public/index.obj.js` 按 [云对象约定](https://doc.dcloud.net.cn/uniCloud/cloud-obj.html) 导出两个只读方法。查询按 [云数据库接口](https://doc.dcloud.net.cn/uniCloud/cf-database.html) 只投影白名单字段，返回前再次校验数据。缺失、异常或非演示数据不予展示。
- 后续如有单独授权，可在隔离的演示云空间中由管理员导入已核对的快照，再使用 `uniCloud.importObject('qx-public')` 读取。每批次选择同一个来源和导出时点，按活动编号去重，避免把过期快照覆盖到新批次。
- `listPublic({after:'',limit:20})` 返回 `events` 与下一页游标 `next`。页长 1 至 50。按返回游标取下一页直到 null。详情用 `getPublic('BLUE01')`。界面必须注明“只读快照”和导出时刻，更新时保留上次可读版本。云对象不接受任意查询表达式、外部地址或写操作。

本地测试使用隔离数据目录与只读查询替身，覆盖字段投影、非公开字段过滤、只读权限、分页、错误处理和拒绝覆盖。测试命令为 `node --test tests/server-cloud.mjs`。
