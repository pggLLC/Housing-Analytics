/**
 * Typed facts in the papers must agree with the data files they restate.
 *
 * apa-white-paper.html and the prose of working-paper.html are hand-written,
 * so nothing regenerates them when the data moves. On 2026-10-17 they carried
 * a Fruita Proposition 123 filing year of 2024 (the filing record says
 * 2023-07-18), a Palisade filing date of 2024-08-29 (record: 2025-10-29), a
 * May 2026 home value that the August 2026 index had replaced, and a research
 * brief citing a transit-zone map check three weeks older than the record.
 * Each assertion names the record the sentence must agree with, so updating
 * the data without the sentence (or the sentence without the data) fails.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const json = (rel) => JSON.parse(read(rel));
// The two papers are member pages since 8 Dec 2026 (this repo keeps short free pages); their checks run in the
// member build (coho-backend member/test), where the full papers are.
const fullHere = (rel) => { const p = path.join(ROOT, rel); return fs.existsSync(p) && !/<a\b[^>]*\bdata-member-link\b/.test(read(rel)); };
const paper = (rel) => ({ skip: !fullHere(rel) && `${rel} is a member page now; checked in the member build` });

const P123 = json('data/policy/prop123_jurisdictions.json');
const p123Rows = P123.jurisdictions;
const filing = (name) => {
  const row = p123Rows.find((r) => r.name === name);
  assert.ok(row && row.filing_date, `prop123_jurisdictions.json has a filing date for ${name}`);
  return row.filing_date;
};
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];

test('white paper: Cañon City Prop 123 filing year agrees with the filing record', paper('apa-white-paper.html'), () => {
  const html = read('apa-white-paper.html');
  const m = html.match(/Cañon City filed its Proposition 123 commitment in (\d{4}),/);
  assert.ok(m, 'white paper states the filing year');
  assert.equal(m[1], filing('City of Canon City').slice(0, 4));
  // The paper says the county is not in the filing list; that must stay true of the record.
  assert.ok(!p123Rows.some((r) => /Fremont/.test(r.name)), 'Fremont County now appears in the filing record; update the paper');
  assert.ok(html.includes('Fremont County does not appear in the state&rsquo;s filing list'), 'white paper states the county has no filing');
});

test('white paper: Cañon City census figures agree with the place summary', paper('apa-white-paper.html'), () => {
  const html = read('apa-white-paper.html');
  const a = json('data/hna/summary/0811810.json').acsProfile;
  const usd = (n) => `$${Number(n).toLocaleString('en-US')}`;
  const n = (v) => Number(v).toLocaleString('en-US');
  assert.equal(a._acsYear, 2024, 'summary is ACS 2020-2024, as the paper says');
  for (const [label, shown] of [
    ['households', `${n(a.DP04_0002E)} households: ${n(a.DP04_0046E)} own and ${n(a.DP04_0047E)} rent`],
    ['median income', `Median household income is ${usd(a.DP03_0062E)}`],
    ['median rent', `median gross rent is ${usd(a.DP04_0134E)} a month`],
    ['home value', `The median home value is ${usd(a.DP04_0089E)}`],
  ]) assert.ok(html.includes(shown), `white paper shows ${label}: ${shown}`);
});

test('working paper: Palisade and Mesa County filing dates agree with the filing record', paper('working-paper.html'), () => {
  const html = read('working-paper.html');
  const pal = filing('Town of Palisade');
  const mesa = filing('Mesa County');
  assert.ok(html.includes(`Proposition&nbsp;123 commitment on <strong>${pal}</strong>`), `case study says ${pal}`);
  assert.ok(html.includes(`Town of Palisade filed ${pal}; Mesa County ${mesa}.`), 'source note agrees');
});

test('research brief: transit-zone map check date agrees with the status record', () => {
  const status = json('data/policy/thiz-map-status.json');
  const [y, mo, d] = status.last_checked.split('-').map(Number);
  const when = `${MONTHS[mo - 1]} ${d}, ${y}`;
  const feed = read('data/policy_briefs_curated.json');
  const m = feed.match(/tracked source was last checked ([A-Z][a-z]+ \d{1,2}, \d{4})/);
  assert.ok(m, 'THIZ brief states when the map status was checked');
  assert.equal(m[1], when);
});

test('housing-costs article: snapshot and statewide rent agree with the data files', () => {
  const html = read('article-co-housing-costs.html');
  // The snapshot quotes two COSTHPI index values; each must be the FRED value
  // for the quarter it names, and the stated change must follow from them.
  const m = html.match(/\+?(-?\d+\.\d)% year over year<\/strong> in Q(\d) (\d{4}) \((\d+\.\d+) against (\d+\.\d+) in Q\2 (\d{4})\)/);
  assert.ok(m, 'snapshot states the COSTHPI change with both index values');
  const [, pct, q, y, now, prev, yPrev] = m;
  const obs = json('data/fred-data.json').series.COSTHPI.observations;
  const at = (year, quarter) => obs.find((o) => o.date === `${year}-${String((quarter - 1) * 3 + 1).padStart(2, '0')}-01`);
  assert.equal(Number(at(y, q)?.value), Number(now), `COSTHPI Q${q} ${y} = ${now}`);
  assert.equal(Number(at(yPrev, q)?.value), Number(prev), `COSTHPI Q${q} ${yPrev} = ${prev}`);
  assert.equal(((now / prev - 1) * 100).toFixed(1), pct, 'stated change follows from the two values');

  const co = json('data/census-acs-state.json').data.find((r) => r.state_fips === '08');
  assert.ok(html.includes(`Statewide median of $${co.median_gross_rent.toLocaleString('en-US')}/month`),
    `statewide median rent equals census-acs-state.json ($${co.median_gross_rent}, ACS ${co.year})`);
  assert.ok(html.includes(`ACS ${co.year - 4}–${co.year} 5-year`), 'rent vintage label agrees with the data year');

  // Nothing on the page computes a coefficient of variation, so the page
  // must not claim to flag figures by one.
  assert.ok(!/figures are flagged as unreliable/.test(html), 'no claim of CV flagging that the page does not do');
});

test('fair-housing article: comment-period status agrees with the rule record', () => {
  const html = read('article-fair-housing-rollback.html');
  const entry = json('data/insights/catalog.json').entries.find((e) => e.id === 'fair-housing-rollback');
  const rs = entry && entry.rule_status;
  assert.ok(rs && rs.comments_closed && rs.checked, 'catalog carries a dated rule_status for the Title VI proposal');
  const [y, m, d] = rs.comments_closed.split('-').map(Number);
  const long = `${d} ${MONTHS[m - 1]} ${y}`;
  const short = `${d} ${MONTHS[m - 1].slice(0, 3)} ${y}`;
  // The page must name the record's deadline and no other October deadline.
  const named = new Set([...html.matchAll(/\b(\d{1,2}) October (\d{4})\b/g)].map((x) => `${x[1]} October ${x[2]}`));
  assert.ok(named.has(long), `page names the recorded deadline (${long})`);
  const closed = rs.checked >= rs.comments_closed;
  // Every sentence that mentions the deadline must agree with whether it has
  // passed on the record's check date: closed language once it has, open
  // language before it.
  // Link previews read the meta descriptions, so check their text too.
  const metaText = [...html.matchAll(/<meta[^>]+content="([^"]*)"/g)].map((x) => x[1]).join(' ');
  const sentences = (html.replace(/<[^>]+>/g, ' ') + ' ' + metaText).replace(/\s+/g, ' ')
    .split(/(?<=[.!?"])\s/).filter((t) => t.includes(long) || t.includes(short));
  assert.ok(sentences.length > 0, 'found sentences naming the deadline to check');
  for (const t of sentences) {
    if (closed) assert.match(t, /closed|ended/i, `after the deadline this must say closed: "${t.trim().slice(0, 140)}"`);
    else assert.doesNotMatch(t, /closed|ended/i, `before the deadline this must not say closed: "${t.trim().slice(0, 140)}"`);
  }
  if (rs.final_rule == null) {
    assert.match(html, /no final rule|not yet final|still pending/i, 'page says the rule is not final, as the record does');
    assert.match(entry.summary, /not yet final/, 'catalog summary agrees the rule is not final');
  }
});

test('fair-housing article: the AFFH row dates and cites the rule its source link names', () => {
  const html = read('article-fair-housing-rollback.html');
  const MON = MONTHS.map((x) => x.slice(0, 3));
  const row = [...html.matchAll(/<tr>\s*<td class="fh-date">([^<]+)<\/td>\s*<td>([^<]*Affirmatively Furthering[^<]*)<\/td>/g)];
  assert.equal(row.length, 1, 'one timeline row for the AFFH interim final rule');
  const link = html.match(/federalregister\.gov\/documents\/(\d{4})\/(\d{2})\/(\d{2})\/[\w-]+\/affirmatively-furthering-fair-housing-revisions/);
  assert.ok(link, 'Sources link the AFFH rule in the Federal Register');
  const [, y, m, d] = link.map(Number);
  assert.ok([`${d} ${MON[m - 1]} ${y}`, `${d} ${MONTHS[m - 1]} ${y}`].includes(row[0][1].trim()), 'row date is the publication date in the link');
  assert.match(row[0][2], /90 FR 11020/, 'row cites the Federal Register page');
  // HB22-1093 is a bingo-and-raffles bill; it has nothing to do with housing.
  assert.doesNotMatch(html, /22-1093/);
});

test('white paper: Cañon City cost-burden figures in 3.1 agree with HUD\'s place file', paper('apa-white-paper.html'), () => {
  const html = read('apa-white-paper.html');
  const f = json('data/hna/place-chas.json').places['0811810'];
  assert.equal(f.source, 'hud-place-file', 'Cañon City comes from HUD\'s own place file');
  const n = (x) => Math.round(x).toLocaleString('en-US');
  const pct = (x) => Math.round(x * 100) + '%';
  const s = f.summary;
  assert.ok(html.includes(`<td>${n(s.total_renter_hh)}</td><td>${n(s.total_owner_hh)}</td>`), 'household row');
  assert.ok(html.includes(`<td>${n(s.renter_cb30_count)} (${pct(s.renter_cb30_share)})</td><td>${n(s.owner_cb30_count)} (${pct(s.owner_cb30_share)})</td>`), 'burdened row');
  assert.ok(html.includes(`<td>${n(s.renter_cb50_count)} (${pct(s.renter_cb50_share)})</td><td>${n(s.owner_cb50_count)} (${pct(s.owner_cb50_share)})</td>`), 'severely burdened row');
  assert.ok(html.includes(`${n(s.owner_cb30_count)} owners and ${n(s.renter_cb30_count)} renters are burdened`), 'owners vs renters sentence');
  // "as many as": the two counts must stay within 10% of each other for the sentence to hold.
  assert.ok(Math.abs(s.owner_cb30_count - s.renter_cb30_count) / s.renter_cb30_count < 0.1, '"owners as many as renters" still holds');
  const r30 = f.renter_hh_by_ami.lte30, o30 = f.owner_hh_by_ami.lte30, r31 = f.renter_hh_by_ami['31to50'];
  assert.ok(html.includes(`Of ${n(r30.total)} renter households at or under 30% of AMI, ${n(r30.cost_burdened_30pct)} are burdened and ${n(r30.cost_burdened_50pct)} pay more than half`), 'renters at 30% AMI');
  assert.ok(html.includes(`Of ${n(o30.total)} owners in that group, ${n(o30.cost_burdened_50pct)} pay more than half`), 'owners at 30% AMI');
  assert.ok(html.includes(`${n(r31.cost_burdened_30pct)} of ${n(r31.total)} renters earning 31&ndash;50% of AMI are burdened`), 'renters 31-50%');
  assert.ok(html.includes(`CHAS gives ${(s.renter_cb30_share * 100).toFixed(1)}% for 2018&ndash;2022`), 'CHAS renter rate');
  assert.ok(html.includes(`In Cañon City, ${n(s.renter_cb30_count)} burdened renters does not mean`), 'section 2 example');
});

test('white paper: Cañon City gap table agrees with the place AMI-gap file', paper('apa-white-paper.html'), () => {
  const html = read('apa-white-paper.html');
  const g = json('data/co_ami_gap_by_place.json').places['0811810'];
  const n = (x) => Math.round(x).toLocaleString('en-US');
  assert.ok(html.includes(`four-person income limit base (100% AMI) is $${n(g.ami_4person)}`), 'AMI base');
  for (const t of ['30', '50', '60', '80']) {
    const gap = g.gap_units_minus_households_le_ami_pct[t];
    const short = gap > 0 ? n(gap) : 'none';
    const row = `<td>$${n(g.affordable_rent_monthly[t])}</td><td>${n(g.households_le_ami_pct[t])}</td><td>${n(g.units_priced_affordable_le_ami_pct[t])}</td><td>${short}</td>`;
    assert.ok(html.includes(row), `gap row at ${t}%: ${row}`);
  }
  const g40 = g.gap_units_minus_households_le_ami_pct['40'];
  assert.ok(g40 > 0 && html.includes(`at 40% of AMI there is a shortfall of ${n(g40)} homes`), '40% AMI shortfall caveat');
  const lim = json('data/chfa-income-rent-limits-2026.json').counties.find((c) => c.county_name === 'Fremont');
  assert.equal(lim.regular_tiers['100'].income_limits['4p'], g.ami_4person, 'base is the regular 100% row');
  assert.ok(html.includes(`twice the regular 50% limit of $${n(lim.regular_tiers['50'].income_limits['4p'])}`), 'regular 50% limit');
  assert.ok(html.includes(`HERA Special limits (50% = $${n(lim.hera_tiers['50'].income_limits['4p'])})`), 'HERA 50% limit');
});
