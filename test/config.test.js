import test from 'node:test';
import assert from 'node:assert/strict';

import { resolveConfig } from '../lib/config.js';

test('默认值：两条通道启用，安全默认（codex read-only / claude plan）', () => {
  const cfg = resolveConfig({});
  assert.equal(cfg.enabled, true);
  assert.equal(cfg.codex.enabled, true);
  assert.equal(cfg.codex.providerName, 'native-codex');
  assert.equal(cfg.codex.sandbox, 'read-only');
  assert.equal(cfg.codex.timeoutMinutes, 20);
  assert.equal(cfg.codex.graceMs, 10000);
  assert.deepEqual(cfg.codex.env, {});
  assert.equal(cfg.claude.enabled, true);
  assert.equal(cfg.claude.providerName, 'native-claude');
  assert.equal(cfg.claude.permissionMode, 'plan');
});

test('覆盖值：model/effort/sandbox/permissionMode/command/extraArgs/env', () => {
  const cfg = resolveConfig({
    codex: {
      providerName: 'my-codex',
      command: 'C:\\bin\\codex.cmd',
      model: 'gpt-6.2-sol',
      effort: 'high',
      sandbox: 'workspace-write',
      extraArgs: ['--foo', 1, '--bar'],
      env: { A: '1', B: 2, C: true, D: null },
      timeoutMinutes: 5,
      disposeGraceMs: 2500,
    },
    claude: {
      permissionMode: 'acceptEdits',
      model: 'claude-opus-5-5',
      effort: 'max',
      env: { X: 'y' },
      graceMs: 3000,
    },
  });
  assert.equal(cfg.codex.providerName, 'my-codex');
  assert.equal(cfg.codex.sandbox, 'workspace-write');
  assert.deepEqual(cfg.codex.extraArgs, ['--foo', '--bar']);
  assert.deepEqual(cfg.codex.env, { A: '1', B: '2', C: 'true' });
  assert.equal(cfg.codex.graceMs, 2500);
  assert.equal(cfg.claude.permissionMode, 'acceptEdits');
  assert.equal(cfg.claude.graceMs, 3000, '旧字段 graceMs 仍可读');
  assert.equal(cfg.claude.effort, 'max');
});

test('非法取值回退默认值；旧 0.3 自动派发配置被忽略', () => {
  const cfg = resolveConfig({
    codex: { sandbox: 'evil', enabled: false },
    claude: { permissionMode: 'nope' },
    auto: { enabled: true, mode: 'dispatch' },
    relay: { enabled: true },
    budget: { dailyUsd: 99 },
    tools: { enabled: true },
  });
  assert.equal(cfg.codex.enabled, false);
  assert.equal(cfg.codex.sandbox, 'read-only');
  assert.equal(cfg.claude.permissionMode, 'plan');
  assert.equal('auto' in cfg, false);
  assert.equal('relay' in cfg, false);
  assert.equal('budget' in cfg, false);
});

test('顶层 enabled:false 关闭整个插件', () => {
  assert.equal(resolveConfig({ enabled: false }).enabled, false);
});
