import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { normalizeTranscript, pruneTranscripts, readTranscript, writeTranscript } from '../lib/transcript.js';

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'sne-transcript-'));
}

test('normalizeTranscript（codex）：消息、命令、完成事件', () => {
  const rows = normalizeTranscript('codex', [
    { type: 'thread.started', thread_id: 'th-1' },
    { type: 'turn.started' },
    { type: 'item.completed', item: { type: 'agent_message', text: '已记住' } },
    { type: 'item.completed', item: { type: 'command_execution', command: 'ls', aggregated_output: 'a.txt' } },
    { type: 'turn.completed', usage: { input_tokens: 10, cached_input_tokens: 2, output_tokens: 3 } },
  ]);
  assert.deepEqual(rows.map((row) => row.role), ['meta', 'assistant', 'tool', 'meta']);
  assert.match(rows[1].text, /已记住/);
  assert.match(rows[2].text, /\$ ls/);
  assert.match(rows[3].text, /完成/);
});

test('normalizeTranscript（claude）：文本/工具/结果事件', () => {
  const rows = normalizeTranscript('claude', [
    { type: 'system', subtype: 'init', session_id: 's-1' },
    {
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: '我先看看文件' },
          { type: 'tool_use', name: 'Read', input: { file_path: 'a.cs' } },
        ],
      },
    },
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'file body' }] } },
    { type: 'result', subtype: 'success', usage: { input_tokens: 5, cache_read_input_tokens: 1, output_tokens: 2 } },
  ]);
  assert.deepEqual(rows.map((row) => row.role), ['meta', 'assistant', 'tool', 'tool', 'meta']);
  assert.match(rows[1].text, /我先看看文件/);
  assert.match(rows[2].text, /Read/);
  assert.match(rows[3].text, /file body/);
});

test('normalizeTranscript：超长文本被截断，条数有上限', () => {
  const rows = normalizeTranscript('codex', [
    { type: 'item.completed', item: { type: 'agent_message', text: 'x'.repeat(20000) } },
  ]);
  assert.ok(rows[0].text.length < 7000);
  assert.match(rows[0].text, /截断/);
});

test('写/读/裁剪：落盘后可读回，超出上限删最旧', () => {
  const dir = tempDir();
  const file = writeTranscript({ dir, runId: 'run-1', channel: 'codex', rows: [{ role: 'assistant', text: 'hi' }] });
  assert.ok(file && fs.existsSync(file));
  assert.deepEqual(readTranscript({ dir, runId: 'run-1' }), [{ role: 'assistant', text: 'hi' }]);

  for (let i = 0; i < 5; i += 1) {
    writeTranscript({ dir, runId: `old-${i}`, channel: 'codex', rows: [{ role: 'meta', text: 'x' }] });
  }
  const removed = pruneTranscripts({ dir, keep: 2 });
  assert.equal(removed, 4);
  assert.equal(fs.readdirSync(dir).filter((name) => name.endsWith('.jsonl')).length, 2);
});

test('读回：不存在的运行返回 null，非法 runId 被拒', () => {
  const dir = tempDir();
  assert.equal(readTranscript({ dir, runId: 'nope' }), null);
  assert.equal(readTranscript({ dir, runId: '../../etc/passwd' }), null);
});
