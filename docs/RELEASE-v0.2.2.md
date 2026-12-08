# v0.2.2 · 修复 codex 在非受信任目录启动即失败

## 修复

- **codex 通道在非受信任目录直接失败**（严重）：0.2.1 之前为了「可回滚」，只给只读运行加 `--skip-git-repo-check`。但 codex 对**可写**运行要求目录是受信任的 git 仓库，否则启动即退出：
  ```
  Not inside a trusted directory and --skip-git-repo-check was not specified.
  ```
  表现为「1–5 秒就失败、0 个事件、退出码 1」，看起来像插件不稳定。现在所有 codex 运行都带该参数。
- 回滚保障改由插件自己承担：目录护栏（拒绝主目录/盘根/配置目录）+ 运行前后 git 快照（非 git 目录会明确标注无法列出改动）。

## 如何判断自己遇到了这个问题

`GET /api/subagent-native/history` 里对应运行的 `stderrTail` 含 `Not inside a trusted directory`，且 `eventCount` 为 0、`durationMs` 只有几秒。

## 验证

- 单测 165 项（164 通过 / 1 跳过 / 0 失败）
- 真实回归：在 `D:\ATE_Work`（非 git 目录）跑 codex，19 秒完成、事件数 4、正常返回
