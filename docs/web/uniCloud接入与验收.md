# 签序的 uniCloud 接入与验收

核查日期为 2026 年 12 月 23 日，环境为 Windows 和 Node.js 24.14.1。uniCloud 检查覆盖仓库、未绑定构建和本机隔离环境。公开 H5 另在真实 Worker 与 D1 上验收。

## 当前结论

两组云对象、十张业务集合的 Schema、索引和定时任务配置通过本地检查。微信小程序与 H5 的未绑定工程可以构建。微信 AppID、DCloud AppID、uniCloud 空间及 uni-id 依赖仍待配置。严格接入检查返回退出码 2，微信授权、微信真机和目标 uniCloud 空间中的定时任务尚未验收。

《期末大作业2026》第 3 页允许用 uni-app 开发前端移动应用或全栈应用。第 5–6 页要求展示数据库设计、项目运行和真机部署情况。课堂汇报应把现有网页演示和微信真机验收分开说明。命题 7 的六项验收用例来自《期末大作业命题库2026》第 5 页。

## 两个版本如何区分

| 项目 | 公开 H5 的部署方案 | 微信小程序及 uniCloud 接入工程 |
| --- | --- | --- |
| 客户端 | 同一套 uni-app 业务页。构建时加入网页登录、游客换机、二维码和可选资格码 | 六个页面，使用微信授权及小程序原生分享。未绑定构建中的微信应用标识为 `touristappid` |
| 身份 | 游客身份或单独注册的签序账号。跨设备登录同一账号查看其活动。游客历史独立保留 | `uni.login` 取得微信临时凭证，经 `uni-id-co.loginByWeixin` 建立会话。云对象从校验结果取得 uid 和角色 |
| 后端 | [Worker](../../scripts/remote/worker.mjs) 调用日常抽签业务，使用 [D1 适配器](../../scripts/remote/db.mjs)。浏览器通过服务接口访问数据 | [客户端封装](../../src/services/campus.ts) 调用 `uniCloud.importObject`，分别进入 [qx-daily](../../uniCloud-aliyun/cloudfunctions/qx-daily/index.obj.js) 和 [qx-campus](../../uniCloud-aliyun/cloudfunctions/qx-campus/index.obj.js) |
| 数据 | D1 使用下划线表名。日常业务、账号会话、资格码及调度分别有 SQL 迁移 | 阿里云 uniCloud 使用短横线集合名。日常四张表与见证六张表分开，uni-id 系统表另行部署 |
| 本次验证 | 先用 SQLite 验证数据适配器和并发事务，再用公网 D1 验证账号注册登录、跨浏览器权限和票根、资格码、真实信标开奖和递补。参见[公开测试](35063494/) | 执行未绑定构建与模拟参数绑定构建。用真实云对象代码和本地替身验证权限、关联查询与事务。未连接云空间 |

两个版本的账号和数据库独立。网页账号、游客票根、资格码不会自动成为微信账号下的记录。网页上的独立见证演练不能替代外部登记、公告和四位持钥人的正式接入。

## 课堂案例与实现差异

| 资料与页码 | 项目做法 | 与教学示例的差异 |
| --- | --- | --- |
| U1《数据读取代入》第 13–22、28–37、40–42 页 | [Schema 与索引](../../uniCloud-aliyun/database) 约束结构和权限。页面用 [useRefresh](../../src/services/state.ts) 在显示时读取，保留加载、异常与重试状态 | 课件演示客户端 JQL 和 `<unicloud-db>`。本项目的名单、个人凭证和站外材料需要不同的可见范围，统一由云对象按身份裁剪，客户端不能直接查业务表 |
| U2《数据写入与云对象》第 8、15–22、32 页 | 创建活动时云端检查名额、截止时间、类型和字段，报名后事务写入，个人页返回时刷新 | 课件示范 `{code,msg,data}`。本工程用 `errCode`、`errMsg` 配合 `value` 或 `rows`，客户端同时处理非零返回和 SDK 拒绝 |
| U3《用户登录与身份识别》第 13–18、25–33、35–44 页 | 使用约定的 `uni_id_token`。两组云对象从 `getUniIdToken()` 取值，调用 `checkToken(token, { autoRefresh: false })`。失败时清除当前会话，切换账号后丢弃旧响应 | 微信端使用微信授权。允许访客查看公开活动，具体写操作在后端鉴权。网页用户名密码登录由独立的账号服务处理 |
| 3.4《校园活动发布与报名》第 4–10、12–13 页及 `3.4.zip` | 活动、本人索引、幂等记录、补偿历史分表。使用 `actor` 识别本人，`room` 关联活动，`revision` 防止旧票覆盖新状态 | 课件示例是 H5 与支付宝云，采用三表、JQL `getTemp()` 和管理员实名名单。本项目选用阿里云 uniCloud，经服务端联查并只公开匿名票号。活动取消后保留历史，公布后的规则不可编辑 |

3.4 参考代码的 `src/api.js` 第 75–77 行演示关联查询，`business.js` 第 51–64 行演示跨表回滚，`index.obj.js` 第 39–46、75、105、132 行演示校验、版本控制与名单权限。签序对应实现见 [daily/service.js](../../uniCloud-aliyun/cloudfunctions/qx-daily/service.js) 的 `atomic`、`operation`、`act`、`mine`，以及 [campus/projection.js](../../uniCloud-aliyun/cloudfunctions/qx-campus/projection.js) 的 `intent` 和 `personal`。

## 数据库与权限

以下十张业务集合的 `read`、`count`、`create`、`update` 和 `delete` 均对客户端关闭。每张表有 `_id` 主键，表中列出其他查询索引。正式上传后仍须在控制台检查生效状态。另有 `qx-public-events` 供课堂模拟快照使用，不纳入十张正式业务表。

| 集合 | 关键字段及用途 | 查询索引 |
| --- | --- | --- |
| `qx-daily-rooms` | `_id` 为活动号，`due` 为下次处理时刻，`data` 保存规则、票、承诺及顺序的序列化快照 | `due` |
| `qx-daily-mine` | `actor` 是由账号生成的内部标识，`room` 指向活动 | `actor, _id` |
| `qx-daily-ops` | `_id` 由身份和请求号确定，`fingerprint` 检测请求内容变化，另存 `room, at` | `room` |
| `qx-daily-trails` | 按系列与身份记录上一场 `room`、未中次数 `misses` 及 `history` | `room` |
| `qx-pins` | 保存受信配置 `pin`、版本、状态和下次同步时间 | `nextAt` |
| `qx-heads` | 当前版本、摘要、序号、时间和终态标识 | `final, at` |
| `qx-evidence` | 按资源编号 `rid` 及版本保存已核验的材料和前序引用 | `rid, revision` 唯一 |
| `qx-commands` | 本人操作意向、请求号、资源号、摘要、版本与时间 | `actor, requestId` 唯一，`actor, _id` |
| `qx-notices` | 按身份和资源保存提示及相关请求号 | `actor, rid` 唯一，`actor, _id` |
| `qx-audit` | 按资源记录阶段、版本及时间 | `rid, at` |

### 个人记录怎样联查

`mine` 只接收游标和每页条数。云端从已校验身份推导 `actor`，先按 `actor, _id` 分页查询本人索引，再用每行的 `room` 读取对应活动。返回前再次验证该账号确实是发起人或持有该场票根。列表省略回执原文和核销码。每页最多 20 条，读取索引后会对该页活动逐条并行读取，当前实现没有使用单条 JQL 联表查询。

### 报名中断怎样处理

补偿场首次报名会读取个人历史，在同一事务中处理历史、本人索引、包含票号的活动快照和请求记录。相同请求重试读取原记录。不同请求仍要检查票的 `revision` 与报名状态。发起人可在截止前填写原因取消，后续报名被拒绝，参与者仍能在记录里看到取消状态。

### 网页版 D1 的对应结构

[日常业务](../../scripts/remote/0001_draw.sql)使用 `qx_daily_rooms`、`qx_daily_mine`、`qx_daily_ops`、`qx_daily_trails` 及冲突检测辅助表。个人索引对 `(actor, room)` 设唯一约束。[限流](../../scripts/remote/0002_limits.sql)按身份记录时间窗口与数量。[资格码与调度](../../scripts/remote/0003_admission.sql)用 `(series, serial)` 主键和 `(series, owner)` 唯一约束限制重复绑定。[账号与会话](../../scripts/remote/0004_auth.sql)单独保存账号和带到期时间的会话，用户名不区分大小写且唯一。

## 可复查的本机结果

在项目根目录使用 Node.js 24。首次安装依赖运行 `npm ci`。下列检查不要求真实云账号，也不上传工程。

```powershell
npm run build:product
node scripts/check-course-cloud.mjs --built
node --test tests/config.mjs tests/campus.mjs tests/daily.mjs
node scripts/remote/check-db.mjs
node scripts/remote/check-course.mjs
npm run test:binding
npm run check:config
```

| 检查 | 本次实测 |
| --- | --- |
| [课程云端检查](../../scripts/check-course-cloud.mjs) | 7 项通过。包含两套云对象入口、前端会话、字段及可见范围、十张表与索引、并发与回滚、分页联查和双端未绑定产物 |
| 事务与并发 | 同一身份两个模拟设备重试同一请求 12 次，仅首次写入。另 11 个身份各领一票，共 12 票。活动、个人索引、操作、历史表分别为 1、13、13、12 行。两个旧版本相同的撤回请求只有一个成功，另一个返回 `STALE` |
| 失败与越权 | 分别在写个人索引、活动快照、操作记录时注入失败，三次回滚后四张表均与操作前一致。把本人的索引错指向他人活动后，联查返回 `FORBIDDEN` |
| 配置、独立见证与日常单元测试 | 共 16 项通过。包含延迟开奖后保留完整递补时间、本人列表与活动实际开奖时间一致 |
| D1 适配器与命题 7 | 两组各 6 项通过。30 人争 10 席得到 10 名持席者及 20 名候补，5 人争 10 席全部中签。重复报名、撤回边界、改动名单或种子、从封存材料复算均符合预期。使用随仓库保存的 Quicknet 第 35041372 轮记录 |
| 双端构建与接入检查 | 未绑定微信、H5 各生成六页。模拟参数绑定构建通过。执行 `node scripts/check-production.mjs --strict` 返回 2，缺少真实应用和空间配置、三个 uni-id 依赖及匹配的已绑定构建 |

### 测试边界

云对象检查运行项目的 `index.obj.js`，用可控的 `uni-id-common` 返回值测试缺失、无效、已过期和缺少 uid 的情况。本地云对象测试不验证 uni-id 签名、微信授权或云端登录成功率。[内存数据库](../../tests/support/cloud.mjs)使用串行事务和快照模拟提交、回滚。它能重现业务的重复提交和版本冲突，不能测出真实云数据库的隔离级别、锁竞争、并发吞吐或权限执行情况。未传 `--built` 且不存在未绑定目录时，脚本会明确跳过构建项。

## 真实云空间最短接入与验收

1. 在 HBuilderX 关联专用微信小程序、DCloud 应用和阿里云测试空间。安装并部署 `uni-id-co`、`uni-id-common`、`uni-config-center` 及账号表。核对两个云对象的公共模块引用。微信授权和签名所需的服务端配置只在受控环境设置。
2. 上传十套业务 Schema 及索引，部署两个云对象和每分钟触发器。普通日常抽签可以先验收。独立见证还需要站外批准、可信公告地址和四位独立持钥人，接入步骤见[分权部署](../分权部署.md)。
3. 在部署环境提供 `QX_CAMPUS_APPID`、`QX_DCLOUD_APPID` 和 `UNI_CLOUD_PROVIDER` 或 `UNI_CLOUD_SPACES`。运行 `npm run build:app`、`npm run check:config -- --strict`，再将 `dist/campus/linked/mp-weixin` 导入微信开发者工具。配置检查通过后仍须核对合法域名、真实空间和微信授权。
4. 甲在手机发起，乙通过微信群打开并重复报名。再用未登录身份检查公开视图、用无权限账号验证不能取消。乙在另一设备查本人的票，截止前撤回并恢复。检查四张表记录和数据库控制台的事务结果。客户端直接读取或写入私有集合应被拒绝。
5. 关闭两端页面，核对云端定时执行日志及封存时间，再核对实际开奖、递补、核销与导出复算。若封存晚于预定开奖，应如实记录，不能声称事前已有独立证据。记录只保留脱敏场次、时刻、结果和复核人。

完整部署约束与测试空间准备见 [uniCloud 接入说明](../../uniCloud-aliyun/README.md)。在真实空间完成上述步骤之前，验收状态保持为“未绑定工程已验证，真机与外部服务待联调”。
