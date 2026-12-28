#!/usr/bin/env node
// laws.json に記録した法令の版と、e-Gov の現行版を比べる(依存ゼロ)。
//
//   node law-check.mjs
//
// 送るのは laws.json にある法令IDだけ。利用者のファイルは読まない。
// 終了コード: 0 = すべて同じ版 / 10 = 改正あり / 20 = 確認できない法令あり / 30 = 10と20の両方
//
// 使う API: 法令履歴一覧取得API(本文を含まないので軽い)
//   https://laws.e-gov.go.jp/api/2/swagger-ui

import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const API = 'https://laws.e-gov.go.jp/api/2/law_revisions/';
const TIMEOUT_MS = 15000;
const CONCURRENCY = 4;
const LAW_ID = /^\d{3}[0-9A-Z]{12}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export const EXIT = { same: 0, changed: 10, unverified: 20, both: 30 };
const LABEL = { same: '変わっていない', changed: '改正あり(要確認)', unverified: '確認できなかった' };

const todayInJapan = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());

/** 応答を1法令分の判定にする。読み取れない応答は例外にして「確認できなかった」へ回す。 */
export function judge(law, body, today) {
  const revisions = body?.revisions;
  if (body?.law_info?.law_id !== law.lawId || !Array.isArray(revisions) || !revisions.length) {
    throw new Error('応答の形式が想定と違う');
  }
  for (const r of revisions) {
    if (
      typeof r?.law_revision_id !== 'string' ||
      !r.law_revision_id.startsWith(`${law.lawId}_`) ||
      typeof r.current_revision_status !== 'string' ||
      !DATE.test(r.amendment_enforcement_date ?? '')
    ) {
      throw new Error('応答の形式が想定と違う');
    }
  }

  const upcoming = revisions
    .filter((r) => r.current_revision_status === 'UnEnforced')
    .map((r) => ({
      revisionId: r.law_revision_id,
      date: r.amendment_enforcement_date,
      // この項目に値があれば、施行日は未確定で、日付は e-Gov が置いた仮のもの
      tentative: Boolean(r.amendment_scheduled_enforcement_date),
      by: r.amendment_law_title || 'この法令自身のうち未施行の部分',
      comment: r.amendment_enforcement_comment ?? '',
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const current = revisions.filter((r) => r.current_revision_status === 'CurrentEnforced');
  if (!current.length && revisions.some((r) => r.current_revision_status === 'Repeal')) {
    return { law, status: 'changed', detail: '廃止・失効などの状態', upcoming };
  }
  if (current.length !== 1) throw new Error('現行版を1つに特定できない');

  if (current[0].law_revision_id !== law.revisionId) {
    return {
      law,
      status: 'changed',
      detail: `現行は ${current[0].amendment_enforcement_date} 施行の版(${current[0].law_revision_id})`,
      upcoming,
    };
  }
  // e-Gov の切り替えが遅れていても、施行日が来た改正を見落とさない
  const due = upcoming.find((u) => !u.tentative && u.date <= today);
  if (due) {
    return { law, status: 'changed', detail: `${due.date} 施行の改正が、現行版にまだ反映されていない`, upcoming };
  }
  return { law, status: 'same', detail: '', upcoming };
}

async function checkOne(law, { fetchImpl, timeoutMs, today }) {
  const controller = new AbortController();
  let timer;
  try {
    if (!LAW_ID.test(law.lawId ?? '') || !law.revisionId) throw new Error('laws.json の記載が不正');
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('時間切れ'));
        controller.abort();
      }, timeoutMs);
    });
    const request = (async () => {
      const res = await fetchImpl(`${API}${law.lawId}?response_format=json`, {
        signal: controller.signal,
        redirect: 'error',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      try {
        return JSON.parse(await res.text());
      } catch {
        throw new Error('応答を読み取れない');
      }
    })();
    return judge(law, await Promise.race([request, timeout]), today);
  } catch (e) {
    const reason = e?.message === 'fetch failed' ? '接続できない' : (e?.message ?? '不明なエラー');
    return { law, status: 'unverified', detail: reason, upcoming: [] };
  } finally {
    clearTimeout(timer);
  }
}

export async function checkLaws(
  laws,
  { fetchImpl = globalThis.fetch, timeoutMs = TIMEOUT_MS, today = todayInJapan() } = {}
) {
  const results = new Array(laws.length);
  let next = 0;
  const worker = async () => {
    while (next < laws.length) {
      const i = next++;
      results[i] = await checkOne(laws[i], { fetchImpl, timeoutMs, today });
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return results;
}

export function exitCode(results) {
  const changed = results.some((r) => r.status === 'changed');
  const unverified = !results.length || results.some((r) => r.status === 'unverified');
  if (changed && unverified) return EXIT.both;
  if (changed) return EXIT.changed;
  return unverified ? EXIT.unverified : EXIT.same;
}

export function format(results, today = todayInJapan()) {
  const lines = [`法令の版の確認(e-Gov 法令API、${today})`, ''];
  for (const { law, status, detail, upcoming } of results) {
    lines.push(`[${LABEL[status]}] ${law.title ?? law.lawId}${detail ? ` — ${detail}` : ''}`);
    lines.push(`    点検に使った版: ${law.enforcedOn} 施行(${law.checkedOn} に確認)`);
    for (const u of upcoming) {
      const when = u.tentative ? `施行日未確定(仮の日付 ${u.date}。${u.comment})` : `${u.date} 施行`;
      lines.push(`    施行前の改正: ${when} ${u.by}`);
    }
  }
  const count = (s) => results.filter((r) => r.status === s).length;
  lines.push(
    '',
    `変わっていない ${count('same')} / 改正あり ${count('changed')} / 確認できなかった ${count('unverified')}`,
    '「変わっていない」は、点検に使った版が現行版と同じという意味で、適法という意味ではありません。',
    '告示・ガイドライン・Q&A は、この確認の対象外です。'
  );
  return lines.join('\n');
}

async function main() {
  let laws;
  try {
    ({ laws } = JSON.parse(readFileSync(new URL('../laws.json', import.meta.url), 'utf8')));
    if (!Array.isArray(laws) || !laws.length) throw new Error('laws がない');
  } catch (e) {
    console.log(`[確認できなかった] laws.json を読めない: ${e.message}`);
    process.exitCode = EXIT.unverified;
    return;
  }
  const results = await checkLaws(laws);
  console.log(format(results));
  process.exitCode = exitCode(results);
}

// スキルはシンボリックリンクで置かれることがあるので、実体のパスで比べる
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
