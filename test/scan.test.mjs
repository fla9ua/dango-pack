import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SCAN = join(dirname(fileURLToPath(import.meta.url)), "..", "skills", "dango-review", "scripts", "scan.mjs");

function project(t, files) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "dango-scan-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

const run = (cwd, ...args) => spawnSync(process.execPath, [SCAN, ...args], { cwd, encoding: "utf8" });

function scan(t, name, body) {
  const out = JSON.parse(run(project(t, { [name]: body }), "--json", name).stdout);
  return { ...out, found: out.candidates.map((c) => `${c.kind}:${c.text}`) };
}

test("種類ごとに行と桁を出す", (t) => {
  const out = scan(t, "a.tsx", 'const a = "𠮟１２Ａ";\nconst b = "ﾃｽﾄ";\nconst c = "①㈱㍻㎞№";\nconst d = "姓　名";\n');
  assert.deepEqual(
    out.candidates.map((c) => [c.line, c.column, c.kind, c.text]),
    [
      [1, 13, "zenkaku-alnum", "１２Ａ"],
      [2, 12, "hankaku-kana", "ﾃｽﾄ"],
      [3, 12, "kishu-izon", "①㈱㍻㎞№"],
      [4, 13, "zenkaku-space", "　"],
    ],
  );
});

test("全角の記号やふつうの日本語は出さない", (t) => {
  const out = scan(t, "a.tsx", '<p>「確認」しますか？（任意）！～、。・ー〜￥〒℃…</p>\nconst sep = "｡｣､･";\n');
  assert.deepEqual(out.found, []);
});

test("コメントは出さずに件数を示す", (t) => {
  const js = scan(t, "a.js", "// １\n/* ２\n ３ */\nconst url = 'https://example.com/４'; // ５\nconst t = `${x /* ６ */}７`;\n");
  assert.deepEqual(js.found, ["zenkaku-alnum:４", "zenkaku-alnum:７"]);
  assert.equal(js.ignored.comment, 5);
  assert.deepEqual(scan(t, "a.html", "<!-- １ -->\n<p>２</p>\n<script>// ３\nf('４')</script>\n").found,
    ["zenkaku-alnum:２", "zenkaku-alnum:４"]);
  assert.deepEqual(scan(t, "a.py", "# １\nx = '#２'\n").found, ["zenkaku-alnum:２"]);
});

test("全角を直す側の正規表現・変換処理は出さない", (t) => {
  const js = scan(t, "a.js", [
    "s.replace(/[０-９Ａ-Ｚａ-ｚ]/g, toHalf);",
    "const kana = /[｡-ﾟ]+/;",
    "return /　/.test(s);",
    "s.replaceAll('　', ' ').split(\"①\");",
    'new RegExp("[０-９]", "g");',
  ].join("\n"));
  assert.deepEqual(js.found, []);
  assert.ok(js.ignored.conversion >= 6);
  assert.deepEqual(scan(t, "a.py", 're.sub(r"[０-９]", f, s)\n').found, []);
});

test("割り算や JSX の閉じタグを正規表現と取り違えない", (t) => {
  assert.deepEqual(scan(t, "a.js", "const r = a / 2; const s = '１'; const u = b / 3;\n").found, ["zenkaku-alnum:１"]);
  assert.deepEqual(scan(t, "a.tsx", "<div {...p} /><p>２</p>\n<b>３</b>\n").found, ["zenkaku-alnum:２", "zenkaku-alnum:３"]);
});

test("文書の行頭の字下げは出さない", (t) => {
  assert.deepEqual(scan(t, "a.md", "　段落の字下げ。\n氏名　年齢\n").found, ["zenkaku-space:　"]);
  assert.equal(scan(t, "a.js", "　const a = 1;\n").total, 1);
});

test("元号の決め打ちらしい行を出す", (t) => {
  const lines = [
    'const era = "令和";',
    "const label = `令和${n}年`;",
    "const reiwa = date.getFullYear() - 2018;",
    "if (year >= 2019) {}",
    'const START = "2019-05-01";',
    "const d = new Date(2019, 4, 1);",
  ];
  const out = scan(t, "a.ts", lines.join("\n"));
  assert.deepEqual(out.candidates.map((c) => [c.line, c.kind]), lines.map((_, i) => [i + 1, "wareki-hardcode"]));
});

test("元号の名前があるだけでは出さない", (t) => {
  const out = scan(t, "a.ts", [
    'const title = "令和6年度版の手引き";',
    "// 2019年5月1日に '令和' へ改元",
    "new Intl.DateTimeFormat('ja-JP-u-ca-japanese', { era: 'long' });",
    "const price = 2018; const total = count - 2018;",
    'const released = "2019-05-10";',
  ].join("\n"));
  assert.deepEqual(out.found, []);
  assert.deepEqual(scan(t, "a.md", "`令和` は 2019年5月1日から。\n").found, []);
});

test("認証情報・バイナリ・巨大・依存物・リンクは読まない", (t) => {
  const bad = "１\n";
  const dir = project(t, {
    "src/ok.js": bad,
    "src/SecretForm.tsx": bad,
    ".env": bad,
    ".env.local": bad,
    "config/credentials.json": bad,
    "server.key": bad,
    "node_modules/x/a.js": bad,
    "dist/a.js": bad,
    ".git/a.js": bad,
    "package-lock.json": bad,
    "a.png": bad,
    "bin.js": "１\0",
    "sjis.txt": Buffer.from([0x82, 0xa0]),
    "big.js": bad + "a".repeat(1024 * 1024),
  });
  const outside = project(t, { "out.js": bad });
  symlinkSync(outside, join(dir, "linkdir"));
  symlinkSync(join(outside, "out.js"), join(dir, "link.js"));
  const out = JSON.parse(run(dir, "--json", ".").stdout);
  assert.deepEqual(out.candidates.map((c) => c.file).sort(), ["src/SecretForm.tsx", "src/ok.js"]);
  assert.equal(out.skipped["認証情報を含みうる"], 4);
  assert.equal(out.skipped["シンボリックリンク"], 2);
  assert.equal(out.skipped["1MB超"], 1);
  // 直接指定しても読まない
  const direct = JSON.parse(run(dir, "--json", ".env", "node_modules/x/a.js", "link.js", "linkdir").stdout);
  assert.equal(direct.scanned, 0);
});

test("上限で切ったときは必ず示す", (t) => {
  const dir = project(t, { "a.js": "const a = '１';\n".repeat(60) + "const b = 'ｱ';\n" });
  const text = run(dir, "a.js").stdout;
  assert.equal(text.split("\n").filter((l) => l.startsWith("a.js:")).length, 51);
  assert.match(text, /全角英数字: 60件/);
  assert.match(text, /上限で省略: 全角英数字は 60件中 50件/);
  assert.match(text, /a\.js:61:12 半角カナ ｱ/);
  assert.equal(JSON.parse(run(dir, "--json", "--max=0", "a.js").stdout).candidates.length, 61);
});

test("引数がなければ git の変更ファイルを調べる", (t) => {
  const dir = project(t, { "kept.js": "'１'\n", "sub/edit.js": "x\n", "gone.js": "x\n" });
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: dir, stdio: "ignore" });
  git("init", "-q");
  writeFileSync(join(dir, "new.js"), "'２'\n");
  // コミットがまだない
  assert.equal(JSON.parse(run(dir, "--json").stdout).scanned, 4);
  rmSync(join(dir, "new.js"));
  git("add", "-A");
  git("commit", "-qm", "init");
  writeFileSync(join(dir, "sub/edit.js"), "'３'\n");
  writeFileSync(join(dir, "新規.js"), "'４'\n");
  rmSync(join(dir, "gone.js"));
  const out = JSON.parse(run(join(dir, "sub"), "--json").stdout);
  assert.deepEqual(out.candidates.map((c) => c.text).sort(), ["３", "４"]);
});

test("git でない場所で引数がなければ使い方を出す", (t) => {
  const r = run(project(t, {}));
  assert.equal(r.status, 2);
  assert.match(r.stderr, /使い方/);
});
