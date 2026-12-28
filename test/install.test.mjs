import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, readlinkSync, symlinkSync,
  lstatSync, existsSync, cpSync, readdirSync, realpathSync,
} from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { EXPERTS, COORDINATORS, ALL_SKILLS, renderGuide } from '../bin/lib.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const template = readFileSync(join(repo, 'templates', 'claude-md-section.md'), 'utf8');

function tmp(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dango-test-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function setup(t) {
  const home = tmp(t);
  const skills = join(home, '.claude', 'skills');
  const md = join(home, '.claude', 'CLAUDE.md');
  mkdirSync(skills, { recursive: true });
  const run = (script, args = [], root = repo) =>
    spawnSync(process.execPath, [join(root, 'bin', `${script}.mjs`), ...args], {
      env: { ...process.env, HOME: home, USERPROFILE: home },
      encoding: 'utf8',
      input: '',
    });
  const links = () => readdirSync(skills).filter((n) => lstatSync(join(skills, n)).isSymbolicLink()).sort();
  const guide = () => [...new Set(readFileSync(md, 'utf8').match(/dango-(?!pack|state)[a-z]+/g) ?? [])].sort();
  return { home, skills, md, run, links, guide };
}

function copyRepo(t) {
  const dir = tmp(t);
  for (const entry of ['bin', 'skills', 'templates', 'package.json']) {
    cpSync(join(repo, entry), join(dir, entry), { recursive: true });
  }
  return dir;
}

test('指定なしでは専門家の役だけが入り、ガイドもそれに合う', (t) => {
  const { run, links, guide } = setup(t);
  assert.equal(run('install').status, 0);
  assert.deepEqual(links(), [...EXPERTS].sort());
  assert.deepEqual(guide(), [...EXPERTS].sort());
});

test('--all で全役が入る', (t) => {
  const { run, links, guide } = setup(t);
  assert.equal(run('install', ['--all']).status, 0);
  assert.deepEqual(links(), [...ALL_SKILLS].sort());
  assert.deepEqual(guide(), [...ALL_SKILLS].sort());
});

test('--only は追加で、導入済みの進行役は入れ直しても残る', (t) => {
  const { run, links, guide } = setup(t);
  run('install', ['--only=dango-run']);
  run('install', ['--only', 'dango-seo']);
  assert.deepEqual(links(), ['dango-run', 'dango-seo']);
  assert.deepEqual(guide(), ['dango-run', 'dango-seo']);
  assert.equal(run('install').status, 0);
  assert.deepEqual(links(), [...EXPERTS, 'dango-run'].sort());
  assert.deepEqual(guide(), [...EXPERTS, 'dango-run'].sort());
});

test('役割ガイドに、入っていないスキルの名前が残らない', () => {
  const subsets = [...ALL_SKILLS.map((n) => [n]), EXPERTS, COORDINATORS, ALL_SKILLS];
  for (const linked of subsets) {
    const text = renderGuide(template, linked);
    const names = text.match(/dango-(?!pack|state)[a-z]+/g) ?? [];
    assert.deepEqual(names.filter((n) => !linked.includes(n)), [], linked.join());
    assert.doesNotMatch(text, /\[\[|\]\]/);
  }
});

test('同名のフォルダ・ファイル・別の場所へのリンクは消さずに飛ばす', (t) => {
  const { home, skills, run, guide } = setup(t);
  mkdirSync(join(skills, 'dango-review'));
  writeFileSync(join(skills, 'dango-review', 'SKILL.md'), '自作');
  writeFileSync(join(skills, 'dango-legal'), '自作');
  mkdirSync(join(home, 'mine'));
  symlinkSync(join(home, 'mine'), join(skills, 'dango-seo'), 'dir');
  symlinkSync(join(home, 'gone'), join(skills, 'dango-spec'), 'dir');

  const res = run('install');
  assert.equal(res.status, 1);
  for (const name of ['dango-review', 'dango-legal', 'dango-seo', 'dango-spec']) {
    assert.match(res.stderr, new RegExp(name));
  }
  assert.equal(readFileSync(join(skills, 'dango-review', 'SKILL.md'), 'utf8'), '自作');
  assert.equal(readFileSync(join(skills, 'dango-legal'), 'utf8'), '自作');
  assert.equal(readlinkSync(join(skills, 'dango-seo')), join(home, 'mine'));
  assert.equal(readlinkSync(join(skills, 'dango-spec')), join(home, 'gone'));
  assert.deepEqual(guide(), ['dango-incident', 'dango-pr']);

  run('uninstall');
  assert.ok(existsSync(join(skills, 'dango-review', 'SKILL.md')));
  assert.ok(existsSync(join(skills, 'dango-seo')));
});

test('別の clone へのリンクは置き換えず、移動して切れたリンクは張り直す', (t) => {
  const { skills, run, links, guide } = setup(t);
  const other = copyRepo(t);
  assert.equal(run('install', ['--only=dango-run'], other).status, 0);

  assert.equal(run('install').status, 0);
  assert.equal(run('install', ['--only=dango-run']).status, 1);
  assert.equal(readlinkSync(join(skills, 'dango-run')), join(other, 'skills', 'dango-run'));
  assert.ok(guide().includes('dango-run'));
  run('uninstall');
  assert.deepEqual(links(), ['dango-run']);

  rmSync(other, { recursive: true, force: true });
  assert.equal(run('install').status, 0);
  assert.equal(readlinkSync(join(skills, 'dango-run')), join(repo, 'skills', 'dango-run'));
});

test('隣の似た名前のパスを指すリンクは外さない', (t) => {
  const { skills, run, links } = setup(t);
  const sibling = join(repo, 'skills-old', 'dango-run');
  symlinkSync(sibling, join(skills, 'dango-pr'), 'dir');
  run('uninstall');
  assert.deepEqual(links(), ['dango-pr']);
});

test('uninstall --only は指定した役だけ外し、ガイドを合わせる', (t) => {
  const { run, links, guide } = setup(t);
  run('install', ['--all']);
  assert.equal(run('uninstall', ['--only=dango-run,dango-plan,dango-ship']).status, 0);
  assert.deepEqual(links(), [...EXPERTS].sort());
  assert.deepEqual(guide(), [...EXPERTS].sort());
});

test('引数の誤りでは何も変えない', (t) => {
  const { run, links } = setup(t);
  run('install');
  for (const args of [['--only='], ['--only'], ['--onyl=dango-pr'], ['--only=dango-nope']]) {
    assert.equal(run('uninstall', args).status, 1, args.join());
  }
  assert.equal(links().length, EXPERTS.length);
});

test('CLAUDE.md のマーカーの外側は変わらない', (t) => {
  const { md, run } = setup(t);
  // `$&` などの並びと、UTF-8 でないバイト(0x93 0xfa)を含める
  const before = Buffer.concat([Buffer.from('\n\n# 自分の指示 $& $1  \r\n'), Buffer.from([0x93, 0xfa, 0x0a])]);
  writeFileSync(md, before);
  run('install');
  run('install', ['--all']);
  assert.ok(readFileSync(md).subarray(0, before.length).equals(before));
  run('uninstall');
  assert.ok(readFileSync(md).equals(before));

  const around = ['前 $$\n\n\n', '\n\n\n後 $\' \n\n'];
  writeFileSync(md, `${around[0]}<!-- dango-pack:start -->\n古い\n<!-- dango-pack:end -->${around[1]}`);
  run('install');
  const after = readFileSync(md, 'utf8');
  assert.ok(after.startsWith(`${around[0]}<!-- dango-pack:start -->`));
  assert.ok(after.endsWith(`<!-- dango-pack:end -->${around[1]}`));
  assert.doesNotMatch(after, /古い/);
});

test('マーカーが壊れているときは書き換えない', (t) => {
  const { md, run } = setup(t);
  const [start, end] = ['<!-- dango-pack:start -->', '<!-- dango-pack:end -->'];
  for (const broken of [`a\n${start}\nb\n`, `a\n${end}\n`, `${end}\n${start}\n`, `${start}\n${start}\n${end}\n`]) {
    writeFileSync(md, broken);
    for (const script of ['install', 'uninstall']) {
      const res = run(script);
      assert.equal(res.status, 1, script);
      assert.match(res.stderr, /マーカー/);
      assert.equal(readFileSync(md, 'utf8'), broken);
    }
  }
});

test('専門家にも進行役にも無いスキルがあると validate が失敗する', (t) => {
  const copy = copyRepo(t);
  cpSync(join(copy, 'skills', 'dango-pr'), join(copy, 'skills', 'dango-new'), { recursive: true });
  const res = spawnSync(process.execPath, [join(copy, 'bin', 'validate.mjs')], { encoding: 'utf8' });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /dango-new: bin\/lib\.mjs/);
});
