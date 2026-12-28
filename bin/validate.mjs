#!/usr/bin/env node
// スキルとリポジトリ構成の検証(依存ゼロ)。
// - 各 skills/*/SKILL.md の frontmatter(name/description/allowed-tools)
// - name がディレクトリ名と一致するか
// - 本文が参照する sections/*.md が実在するか
// - lib.mjs の専門家/進行役のどちらか一方に、全スキルが載っているか
// - プラグイン定義(.claude-plugin/marketplace.json)が、役の区別と版に合っているか
// 失敗があれば非ゼロで終了(CI で利用)。

import { readFileSync, readdirSync, existsSync, lstatSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_SKILLS, EXPERTS, COORDINATORS } from "./lib.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const skillsDir = join(repoRoot, "skills");
const errors = [];

for (const name of readdirSync(skillsDir)) {
  const dir = join(skillsDir, name);
  if (!lstatSync(dir).isDirectory()) continue;
  const listed = ALL_SKILLS.filter((n) => n === name).length;
  if (listed !== 1)
    errors.push(`${name}: bin/lib.mjs の EXPERTS / COORDINATORS のどちらか一方に書いてください`);
  const skillPath = join(dir, "SKILL.md");
  if (!existsSync(skillPath)) {
    errors.push(`${name}: SKILL.md がありません`);
    continue;
  }
  const text = readFileSync(skillPath, "utf8");

  // frontmatter(先頭の --- ... --- ブロック)
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  if (!fm) {
    errors.push(`${name}: frontmatter(--- ブロック)がありません`);
    continue;
  }
  const front = fm[1];
  const nameLine = front.match(/^name:\s*(\S+)/m);
  if (!nameLine) errors.push(`${name}: frontmatter に name がありません`);
  else if (nameLine[1] !== name)
    errors.push(`${name}: name "${nameLine[1]}" がディレクトリ名と不一致`);
  if (!/^description:\s*\S/m.test(front))
    errors.push(`${name}: frontmatter に description がありません`);
  if (!/^allowed-tools:/m.test(front))
    errors.push(`${name}: frontmatter に allowed-tools がありません`);

  // sections 参照切れ
  const refs = [...text.matchAll(/sections\/([\w-]+\.md)/g)].map((m) => m[1]);
  for (const ref of new Set(refs)) {
    if (!existsSync(join(dir, "sections", ref)))
      errors.push(`${name}: 参照先 sections/${ref} が存在しません`);
  }

  // templates 参照切れ(スキルは個別リンクされるため、実行時に使う雛形は
  // スキル内に無いと解決できない)
  const tpl = [...text.matchAll(/templates\/([\w-]+\.md)/g)].map((m) => m[1]);
  for (const ref of new Set(tpl)) {
    if (!existsSync(join(dir, "templates", ref)))
      errors.push(`${name}: 参照先 templates/${ref} が存在しません`);
  }
}

for (const name of ALL_SKILLS) {
  if (!existsSync(join(skillsDir, name)))
    errors.push(`${name}: bin/lib.mjs にありますが skills/ にありません`);
}

checkPlugins();

// プラグインの定義は marketplace.json だけに置く。2つのプラグインがリポジトリ直下を
// 共有するので、plugin.json を置くと両方がそれを読み、名前が混ざる。
function checkPlugins() {
  const file = ".claude-plugin/marketplace.json";
  if (existsSync(join(repoRoot, ".claude-plugin", "plugin.json")))
    errors.push(".claude-plugin/plugin.json は置かないでください(定義は marketplace.json に書きます)");
  if (existsSync(join(repoRoot, "agents")))
    errors.push("agents/ は両方のプラグインに読まれます。reviewers/ に置いて marketplace.json の agents に足してください");

  let plugins, version;
  try {
    ({ plugins } = JSON.parse(readFileSync(join(repoRoot, file), "utf8")));
    ({ version } = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")));
    if (!Array.isArray(plugins)) throw new Error("plugins がありません");
  } catch (e) {
    errors.push(`${file} か package.json を読めません: ${e.message}`);
    return;
  }

  const reviewersDir = join(repoRoot, "reviewers");
  const reviewers = existsSync(reviewersDir)
    ? readdirSync(reviewersDir).filter((n) => n.endsWith(".md")).map((n) => `./reviewers/${n}`)
    : [];
  const expected = {
    "dango-pack": { skills: EXPERTS, agents: reviewers },
    "dango-pack-lead": { skills: COORDINATORS, agents: [] },
  };
  const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

  if (!same(plugins.map((p) => p.name), Object.keys(expected)))
    errors.push(`${file}: プラグインは ${Object.keys(expected).join(" と ")} の2つにしてください`);
  for (const plugin of plugins) {
    const want = expected[plugin.name];
    if (!want) continue;
    const at = `${file} の ${plugin.name}`;
    if (plugin.source !== "./") errors.push(`${at}: source は "./" にしてください`);
    if (plugin.version !== version)
      errors.push(`${at}: version "${plugin.version}" が package.json の "${version}" と違います`);
    if (!same(plugin.skills ?? [], want.skills.map((n) => `./skills/${n}`)))
      errors.push(`${at}: skills が bin/lib.mjs の区別と違います(${want.skills.join(", ")})`);
    if (!same(plugin.agents ?? [], want.agents))
      errors.push(`${at}: agents は [${want.agents.join(", ")}] にしてください`);
  }
}

if (errors.length) {
  console.error("✗ 検証失敗:");
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}
const count = readdirSync(skillsDir).filter((n) =>
  lstatSync(join(skillsDir, n)).isDirectory()
).length;
console.log(`✓ 検証OK(${count} 役割)`);
