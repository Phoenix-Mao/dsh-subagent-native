/**
 * 官方 provider 契约测试：apply() 只注册 SubagentProvider，start() 把一次激活翻译为一次 CLI 执行，
 * 结果映射为官方 SubagentResult（output/diagnostic/stopReason），失败不 reject result。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import { apply } from '../index.js';

function loadProviders(config, spawn) {
  const providers = new Map();
  const cleanups = [];
  const ctx = {
    logger: { info() {} },
    inject(_deps, callback) {
      callback({
        subagents: {
          registerProvider(provider) {
            providers.set(provider.name, provider);
            return () => providers.delete(provider.name);
          },
        },
        subprocess: { spawn },
      });
    },
    effect(factory) {
      const dispose = factory();
      if (typeof dispose === 'function') cleanups.push(dispose);
      return () => {};
    },
  };
  apply(ctx, config);
  return {
    providers,
    dispose() {
      for (const cleanup of cleanups) cleanup();
    },
  };
}

function fakeHandle({ lines = [], keepAlive = false } = {}) {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const state = { terminated: false };
  let resolveDone;
  const done = new Promise((resolve) => {
    resolveDone = resolve;
  });
  setTimeout(() => {
    for (const line of lines) stdout.write(`${JSON.stringify(line)}\n`);
    if (!keepAlive) resolveDone({ exitCode: 0, signal: null });
  }, 5);
  return {
    state,
    handle: {
      stdout,
      stderr,
      done,
      terminate() {
        state.terminated = true;
        resolveDone({ exitCode: null, signal: 'SIGTERM' });
      },
      async waitForExit() {
        return true;
      },
    },
  };
}

function fakeCli(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sne-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, process.platform === 'win32' ? 'fake-cli.cmd' : 'fake-cli');
  fs.writeFileSync(file, '');
  if (process.platform !== 'win32') fs.chmodSync(file, 0o755);
  return file;
}

test('apply：注册官方约定的两个外部 provider，capabilities 全 false、不继承父上下文', (t) => {
  const cli = fakeCli(t);
  const harness = loadProviders({ codex: { command: cli }, claude: { command: cli } }, () => fakeHandle().handle);
  t.after(() => harness.dispose());
  assert.deepEqual([...harness.providers.keys()], ['native-codex', 'native-claude']);
  for (const provider of harness.providers.values()) {
    assert.deepEqual(provider.capabilities, { agentOptions: false, agentPreset: false, depthLimit: false });
    assert.equal(provider.inheritsParentContext, false);
    assert.equal(typeof provider.start, 'function');
  }
});

test('codex start：argv/cwd/prompt/env 传给 CLI，result 是官方 SubagentResult', async (t) => {
  const cli = fakeCli(t);
  const specs = [];
  const { handle } = fakeHandle({
    keepAlive: true,
    lines: [{ type: 'item.completed', item: { type: 'agent_message', text: '完成了' } }, { type: 'turn.completed' }],
  });
  const harness = loadProviders(
    {
      codex: {
        command: cli,
        model: 'gpt-6.2-sol',
        effort: 'high',
        sandbox: 'workspace-write',
        extraArgs: ['--foo'],
        env: { FOO: 'bar' },
      },
    },
    (spec) => {
      specs.push(spec);
      return handle;
    },
  );
  t.after(() => harness.dispose());

  const controller = new AbortController();
  const run = await harness.providers.get('native-codex').start({
    prompt: [{ type: 'text', text: '请修改文件' }],
    cwd: 'D:\\ATE_Work',
    signal: controller.signal,
  });
  assert.ok(run.id, 'SubagentRun 必须有唯一 id');
  assert.equal(typeof run.dispose, 'function');

  const result = await run.result;
  assert.deepEqual(result, {
    output: [{ type: 'text', text: '完成了' }],
    stopReason: 'completed',
  });

  const spec = specs[0];
  assert.equal(spec.argv[0], cli);
  assert.deepEqual(spec.argv.slice(1), [
    'exec',
    '--json',
    '--skip-git-repo-check',
    '-C',
    'D:\\ATE_Work',
    '--color',
    'never',
    '-m',
    'gpt-6.2-sol',
    '-c',
    'model_reasoning_effort=high',
    '-s',
    'workspace-write',
    '--foo',
    '-',
  ]);
  assert.equal(spec.cwd, 'D:\\ATE_Work');
  assert.equal(spec.stdio.stdin.data, '请修改文件');
  assert.deepEqual(spec.env, { FOO: 'bar' });
});

test('codex 失败事件：result 仍 resolve，stopReason=error 且带 diagnostic', async (t) => {
  const cli = fakeCli(t);
  const { handle } = fakeHandle({
    keepAlive: true,
    lines: [{ type: 'turn.failed', message: 'boom' }],
  });
  const harness = loadProviders({ codex: { command: cli } }, () => handle);
  t.after(() => harness.dispose());
  const run = await harness.providers.get('native-codex').start({
    prompt: [{ type: 'text', text: '做点事' }],
    cwd: 'C:\\work',
    signal: new AbortController().signal,
  });
  const result = await run.result;
  assert.equal(result.stopReason, 'error');
  assert.ok(result.diagnostic.includes('codex 报错事件'));
  assert.ok(Buffer.byteLength(result.diagnostic, 'utf8') <= 4096);
});

test('claude：result 事件映射为 output；错误结果映射为 error', async (t) => {
  const cli = fakeCli(t);
  const specs = [];
  let handle = fakeHandle({
    keepAlive: true,
    lines: [{ type: 'result', subtype: 'error', is_error: true, result: '出错了' }],
  }).handle;
  const harness = loadProviders(
    { claude: { command: cli, permissionMode: 'acceptEdits' } },
    (spec) => {
      specs.push(spec);
      return handle;
    },
  );
  t.after(() => harness.dispose());
  const provider = harness.providers.get('native-claude');
  const run = await provider.start({
    prompt: [{ type: 'text', text: '做点事' }],
    cwd: 'C:\\work',
    signal: new AbortController().signal,
  });
  const result = await run.result;
  assert.equal(result.stopReason, 'error');
  assert.ok(result.diagnostic.includes('claude 报错'));
  assert.ok(specs[0].argv.includes('--permission-mode'));
  assert.ok(specs[0].argv.includes('acceptEdits'));
});

test('dispose()：取消在飞 CLI，result 兑现为 aborted', async (t) => {
  const cli = fakeCli(t);
  const { handle, state } = fakeHandle({ keepAlive: true });
  const harness = loadProviders({ codex: { command: cli } }, () => handle);
  t.after(() => harness.dispose());
  const run = await harness.providers.get('native-codex').start({
    prompt: [{ type: 'text', text: '做点事' }],
    cwd: 'C:\\work',
    signal: new AbortController().signal,
  });
  await run.dispose();
  assert.equal(state.terminated, true);
  const result = await run.result;
  assert.equal(result.stopReason, 'aborted');
});

test('缺 CLI / 空 prompt：start 在发布前抛错', async (t) => {
  const cli = fakeCli(t);
  const harness = loadProviders({ codex: { command: cli } }, () => fakeHandle().handle);
  t.after(() => harness.dispose());
  const provider = harness.providers.get('native-codex');
  await assert.rejects(
    () =>
      provider.start({
        prompt: [{ type: 'text', text: '   ' }],
        cwd: 'C:\\work',
        signal: new AbortController().signal,
      }),
    /任务内容为空/,
  );

  const missing = loadProviders({ codex: { command: 'definitely-no-such-cli-xyz-123' } }, () => fakeHandle().handle);
  t.after(() => missing.dispose());
  await assert.rejects(
    () =>
      missing.providers.get('native-codex').start({
        prompt: [{ type: 'text', text: 'x' }],
        cwd: 'C:\\work',
        signal: new AbortController().signal,
      }),
    /找不到 codex CLI/,
  );
});

test('通道 enabled:false 时不注册；顶层 enabled:false 时一个也不注册', () => {
  const a = loadProviders({ codex: { enabled: false } }, () => fakeHandle().handle);
  assert.deepEqual([...a.providers.keys()], ['native-claude']);
  a.dispose();
  const b = loadProviders({ enabled: false }, () => fakeHandle().handle);
  assert.equal(b.providers.size, 0);
  b.dispose();
});
