#!/usr/bin/env node
// dango-pack のスキルを Claude Code が読む ~/.claude/skills/ にリンクする。
// シンボリックリンクなので、リポジトリを更新すれば即反映される。
//
//   node bin/install.mjs                          全スキルを導入(TTYなら対話選択)
//   node bin/install.mjs --only=dango-review,dango-seo   指定したスキルだけ導入
//   node bin/install.mjs --all                     対話をスキップして全スキルを導入

import { symlinkSync, mkdirSync, existsSync, lstatSync, rmSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const skillsDir = join(repoRoot, 'skills');
const target = join(homedir(), '.claude', 'skills');

const allSkills = readdirSync(skillsDir)
  .filter((name) => lstatSync(join(skillsDir, name)).isDirectory())
  .sort();

function parseOnlyFlag(argv) {
  for (const arg of argv) {
    const m = arg.match(/^--only=(.+)$/);
    if (m) return m[1].split(',').map((s) => s.trim()).filter(Boolean);
  }
  const idx = argv.indexOf('--only');
  if (idx !== -1 && argv[idx + 1]) {
    return argv[idx + 1].split(',').map((s) => s.trim()).filter(Boolean);
  }
  return null;
}

function validateNames(names) {
  const invalid = names.filter((n) => !allSkills.includes(n));
  if (invalid.length) {
    console.error(`未知のスキル名: ${invalid.join(', ')}`);
    console.error(`選べるスキル: ${allSkills.join(', ')}`);
    process.exit(1);
  }
}

async function promptSelection() {
  console.log('導入するスキルを選んでください(番号をカンマ区切り。Enterのみで全部):\n');
  allSkills.forEach((name, i) => console.log(`  ${i + 1}. ${name}`));
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question('\n> ')).trim();
  rl.close();
  if (!answer || answer === 'all') return allSkills;
  const picked = answer.split(',').map((s) => s.trim()).filter(Boolean).map((tok) => {
    const idx = Number(tok);
    return Number.isInteger(idx) && idx >= 1 && idx <= allSkills.length ? allSkills[idx - 1] : tok;
  });
  validateNames(picked);
  return [...new Set(picked)];
}

// bullet 行(`- \`dango-x\` ...`)に含まれるスキル名が選択外なら、その行だけ間引く。
// スキル名を含まない行(見出し・地の文)はそのまま残す。
function filterTemplate(text, selected) {
  return text
    .split('\n')
    .filter((line) => {
      if (!line.startsWith('- ')) return true;
      const mentioned = [...line.matchAll(/`(dango-[a-z]+)`/g)].map((m) => m[1]);
      if (mentioned.length === 0) return true;
      return mentioned.some((name) => selected.includes(name));
    })
    .join('\n');
}

const argv = process.argv.slice(2);
const onlyFlag = parseOnlyFlag(argv);

let selected;
if (onlyFlag) {
  validateNames(onlyFlag);
  selected = [...new Set(onlyFlag)];
} else if (argv.includes('--all')) {
  selected = allSkills;
} else if (process.stdin.isTTY) {
  selected = await promptSelection();
} else {
  selected = allSkills;
  console.log('(非対話環境のため全スキルを導入します。選びたい場合は --only=<skill1>,<skill2> を指定してください)');
}

mkdirSync(target, { recursive: true });

for (const name of selected) {
  const src = join(skillsDir, name);
  const dest = join(target, name);
  if (existsSync(dest) || lstatSync(dest, { throwIfNoEntry: false })) {
    rmSync(dest, { recursive: true, force: true });
  }
  symlinkSync(src, dest, 'dir');
  console.log(`linked: ${name} -> ${dest}`);
}

// 役割ガイドを ~/.claude/CLAUDE.md に注入(マーカー間を冪等に upsert)。
// 導入したスキルだけが役割ガイドに載るよう、選択外のスキルに言及する行は間引く。
const START = '<!-- dango-pack:start -->';
const END = '<!-- dango-pack:end -->';
const claudeMd = join(homedir(), '.claude', 'CLAUDE.md');
const section = filterTemplate(readFileSync(join(repoRoot, 'templates', 'claude-md-section.md'), 'utf8').trim(), selected);
const block = `${START}\n${section}\n${END}`;
let md = existsSync(claudeMd) ? readFileSync(claudeMd, 'utf8') : '';
const re = new RegExp(`${START}[\\s\\S]*?${END}`);
md = re.test(md) ? md.replace(re, block) : `${md.trimEnd()}\n\n${block}\n`;
mkdirSync(dirname(claudeMd), { recursive: true });
writeFileSync(claudeMd, md.replace(/^\n+/, ''));
console.log(`updated: ${claudeMd}(役割ガイドを注入)`);

console.log('\n完了。Claude Code を再読込してください。');
