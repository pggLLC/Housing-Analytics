// Housing bills at the Capitol and the Proposition 123 money ledger (paul 2026-12-04).
// Guards the rules the two data files promise: every figure carries the quote it rests on,
// only enacted bills count as money moved out, proposals are never added in, and no
// award total is stored (the page sums COHO's award files when it draws).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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
  if (s.plan_quote) ok(s.plan_source && /^https:\/\//.test(s.plan_source.url) && /page \d+/.test(s.plan_source.title), `${s.id}: the plan quote names its page`);
}
// The developer funding guide's HB26-1313 sentence and the ledger must tell the same story (paul 4 Dec):
// the fiscal note's "Net Transfer $0" is between two housing funds; OEDIT's own plan counts a net $50M FY2027 cut.
{
  const G = read('data/policy/co-developer-funding-guide.json');
  // Find the guide's HB26-1313 sentences by the bill, not by their amounts, so a changed amount fails here
  // instead of switching the check off (Codex P1, 4 Dec).
  const texts = [];
  (function walk(v) { if (typeof v === 'string') texts.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); })(G);
  const claims = texts.filter((t) => /HB26-1313[^.]*\$\d+M/.test(t));
  ok(claims.length >= 1, 'the funding guide states an HB26-1313 amount');
  const h = L.shifted.find((s) => s.id === 'hb26-1313');
  const planNet = Number(((h && h.plan_quote) || '').match(/net reduction of \$(\d+)M/)?.[1]);
  const planAdv = Number(((h && h.plan_quote) || '').match(/advance \$(\d+)M/)?.[1]);
  ok(planNet > 0 && planAdv === h.fiscal_years[0].amount, 'HB26-1313 carries OEDIT\'s advance and net-cut quote, matching the fiscal note');
  ok(h.what.includes('net $' + planNet + 'M'), 'the ledger\'s plain line repeats OEDIT\'s net cut');
  for (const t of claims) {
    const m = t.match(/HB26-1313[^.]*?\$(\d+)M back, a net \$(\d+)M cut/);
    ok(m, 'guide HB26-1313 sentence is in the advance/net-cut form the ledger checks: ' + t.slice(0, 120));
    if (m) {
      ok(Number(m[1]) === planAdv, `guide advance $${m[1]}M matches OEDIT's $${planAdv}M`);
      ok(Number(m[2]) === planNet, `guide net cut $${m[2]}M matches OEDIT's $${planNet}M`);
    }
  }
}

// Awards are summed from the award files by the page that draws them, never stored here (Codex P2, 4 Dec:
// a stored total would go stale when the award refresh runs).
ok(!('awards_read' in L), 'the ledger stores no award totals');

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
