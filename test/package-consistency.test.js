/**
 * 发布一致性守卫：包名与 bundle patch 必须一致，避免「装上了但插件行没挂上」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { PACKAGE_NAME } from '../lib/config.js';

const read = (relative) => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const pkg = JSON.parse(read('../package.json'));

test('package.json 的 name 与 config.js 的 PACKAGE_NAME 一致', () => {
  assert.equal(PACKAGE_NAME, pkg.name);
});

test('cordis.patch.yml 的 insert 名与包名一致，且只使用官方工具行', () => {
  const patch = read('../cordis.patch.yml');
  assert.ok(patch.includes(`name: '${pkg.name}'`), 'cordis.patch.yml 应以 name 插入插件本体');
  assert.ok(patch.includes("@deepseek-ai/dsh-tool-subagent"), '工具行应复用官方 dsh-tool-subagent');
  assert.ok(patch.includes('toolName: subagent_native_codex'));
  assert.ok(patch.includes('toolName: subagent_native_claude'));
  assert.equal(/dsh-client|client\.js/.test(patch), false, '1.0 不再带自定义客户端');
});

test('发布包不应声明 private，必须带 engines.dsh，且不再带 client 入口', () => {
  assert.notEqual(pkg.private, true, '发布前要能 npm publish');
  assert.ok(pkg.engines?.dsh, 'engines.dsh 决定社区目录的兼容性判定');
  assert.ok(pkg.license, '必须声明 license');
  assert.ok(pkg.repository?.url, '社区目录用 repository 生成条目链接');
  assert.equal(pkg.dsh?.client, undefined, '纯适配器不注册客户端');
  assert.equal(pkg.exports?.['./client'], undefined);
  assert.equal(pkg.peerDependencies, undefined, 'provider 只用官方运行时服务，不直接 import DSH 包');
});
