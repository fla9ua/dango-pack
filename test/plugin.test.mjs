import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, cpSync, symlinkSync, realpathSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function tmp(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dango-test-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// リポジトリの写しに手を加えて validate.mjs を走らせる。
function validate(t, change = () => {}) {
  const root = tmp(t);
  for (const name of ['.claude-plugin', 'bin', 'skills', 'reviewers', 'package.json']) {
    cpSync(join(repo, name), join(root, name), { recursive: true });
  }
  change(root);
  return spawnSync(process.execPath, [join(root, 'bin', 'validate.mjs')], { encoding: 'utf8' });
}

function editJson(file, change) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  change(data);
  writeFileSync(file, JSON.stringify(data, null, 2));
}

const editMarketplace = (change) => (root) => editJson(join(root, '.claude-plugin', 'marketplace.json'), change);

function fails(result, pattern) {
  assert.equal(result.status, 1, result.stdout);
  assert.match(result.stderr, pattern);
}

test('いまの定義は検証を通る', (t) => {
  const result = validate(t);
  assert.equal(result.status, 0, result.stderr);
});

test('役の区別とずれたら落ちる', (t) => {
  fails(validate(t, editMarketplace((m) => m.plugins[0].skills.pop())), /dango-pack: skills/);
  fails(validate(t, editMarketplace((m) => {
    m.plugins[0].skills.push(m.plugins[1].skills.pop());
  })), /dango-pack-lead: skills/);
});

test('版がずれたら落ちる', (t) => {
  for (const i of [0, 1]) {
    fails(validate(t, editMarketplace((m) => { m.plugins[i].version = '9.9.9'; })), /version "9\.9\.9"/);
  }
  fails(validate(t, (root) => editJson(join(root, 'package.json'), (p) => { p.version = '9.9.9'; })), /version/);
});

test('plugin.json、agents/、一覧に無いサブエージェントがあると落ちる', (t) => {
  fails(validate(t, (root) => writeFileSync(join(root, '.claude-plugin', 'plugin.json'), '{}')), /plugin\.json/);
  fails(validate(t, (root) => mkdirSync(join(root, 'agents'))), /agents\//);
  fails(validate(t, (root) => writeFileSync(join(root, 'reviewers', 'new.md'), '')), /new\.md/);
});

// SKILL.md に書いた探し方が、リンク経由でもリポジトリの bin/ に届くこと。
test('記録スクリプトを探すコマンドが、リンクしたスキルから動く', { skip: process.platform === 'win32' }, (t) => {
  const dir = tmp(t);
  const link = join(dir, 'skills', 'dango-review');
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(join(repo, 'skills', 'dango-review'), link, 'dir');
  const sh = (text, skillDir) => spawnSync('bash', ['-c', text.replaceAll('${CLAUDE_SKILL_DIR}', skillDir)], {
    cwd: dir, env: { ...process.env, HOME: dir }, encoding: 'utf8',
  });
  const body = (name) => readFileSync(join(repo, 'skills', name, 'SKILL.md'), 'utf8');

  const init = body('dango-review').match(/^> (state=.*)\n> (if .*)$/m);
  const found = sh(`${init[1]}\n${init[2]}`, link);
  assert.equal(found.status, 0, found.stderr);
  assert.match(found.stdout, /\.dango-pack/);

  const locate = body('dango-run').match(/^cd -P .*$/m)[0];
  assert.equal(sh(locate, link).stdout.trim(), repo);
  assert.equal(sh(locate, join(dir, 'nowhere', 'x')).stdout, '');
});
