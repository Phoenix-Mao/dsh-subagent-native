/**
 * 配置层：解析、默认值。
 *
 * 1.0 起本插件只做 DSH 官方 subagent seam 的外部 CLI provider 适配器。
 * 字段尽量对齐官方外部后端（providerName / model / env / permissionMode / disposeGraceMs），
 * 另加本地 CLI 必需的 command / extraArgs / timeoutMinutes 以及 codex 的 sandbox。
 */
export const PACKAGE_NAME = 'dsh-subagent-native';

export const CODEX_SANDBOXES = Object.freeze(['read-only', 'workspace-write', 'danger-full-access']);
export const CLAUDE_PERMISSION_MODES = Object.freeze(['plan', 'default', 'acceptEdits', 'bypassPermissions']);
export const CODEX_EFFORTS = Object.freeze(['', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
export const CLAUDE_EFFORTS = Object.freeze(['', 'low', 'medium', 'high', 'xhigh', 'max']);

const str = (value) => (typeof value === 'string' ? value.trim() : '');
const positive = (value, fallback) => (Number(value) > 0 ? Number(value) : fallback);
const asObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

/** 官方外部 provider 的 env：显式覆盖项，值统一转成字符串；非对象视为空。 */
function envOf(value) {
  const input = asObject(value);
  const out = {};
  for (const [key, raw] of Object.entries(input)) {
    if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') out[key] = String(raw);
  }
  return out;
}

function extraArgsOf(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

function graceOf(section) {
  // 官方字段叫 disposeGraceMs；兼容旧配置里的 graceMs
  return positive(section.disposeGraceMs ?? section.graceMs, 10_000);
}

export function resolveConfig(raw) {
  const input = asObject(raw);
  const codex = asObject(input.codex);
  const claude = asObject(input.claude);

  return {
    enabled: input.enabled !== false,
    codex: {
      enabled: codex.enabled !== false,
      providerName: str(codex.providerName) || 'native-codex',
      command: str(codex.command),
      model: str(codex.model),
      effort: str(codex.effort),
      sandbox: CODEX_SANDBOXES.includes(codex.sandbox) ? codex.sandbox : 'read-only',
      extraArgs: extraArgsOf(codex.extraArgs),
      env: envOf(codex.env),
      timeoutMinutes: positive(codex.timeoutMinutes, 20),
      graceMs: graceOf(codex),
    },
    claude: {
      enabled: claude.enabled !== false,
      providerName: str(claude.providerName) || 'native-claude',
      command: str(claude.command),
      model: str(claude.model),
      effort: str(claude.effort),
      permissionMode: CLAUDE_PERMISSION_MODES.includes(claude.permissionMode) ? claude.permissionMode : 'plan',
      extraArgs: extraArgsOf(claude.extraArgs),
      env: envOf(claude.env),
      timeoutMinutes: positive(claude.timeoutMinutes, 20),
      graceMs: graceOf(claude),
    },
  };
}
