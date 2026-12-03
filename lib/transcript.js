/**
 * 运行记录回放：把 CLI 事件流归一化成「对话式」记录，落盘到本地，供设置页回看。
 *
 * 为什么要自己转写：外部 CLI 子代理没有 DSH 会话，官方那套「轨迹/记忆」拿不到。
 * CLI 自己的 JSONL 不能用（格式随版本变），所以只存**我们已经解析过的事件**，
 * 再归一化成稳定结构，版本升级时只需要改这里的适配。
 *
 * 隐私：记录里可能包含代码片段与路径，只落在本机 profile 目录，不上传。
 */
import fs from 'node:fs';
import path from 'node:path';

const MAX_TEXT = 6000;
const MAX_EVENTS = 400;

const clip = (value) => {
  const text = String(value ?? '');
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…（截断，共 ${text.length} 字符）` : text;
};

/** codex 事件 → 统一行 */
function normalizeCodex(events) {
  const rows = [];
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    if (event.type === 'thread.started') {
      rows.push({ role: 'meta', text: `会话开始（thread ${event.thread_id ?? '?'}）` });
      continue;
    }
    if (event.type === 'turn.started') continue;
    if (event.type === 'item.completed') {
      const item = event.item ?? {};
      if (item.type === 'agent_message' && item.text) {
        rows.push({ role: 'assistant', text: clip(item.text) });
      } else if (item.type === 'command_execution' || item.command) {
        const command = Array.isArray(item.command) ? item.command.join(' ') : item.command;
        const output = item.aggregated_output ?? item.output ?? '';
        rows.push({ role: 'tool', text: clip(`$ ${command ?? ''}${output ? `\n${output}` : ''}`) });
      } else if (item.type === 'reasoning' && item.text) {
        rows.push({ role: 'thinking', text: clip(item.text) });
      }
      continue;
    }
    if (event.type === 'turn.completed') {
      const usage = event.usage ?? {};
      rows.push({
        role: 'meta',
        text: `完成（in ${usage.input_tokens ?? 0} / cached ${usage.cached_input_tokens ?? 0} / out ${usage.output_tokens ?? 0}）`,
      });
      continue;
    }
    if (event.type === 'turn.failed' || event.type === 'error' || event.type === 'stream.error') {
      rows.push({ role: 'meta', text: `失败：${clip(JSON.stringify(event.error ?? event).slice(0, 500))}` });
    }
  }
  return rows;
}

/** claude 事件 → 统一行 */
function normalizeClaude(events) {
  const rows = [];
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    if (event.type === 'system') {
      if (event.subtype === 'init') rows.push({ role: 'meta', text: `会话开始（session ${event.session_id ?? '?'}）` });
      continue;
    }
    if (event.type === 'assistant' || event.type === 'user') {
      const content = event.message?.content;
      if (typeof content === 'string') {
        rows.push({ role: event.type === 'assistant' ? 'assistant' : 'user', text: clip(content) });
        continue;
      }
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        if (!block || typeof block !== 'object') continue;
        if (block.type === 'text' && block.text) {
          rows.push({ role: event.type === 'assistant' ? 'assistant' : 'user', text: clip(block.text) });
        } else if (block.type === 'thinking' && block.thinking) {
          rows.push({ role: 'thinking', text: clip(block.thinking) });
        } else if (block.type === 'tool_use') {
          rows.push({ role: 'tool', text: clip(`${block.name ?? 'tool'} ${JSON.stringify(block.input ?? {}).slice(0, 1000)}`) });
        } else if (block.type === 'tool_result') {
          const body = typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? '');
          rows.push({ role: 'tool', text: clip(body) });
        }
      }
      continue;
    }
    if (event.type === 'result') {
      const usage = event.usage ?? {};
      rows.push({
        role: 'meta',
        text: `${event.is_error ? '失败' : '完成'}（in ${usage.input_tokens ?? 0} / cache ${usage.cache_read_input_tokens ?? 0} / out ${usage.output_tokens ?? 0}）`,
      });
    }
  }
  return rows;
}

/** 统一入口：channel + 事件 → 归一化行（带长度与条数上限） */
export function normalizeTranscript(channel, events) {
  const list = Array.isArray(events) ? events.slice(0, MAX_EVENTS) : [];
  const rows = channel === 'claude' ? normalizeClaude(list) : normalizeCodex(list);
  return rows.slice(0, MAX_EVENTS);
}

/** 写一份运行记录；返回文件路径（失败返回 null，不影响主流程）。 */
export function writeTranscript({ dir, runId, channel, rows }) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${runId}.jsonl`);
    const body = rows.map((row) => JSON.stringify(row)).join('\n');
    fs.writeFileSync(file, body.length ? `${body}\n` : '', 'utf8');
    return file;
  } catch {
    return null;
  }
}

/** 读回一份记录；不存在返回 null。 */
export function readTranscript({ dir, runId }) {
  if (!runId || /[^0-9a-zA-Z-]/.test(runId)) return null;
  try {
    const file = path.join(dir, `${runId}.jsonl`);
    const text = fs.readFileSync(file, 'utf8');
    const rows = [];
    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const row = JSON.parse(trimmed);
        if (row && typeof row === 'object') rows.push(row);
      } catch {
        /* 坏行跳过 */
      }
    }
    return rows;
  } catch {
    return null;
  }
}

/** 只保留最近 keep 份记录。 */
export function pruneTranscripts({ dir, keep = 300 }) {
  try {
    const files = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith('.jsonl'))
      .map((name) => ({ name, at: fs.statSync(path.join(dir, name)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
    let removed = 0;
    for (const file of files.slice(keep)) {
      try {
        fs.rmSync(path.join(dir, file.name), { force: true });
        removed += 1;
      } catch {
        /* 忽略 */
      }
    }
    return removed;
  } catch {
    return 0;
  }
}
