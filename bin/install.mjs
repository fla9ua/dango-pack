#!/usr/bin/env node
// dango-pack のスキルを Claude Code が読む ~/.claude/skills/ にリンクする。
// シンボリックリンクなので、リポジトリを更新すれば即反映される。
//
//   node bin/install.mjs                  専門家の役を導入(TTYなら対話選択)
//   node bin/install.mjs --only=dango-run 指定したスキルを追加(ほかのリンクは外さない)
//   node bin/install.mjs --all            進行役も含めた全スキルを導入
//
// 同名のフォルダ・ファイル・別の場所へのリンクがあるときは、消さずに飛ばして終了コード 1。

import { symlinkSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import {
  EXPERTS, COORDINATORS, ALL_SKILLS, skillsDir, target,
  inspect, linkedSkills, updateGuide, parseArgs,
} from './lib.mjs';

// 指定が無いときに入れるもの。専門家と、すでに入れてある進行役。
function defaultSelection() {
  return [...EXPERTS, ...COORDINATORS.filter((n) => ['ours', 'stale'].includes(inspect(n).kind))];
}

async function promptSelection() {
  const notes = { ours: '(導入済み)', clone: '(別の dango-pack から導入済み)', other: '(同名の別物あり)' };
  const list = (names) => {
    for (const name of names) {
      console.log(`  ${ALL_SKILLS.indexOf(name) + 1}. ${name}${notes[inspect(name).kind] ?? ''}`);
    }
  };
  console.log('追加するスキルを選んでください(番号をカンマ区切り。all で全部)。');
  console.log('選ばなかったスキルの導入済みリンクは外しません。');
  console.log('\n専門家の役(標準):');
  list(EXPERTS);
  console.log('\n進行役(選んだ人だけ。Banto など別の進行役を使うなら不要):');
  list(COORDINATORS);
  console.log('\nEnter のみ: 専門家の役と、導入済みの進行役');
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question('> ')).trim();
  rl.close();
  if (!answer) return defaultSelection();
  if (answer === 'all') return ALL_SKILLS;
  const picked = answer.split(',').map((s) => s.trim()).filter(Boolean).map((tok) => ALL_SKILLS[Number(tok) - 1] ?? tok);
  return parseArgs([`--only=${picked.join(',')}`]).only;
}

const args = parseArgs(process.argv.slice(2), ['--all']);

let selected;
if (args.all) {
  selected = ALL_SKILLS;
} else if (args.only) {
  selected = args.only;
} else if (process.stdin.isTTY) {
  selected = await promptSelection();
} else {
  selected = defaultSelection();
  console.log('(非対話環境のため、専門家の役と導入済みの進行役を入れます。進行役も入れるなら --all か --only=<skill>)');
}

mkdirSync(target, { recursive: true });

const skipped = [];
for (const name of selected) {
  const current = inspect(name);
  const { dest, kind, link } = current;
  if (kind === 'other' || kind === 'clone') {
    skipped.push(current);
    continue;
  }
  if (kind === 'stale') console.log(`リンク切れを張り直します: ${name}(元のリンク先: ${link})`);
  // recursive を付けない。消すのはリンクだけ。
  if (kind !== 'none') rmSync(dest);
  symlinkSync(join(skillsDir, name), dest, 'dir');
  console.log(`linked: ${name} -> ${dest}`);
}

// 役割ガイドは、今回選んだものではなく、いま実際にリンクされているものに合わせる。
const linked = linkedSkills();
const guideOk = updateGuide(linked, { add: true });

console.log(`\nいま入っている役: ${linked.join(', ') || 'なし'}`);
console.log('外すには: node bin/uninstall.mjs --only=<skill>(指定なしで全部)');

if (skipped.length) {
  console.error('\n次のスキルは、同じ名前のものがあるため飛ばしました(何も消していません):');
  for (const { name, dest, kind, link } of skipped) {
    const what = kind === 'clone' ? `別の dango-pack へのリンク(${link})` : link ? `別の場所へのリンク(${link})` : '自分のフォルダまたはファイル';
    console.error(`  - ${name}: ${dest} は${what}`);
  }
  console.error('このリポジトリのものを入れるには、上のパスを ~/.claude/skills/ の外へ退避してから、次を実行してください:');
  console.error(`  node bin/install.mjs --only=${skipped.map((s) => s.name).join(',')}`);
}

if (skipped.length || !guideOk) process.exitCode = 1;
else console.log('\n完了。Claude Code を再読込してください。');
