# subagent-native

把本机原生 **codex / claude CLI** 注册成 DSH 官方 subagent 的外部 provider。
**除了底层调用本地 CLI 之外，其他全部交给 DSH 官方 `@deepseek-ai/dsh-subagent`。**

## 定位：官方子代理 ↔ 本地 CLI 的薄适配器

| 由 DSH 官方负责（插件不实现） | 由本插件负责（只此一件事） |
|---|---|
| 委派工具 `subagent_native_codex` / `subagent_native_claude`（`@deepseek-ai/dsh-tool-subagent` 行） | 实现一个标准的 `SubagentProvider`：`name` / `capabilities` / `inheritsParentContext` / `start(request)` |
| `subagent/catalog` 目录条目、`subagent/start` / `subagent/end` 事件 | 把 `request.prompt`、`request.cwd` 翻译成一次本地 CLI 执行 |
| 完成通知、结果交付、`dispose()` 释放 | 把 CLI 的事件流翻译成官方 `SubagentResult`：`{ output, stopReason, diagnostic? }` |
| 容量（每树默认 8）、`maxDepth`、取消/占用、错误处理 | CLI 异常/超时/取消 → `stopReason: 'error' | 'aborted'`，`diagnostic` 截到 4096 UTF-8 字节 |
| 配置/权限/生命周期规则 | 读取本插件的少量配置（CLI 路径、模型、沙箱/权限等） |

**和官方一致的行为**：作为官方外部后端（与官方 Codex / Claude Code 包同类）——一次工具调用启动一次外部执行，返回 `started subagent <name>`，完成后由官方发完成通知；**不支持** `send_message`、冷恢复、子级模型选择字段（`capabilities` 全为 `false`）。

> 需要可继续、可发送消息、继承父级上下文的子代理时，用**官方** `subagent_fork` / `subagent`（进程内 spawn / fork）。本插件只负责把本地 CLI 的原生账号/模型/计费接入官方 subagent seam，不重新实现一套编排系统。

## 安装

```bash
dsh plugin add dsh-subagent-native
```

或在 profile 中以 `link:` 方式加入本仓库。安装后完全退出并重启 DSH 客户端（或重载插件）。

依赖本机已安装并可用自己账号跑通的 CLI：

| 通道 | 命令 | 自检 |
|---|---|---|
| `native-codex` | codex CLI（0.169+） | `codex --version` |
| `native-claude` | Claude Code CLI（2.1+） | `claude --version` |

插件不负责 CLI 登录、鉴权、中转配置——那仍是 CLI 自己的 `~/.codex` / `~/.claude` 配置。

## 配置

`cordis.patch.yml` 里给 `subagent-native` 行加 `config`（不写则用默认值）：

```yaml
- id: subagent-native
  config:
    enabled: true
    codex:
      providerName: native-codex   # 注册到 ctx.subagents 的名字
      command: ""                  # 空 = PATH 里的 codex；也可写绝对路径
      model: ""                    # 空 = codex 原生配置
      effort: high                 # model_reasoning_effort；空 = 原生
      sandbox: workspace-write     # read-only | workspace-write | danger-full-access
      extraArgs: []                # 追加给 codex exec 的参数
      env: {}                      # 显式环境变量覆盖（传给子进程）
      timeoutMinutes: 20           # 连续无输出空闲超时
      disposeGraceMs: 10000        # 终止宽限（兼容旧字段 graceMs）
    claude:
      providerName: native-claude
      command: ""
      model: ""
      effort: ""
      permissionMode: plan         # plan | default | acceptEdits | bypassPermissions
      extraArgs: []
      env: {}
      timeoutMinutes: 20
      disposeGraceMs: 10000
```

- 字段命名对齐官方外部 provider（`providerName` / `model` / `env` / `permissionMode` / `disposeGraceMs`），另加本地 CLI 必需的 `command` / `extraArgs` / `timeoutMinutes` 与 codex 的 `sandbox`。
- 某通道 `enabled: false` 时不注册对应 provider；`enabled: false`（顶层）则整个插件不注册。
- 配置改完后重载插件生效。工具行的名称与 `@deepseek-ai/dsh-tool-subagent` 由 [`cordis.patch.yml`](cordis.patch.yml) 提供。

## 版本与迁移（0.3.0 → 1.0.0）

1.0.0 是**纯适配器**大版本：删除了 0.3.0 里插件自建的全部编排/周边：

- 删除：框架自动派发（`agent/pre-step` 规则/难度/冷却/`yield`/扇出/relay）、全量简报 `buildBrief`、`subagent_native_continue` 续聊、预算与成本账本、运行历史/回放、自定义设置页与 HTTP 接口。
- 保留：两个 provider 的注册与 CLI 执行/事件解析、工具行、CLI 探测与错误提示。
- 旧版 `0.3.0` 仍在 git tag `v0.3.0`（可回退）；旧的 `.subagent-native/` 数据文件不再被读取，也无需手动删除。
- 工具名不变：`subagent_native_codex` / `subagent_native_claude`；由官方 `@deepseek-ai/dsh-tool-subagent` 生成。

## 兼容性

- 实测/声明：DSH `^0.4.0-alpha.1`（`engines.dsh`）。已在 0.4.0-alpha.1 与 0.4.0-rc.1 上运行验证。需要 DSH 的 `subagents` 与 `subprocess` 服务。
- 升级 DSH 后若加载器拒绝（`incompatible-version`），按实际 API 变化调整 `engines.dsh` 后重发；本插件只依赖官方 `SubagentProvider` 的公开约定。

## 行为备注

- codex 调用固定带 `--skip-git-repo-check`（DSH 的工作目录常不是受信任 git 仓库），完成判定看 `turn.completed` 事件而不是退出码；完成/失败后主动终止进程树。
- claude 用 `-p --output-format stream-json --verbose`，完成判定看 `result` 事件；非交互模式下禁用交互工具。
- 本地 CLI 使用的账号、模型、中转站由 CLI 自己的配置决定；本插件不做成本估算/限额，也不再注册任何 DSH 模型提供方或辅助模型。
- 本插件不修改 DSH 的权限系统；CLI 的沙箱/权限由上面 `sandbox`（codex）与 `permissionMode`（claude）交给 CLI 自己执行。

## 开发

```bash
npm test      # node --test
npm run lint  # node --check
```

## License

MIT
