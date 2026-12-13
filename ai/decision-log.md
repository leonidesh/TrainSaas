# 决策追踪

每个会话链接都指向脱敏 JSONL 的原始顺序行号。若网页未展开大文件，可在检出仓库后按行号定位。所有时间均为 2026-12-13 UTC。

## 1　采纳本机单服务与持久化批次

17:02–17:07，用户接受了 Node.js、Fastify 5 和 SQLite 的建议，要求关掉浏览器后发证仍能继续。服务把批次和明细写入本机 SQLite，界面只查询进度。后台线程处理证书图片，重启后继续未完成项。

- 选型问答见 [01a27019-8f1e-73c1-a8fd-5025654a388a · L209–237](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L209-L237) 和 [01a27019-8f1e-73c1-a8fd-5025654a388a · L269–280](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L269-L280)。后端会话为 [01a27063-f3fb-7040-8e82-be6423aca2d6 · L1](sessions/01a27063-f3fb-7040-8e82-be6423aca2d6.jsonl#L1)。
- [中断与恢复测试](../tests/product.test.mjs#L98-L112)在部分签发后停止服务，重启后验证 22 人获证、2 人跳过。[01a27019-8f1e-73c1-a8fd-5025654a388a · L368–371](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L368-L371) 保留首次 fetch failed 和随后的通过记录。
- 初次实现见 [0765c02](https://github.com/leonidesh/TrainSaas/commit/0765c02e4224f5fee5cdff9ead840f42689b945c)。

## 2　纠正 PDF 交付方案

16:30 最初选定中文 PDF。17:04 用户追问为什么要用 PDF，17:05 改选 PNG 和批量 ZIP，方便通过聊天工具转发。保留机构 Logo、落款和中文模板，交付路径改为单张图片与批次压缩包。

- 初始选择见 [01a27019-8f1e-73c1-a8fd-5025654a388a · L115](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L115)，质疑与改选见 [01a27019-8f1e-73c1-a8fd-5025654a388a · L245–256](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L245-L256)。证书会话为 [01a27064-07c5-7242-9f2c-36abcce04a07 · L1](sessions/01a27064-07c5-7242-9f2c-36abcce04a07.jsonl#L1)。
- [浏览器下载测试](../tests/browser.test.mjs#L73-L77)检查 ZIP 文件名，[服务端测试](../tests/product.test.mjs#L120-L123)检查压缩包条目并排除吊销证书。浏览器失败与重新运行见 [01a27019-8f1e-73c1-a8fd-5025654a388a · L432–460](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L432-L460)。
- 功能进入 [0765c02](https://github.com/leonidesh/TrainSaas/commit/0765c02e4224f5fee5cdff9ead840f42689b945c)，课程详情批量入口见 [8170dc9](https://github.com/leonidesh/TrainSaas/commit/8170dc9e24c2aa5301c11d34d42f0198e85851d7)。

## 3　范围权衡：演示身份与租户边界

16:15 用户明确不做登录页或权限管理。19:27 用户要求用请求头识别操作者，并将切换入口移到右上角。保留演示账号切换，服务端从 Bearer 标识确定租户和管理员。演示用户能主动切换账号，隔离验收只针对给定账号凭据下的请求。

- 范围与修订见 [01a27019-8f1e-73c1-a8fd-5025654a388a · L42](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L42)、[01a27019-8f1e-73c1-a8fd-5025654a388a · L731–766](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L731-L766)。前端会话为 [01a27063-d579-7a53-ae83-880b86e36401 · L1](sessions/01a27063-d579-7a53-ae83-880b86e36401.jsonl#L1)。
- [身份测试](../tests/fixtures.test.mjs#L78)和[浏览器请求头检查](../tests/browser.test.mjs#L167)验证操作者及租户切换。[01a27019-8f1e-73c1-a8fd-5025654a388a · L753](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L753) 记录 10 项测试通过。[A1 复验](../ACCEPTANCE.md)还检查了 Bob 的 CSV 导出。
- 身份隔离与入口见 [11b7ef7](https://github.com/leonidesh/TrainSaas/commit/11b7ef750532a0158fafd211c46836b2faa93c22)，导出范围见 [f8899c4](https://github.com/leonidesh/TrainSaas/commit/f8899c4d16e3f1bd266a43a3035565526eab6e58)。

## 4　纠正首次验收暴露的缺口

20:38 首轮核验确认 A1 部分通过、A3/A5/A6 未通过。用户要求全部修复。为避免重试误用，对新批次保存请求内容摘要，冲突返回 409。实际颁发时间使用机构时区，保留可补录的颁发日期。CSV 与列表共享筛选和排序，独立只读线程分块导出。

- 失败报告与修复要求见 [01a27019-8f1e-73c1-a8fd-5025654a388a · L919–923](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L919-L923)。初验脚本见 [7a300d1](https://github.com/leonidesh/TrainSaas/commit/7a300d19d4adfc12895b570f476d943da1a8dfd8)。
- 幂等修复见 [6c30aa1](https://github.com/leonidesh/TrainSaas/commit/6c30aa1b8dac990ff4e7d21e7518fa7359177a0d)，时间与导出见 [f8899c4](https://github.com/leonidesh/TrainSaas/commit/f8899c4d16e3f1bd266a43a3035565526eab6e58)。前后端复测分别见 [01a27063-d579-7a53-ae83-880b86e36401 · L295–303](sessions/01a27063-d579-7a53-ae83-880b86e36401.jsonl#L295-L303) 和 [01a27063-f3fb-7040-8e82-be6423aca2d6 · L354–364](sessions/01a27063-f3fb-7040-8e82-be6423aca2d6.jsonl#L354-L364)。
- [01a27019-8f1e-73c1-a8fd-5025654a388a · L993–999](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L993-L999) 包含回归测试及两次完整导出的实际命令与结果。[复验记录](../ACCEPTANCE.md)和[自动断言](../tests/acceptance.mjs)对应 [2a96038](https://github.com/leonidesh/TrainSaas/commit/2a9603810ee8b16533d34cba38a65619a137b111)。
