/**
 * subagent-native 1.0：把本机原生 codex / claude CLI 注册成 DSH 官方 subagent 的外部 provider。
 *
 * 定位：只做「官方子代理系统 ↔ 本地 CLI」的薄适配器。
 *   - 工具、catalog、完成通知、容量/深度、start|end 事件、调度与回收全部由官方
 *     @deepseek-ai/dsh-subagent 管理（本插件不注册自己的工具、不监听 agent/pre-step）；
 *   - 插件只实现官方 SubagentProvider.start()：一次激活 = 一次本地 CLI 执行（一次性外部执行）；
 *   - 结果映射为官方的 SubagentResult（output / diagnostic / stopReason）。
 *
 * 官方外部后端（Codex / Claude Code / ACP / DSH SDK）本来就是一次性执行，不支持后续消息；
 * 需要可继续/可冷恢复的上下文协作时用官方 spawn / fork 子代理。
 */
import { randomUUID } from 'node:crypto';

import { buildClaudeArgs, runClaudeOnce } from './lib/claude-run.js';
import { buildCodexArgs, runCodexOnce } from './lib/codex-run.js';
import { missingCliMessage, summarizeCli } from './lib/cli-probe.js';
import { resolveConfig } from './lib/config.js';

/** 外部 CLI 后端不支持 DSH 侧的子级模型覆盖、preset 选择与数字深度上限。 */
const CAPABILITIES = Object.freeze({
  agentOptions: false,
  agentPreset: false,
  depthLimit: false,
});

export { resolveConfig };

function textOf(blocks) {
  if (!Array.isArray(blocks)) return '';
  return blocks
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n');
}

/** 官方要求诊断文本不超过 4096 UTF-8 字节且不夹带凭据/原始协议载荷。 */
function clipUtf8(text, maxBytes = 4096) {
  const value = String(text ?? '');
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value;
  let out = '';
  for (const char of value) {
    if (Buffer.byteLength(out + char, 'utf8') > maxBytes - 1) break;
    out += char;
  }
  return `${out}…`;
}

function diagnosticOf(value) {
  const parts = [];
  if (Array.isArray(value?.problems)) {
    for (const problem of value.problems) if (problem) parts.push(String(problem));
  }
  if (value?.stopReason !== 'completed' && value?.stderrTail) {
    const tail = String(value.stderrTail).trim();
    if (tail) parts.push(tail.slice(-800));
  }
  return clipUtf8(parts.join('\n').trim());
}

function makeProvider(channelKey, cfg, subprocess) {
  const isCodex = channelKey === 'codex';
  const command = cfg.command || (isCodex ? 'codex' : 'claude');
  const buildArgs = isCodex ? buildCodexArgs : buildClaudeArgs;
  const runOnce = isCodex ? runCodexOnce : runClaudeOnce;

  return {
    name: cfg.providerName,
    capabilities: CAPABILITIES,
    inheritsParentContext: false,
    async start(request) {
      request?.signal?.throwIfAborted?.();

      const cwd = String(request?.cwd || '').trim();
      if (!cwd) throw new Error(`subagent-native(${channelKey}): 缺少工作目录 cwd`);
      const prompt = textOf(request?.prompt);
      if (!prompt.trim()) throw new Error(`subagent-native(${channelKey}): 任务内容为空`);

      const probe = summarizeCli(command);
      if (!probe.found) {
        throw new Error(missingCliMessage({ channel: channelKey, command, reason: probe.reason }));
      }

      const args = buildArgs({
        cwd,
        model: cfg.model,
        effort: cfg.effort,
        ...(isCodex ? { sandbox: cfg.sandbox } : { permissionMode: cfg.permissionMode }),
        extraArgs: cfg.extraArgs,
        readOnly: false,
      });

      const cancelRef = {};
      const spawnFn = (spec) =>
        subprocess.spawn({
          ...spec,
          ...(Object.keys(cfg.env).length > 0 ? { env: cfg.env } : {}),
        });

      const promise = runOnce({
        spawn: spawnFn,
        command,
        args,
        cwd,
        prompt,
        timeoutMinutes: cfg.timeoutMinutes,
        graceMs: cfg.graceMs,
        signal: request?.signal,
        onCancel: (cancel) => {
          cancelRef.cancel = cancel;
        },
      });

      // 官方的 SubagentRun：id 必须是跨会话/提供方唯一的 Session id 形态；
      // result 只在子级失败时以 stopReason='error' 兑现，不因 CLI 失败而 reject。
      const result = promise.then(
        (value) => {
          const stopReason =
            value.stopReason === 'completed'
              ? 'completed'
              : value.stopReason === 'aborted'
                ? 'aborted'
                : 'error';
          const diagnostic = stopReason === 'completed' ? '' : diagnosticOf(value);
          return {
            output: value.answer ? [{ type: 'text', text: String(value.answer) }] : [],
            ...(diagnostic ? { diagnostic } : {}),
            stopReason,
          };
        },
        (error) => ({
          output: [],
          diagnostic: clipUtf8(`subagent-native(${channelKey}): CLI 运行异常：${error?.message ?? error}`),
          stopReason: 'error',
        }),
      );

      return {
        id: randomUUID(),
        result,
        async dispose() {
          try {
            cancelRef.cancel?.();
          } catch {
            /* 已结束 */
          }
          try {
            await promise;
          } catch {
            /* 已结束 */
          }
        },
      };
    },
  };
}

export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig);
  if (!config.enabled) {
    ctx.logger?.info?.('[subagent-native] 已按配置停用');
    return;
  }

  const diag = (line) => {
    try {
      ctx.logger?.info?.(`[subagent-native] ${line}`);
    } catch {
      /* 日志失败不影响注册 */
    }
  };

  // 服务可能比 apply 晚就绪：用 inject 等就绪，不一次性 ctx.get。
  ctx.inject(['subagents', 'subprocess'], (svcCtx) => {
    const subagents = svcCtx.subagents;
    const subprocess = svcCtx.subprocess;
    if (
      !subagents ||
      typeof subagents.registerProvider !== 'function' ||
      !subprocess ||
      typeof subprocess.spawn !== 'function'
    ) {
      diag('subagents/subprocess 服务不可用，provider 未注册');
      return;
    }

    ctx.effect(() => {
      const disposers = [];
      for (const key of ['codex', 'claude']) {
        const channel = config[key];
        if (!channel.enabled) continue;
        try {
          disposers.push(subagents.registerProvider(makeProvider(key, channel, subprocess)));
          diag(`已注册 provider ${channel.providerName}（本地 ${key} CLI）`);
        } catch (error) {
          diag(`注册 provider ${channel.providerName} 失败：${error?.message ?? error}`);
        }
      }
      return () => {
        for (const dispose of disposers) {
          try {
            dispose?.();
          } catch {
            /* 已撤销 */
          }
        }
      };
    });
  });
}
