# v0.3.0 · 适配 DSH 0.4.0-alpha.1

## 修复

- **DSH 升级到 0.4.0-alpha.1 后插件被门禁拒绝加载**（严重）：`engines.dsh` 仍写 `>=0.2.2-rc.5 <0.3.0`，
  加载器报 `incompatible-version`（`runtimeVersion: 0.4.0-alpha.1`，`requirements: engines.dsh >=0.2.2-rc.5 <0.3.0`），
  bundle 被跳过。现改为 `^0.4.0-alpha.1`。
  - 注意：SemVer 预发布规则下 `>=0.2.2-rc.5 <0.5.0` **不**接受 `0.4.0-alpha.1`，必须用 `^0.4.0-alpha.1`
    这类带同版本号预发布后缀的 comparator 显式放行。
- **provider 能力声明跟随 0.3.0-rc.4 的契约**：`SubagentCapabilities` 已移除 `outputSchema`，从 `CAPABILITIES` 删除该字段。

## DSH 0.4 升级对照（0.3.0-rc.1 → 0.4.0-alpha.1）

按 `docs/upgrade-guide/README.md` 选读并核对本插件用到的接口面：

| guide | 是否适用 | 结论 |
|---|---|---|
| `v0.3.0-rc.4/subagent-results` | 适用（provider） | 能力声明移除 `outputSchema`；结果已按 `stopReason`/`output` 返回，无需改 |
| `v0.4.0-alpha.1/cordis-event-options` | 不适用 | 本插件 `ctx.on()` 未传布尔第三参 |
| `v0.4.0-alpha.1/cordis-associate-colon` | 不适用 | 未使用 `remote.*` / `connection.authentication` / `uiSession.*` 关联服务键 |
| `v0.4.0-alpha.1/agent-carrier`、`subagent-parent-options` | 不适用 | 未使用 `agentCarrier` / `parentAgentOptionsForDelegation` |
| 其余 `v0.3.0-rc.1..rc.4`、`v0.4.0-alpha.1` 指南 | 不适用 | 未触及插件的服务、事件、槽位或持久化面 |

## 验证

- 单测 165 项（164 通过 / 1 跳过 / 0 失败）
- 加载器复核：bundle 不再报 `incompatible-version`、plugin 行 `active`
- 真机调用：`subagent_native_codex` 在 DSH 0.4.0-alpha.1 上完成一次真实委派
