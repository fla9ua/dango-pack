// install / uninstall / validate で共有する定義と処理(依存ゼロ)。

import { lstatSync, readlinkSync, realpathSync, existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, basename, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

// 役の区別はここだけに書く。どちらにも無いスキルがあると validate.mjs が失敗する。
export const EXPERTS = ['dango-review', 'dango-legal', 'dango-seo', 'dango-spec', 'dango-pr', 'dango-incident'];
export const COORDINATORS = ['dango-run', 'dango-plan', 'dango-ship'];
export const ALL_SKILLS = [...EXPERTS, ...COORDINATORS];

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const skillsDir = join(repoRoot, 'skills');
export const target = join(homedir(), '.claude', 'skills');
export const claudeMd = join(homedir(), '.claude', 'CLAUDE.md');

const START = '<!-- dango-pack:start -->';
const END = '<!-- dango-pack:end -->';

function tryRealpath(path) {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

function isDangoPack(root) {
  try {
    return JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name === 'dango-pack';
  } catch {
    return false;
  }
}

// ~/.claude/skills/<name> にいま何があるか。
//   none   何も無い
//   ours   このリポジトリを指すリンク
//   clone  別の場所の dango-pack を指すリンク
//   stale  リンク切れの、skills/<name> を指していたリンク(clone の移動・削除など)
//   other  利用者のフォルダ・ファイル・その他のリンク(触らない)
export function inspect(name) {
  const dest = join(target, name);
  const stat = lstatSync(dest, { throwIfNoEntry: false });
  if (!stat) return { name, dest, kind: 'none' };
  if (!stat.isSymbolicLink()) return { name, dest, kind: 'other' };

  const link = resolve(dirname(dest), readlinkSync(dest));
  const src = join(skillsDir, name);
  const real = tryRealpath(dest);
  const looksLikeSkill = (p) => basename(p) === name && basename(dirname(p)) === 'skills';

  let kind = 'other';
  if (real ? real === tryRealpath(src) : link === src) kind = 'ours';
  else if (!existsSync(dest)) kind = looksLikeSkill(link) ? 'stale' : 'other';
  else if (looksLikeSkill(real) && isDangoPack(dirname(dirname(real)))) kind = 'clone';
  return { name, dest, kind, link };
}

// dango-pack の役として実際に使える状態のもの。役割ガイドはこれに合わせる。
export function linkedSkills() {
  return ALL_SKILLS.filter((name) => ['ours', 'clone'].includes(inspect(name).kind));
}

// `- ` で始まる行は、挙げているスキルがどれも入っていなければ行ごと落とす。
// 地の文の [[dango-x|…]] は、dango-x が入っているときだけ … を残す。
export function renderGuide(template, linked) {
  return template
    .trim()
    .replace(/\[\[(dango-[a-z-]+)\|([\s\S]*?)\]\]/g, (_, name, text) => (linked.includes(name) ? text : ''))
    .split('\n')
    .filter((line) => {
      if (!line.startsWith('- ')) return true;
      const mentioned = [...line.matchAll(/`(dango-[a-z-]+)`/g)].map((m) => m[1]);
      return mentioned.length === 0 || mentioned.some((name) => linked.includes(name));
    })
    .join('\n');
}

// マーカーの位置を返す。組になっていなければ error(推測で消さないため)。
function findBlock(md) {
  const starts = md.split(START).length - 1;
  const ends = md.split(END).length - 1;
  if (starts === 0 && ends === 0) return null;
  const from = md.indexOf(START);
  const end = md.indexOf(END);
  if (starts !== 1 || ends !== 1 || end < from) {
    return {
      error: `マーカーが壊れています(${START} が ${starts} 個、${END} が ${ends} 個${starts === 1 && ends === 1 ? '、順序が逆' : ''})`,
    };
  }
  return { from, to: end + END.length };
}

// ~/.claude/CLAUDE.md の役割ガイドを、linked に合わせて書き換える。
// linked が空ならブロックを外す。add が false なら、ブロックが無いときは足さない。
// マーカーの外側のバイト列を変えないため、latin1(1バイト=1文字)のまま扱う。
export function updateGuide(linked, { add }) {
  const exists = existsSync(claudeMd);
  const md = exists ? readFileSync(claudeMd, 'latin1') : '';
  const found = findBlock(md);
  if (found?.error) {
    console.error(`\nCLAUDE.md は書き換えていません: ${found.error}`);
    console.error(`  ${claudeMd} のマーカーを直すか両方消してから、もう一度実行してください。`);
    return false;
  }

  let next = md;
  if (linked.length) {
    const section = renderGuide(readFileSync(join(repoRoot, 'templates', 'claude-md-section.md'), 'utf8'), linked);
    const block = Buffer.from(`${START}\n${section}\n${END}`, 'utf8').toString('latin1');
    if (found) next = md.slice(0, found.from) + block + md.slice(found.to);
    else if (add) next = md + (md === '' ? '' : md.endsWith('\n') ? '\n' : '\n\n') + block + '\n';
  } else if (found) {
    let before = md.slice(0, found.from);
    const after = md.slice(found.to).replace(/^\r?\n/, '');
    // 追記したときに足した空行も戻す。
    if (after === '' && before.endsWith('\n\n')) before = before.slice(0, -1);
    next = before + after;
  }

  if (next === md) return true;
  mkdirSync(dirname(claudeMd), { recursive: true });
  writeFileSync(claudeMd, next, 'latin1');
  console.log(linked.length ? `updated: ${claudeMd}(役割ガイドを更新)` : 'removed: CLAUDE.md の役割ガイドを除去');
  return true;
}

// --only=a,b / --only a,b と、flags に挙げた引数だけを受け付ける。
export function parseArgs(argv, flags = []) {
  const fail = (message) => {
    console.error(message);
    console.error(`選べるスキル: ${ALL_SKILLS.join(', ')}`);
    process.exit(1);
  };
  const result = { only: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (flags.includes(arg)) {
      result[arg.slice(2)] = true;
    } else if (arg === '--only' || arg.startsWith('--only=')) {
      const value = arg === '--only' ? argv[++i] : arg.slice('--only='.length);
      const names = (value ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!names.length) fail('--only にスキル名がありません。');
      result.only = [...new Set([...(result.only ?? []), ...names])];
    } else {
      fail(`未知の引数: ${arg}`);
    }
  }
  const invalid = (result.only ?? []).filter((n) => !ALL_SKILLS.includes(n));
  if (invalid.length) fail(`未知のスキル名: ${invalid.join(', ')}`);
  return result;
}
