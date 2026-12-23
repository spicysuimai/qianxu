# 签序本地演示服务

Node 24，ESM 入口 `server/index.mjs`，导出 `await start({port,host,staticDir,dataDir})` 返回已启动的 HTTP server。命令行 `node server/index.mjs` 默认在 127.0.0.1 的 4318 端口同时托管 dist/build/h5 和 /api。只接受本机请求。常规票根接口用于课堂模拟。0.2.0 新增公开见证通道，普通演示身份和会话无法代替登记、见证或公告签名。

## 公开见证

| 请求 | 用途 |
| --- | --- |
| GET /api/quicknet | 列举预置渠道、正在进行的本机联调和实测样本 |
| GET /api/quicknet/:rid | 分阶段返回签名、规则、匿名名单、原始顺序、已确认变更、资料来源及核对时点 |
| GET /api/quicknet/:rid/:part | 下载 bundle、partial、trust、receipt、beacon、reveal、draw、changes、supplements，未取得的文件返回 404 |
| POST /api/quicknet | 仅同源本机体验入口，唯一请求体为 `{"action":"rehearse"}`，固定为演练模式，不接受自选随机源、名单、编号或主机 |

`try-` 和 `live-` 后跟 24 个小写十六进制字符。实网信标联调的 `try-` 场不能认证为真实分管。正式目录来自 `QX_TRUST_DIR`，只在启动时读独立机构核准过的配置，远端路径由配置生成。手机调试转发器只读。独立登记处另有资格认证、受理和本人申诉接口，公告簿另有公开档案及受限投递接口。应用服务器没有这些端点的签发密钥。参见[部署与操作](../docs/分权部署.md)。

以下条目只适用于本机模拟场。

## 约定

JSON 直返，无 data 层。出错 HTTP 4xx/5xx 并返回 `{error:{code,message}}`。未传令牌时按游客。切换身份 POST /api/session，后续附 `Authorization: Bearer <token>`。每次业务写请求可带 `requestId`（1–96 位 ASCII 字母、数字、下划线或短横线），重试同一请求须沿用同一个 ID。所有时间为 Unix 毫秒，每场用自己的 now 展示倒计时。时间推进只对该场生效。

| 请求 | 参数 | 返回 |
|---|---|---|
| POST /api/session | `{identity:'student'或'peer'或'host'或'guest'}` | `{token,user}` |
| GET /api/state | 可不登录 | `{user,events:Event[],notices:Notice[],now,demo:true}` |
| GET /api/events/:id | 支持小写 ID | Event 详情 |
| POST /api/events | 下方 Create，host 身份 | Event 详情 |
| POST /api/events/:id/:action | 下方动作参数 | 最新 Event 详情 |
| GET /registry/:id | 无需登录 | 无脚本的模拟登记簿，含各阶段下载链接 |
| GET /api/events/:id/proof | 无需登录，可附 ?download=1 及 stage=open、sealed、drawn、closed、cancelled 或 failed | 匿名 bundle，开放时只有发布材料 |
| GET /api/events/:id/verify | 无需登录，可附 ?tamper=ticket 或 tier、seed、order、seats、beacon、time、witness、changes | 验证结果 Verify |
| POST /api/verify | `{bundle}` | 对上传副本的验证结果 Verify |
| GET /api/events/:id/receipt | 当前报名人，可附 ?download=1 | 本人私有回执 |
| POST /api/notices/read | `{}` | `{notices:Notice[]}` |

```ts
type User = { id: 'student'|'peer'|'host'|'guest', name:string, role:'student'|'host'|'guest' }
type Event = {
 id:string, title:string, cover:'fern'|'print'|'sea', location:string, description:string,
 host:string, mode:'equal'|'care', series:string, seats:number, count:number, capacity:300, issued:number, version:number,
 phase:'open'|'review'|'sealed'|'drawn'|'closed'|'cancelled'|'failed', settlementPending:boolean,
 open:number, close:number, review:number, bind:number, plan:number, targetAt:number,
 settle:number, start:number, now:number, round:number, commitment:string,
 sealHash:string|null, witnesses:number, demo:true, mine:boolean, canManage:boolean,
 my: null | {ticketId:string, tier:string|null, status:'joined'|'withdrawn'|'won'|'waiting'|'promoted'|'released'|'left',
 rank:number|null, wait:number|null, receipt:string, joinedAt:number, probability:number|null, misses:number, firstTime:boolean, everWon:boolean, candidates:{regular:string,scarce:string}},
 // 以下只在详情与写动作返回，票号 QX-001 起，排名和候补序号从 1 起。概率是 0 到 1 的比值
 reviewRoster:{ticketId:string,tier:string,probability:null}[], reviewNote:string|null, // 仅供截止核对
 roster:{ticketId:string,tier:string,probability:number|null}[], // 封存前为空
 order:string[], holders:string[], waiting:string[], // 原始全序、当前席位、当前候补
 changes:{at:number,action:'release'|'leave',ticketId:string,promoted:string|null}[],
 timeline:{at:number,title:string,detail:string}[],
 disputes:{id:string,status:'pending'|'resolved',at:number,reason:string,answer:string|null}[], // 仅本人
 cancellation:string|null, seed:string|null, // 原文仅开奖后
 actions:string[] // 本身份此时可用的动作名
}
type Notice = {id:string,eventId:string,title:string,detail:string,at:number,read:boolean}
type Create = {
 title:string, location:string, description?:string, cover?:'fern'|'print'|'sea',
 seats:number, mode?:'equal'|'care', requestId?:string, series?:string, close?:number, start?:number,
 settle?:number, plan?:number, simulants?:number // 默认 0，0–298
}
type Verify = {
 ok:boolean, code:number, mode:'demo', certified:false, steps:{title:string,status:string,summary:string,details:unknown}[],
 replay:unknown, order:string[], changes:unknown
}
```

## 事件动作

- **join、withdraw** 分别在开放期报名和撤回，本人重报保留原号。host 和游客不能报名。
- **release、leave** 分别放弃获席、退出候补。可附 `{expectedStatus,expectedTicketId}` 拦截过期页面。
- **dispute** 持票者提交 `{reason}`，1–300 字，演示登记方核对后给本人回复。
- **cancel** 主办方仅开放期间提交 `{reason}`，1–120 字。
- **fill** 主办方仅开放期间提交 `{count}` 增加指定人数的合成参与者。名额和规则不变，不支持指定中签者。
- **advance** 任何登录用户均可在本机单场快进一次，依次为开放 → 截止复核 → 封存 → 开奖 → 关闭。可附 `{expectedPhase}` 拦截过期操作。
- **demoRelease** 任何登录用户在开奖后可模拟一位当前已获席的合成人自行放弃，固定按原始顺序挑选第一位仍持席的合成人。没有可操作的合成人时拒绝。不能指定票号，不能修改原序。

创建时可省略 series 自动新建独立系列。沿用已关闭系列时传原 series 并保留同一模式。服务端在关场时更新原身份历史，不根据客户端填入的档位或权重选人。

创建默认在一小时后截止，review=close+1 分钟，bind=close+2 分钟，plan 默认为 close+3 分钟，目标轮不早于 plan，settle 默认在目标轮后 1 小时，start 默认在 settle 后 1 小时。若指定时刻，须保证窗口有效且 start 晚于 settle。演示场只须见证截止距目标轮至少 30 秒。

预置 `BLUE01` 蓝晒工作坊（开放，29 争 10，等权）、`WOOD02` 冬日木刻藏书票（开放，补偿）、`SEA003` 海岸声音采集计划（开放）、`LEAF04` 封存、`INK005` 和 `WAVE06` 已开奖、`BOOK07` 已结束。两场已开奖均有本同学回执。所有样例通过正式服务接口所用的同一模拟签认和排序流程生成。新目录中的票号保持不变，实际名次由首次运行产生，不固定某人必须中签。

## 停机演示和取证

在项目根目录运行 `npm start`。默认数据目录是项目下的 `.local/demo`。可用 `QX_HOME` 指定独立目录，保持在静态页面目录外。首次启动会建立 SQLite 库并生成样例，重启不会重置已使用的数据。测试新版本或开始另一组演示时另设空目录即可。不要分发数据库、-wal、-shm、私有回执或会话数据。

1. 在同一项目根目录的另一个终端使用相同的 `QX_HOME` 运行 `node server/archive.mjs`。它只读已落盘的公告，不启动时钟，不签发新凭证，不办理报名，也不要求浏览器登录。
2. 访问 [独立进程的模拟登记簿](http://127.0.0.1:4320/registry/INK005)，将末尾编号换为在演示中的场次。封存后下载截止原件。可带走整包，或用 `/api/events/:id/proof?download=1&part=trust` 等参数分别下载 trust、receipt、beacon、reveal、draw、changes 六个公开文件。文件按原始紧凑 JSON 输出，不要另加格式化或换行。
3. 通过应用正常推进至开奖。停止主服务后，在存档页重新下载截止原件与最新材料，比对文件和复算顺位。若主服务于开奖前停止，已封存材料仍可读，但同机信标不会自行产生。待主服务恢复后才能推进原轮。若漏过见证时限，系统将标为未成立，不补签、不换轮。
4. 两个进程共用同一台电脑与同一数据库。这个演示只验证服务分离、真实性检查、凭证留存和故障恢复。无法证明不同管理者之间真实独立，也不能抵抗机器控制人删除整个数据库。核验返回码 8 代表模拟材料一致，7 表示模拟终止，均无真实发放效力。

数据库每次操作在本机短事务内完成，事件快进只修改该活动的时钟偏移。承诺、事前封存、原始排名、每次变更和终态均以追加快照保存。读取 latest 得到当前记录，指定 stage 得到历史记录。原始排名不会随递补改变。自动核对只确认受理记录与票号是否吻合，人工争议没有自动裁定。

## 异常与恢复

| 现场情况 | 可检查的证据 | 演示服务处理 |
|---|---|---|
| 报名请求发出后失联 | 本人受理序号和票根 | 重新连上后沿用同一 requestId 查询写入结果，不增发票号 |
| 截止后名单仍在复核 | reviewRoster 与私人回执中的两个候选档 | 列出暂定票号、档位，尚不展示概率。见证成立后再按封存复核 |
| 停机错过见证窗口 | 模拟公告簿的 failed 记录 | 在 bind 恰好可签，晚 1 毫秒即拒绝。停止凭证的核验码为 7 |
| 封存后停机，到递补期限之后才恢复 | 截止凭证、原始顺序和 settlementPending | 只还原原序，不追补放弃或递补。等待核对期间系列不再开放。演示人员下一次推进触发自动对账，通过后按已获席情况结算 |
| 停机前已经有人完成递补 | 原始全序、最新变更签名、终态 | 重启以保留的同一份原始排名核对变更，不重复计入历史 |
| 无法验证或演示组件故障 | 保留相应阶段和早期文件 | 事务失败回滚，不能指定替代结果。终止服务后继续通过只读进程查阅原件 |

## 检查

`node --test tests/server*.mjs` 使用临时库和随机本地端口。覆盖 T01 至 T06、300 个票号、同一请求重试、重启、撤回、过期、候补、一次性关场、模拟公告读回、私密字段隔离及云对象只读投影。测试直接调用同一套 `focus8-v3` 与 `order3` 入口，不切换测试专用中奖名单。云端只读示例见 [uniCloud 说明](../uniCloud-aliyun/README.md)。

## 可选的微信真机调试

默认 `npm start` 保持本机可见。以下步骤仅用于隔离、可信且不做端口映射的调试网。**HTTP 明文传输，口令、票根和身份令牌都可能被同网段的旁观者读到。请只用合成数据，不要接入公网、校园公共网络或正式活动。** 这条调试路径没有正式上线所需的域名、TLS 和真实身份验证，不能作为正式发布方案。

1. 在电脑和手机处于同一隔离网络，且微信开发环境允许访问该 HTTP 调试地址时，先用 `ipconfig` 查看电脑当前使用的 [RFC 1918 私网 IPv4](https://www.rfc-editor.org/info/rfc1918/)。必须明确指定实际网卡地址，不能监听全部地址。以下命令的地址仅作示例。
2. 在项目根目录的一个终端启动独立调试进程。它不读取原有本机库，不会使用已启动的 4318 服务。首次启动产生一套临时样例、会话和随机配对口令。仅监听指定私网地址，仅接受同一子网的设备，默认 20 分钟，允许 1 至 30 分钟。可用 Ctrl+C 提前终止。到期后内存数据失效。
3. 在同一项目的另一 PowerShell 7 终端按下方示例构建专用测试包。输入终端中刚显示的本次口令，避免把它写进源码或命令历史。请勿录制显示口令的终端。

```powershell
node server/phone.mjs --ip 192.168.8.12 --port 4321 --minutes 20
```

```powershell
$env:VITE_DEMO_ORIGIN = 'http://192.168.8.12:4321'
$env:VITE_DEMO_PAIR = Read-Host -MaskInput '输入本次配对口令'
try {
    npm run build:mp-weixin
} finally {
    Remove-Item -LiteralPath Env:VITE_DEMO_PAIR, Env:VITE_DEMO_ORIGIN
}
```

4. 在微信开发者工具中打开 `dist/build/mp-weixin` 进行调试。原生请求逐次附带 `X-QX-Pair`，口令每次启动刷新。未经配对不转发请求，配对值不会写进响应、分享链接、查询参数或普通应用存储。已配对请求可以取得此进程的临时身份令牌。切换调试进程后应重新编译测试包并重新选择身份。
5. 入口只转发列明的演示 API。禁止从浏览器跨域调用，不托管页面、静态资源或登记簿网页。可从应用内导出公开包核对。若调试环境拒绝 HTTP 访问，应按实际限制说明尚未完成真机验收，不应把入口转为公网代理。
6. **测试包内会含有本次口令**，不得提交、上传或传播。结束后关停调试进程，确认环境变量已删除，在无配对值的干净环境重新构建 `npm run build:mp-weixin` 供常规检查。

`node --test tests/server-phone.mjs` 只在回环地址上启动随机端口。它核对入口限制、口令隔离、到期、原始数据隔离和禁止网页访问，未实际开放局域网或连接手机。
