#!/usr/bin/env node
// install.mjs の逆操作。~/.claude/skills/ に張った dango-pack のリンクだけを外す。
// dango-pack 本体や成果物(~/.dango-pack/)は消さない。
//
//   node bin/uninstall.mjs                  全部外し、役割ガイドも除去
//   node bin/uninstall.mjs --only=dango-run 指定したスキルだけ外し、役割ガイドを合わせる

import { rmSync } from 'node:fs';
import { ALL_SKILLS, inspect, linkedSkills, updateGuide, parseArgs } from './lib.mjs';

const { only } = parseArgs(process.argv.slice(2));
let removed = 0;

for (const name of only ?? ALL_SKILLS) {
  const { dest, kind, link } = inspect(name);
  // このリポジトリを指すリンクと、リンク切れの dango-pack リンクだけを外す(誤削除防止)
  if (kind === 'ours' || kind === 'stale') {
    rmSync(dest);
    console.log(`unlinked: ${name}${kind === 'stale' ? `(リンク切れ。元のリンク先: ${link})` : ''}`);
    removed++;
  } else if (kind !== 'none') {
    console.log(`残しました: ${name}(このリポジトリへのリンクではありません: ${dest})`);
  }
}

if (!updateGuide(only ? linkedSkills() : [], { add: false })) process.exitCode = 1;
else console.log(removed ? '\n完了。Claude Code を再読込してください。' : '外す対象の dango-pack のリンクは見つかりませんでした。');
