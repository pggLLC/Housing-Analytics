// test/local-studies.test.mjs
//
// data/hna/local-studies.json lists each place's housing studies, plans and
// housing groups. It is public, so it must hold real links (no search-engine
// stand-ins), no person-level contact details, and a dated check on every row
// added by hand. It is built from other files, so it must also be current.
//
// The same two rules (no search stand-ins, no emails or phone numbers) apply
// to data/hna/local-resources.json (an office line of a public body is allowed), which fed 183 search links and 30 personal
// emails into the site until 18 Dec 2026.
//
// Non-vacuity: each scan asserts it found rows to check.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

const studies = read('data/hna/local-studies.json');
const additions = read('data/hna/local-studies-additions.json');
const resources = read('data/hna/local-resources.json');
const geos = new Set(read('data/hna/geography-registry.json').geographies.map((g) => g.geoid));
geos.add('08');

const SEARCH = /google\.[a-z.]+\/(search|maps)|bing\.com\/search|duckduckgo\.com\/\?/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z.]{2,}/;
const PHONE = /\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/;
// A public body's own office line ("office (970) 555-0100") is public; a person's is not.
const OFFICE_LINE = /^office \(\d{3}\) \d{3}-\d{4}$/;
const KINDS = new Set(['hna', 'regional_hna', 'housing_action_plan', 'housing_plan', 'comprehensive_plan', 'economic_study', 'state_plan']);
const STATUS = new Set(['final', 'draft', 'in_progress', 'older']);
const SOURCES = new Set(['dola', 'town_page', 'cog', 'news']);
const ROLES = new Set(['housing_authority', 'builder', 'advocacy', 'nonprofit_developer', 'health_services', 'funder', 'coordination', 'workforce', 'services', 'unlabelled']);

let failures = 0;
function check(name, fn) {
  try { fn(); console.log('  ✓ ' + name); } catch (e) { failures++; console.error('  ✗ ' + name + '\n    ' + e.message); }
}

function strings(o, out = []) {
  if (typeof o === 'string') out.push(o);
  else if (Array.isArray(o)) o.forEach((v) => strings(v, out));
  else if (o && typeof o === 'object') Object.values(o).forEach((v) => strings(v, out));
  return out;
}

console.log('local-studies');

check('file is current with its build script', () => {
  execFileSync('python3', ['scripts/policy/build_local_studies.py', '--check'], { cwd: ROOT, stdio: 'pipe' });
});

check('documents: known kind, status, source; https link; covers real places', () => {
  assert.ok(studies.documents.length >= 40, 'expected at least 40 documents, found ' + studies.documents.length);
  const bad = [];
  for (const d of studies.documents) {
    if (!KINDS.has(d.kind)) bad.push(d.id + ': kind ' + d.kind);
    if (!STATUS.has(d.status)) bad.push(d.id + ': status ' + d.status);
    if (!SOURCES.has(d.source)) bad.push(d.id + ': source ' + d.source);
    if (!/^https:\/\//.test(d.url || '')) bad.push(d.id + ': url ' + d.url);
    if (!Array.isArray(d.covers) || !d.covers.length) bad.push(d.id + ': covers nothing');
    for (const g of d.covers || []) if (!geos.has(g)) bad.push(d.id + ': unknown geoid ' + g);
    if (!('checked' in d)) bad.push(d.id + ': no checked field');
    if (d.checked === null && !d.checked_note) bad.push(d.id + ': checked is null without a note');
  }
  assert.deepEqual(bad, []);
});

// Codex P2 on #3417: several DOLA rows share one landing page
// (dlg.colorado.gov/housing-plans). Keyed by url alone they merged, so nine
// places carried the Eagle County title with Gunnison's approval date.
// Agreement with the source: each DOLA/local-commitment HNA row with a real
// link reaches a document that covers its place, has its url, and, where the
// url is that shared page, starts with the same place name as the row.
check('every local-commitment HNA row reaches its own document', () => {
  const lc = read('data/policy/local-commitment.json');
  const replaced = new Map();
  for (const a of additions.documents) {
    for (const u of [].concat(a.replaces_url || [])) for (const g of a.covers) replaced.set(u + ' ' + g, true);
  }
  const stem = (t) => String(t || '').split(/\s+(?:Regional|Housing|HNA)\b/)[0].trim().toLowerCase();
  let n = 0, shared = 0;
  for (const [geoid, rows] of Object.entries(lc.hna)) {
    if (!geos.has(geoid)) continue;
    for (const r of rows) {
      if (!r.url || SEARCH.test(r.url) || replaced.has(r.url + ' ' + geoid)) continue;
      n++;
      const hits = studies.documents.filter((d) => d.url === r.url && d.covers.includes(geoid));
      assert.ok(hits.length, geoid + ': no document for ' + r.title);
      if (/housing-plans\/?$/.test(r.url)) {
        shared++;
        assert.ok(hits.some((d) => stem(d.title) === stem(r.title)), geoid + ': ' + r.title + ' shown as ' + hits.map((d) => d.title).join(' / '));
      }
    }
  }
  assert.ok(n > 40, 'only ' + n + ' rows checked');
  assert.ok(shared >= 5, 'only ' + shared + ' shared-page rows checked');
});

check('ids are unique', () => {
  const ids = studies.documents.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length);
});

check('organizations: known kind and role, real places served', () => {
  assert.ok(studies.organizations.length >= 100, 'expected at least 100 organizations');
  const bad = [];
  for (const o of studies.organizations) {
    if (!['housing_authority', 'group'].includes(o.kind)) bad.push(o.name + ': kind ' + o.kind);
    if (o.kind === 'group' && !ROLES.has(o.role)) bad.push(o.name + ': role ' + o.role);
    if (o.url && !/^https?:\/\//.test(o.url)) bad.push(o.name + ': url ' + o.url);
    for (const g of o.serves) if (!geos.has(g)) bad.push(o.name + ': unknown geoid ' + g);
  }
  assert.deepEqual(bad, []);
});

check('every hand-added row has a checked date and an https link', () => {
  assert.ok(additions.documents.length > 0, 'no hand rows to check');
  const bad = additions.documents.filter((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d.checked || '') || !/^https:\/\//.test(d.url || ''));
  assert.deepEqual(bad.map((d) => d.id), []);
});

check('a hand row reaches the built file', () => {
  for (const a of additions.documents) {
    assert.ok(studies.documents.some((d) => d.url === a.url && a.covers.every((g) => d.covers.includes(g))), a.id + ' is missing from local-studies.json');
  }
});

for (const [label, obj] of [['local-studies.json', studies], ['local-studies-additions.json', additions], ['local-resources.json', resources]]) {
  check(label + ': no search-engine links stand in for a page', () => {
    const all = strings(obj).filter((s) => /^https?:\/\//.test(s));
    assert.ok(all.length >= (obj === additions ? 1 : 50), 'scan found only ' + all.length + ' links');
    assert.deepEqual(all.filter((s) => SEARCH.test(s) && !/google\.com\/maps\/d\//.test(s)), []);
  });
  check(label + ': no emails or phone numbers (contacts are private)', () => {
    const all = strings(obj);
    assert.deepEqual(all.filter((s) => !/^https?:\/\//.test(s) && (EMAIL.test(s) || (PHONE.test(s) && !OFFICE_LINE.test(s)))), []);
  });
}

if (failures) { console.error('local-studies: ' + failures + ' failed'); process.exit(1); }
console.log('local-studies: PASS (' + studies.documents.length + ' documents, ' + studies.organizations.length + ' organizations)');
