// Housing bills at the Capitol and the Proposition 123 money ledger (paul 2026-12-04).
// Guards the rules the two data files promise: every figure carries the quote it rests on,
// only enacted bills count as money moved out, proposals are never added in, and the
// awards block matches COHO's award files.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

const L = read('data/policy/prop123-money-ledger.json');
const money = (x) => x.toFixed(1);
const official = /^https:\/\/(leg\.colorado\.gov|content\.leg\.colorado\.gov|spl\.cde\.state\.co\.us)\//;

ok(/^\d{4}-\d{2}-\d{2}$/.test(L.meta.as_of) && L.meta.review_by > L.meta.as_of, 'ledger is dated with a review date');
ok(L.meta.split.text.includes('40 percent') && L.meta.split.text.includes('60 percent'), 'split quote names 40 and 60 percent');

const fys = new Set();
for (const r of L.revenue) {
  ok(!fys.has(r.fy), `${r.fy} listed once`); fys.add(r.fy);
  ok(['actual', 'preliminary', 'estimate'].includes(r.basis), `${r.fy} basis is labelled`);
  ok(official.test(r.source.url), `${r.fy} revenue comes from a Legislative Council forecast`);
  ok(r.source.quote.includes('$' + money(r.amount)), `${r.fy} quote carries $${money(r.amount)}`);
  ok(/page \d+/.test(r.source.title) && r.source.column.includes(r.fy.replace('FY ', '')), `${r.fy} names its page and column`);
}

for (const m of L.moved_out) {
  ok(m.status === 'enacted', `${m.id}: only enacted bills count as money moved out`);
  ok(m.quote.includes(`$${Math.round(m.amount)} million`), `${m.id}: quote carries the amount`);
  ok(/Final Fiscal Note/.test(m.source.title) && official.test(m.source.url), `${m.id}: rests on the final fiscal note`);
}
for (const p of L.proposed_not_enacted) {
  ok(!L.moved_out.some((m) => m.id === p.id), `${p.id}: a proposal is never counted as moved out`);
  ok(p.outcome && p.quote, `${p.id}: says what became of it and quotes it`);
}
for (const s of L.shifted) {
  ok(s.quote_net.includes('$0'), `${s.id}: a shift moves no money out of housing`);
  for (const y of s.fiscal_years) ok(y.quote.includes(`$${Math.round(y.amount)} million`), `${s.id} ${y.fy}: quote carries the amount`);
}

// awards_read must match the award files (the builder's own check).
const out = execFileSync('python3', ['scripts/policy/build_prop123_money_ledger.py', '--check'], { cwd: ROOT, encoding: 'utf8' });
ok(out.includes('matches'), 'awards_read matches the award files');
ok(L.awards_read.rows.every((r) => r.awarded_dollars >= 0 && r.requested_only_dollars >= 0 && r.mixed_source_dollars >= 0), 'awarded, requested-only and mixed-source stay apart');
// An award that also names SB22-159 has no published Prop 123 share, so it is never in awarded_dollars (Codex P2, 4 Dec).
const mixed = L.awards_read.rows.find((r) => r.fy === 'FY 2023-24' && r.agency === 'DOLA' && /AHOP/.test(r.program));
ok(mixed && mixed.mixed_source_dollars === 9113750 && mixed.mixed_source_count === 2, 'Forest Creek Cabins and Welton Condominiums (SB22-159 + Prop 123) are kept apart');

// Bills
const B = read('data/policy/capitol-housing-bills.json');
ok(B.meta.generator === 'scripts/policy/fetch_capitol_bills.py', 'bills file names its reader');
for (const s of B.sessions) {
  ok(/^\d{4} (Regular|Extraordinary) Session$/.test(s.session), `${s.session} is a session name`);
  if (!s.listed) ok(s.bills.length === 0, `${s.session}: a session the legislature has not listed has no bills`);
  const ids = new Set();
  for (const b of s.bills) {
    ok(!ids.has(b.id), `${b.id} listed once`); ids.add(b.id);
    ok(b.url === 'https://leg.colorado.gov/bills/' + b.id.toLowerCase(), `${b.id} links to its bill page`);
    ok(b.status && b.last_action && /^\d{4}-\d{2}-\d{2}$/.test(b.last_action.date), `${b.id} has a status and a dated last action`);
    ok(typeof b.money === 'boolean', `${b.id} money flag is set`);
    ok(typeof b.concerning === 'string' && b.concerning.startsWith('Concerning'), `${b.id} keeps its whole Concerning line`);
  }
}
const extra = read('data/policy/capitol-bills-extra.json');
for (const [session, list] of Object.entries(extra)) {
  if (session.startsWith('_')) continue;
  for (const e of list) ok(e.reason && e.reason.length > 10, `${e.id}: a bill COHO adds by hand says why`);
}
// The money bills the ledger relies on are in the bill list.
const s26 = B.sessions.find((s) => s.session === '2026 Regular Session');
for (const id of ['HB26-1360', 'HB26-1313']) ok(s26.bills.some((b) => b.id === id && b.money), `${id} is in the 2026 list and marked money`);

console.log(`capitol-money-ledger: ${n} checks passed`);
