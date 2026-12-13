# TrainSaas · 学程

中文多租户培训管理后台。管理员可维护学员和课程、导入导出 Excel 名单、选课、批量结业、颁发或吊销证书，并下载 PNG、批次 ZIP 和证书 CSV。

[参与者与请求头](#参与者与请求头) · [生成十万行](#生成十万行) · [复现 A1–A7](#复现-a1-到-a7) · [已知缺陷与未完成工作](#已知缺陷与未完成工作)

## 一条命令启动

在仓库根目录执行。需要 Node.js ≥ 22.13 和 npm，已在 Windows、Node.js 22.22 上验证。首次安装需要访问 npm 仓库。无需单独配置数据库或 Redis。

~~~sh
npm run demo
~~~

命令依次执行 `npm ci`、`npm run build`、`npm start`。打开 [http://127.0.0.1:3210/](http://127.0.0.1:3210/)，无需登录。按 Ctrl+C 停止。代码和依赖未变时，下次直接运行 `npm start`。如果 PowerShell 拦截 npm.ps1，请把命令中的 `npm` 换为 `npm.cmd`。

首次启动会创建 `data/train.sqlite` 并加载样例。再次启动会保留修改。可通过环境变量 `PORT` 和 `DB_PATH` 指定端口和数据库。自动验收还需安装桌面版 Google Chrome。

## 参与者与请求头

| 参与者 | 机构 | 机构时区 | 管理员 |
| --- | --- | --- | --- |
| Alice | East | Australia/Sydney | alice@east.test |
| Bob | West | Australia/Perth | bob@west.test |

右上角下拉菜单切换管理员。在系统设置中可调整机构标志、落款和时区。两家机构各有一门独立的 Safety 101，学员同名但 ID 不同。Alex Lee 已完成、待发证，Sam Taylor 未完成，Jamie Chen 已发证。

`GET /api/tenants` 无需认证。每个数据库初始化时随机生成两位管理员的令牌。其余业务 API 都需要 `Authorization: Bearer <token>`，缺失或无效返回 401。服务端据此确定租户和操作者，`operator` 仅用于筛选。切换到压测库时需从对应端口重新取令牌。

以下 PowerShell 示例不会打印令牌。在已启动的默认样例库上运行，最后一行应返回 404。

~~~powershell
$base = 'http://127.0.0.1:3210/api'
$tenants = Invoke-RestMethod "$base/tenants"
$alice = @{ Authorization = 'Bearer ' + ($tenants | Where-Object admin -eq 'alice@east.test').token }
$bob = @{ Authorization = 'Bearer ' + ($tenants | Where-Object admin -eq 'bob@west.test').token }
$east = (Invoke-RestMethod "$base/certificates" -Headers $alice).items[0]
$west = (Invoke-RestMethod "$base/certificates" -Headers $bob).items[0]
$east.operator
$west.operator
try { Invoke-RestMethod "$base/certificates/$($east.id)" -Headers $bob | Out-Null } catch { [int]$_.Exception.Response.StatusCode }
~~~

本机演示允许任何能访问服务的人获取两位管理员的令牌。仅使用虚构资料，请勿公开部署或将令牌写入 Git。

## 生成十万行

在安装依赖后执行。命令会构建后端并生成独立的压测库，不修改默认快速启动库。

~~~sh
npm run seed:load -- East
~~~

首次生成时，East 共 **100,000 张证书**，其中 Safety 101 有 1 张，Safety Review 有 99,999 张。West 有 1 张。每张都有选课与颁发日志，压测样本的 PNG 在首次请求时生成并缓存。已有压测库会复用，重复执行不会追加 100,000 行或清除手动修改。

完成前端构建后，可在另一终端启动 [压测后台](http://127.0.0.1:3211/)。

~~~sh
npm run start:load -- East
~~~

两条命令均传 `East` 时使用 `data/load-east.sqlite`，均改为 `West` 时使用 `data/load-west.sqlite`。默认端口为 3211，已设置的 `PORT` 会覆盖该端口。在证书管理选择目标管理员，搜索 `Learner`，按学员升序点击「导出 CSV」。未修改的压测库应导出 **99,999 条数据行**，清空搜索后应导出 100,000 条，均不计表头。

## 复现 A1 到 A7

安装依赖和本机 Chrome 后，在仓库根目录执行。只做验收时可先执行 `npm ci`，无需手动启动服务或预先生成大库。

~~~sh
npm run acceptance
~~~

该命令构建前后端，再运行 [tests/acceptance.mjs](tests/acceptance.mjs)。脚本在随机端口启动临时服务，在 `work/acceptance-*/` 下分别创建功能库、固定时钟库和压测库，不改动日常数据。控制台打印输出目录，全部断言通过时显示 `A1–A7 PASS`，异常时退出码非零。查看该目录中的 `evidence.json`、浏览器截图和 SQLite 文件可复核结果。历史实测见 [验收报告](ACCEPTANCE.md)。

以下是脚本执行的步骤和判定条件。A1、A2、A4、A3、A7 共用一份新样例库，A4 检查 A2 的同一批次。手动复测时请勿在已操作过的样例上重复签发。以下路径相对 `/api`。

### A1　租户隔离

1. 用 Alice 获取 East 的证书和课程 ID。用 Bob 调用 `GET /certificates?tenantId=1` 和 `GET /certificates/export.csv?tenantId=1`，确认仅有 West 记录。指定 East 的 `courseId` 时应返回空列表和仅含表头的 CSV。
2. 用 Bob 访问 East 的证书详情、PNG、课程名单、批次详情和 ZIP。均应返回 404，证书详情响应与不存在的 ID 一致。
3. 用 Bob 向 `POST /batches/preview` 和 `POST /batches` 提交 East 的课程 ID，正式提交带全新 `requestId`。两次都应返回 404。对比 `evidence.json` 的 `A1.before` 和 `A1.after`，证书、审计、批次与明细计数均不变。

### A2　相同请求重试

1. Alice 向 `POST /batches` 并发发送 10 次相同 JSON，再在批次结束后顺序重放 2 次。请求体示例为 `{"courseId":1,"requestId":"a2-demo-001"}`。请使用实际 East 课程 ID 和未使用的键。幂等键放在 JSON 的 `requestId` 字段。
2. 按每次返回的 ID 查询 `GET /batches/:id`，等到 `done=true`。12 次应指向同一批次且最终结果一致。样例库只新增 1 张证书和 1 条对应的颁发审计。

### A3　相同键更换请求内容

创建第二门已发布课程，为其选课并结业。复用 A2 的键，先只改 `courseId`，再基于原请求只添加 `expiresOn: "2099-12-31"`。两次均应返回 409。重新查询原批次，核对明细和数据库计数未变化。

### A4　逐人结果

检查 A2 返回的 `items`。Alex Lee 为 `issued`，Sam Taylor 为 `skipped`、原因「尚未结业」，Jamie Chen 为 `skipped`、原因「本次选课已有证书」。合计颁发 1 人、跳过 2 人、失败 0 人。

### A5　夏令时与机构日历日期

脚本通过 [测试时钟](tests/clock.mjs) 将独立服务时间固定为 `2026-01-10T13:30:00Z`，由系统生成证书。浏览器分别使用 UTC 和机构时区打开证书详情并下载 CSV。无需修改电脑时钟。

| 机构 | 列表与 CSV 颁发日期 | 详情与 CSV 实际颁发时间 |
| --- | --- | --- |
| East | 2026-01-11 | 2026-01-11 00:30 |
| West | 2026-01-10 | 2026-01-10 21:30 |

`issuedOn` 是可补录的机构日历日期。脚本另在大库按该字段升序和降序各核对前 100 行。审计记录使用实际操作时间，界面按管理员的个人时区显示。

### A6　大数据导出与并发读取

1. 在新建的 East 十万行库，连续两次请求 `GET /certificates/export.csv?q=Learner&sort=studentName&order=asc`。首次收到数据块后立刻以相同条件请求 `GET /certificates`，列表须在导出完成前返回 200。
2. 每次从发起请求到文件完整接收均须少于 60 秒。逐行对照 SQLite 查询结果，检查 99,999 条 East 数据的编号、学员、日期和操作者。按姓名升序，同名按证书编号降序，两个文件的 SHA-256 应一致。
3. 查看 `A6.exports`、`firstByteMs`、`listDoneMs` 和 `pages`。脚本另抽查第 1、2、1,000 页，各两轮。

### A7　重复吊销

Alice 对同一张有效证书连续两次调用 `POST /certificates/:id/revoke`，请求体均为 `{"reason":"验收"}`。首次返回 200，状态变为 `revoked`。再次返回 409。通过 `GET /certificates/:id` 查看 `logs`，动作「吊销」仅出现一次。

## 从课程详情批量结业

进入「课程管理 → 课程详情 → 学员名单」。批量结业按钮显示本次人数。默认覆盖该课程所有页，筛选后处理全部匹配页，勾选后只处理勾选的记录。只允许启用且在读的学员结业，已结业、已退课和停用记录不参与。

确认前核对名单与结业日期，日期默认取机构当地当天。提交后逐条显示结果，可仅重试未成功项。结业不会自动发证。

## 从课程详情批量发证

进入「课程管理」，点击课程名称，再点击「批量颁发证书」。课程已锁定，预览按全课程学员生成，分页与筛选不影响发证范围。核对日期和名单后确认。提交期间按钮会禁用，同一门课有批次运行时可点击「查看进度」，关闭窗口不会中断任务。

在课程详情的「颁发记录」查看本课程的批次。每位学员返回已颁发（issued）、已跳过（skipped）或失败（failed），可查看编号或原因，单独重试失败项并下载有效证书 ZIP。

## Monorepo 结构

采用 npm workspaces，依赖版本由根目录的 package-lock.json 锁定。

| 目录 | 职责 |
| --- | --- |
| client | React、Ant Design 和 Vite 前端 |
| server | Fastify API、SQLite、证书绘制和后台工作线程 |
| tests | 接口集成测试和 Chrome 页面测试 |
| [CONTRACT.md](CONTRACT.md) | 前后端接口约定 |

## 开发与验证

- `npm run check` 检查两个工作区的 TypeScript 类型。
- `npm run build` 依次构建后端和前端。单独构建可使用 `npm run build -w @trainsaas/client` 或 `npm run build -w @trainsaas/server`。
- 构建后执行 `npm test`。浏览器测试使用本机 Chrome。测试数据库与截图位于 work 目录。
- 服务仅监听 127.0.0.1，默认端口 3210。可通过环境变量 PORT 和 DB_PATH 覆盖端口和数据库路径。Node.js 22 的内置 SQLite 模块可能显示实验性功能提示。

## 数据与时间

默认数据库为 data/train.sqlite。备份前请先停止服务并复制整个 data 目录。数据库、导出结果和本机运行日志不纳入版本控制。

证书管理可按当前筛选和排序导出全部匹配记录的 CSV，忽略分页。关闭网页后批量任务继续运行，服务重启后恢复未完成项。已下载的证书图像保留颁发时的内容，最新状态以后台为准。

## 已知缺陷与未完成工作

本次 A1–A7 自动验收全部通过。以下限制仍然存在。

| 项目 | 当前影响与处理方式 |
| --- | --- |
| 旧批次幂等校验 | 升级前没有保存请求摘要，无法区分某些省略字段和显式填写相同默认值的请求。旧批次按已存课程、日期和重试来源比对。新批次会校验请求内容摘要。 |
| 已下载证书 | 吊销后，已经下载的 PNG 不会随之更新。请在后台核对当前状态。尚无公开验真页面或二维码验真。 |
| 字体与平台 | 中文证书优先加载 Windows 微软雅黑和楷体。其他系统或缺少字体的环境可能出现缺字或排版差异，尚未完成跨平台渲染验收。 |
| 演示身份与部署 | 未实现生产登录、角色权限和多实例任务调度。当前仅验证本机单服务，十万行导出耗时取决于设备与负载。 |
| 范围外功能 | 当前仅提供管理员后台。学员门户、教师与排课管理、考勤、课时、通知中心、数据报表、收费及财务管理均未实现。 |

## 项目证据

- [A1–A7 复验记录](ACCEPTANCE.md)与[接口契约](CONTRACT.md)
- [AI 会话索引](ai/session-index.csv)、[决策追踪](ai/decision-log.md)与[完整性声明](ai/completeness.md)
