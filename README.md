# TrainSaas · 学程

中文培训机构管理后台。支持学员和课程管理、Excel 名单导入导出、选课与复训、结业、PNG 证书颁发和吊销，以及批量任务的进度查询、失败重试和 ZIP 下载。

## 本地启动

建议在 Windows 上使用 Node.js 22.22 和 npm。首次启动前，在仓库根目录执行以下命令。

```sh
npm ci
npm run build
npm start
```

访问 [本机管理后台](http://127.0.0.1:3210/)。首次启动自动加载两家演示机构的样例，重复启动不重置数据。点击右上角管理员邮箱旁的下拉箭头切换管理员，在系统设置中配置机构标志、落款和时区。中文证书渲染默认使用 Windows 字体。

查询、颁发、下载、批量处理和吊销证书时，请求头携带当前管理员的 `Authorization: Bearer <token>`。服务端据此识别所属机构及操作者。列表的操作者筛选只影响查询。

这是免登录的本机演示程序。演示标识由本地数据库初始化生成，前端可以读取和切换，不能用于生产身份验证。请仅使用虚构资料，勿将后台直接暴露到公网。

## 快速启动样例

| 租户 | 机构时区 | 专属管理员 |
| --- | --- | --- |
| East | Australia/Sydney | alice@east.test |
| West | Australia/Perth | bob@west.test |

两家机构各自有独立的 Safety 101 课程，Alex Lee 已完成、待发证，Sam Taylor 未完成，Jamie Chen 已发证。选课管理和批量颁发预览均可检查三种结果。操作时间跟随个人显示时区，证书日期使用机构时区。旧版默认机构 A、B 会升级为 East、West，历史证书和操作日志保留原始快照。

## 从课程详情批量发证

进入「课程管理」，点击课程名称，再点击「批量颁发证书」。课程已锁定，预览按全课程学员生成，分页与筛选不影响发证范围。核对日期和名单后确认。提交期间按钮会禁用，同一门课有批次运行时可点击「查看进度」，关闭窗口不会中断任务。

在课程详情的「颁发记录」查看本课程的批次。每位学员返回已颁发（issued）、已跳过（skipped）或失败（failed），可查看编号或原因，单独重试失败项并下载有效证书 ZIP。

## 单租户十万条证书

安装依赖后，在根目录执行一条命令。将 East 替换为 West 即可指定另一租户。

```sh
npm run seed:load -- East
```

生成独立文件 data/load-east.sqlite 或 data/load-west.sqlite。目标租户总计 100,000 张（1 张基础样例、99,999 张 Safety Review 复训证书），另一租户只有 1 张基础样例。每张都有选课记录和颁发日志。批量样本在首次查看时生成并缓存 PNG。命令忽略 DB_PATH，重复运行复用已生成的压测库，不向默认库追加记录。

前端已构建后，可在另一个终端运行以下命令，并访问 [压测后台](http://127.0.0.1:3211/)。如生成的是 West 库，启动时也传 West，进入后切换到 West 管理员。

```sh
npm run start:load -- East
```

默认的 npm start 仍使用原来的快速启动库和端口 3210。执行 npm test 时，压测用例在 work 子目录单独生成临时库。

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

实际操作时间按管理员所在时区显示，证书日期按机构时区确定。关闭网页后批量任务继续运行，服务重启后恢复未完成项。已下载的证书图像保留颁发时的内容，最新状态以后台为准。
