# v0.2.0 · 续聊与回放

在 0.1.0 的基础上补齐两件事：**能接着聊**、**能回看**。

## 新功能

- **续聊（continuation）**：每次运行的完成通知末尾带 `续聊 id：<runId>`，用新工具 `subagent_native_continue({ run_id, prompt })` 继续问同一个工人。
  - 底层走 CLI 自己的会话：`claude --resume <id>` / `codex exec resume <id>`
  - 实测：先让 codex 记住 7742、claude 记住 5531，续聊都能正确答出，CLI 会话 id 保持不变
- **运行回放（transcript）**：把 CLI 事件流转写成对话式记录（提问 / 答复 / 工具 / 思考 / 元信息），设置页「调用记录」里每行可点开查看。
  - 存在 `<profile>/.subagent-native/transcripts/<runId>.jsonl`，只落本机
  - 读回接口：`GET /api/subagent-native/transcript?run=<runId>`
  - 每条文本截断 6000 字符，最多保留最近 300 份
- **健康诊断**：`GET /api/subagent-native/history` 新增 `health` 字段（服务可用性、已注册 provider、续聊工具状态、最近一次 argv），排查「插件在跑但工具不出现」不用再猜

## 修复

- 通道的 `buildArgs` 未透传 `resumeSessionId`，导致续聊静默创建新线程、工人答不出旧事实（现已修复并用 `health.lastRunArgs` 验证）
- `codex exec resume` 的选项限制：只接受 `--json` / `-c` / `--skip-git-repo-check`，不接受 `-C` / `-s` / `--color`；续聊时沙箱沿用 CLI 原生配置
- 插件内不能 `import('@deepseek-ai/dsh-tools')`（插件目录不在 DSH 安装里，动态导入会挂起）；改为手工构造归一化工具定义

## 验证

- 单测 165 项（164 通过 / 1 跳过 / 0 失败），含真实 git 集成测试
- 真机验证：codex / claude 两条通道各自的「记住 → 续聊」链路；回放接口返回实际事件
- Windows 实测；macOS / Linux 的环境差异见 README「已知限制」

## 已知限制

- 外部 CLI 子代理**不是 DSH 会话**：没有顶部芯片、点击跳转与「轨迹」页；回放是本插件自己的界面
- 续聊是一次性问答，不是无限对话；CLI 版本变化可能影响 resume 行为
- 子代理的写操作不经过 DSH 审批；默认只读，写模式需显式开启
