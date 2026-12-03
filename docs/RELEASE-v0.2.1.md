# v0.2.1 · 修复重启后通道不注册

## 修复

- **重启后 provider 不注册**（严重）：插件的 `apply()` 用 `ctx.get('subagents')` 一次性取服务，而服务可能比插件晚就绪——此时拿到 `undefined` 就永久跳过注册，表现为「插件显示已启用，但模型看不到 `subagent_native_*` 工具」。
  - 现在改为 `ctx.inject(['subagents', 'subprocess'], ...)` 等待服务就绪后再注册 provider 与续聊工具。
  - 诊断：`GET /api/subagent-native/history` 的 `health` 字段可直接看出 `hasSubagents / canDispatch / registered`。

## 说明

- 这个问题只在「DSH 重启」后出现，运行时重载插件看起来一切正常，所以容易被误判为「插件没生效」。
- 若你之前遇到「明明装了插件、模型却用了 DSH 自带子代理」，升级到 0.2.1 并重启一次即可。

## 验证

- 单测 165 项（164 通过 / 1 跳过 / 0 失败）
- 运行时重载后 `health.registered = ["native-codex","native-claude"]`，续聊工具 `registered`
