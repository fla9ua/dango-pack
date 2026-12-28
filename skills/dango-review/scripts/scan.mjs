#!/usr/bin/env node
// dango-review の前処理: 機械的に分かる日本語の問題の「候補」を拾う(依存ゼロ、読み取りのみ)。
// このスキルは単体でリンク/コピーされるため、フォルダの外は import しない。
//
// 扱いの決めごと(test/scan.test.mjs で確認している):
// - コメント内は出さない(画面に出ないため)。件数だけ示す。
// - 正規表現と replace/split の第1引数は出さない(全角を直す側の処理のため)。件数だけ示す。
// - .md/.txt の行頭の全角スペースは字下げとみなして出さない。
// - 元号は名前があるだけでは出さず、変換の決め打ちらしい形に絞る。

import { execFileSync } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, extname, join, relative, resolve, sep, isAbsolute } from "node:path";

const USAGE = `使い方: node scan.mjs [--json] [--max=N] [ファイルやフォルダ...]
  引数がなければ git の変更ファイル(未追跡を含む)を調べます。
  --json    JSON で出力
  --max=N   種類ごとの表示上限(既定 50、0 で無制限)`;

const MAX_BYTES = 1024 * 1024;

const KINDS = {
  "zenkaku-alnum": "全角英数字",
  "hankaku-kana": "半角カナ",
  "kishu-izon": "機種依存文字",
  "zenkaku-space": "全角スペース",
  "wareki-hardcode": "元号の決め打ち",
};

const CHAR_PATTERNS = [
  ["zenkaku-alnum", /[０-９Ａ-Ｚａ-ｚ]+/g],
  ["hankaku-kana", /[｡-ﾟ]+/g],
  // 丸数字・ローマ数字・囲み文字・単位合字・元号合字・№℡
  ["kishu-izon", /[\u2460-\u24ff\u2160-\u217f\u3200-\u33ff\u2116\u2121]+/g],
  ["zenkaku-space", /\u3000+/g],
];
// 半角カナの記号(｡｢｣､･)だけの並びは、区切り文字の処理などが多いので出さない
const KANA_LETTER = /[ｦ-ﾟ]/;

const JS_EXT = ["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts"];
const C_EXT = ["java", "kt", "swift", "go", "php", "c", "cc", "cpp", "h", "cs", "rs", "dart", "scss", "less"];
const HASH_EXT = ["py", "rb", "yml", "yaml", "toml", "sh", "properties", "po"];
const MARKUP_EXT = ["html", "htm", "vue", "svelte", "astro", "erb", "ejs", "hbs", "liquid", "twig", "xml", "svg"];
const PROSE_EXT = ["md", "mdx", "txt"];
const DATA_EXT = ["json", "csv", "tsv", "sql", "arb", "strings"];
const TEXT_EXT = new Set([...JS_EXT, ...C_EXT, ...HASH_EXT, ...MARKUP_EXT, ...PROSE_EXT, ...DATA_EXT, "css", "sass"]);

const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".next", ".nuxt", ".svelte-kit", "coverage", "vendor"]);
const SECRET_DIRS = new Set([".ssh", ".aws", ".gnupg", "secrets", ".secrets"]);
const LOCK_FILE = /^(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|composer\.lock|Gemfile\.lock|Cargo\.lock|poetry\.lock|go\.sum)$|\.lock$/i;
const MINIFIED = /\.min\.(js|css)$/i;

function isSecretName(name) {
  const n = name.toLowerCase();
  if (/^\.env|\.env($|\.)|^\.(npmrc|netrc|pypirc|htpasswd)$|^id_(rsa|dsa|ecdsa|ed25519)/.test(n)) return true;
  if (/\.(pem|key|p12|pfx|jks|keystore|tfvars|tfstate)$/.test(n)) return true;
  // 設定ファイルは名前で判断する(SecretForm.tsx のような画面のコードは対象のまま)
  if (!/\.(json|ya?ml|toml|txt|properties|xml|csv|tsv)$/.test(n)) return false;
  return /secret|credential|service[-_.]?account|adminsdk|password|token\.|^appsettings|^database\.ya?ml$|\.local\./.test(n);
}

// ---- コメント・正規表現の範囲 ---------------------------------------------

const COMMENT = 1;
const REGEX = 2;

function maskCode(text, mask, start, end, { slash, hash, regex, template }) {
  const braces = []; // テンプレートリテラル内の ${ } の深さ
  let quote = "";
  let last = ""; // 直前の意味のある文字(正規表現の開始判定用)
  let word = "";
  for (let i = start; i < end; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) { quote = ""; last = "a"; }
      else if (quote === "`" && c === "$" && next === "{") { braces.push(0); quote = ""; last = "{"; i++; }
      else if (c === "\n" && quote !== "`") quote = "";
      continue;
    }
    let stop = -1;
    if (slash && c === "/" && next === "*") {
      const close = text.indexOf("*/", i + 2);
      stop = close < 0 || close + 2 > end ? end : close + 2;
    } else if ((slash === "line" && c === "/" && next === "/" && text[i - 1] !== ":") ||
               (hash && c === "#" && (i === start || /\s/.test(text[i - 1])))) {
      const nl = text.indexOf("\n", i);
      stop = nl < 0 || nl > end ? end : nl;
    }
    if (stop >= 0) { mask.fill(COMMENT, i, stop); i = stop - 1; continue; }
    if (regex && c === "/" && next !== ">" && (last === "" || "(,=:[!&|?{};+-*%>~^".includes(last) || word === "return")) {
      let inClass = false;
      let j = i + 1;
      for (; j < end && text[j] !== "\n"; j++) {
        if (text[j] === "\\") j++;
        else if (text[j] === "[") inClass = true;
        else if (text[j] === "]") inClass = false;
        else if (text[j] === "/" && !inClass) break;
      }
      if (text[j] === "/") { mask.fill(REGEX, i, j + 1); i = j; last = "a"; word = ""; continue; }
    }
    if (c === '"' || c === "'" || (template && c === "`")) { quote = c; word = ""; continue; }
    if (braces.length) {
      if (c === "{") braces[braces.length - 1]++;
      else if (c === "}") {
        if (braces[braces.length - 1] === 0) { braces.pop(); quote = "`"; continue; }
        braces[braces.length - 1]--;
      }
    }
    if (/\s/.test(c)) continue;
    word = /[A-Za-z]/.test(c) ? (/[A-Za-z]/.test(text[i - 1] ?? "") ? word + c : c) : "";
    last = c;
  }
}

function buildMask(text, ext) {
  const mask = new Uint8Array(text.length);
  const js = { slash: "line", regex: true, template: true };
  if (JS_EXT.includes(ext)) maskCode(text, mask, 0, text.length, js);
  else if (C_EXT.includes(ext)) maskCode(text, mask, 0, text.length, { slash: "line", template: ext === "go" });
  else if (ext === "css") maskCode(text, mask, 0, text.length, { slash: "block" });
  else if (HASH_EXT.includes(ext)) maskCode(text, mask, 0, text.length, { hash: true });
  else if (MARKUP_EXT.includes(ext) || PROSE_EXT.includes(ext)) {
    if (MARKUP_EXT.includes(ext)) {
      for (const m of text.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
        const from = m.index + m[0].indexOf(">") + 1;
        const opt = m[1].toLowerCase() === "script" ? js : { slash: "block" };
        maskCode(text, mask, from, from + m[2].length, opt);
      }
    }
    for (const m of text.matchAll(/<!--[\s\S]*?-->/g)) mask.fill(COMMENT, m.index, m.index + m[0].length);
  }
  return mask;
}

// 文字列で書いた正規表現の範囲指定([０-９] など)と、replace/split の第1引数
const CONVERSION_PATTERNS = [
  /\[\^?(?:\\.|[^\]\\\n])*?[０-９Ａ-Ｚａ-ｚ｡-ﾟ\u2460-\u24ff\u2160-\u217f]-[０-９Ａ-Ｚａ-ｚ｡-ﾟ\u2460-\u24ff\u2160-\u217f](?:\\.|[^\]\\\n])*\]/g,
  /\b(?:replace|replaceAll|split|preg_replace|str_replace)\(\s*(["'])(?:(?!\1)[^\\\n]){1,3}\1/g,
];

// ---- 元号 -------------------------------------------------------------------

const YEAR = String.raw`(?:year|yyyy|getFullYear\(\)|\by\b|\bnen\b|西暦|年)`;
const ERA_LITERAL = [
  /(["'`])(?:令和|平成|昭和|大正|明治)(?:元年)?\1/g,
  /(?:令和|平成|昭和|大正|明治)\$?\{/g,
];
const ERA_CALC = [
  new RegExp(`${YEAR}[\\w)\\]]{0,10}\\s*[-+]\\s*(?:2018|1988|1925)(?!\\d)`, "gi"),
  new RegExp(`(?<!\\d)(?:2018|1988|1925)\\s*\\+\\s*[\\w.]{0,20}${YEAR}`, "gi"),
  new RegExp(`${YEAR}\\s*(?:>=|<=|===|==|>|<)\\s*(?:2019|2018|1989|1926)(?!\\d)`, "gi"),
  /(?<!\d)(?:2019([-/])0?5\1(?:0?1)|1989([-/])0?1\2(?:0?8))(?!\d)|2019年\s*5月\s*1日|1989年\s*1月\s*8日/g,
  /\b[Dd]ate(?:Time)?\(\s*(?:2019\s*,\s*[45]\s*,\s*1|1989\s*,\s*[01]\s*,\s*8)\b/g,
];

// ---- 1ファイルの検査 ---------------------------------------------------------

function scanText(text, file, ext, found, ignored) {
  const mask = buildMask(text, ext);
  const conversions = [];
  if (!PROSE_EXT.includes(ext)) {
    for (const re of CONVERSION_PATTERNS)
      for (const m of text.matchAll(re)) conversions.push([m.index, m.index + m[0].length]);
  }
  const lineStarts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) lineStarts.push(i + 1);
  const position = (index) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return { line: lo + 1, column: [...text.slice(lineStarts[lo], index)].length + 1 };
  };
  const add = (kind, m) => {
    const i = m.index;
    if (mask[i] === COMMENT) ignored.comment++;
    else if (mask[i] === REGEX || conversions.some(([a, b]) => i >= a && i < b)) ignored.conversion++;
    else found.push({ file, ...position(i), kind, label: KINDS[kind], text: m[0] });
  };

  for (const [kind, re] of CHAR_PATTERNS) {
    for (const m of text.matchAll(re)) {
      if (kind === "hankaku-kana" && !KANA_LETTER.test(m[0])) continue;
      if (kind === "zenkaku-space" && PROSE_EXT.includes(ext) &&
          /^[ \t>]*$/.test(text.slice(text.lastIndexOf("\n", m.index - 1) + 1, m.index))) continue;
      add(kind, m);
    }
  }

  // 西暦との変換や日付の決め打ちはコードだけ。HTML や JSON の本文では普通の記述になる
  const code = [JS_EXT, C_EXT, HASH_EXT].some((l) => l.includes(ext)) || ["vue", "svelte", "astro", "erb"].includes(ext);
  if (code || MARKUP_EXT.includes(ext) || ext === "json") {
    const patterns = code ? [...ERA_LITERAL, ...ERA_CALC] : ERA_LITERAL;
    const lines = new Set();
    for (const re of patterns) {
      for (const m of text.matchAll(re)) {
        const { line } = position(m.index);
        if (lines.has(line)) continue;
        if (!mask[m.index]) lines.add(line);
        add("wareki-hardcode", m);
      }
    }
  }
}

// ---- 対象ファイルの収集 ------------------------------------------------------

const inside = (root, path) => {
  const rel = relative(root, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + sep);
};

function createCollector(skipped) {
  const files = new Map(); // 実パス → 表示名
  const skip = (reason) => { skipped[reason] = (skipped[reason] ?? 0) + 1; };

  // root より下の部分にあるフォルダ名で除外する(root の外側の名前は見ない)
  function excluded(dirs) {
    if (dirs.some((d) => SECRET_DIRS.has(d))) return "認証情報を含みうる";
    if (dirs.some((d) => SKIP_DIRS.has(d))) return "除外フォルダ";
    return null;
  }

  function addFile(path, stat, root) {
    const name = basename(path);
    if (isSecretName(name)) return skip("認証情報を含みうる");
    if (LOCK_FILE.test(name) || MINIFIED.test(name)) return skip("ロック・圧縮済み");
    if (!TEXT_EXT.has(extname(name).slice(1).toLowerCase())) return skip("対象外の拡張子・バイナリ");
    if (stat.size > MAX_BYTES) return skip("1MB超");
    const real = realpathSync(path);
    if (!inside(root, real)) return skip("対象の外を指すリンク");
    files.set(real, relative(process.cwd(), path) || name);
  }

  function walk(dir, root) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return skip("読めない");
    }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = join(dir, e.name);
      if (e.isSymbolicLink()) skip("シンボリックリンク");
      else if (e.isDirectory()) {
        const reason = excluded([e.name]);
        if (reason) skip(reason);
        else walk(path, root);
      } else if (e.isFile()) {
        try {
          addFile(path, lstatSync(path), root);
        } catch {
          skip("読めない");
        }
      }
    }
  }

  return { files, skip, excluded, addFile, walk };
}

function git(args, cwd) {
  return execFileSync("git", ["-c", "core.fsmonitor=false", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  });
}

function changedFiles() {
  const root = git(["rev-parse", "--show-toplevel"], process.cwd()).replace(/\r?\n$/, "");
  let list;
  try {
    list = git(["diff", "--name-only", "-z", "--no-renames", "--diff-filter=d", "HEAD"], root) +
      git(["ls-files", "-z", "--others", "--exclude-standard"], root);
  } catch {
    // まだコミットがない
    list = git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"], root);
  }
  return { root: realpathSync(root), names: [...new Set(list.split("\0").filter(Boolean))] };
}

// ---- 実行 -------------------------------------------------------------------

function main(argv) {
  let json = false;
  let max = 50;
  const targets = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") json = true;
    else if (/^--max=\d+$/.test(a)) max = Number(a.slice(6));
    else if (a === "--help" || a === "-h") return console.log(USAGE);
    else if (a === "--") targets.push(...argv.splice(i + 1));
    else if (a.startsWith("-")) return fail(`不明なオプション: ${a}\n${USAGE}`);
    else targets.push(a);
  }

  const skipped = {};
  const { files, skip, excluded, addFile, walk } = createCollector(skipped);
  const missing = [];

  if (targets.length) {
    const cwd = process.cwd();
    for (const target of targets) {
      const path = resolve(target);
      let stat;
      try {
        stat = lstatSync(path);
      } catch {
        missing.push(target);
        continue;
      }
      const rel = inside(cwd, path) ? relative(cwd, path) : basename(path);
      const parts = rel.split(sep).filter(Boolean);
      const reason = excluded(stat.isDirectory() ? parts : parts.slice(0, -1));
      if (stat.isSymbolicLink()) skip("シンボリックリンク");
      else if (reason) skip(reason);
      else if (stat.isDirectory()) walk(path, realpathSync(path));
      else if (stat.isFile()) addFile(path, stat, realpathSync(resolve(path, "..")));
    }
  } else {
    let changed;
    try {
      changed = changedFiles();
    } catch {
      return fail(`git の作業フォルダではありません。対象を指定してください。\n${USAGE}`);
    }
    for (const name of changed.names) {
      const path = join(changed.root, name);
      let stat;
      try {
        stat = lstatSync(path);
      } catch {
        continue;
      }
      const reason = excluded(name.split("/").slice(0, -1));
      if (stat.isSymbolicLink()) skip("シンボリックリンク");
      else if (reason) skip(reason);
      else if (stat.isFile()) addFile(path, stat, changed.root);
    }
  }

  const found = [];
  const ignored = { comment: 0, conversion: 0 };
  let scanned = 0;
  for (const [path, shown] of files) {
    let buf;
    try {
      buf = readFileSync(path);
    } catch {
      skip("読めない");
      continue;
    }
    if (buf.includes(0)) { skip("対象外の拡張子・バイナリ"); continue; }
    let text;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      skip("UTF-8でない");
      continue;
    }
    scanned++;
    // 表示名の制御文字は置き換える
    scanText(text, shown.replace(/[\x00-\x1f\x7f]/g, "?"), extname(path).slice(1).toLowerCase(), found, ignored);
  }

  found.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || a.column - b.column));
  const counts = {};
  const shown = [];
  for (const c of found) {
    counts[c.kind] = (counts[c.kind] ?? 0) + 1;
    if (max === 0 || counts[c.kind] <= max) {
      shown.push({ ...c, text: c.text.length > 30 ? c.text.slice(0, 30) + "…" : c.text });
    }
  }
  const truncated = Object.entries(counts)
    .filter(([, n]) => max && n > max)
    .map(([kind, total]) => ({ kind, total, shown: max }));
  if (missing.length) process.exitCode = 2;
  for (const m of missing) console.error(`見つかりません: ${m}`);

  if (json) {
    console.log(JSON.stringify({ scanned, total: found.length, counts, truncated, skipped, ignored, candidates: shown }, null, 2));
    return;
  }
  const out = shown.map((c) => `${c.file}:${c.line}:${c.column} ${c.label} ${c.text.replace(/\u3000/g, "□")}`);
  out.push(`--- 候補 ${found.length}件 / 調べたファイル ${scanned}件(指摘ではありません。前後を読んで判断してください)`);
  for (const [kind, n] of Object.entries(counts)) out.push(`  ${KINDS[kind]}: ${n}件`);
  for (const t of truncated)
    out.push(`上限で省略: ${KINDS[t.kind]}は ${t.total}件中 ${t.shown}件だけ表示しました(--max=0 で全件)`);
  if (ignored.comment || ignored.conversion)
    out.push(`出していないもの: コメント内 ${ignored.comment}件 / 正規表現・変換処理内 ${ignored.conversion}件`);
  const skips = Object.entries(skipped).map(([k, n]) => `${k} ${n}`);
  if (skips.length) out.push(`読み飛ばし: ${skips.join(" / ")}`);
  console.log(out.join("\n"));
}

function fail(message) {
  console.error(message);
  process.exitCode = 2;
}

main(process.argv.slice(2));
