# AI 会话完整性声明

## 覆盖范围

本次提交涵盖可定位的项目交互式会话，从首次调研到提交 2a96038 后发出的 A1–A7 最终报告，时间为 2026-12-13T15:50:52.961Z 至 2026-12-13T20:47:24.511Z。之后用于制作本归档的操作在截止点之外。按本机 Codex 会话 ID、工作目录、父子关系和任务内容核对，找到 5 个交互式会话、7 个原生 JSONL 源分段。未找到额外的独立 AI 聊天工具会话。无法证明未记录的外部活动不存在。

[会话索引](session-index.csv)按真实 session_id 一行，时间为 UTC。started_at 取首个原生 session_meta.timestamp，ended_at 取范围内最后一条保留事件的时间，代表记录边界。关联提交为工作成果关联，分号分隔完整 SHA。Git 身份配置会话仅关联首次提交，未直接编辑项目代码。原始命令中出现的本机时间保留原貌。

| 会话 | JSONL 行数 | 用户消息 | 助手消息 | 命令事件 | 非零退出 | 文件变更事件 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 主会话 | 1030 | 36 | 78 | 182 | 11 | 6 |
| 前端 | 303 | 24 | 26 | 22 | 1 | 3 |
| 后端 | 364 | 24 | 26 | 32 | 4 | 9 |
| 证书 | 286 | 24 | 25 | 17 | 4 | 1 |
| 仓库准备 | 19 | 2 | 4 | 2 | 0 | 0 |

主会话的三个分段合并为同一文件，session_meta 位于第 1、67、72 行。[01a27019-8f1e-73c1-a8fd-5025654a388a · L61–75](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L61-L75) 包含问卷消失、turn_aborted 和重新逐题确认。三个协作会话保留原生分叉时复制的父会话历史与父元数据，首行决定归属。表内计数包含重复上下文，不应将消息数相加作为唯一交互次数。协作线程中的 spawn_agent 调用可能在父线程才有返回，可按 call_id 对照。[01a2709e-dde4-7e50-8e84-c932d7bc343c · L1–19](sessions/01a2709e-dde4-7e50-8e84-c932d7bc343c.jsonl#L1-L19) 覆盖独立 Git 配置对话。

## 原生记录和工具证据

使用本机 Codex rollout 逐行导出，保留原始 timestamp、事件类别、消息文本、工具参数与输出、模型标识和可用的调用 ID。文件是筛选并脱敏后重新序列化的原生事件，未用重写文本替代对话。模型为 turn_context 记录的 gpt-6.3-astra。工具没有单独记录模型时不推断。来源中的工具输出截断、异步等待、失败和重试原样保留。部分命令仅在工具返回或命令事件一处提供具体输出。

- Codex 会话与协作使用 request_user_input_async、send_message_to_user_async、clock.sleep、spawn_agent、send_message、list_agents、followup_task。用户问卷回答以 user 消息保存，agent_message 保留会话间交接。
- 调研使用 web.run。浏览器操作使用 computer-use 和 CUA 的 js 会话。GitHub 插件查询连接身份，GitHub 网页、gh、Git Credential Manager 与 Git 用于仓库操作。手动登录属于外部用户操作，记录止于工具可见的登录请求、返回状态与用户确认。
- 执行工具包括 functions.exec、wait、exec_command、write_stdin、apply_patch、view_image。PowerShell、Node.js、npm、TypeScript、Vite、Prettier、SQLite、Playwright、Chrome、Gitleaks 及项目依赖的执行记录随调用保存。脚本内实际命令和参数以 JSONL 为准。
- 同一 JSONL 中 response_item 的 function_call、custom_tool_call 与相应 output 按 call_id 对应。event_msg.item_completed 中 CommandExecution 保存命令、目录、状态、输出、退出码和耗时，FileChange 保存编辑信息，Extension 与 SubAgentActivity 保存扩展及协作活动。通过 shell 写文件的内容常在命令或调用参数中，无独立 FileChange。共 255 条命令事件、19 条文件变更事件。20 条非零退出仍在原位。另见 [01a27019-8f1e-73c1-a8fd-5025654a388a · L837–855](sessions/01a27019-8f1e-73c1-a8fd-5025654a388a.jsonl#L837-L855) 的失败及恢复记录，退出码 0 的包装命令也可能包含失败测试。
- 上述工具共享 Codex 工具记录，未发现另有可独立导出的交互式 AI 工具。没有额外构造提示词或补写缺失的终端输出。仓库根目录、client、server、tests 及 Git 历史中未发现项目 AGENTS.md 或 CLAUDE.md。保留已有 README.md、CONTRACT.md、ACCEPTANCE.md 和项目配置。

## 限制和脱敏

- 仅导出用户可见交互、协作通信及工具活动。系统和开发者指令、内部推理、自动审批服务内部会话、隐藏上下文、压缩摘要和重复的运行时消息副本未导出。审批产生的可见失败、授权请求及错误保留。没有导出工具内部文档、浏览器私有状态、截图二进制、数据库或依赖缓存。
- 私人邮箱、无关账号与组织、旧演示凭据、本机用户目录和无关标签等用 [REDACTED: reason] 在对应字段遮盖。保留公开目标仓库及测试域名身份。包含嵌套命令或嵌套 JSON 的字符串经脱敏后仅作证据阅读，不保证可直接执行。原生二进制结果保留占位符。
- 内联自动补全没有可独立导出的逐次记录。现有日志未标识额外自动补全提供者，无法判断是否接受过未记录的补全，也无法重建其文本。第三方工具界面外的操作及已被源工具截断的内容无法补录。
- [校验清单](SHA256SUMS)覆盖归档文件、索引、决策日志与本声明，不包含清单自身。散列对应提交的脱敏版本。
