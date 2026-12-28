import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT, checkLaws, exitCode, format } from '../skills/dango-legal/scripts/law-check.mjs';

const skill = fileURLToPath(new URL('../skills/dango-legal/', import.meta.url));
const TODAY = '2026-12-29';
const ID = '351AC0000000057';
const law = {
  lawId: ID,
  title: 'テスト法',
  revisionId: `${ID}_20260812_508AC0000000064`,
  enforcedOn: '2026-08-12',
  checkedOn: TODAY,
};
const rev = (id, date, status, extra = {}) => ({
  law_revision_id: `${ID}_${id}`,
  amendment_enforcement_date: date,
  amendment_scheduled_enforcement_date: null,
  amendment_enforcement_comment: null,
  amendment_law_title: '改正法',
  current_revision_status: status,
  ...extra,
});
const same = rev('20260812_508AC0000000064', '2026-08-12', 'CurrentEnforced');
const reply = (revisions) => ({ law_info: { law_id: ID }, revisions });
const stub = (body, init) => async () =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), init);
const run = async (fetchImpl, opts = {}) => {
  const results = await checkLaws([law], { fetchImpl, today: TODAY, ...opts });
  return { r: results[0], code: exitCode(results), text: format(results, TODAY) };
};

test('同じ版なら「変わっていない」、適法とは言わない', async () => {
  const { r, code, text } = await run(stub(reply([same])));
  assert.equal(r.status, 'same');
  assert.equal(code, EXIT.same);
  assert.match(text, /\[変わっていない\] テスト法/);
  assert.match(text, /適法という意味ではありません/);
});

test('現行版が違えば「改正あり」', async () => {
  const { code, text } = await run(
    stub(reply([rev('20261220_508AC0000000099', '2026-12-20', 'CurrentEnforced'), { ...same, current_revision_status: 'PreviousEnforced' }]))
  );
  assert.equal(code, EXIT.changed);
  assert.match(text, /\[改正あり\(要確認\)\].*2026-12-20 施行/);
});

test('廃止された法令は「改正あり」', async () => {
  const { r } = await run(stub(reply([{ ...same, current_revision_status: 'Repeal' }])));
  assert.equal(r.status, 'changed');
});

test('未施行の改正を、確定日と仮の日付に分けて示す', async () => {
  const { r, code, text } = await run(
    stub(
      reply([
        rev('20280716_508AC0000000056', '2028-07-16', 'UnEnforced', {
          amendment_scheduled_enforcement_date: '2028-07-16',
          amendment_enforcement_comment: '二年を超えない範囲内において政令で定める日',
        }),
        rev('20270401_506AC0000000060', '2027-04-01', 'UnEnforced'),
        same,
      ])
    )
  );
  assert.equal(r.status, 'same');
  assert.equal(code, EXIT.same);
  assert.match(text, /施行前の改正: 2027-04-01 施行 改正法\n.*施行日未確定\(仮の日付 2028-07-16。二年を超えない/);
});

test('施行日が過ぎた改正が未施行のままなら「改正あり」。仮の日付なら変えない', async () => {
  const due = rev('20261229_508AC0000000099', TODAY, 'UnEnforced');
  assert.equal((await run(stub(reply([due, same])))).r.status, 'changed');
  const tentative = { ...due, amendment_scheduled_enforcement_date: TODAY };
  assert.equal((await run(stub(reply([tentative, same])))).r.status, 'same');
});

test('壊れた応答・エラー応答は「確認できなかった」', async () => {
  const cases = {
    'JSON でない': stub('<html>maintenance</html>'),
    '空のオブジェクト': stub({}),
    null: stub('null'),
    '履歴が空': stub(reply([])),
    '別の法令の応答': stub({ law_info: { law_id: '415AC0000000057' }, revisions: [same] }),
    '版IDがない': stub(reply([{ ...same, law_revision_id: undefined }])),
    '日付が壊れている': stub(reply([{ ...same, amendment_enforcement_date: null }])),
    '現行版がない': stub(reply([{ ...same, current_revision_status: 'PreviousEnforced' }])),
    '現行版が2つ': stub(reply([same, same])),
    'HTTP 500': stub(reply([same]), { status: 500 }),
    '接続できない': async () => {
      throw new TypeError('fetch failed');
    },
  };
  for (const [name, fetchImpl] of Object.entries(cases)) {
    const { r, code, text } = await run(fetchImpl);
    assert.equal(r.status, 'unverified', name);
    assert.equal(code, EXIT.unverified, name);
    assert.match(text, /\[確認できなかった\]/, name);
  }
});

test('時間切れは「確認できなかった」(応答待ちでも本文待ちでも)', async () => {
  const never = () => new Promise(() => {});
  for (const fetchImpl of [never, async () => ({ ok: true, text: never })]) {
    const { r, code } = await run(fetchImpl, { timeoutMs: 20 });
    assert.equal(r.status, 'unverified');
    assert.match(r.detail, /時間切れ/);
    assert.equal(code, EXIT.unverified);
  }
});

test('改正ありと確認できなかったが両方あれば、終了コードも両方を表す', () => {
  assert.equal(exitCode([{ status: 'changed' }, { status: 'unverified' }, { status: 'same' }]), EXIT.both);
  assert.equal(exitCode([]), EXIT.unverified);
});

test('送るのは一覧の法令IDだけ。不正なIDは送らない', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init]);
    return new Response(JSON.stringify(reply([same])));
  };
  const results = await checkLaws([law, { ...law, lawId: '../x?q=secret' }], { fetchImpl, today: TODAY });
  assert.deepEqual(calls.map(([u]) => u), [`https://laws.e-gov.go.jp/api/2/law_revisions/${ID}?response_format=json`]);
  assert.deepEqual(Object.keys(calls[0][1]).sort(), ['redirect', 'signal']);
  assert.equal(results[1].status, 'unverified');
});

test('フォルダだけのコピーとシンボリックリンクで動く', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dango-legal-'));
  try {
    cpSync(skill, join(dir, 'copy'), { recursive: true });
    symlinkSync(join(dir, 'copy'), join(dir, 'link'), 'junction');
    const offline = join(dir, 'offline.cjs');
    writeFileSync(offline, "globalThis.fetch = async () => { throw new TypeError('fetch failed'); };");
    for (const name of ['copy', 'link']) {
      const p = spawnSync(process.execPath, ['--require', offline, join(dir, name, 'scripts', 'law-check.mjs')], {
        encoding: 'utf8',
      });
      assert.equal(p.status, EXIT.unverified, p.stderr);
      assert.match(p.stdout, /接続できない/);
      assert.doesNotMatch(p.stdout, /\[変わっていない\]/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('laws.json の記載がそろっていて、sections の法令IDと一致する', () => {
  const { laws, documents } = JSON.parse(readFileSync(join(skill, 'laws.json'), 'utf8'));
  const files = readdirSync(join(skill, 'sections'));
  for (const l of laws) {
    assert.match(l.lawId, /^\d{3}[0-9A-Z]{12}$/);
    assert.ok(l.revisionId.startsWith(`${l.lawId}_${l.enforcedOn.replaceAll('-', '')}_`), l.title);
    assert.match(l.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
  }
  for (const x of [...laws, ...documents]) for (const s of x.sections) assert.ok(files.includes(s), s);
  for (const f of files) {
    const text = readFileSync(join(skill, 'sections', f), 'utf8');
    for (const [, id] of text.matchAll(/`(\d{3}[0-9A-Z]{12})`/g)) {
      assert.ok(laws.some((l) => l.lawId === id && l.sections.includes(f)), `${f}: ${id}`);
    }
  }
});
