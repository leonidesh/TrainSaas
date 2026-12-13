# TrainSaas · 学程

中文培训机构管理后台。支持学员和课程管理、Excel 名单导入导出、选课与复训、结业、PNG 证书颁发和吊销，以及批量任务的进度查询、失败重试和 ZIP 下载。

## 本地启动

建议在 Windows 上使用 Node.js 22.22 和 npm。首次启动前，在仓库根目录执行以下命令。

```sh
npm ci
npm run build
npm start
```

访问 [本机管理后台](http://127.0.0.1:3210/)。首次启动创建两家空白机构。通过右下角的悬浮窗切换管理员，在系统设置中配置机构标志、落款和时区。中文证书渲染默认使用 Windows 字体。

这是免登录的本机演示程序。演示标识由本地数据库初始化生成，前端可以读取和切换，不能用于生产身份验证。请仅使用虚构资料，勿将后台直接暴露到公网。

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
