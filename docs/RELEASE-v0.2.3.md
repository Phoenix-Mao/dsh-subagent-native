# v0.2.3 · 合并修复 + 运行中提示

本版把 0.2.1、0.2.2 两个补丁合并发布，并补上长任务的可观测性。

## 修复

1. **重启后 provider 不注册**（0.2.1）：apply() 原先用 ctx.get('subagents') 一次性取服务，服务晚就绪时拿到 undefined 就永久跳过注册，表现为「插件已启用但模型看不到 subagent_native_*」。改为 ctx.inject 等待就绪。
2. **codex 在非受信任目录启动即失败**（0.2.2）：可写运行此前不带 --skip-git-repo-check，codex 直接退出并打印 “Not inside a trusted directory and --skip-git-repo-check was not specified.” —— 表现为「1–5 秒失败、0 个事件、exit 1」。现在所有运行（含续聊）都带该参数。

## 新增

- **运行中提示**：GET /api/subagent-native/history 新增 running 字段（通道、开始时间、已运行时长、cwd、预占成本）；设置页「调用记录」顶部显示「正在运行 N 个：codex 5.2m」。长任务不再「看起来没反应」。
- 说明：外部 CLI 子代理只在**结束时**回注完成通知，运行期间没有流式输出，这是设计限制；running 至少给出「它在跑、跑了多久」。

## 验证

- 单测 165 项（164 通过 / 1 跳过 / 0 失败）
- 真实任务：D:\ATE_Work 里一次框架自动派发（325 秒、$0.045）正常完成并返回完整分析
- 短任务：同目录 19 秒完成

## 升级提示

从 0.2.0 升上来只需一条命令；已有配置与历史记录兼容。
