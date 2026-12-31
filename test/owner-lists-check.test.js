// The owner-list check (scripts/audit/owner-lists/check.py) against saved owner copies.
// paul, 30 Dec 2026: "build the owner-list check". A list the owner keeps must match the owner's
// own copy, and an owner copy that could not be read must never count as a match.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const reg = JSON.parse(fs.readFileSync(path.join(root, 'data/audit/owner-lists.json'), 'utf8'));
const confirms = JSON.parse(fs.readFileSync(path.join(root, 'data/audit/open-confirms.json'), 'utf8'));
let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  PASS ' + name); }
  catch (e) { failed++; console.log('  FAIL ' + name + '\n    ' + (e && e.message)); }
}
function run(args, snapDir) {
  const out = path.join(os.tmpdir(), 'owner-lists-' + process.pid + '.json');
  execFileSync('python3', ['scripts/audit/owner-lists/check.py', '--offline', '--today', '2027-01-04',
    '--snapshots', snapDir || 'test/fixtures/owner-lists', '--json', out].concat(args || []), { cwd: root, stdio: 'pipe' });
  const r = JSON.parse(fs.readFileSync(out, 'utf8'));
  fs.unlinkSync(out);
  return r;
}
const byId = (r) => Object.fromEntries(r.results.map((x) => [x.id, x]));

test('every registry row names an owner, a way to compare, and site files that exist', () => {
  const ids = new Set();
  for (const l of reg.lists) {
    assert(l.id && !ids.has(l.id), 'duplicate or missing id ' + l.id); ids.add(l.id);
    assert(l.title && l.owner, l.id + ' needs a title and owner');
    assert(['members', 'statuses', 'count', 'rebuild', 'manual'].includes(l.compare), l.id + ' compare ' + l.compare);
    assert(['cloud', 'browser'].includes(l.owner_copy && l.owner_copy.read_via), l.id + ' read_via');
    if (l.compare === 'manual') assert(l.manual_reason, l.id + ' says why it is manual');
    if (l.compare === 'rebuild') assert(fs.existsSync(path.join(root, l.rebuild.file)), l.rebuild.file);
    for (const s of l.site || []) {
      if (s.optional) continue;
      let file = s.file;
      if (s.from_builder) {
        const src = fs.readFileSync(path.join(root, s.from_builder), 'utf8');
        file = file.replace(/\{([A-Z_]+)\}/g, (_, v) => {
          const m = new RegExp('^' + v + "\\s*=\\s*['\"]([^'\"]+)['\"]", 'm').exec(src);
          assert(m, s.from_builder + ' sets ' + v);
          return m[1];
        });
      }
      assert(!file.includes('*'), l.id + ': no globs; name the copy the builder reads (Codex, HA #3592)');
      assert(fs.existsSync(path.join(root, file)), l.id + ': ' + file);
    }
  }
});

const gitData = () => execFileSync('git', ['status', '--porcelain', '--', 'data'], { cwd: root }).toString();
const before = gitData(); // earlier CI steps may already have changed data/ (manifests, paper figures)
const r = run();
const res = byId(r);

test('the rural resort counties now match DOLA\'s list: Hinsdale and Lake are read from the state list (HA #3582)', () => {
  const rr = res['rural-resort-counties'];
  assert.strictEqual(rr.status, 'match', (rr.differences || []).join('; '));
});

test('a county on the owner\'s list and not the site\'s is a mismatch, named', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-lists-'));
  const snap = JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/owner-lists/rural-resort-counties.json'), 'utf8'));
  snap.members.push('Clear Creek County');
  fs.writeFileSync(path.join(dir, 'rural-resort-counties.json'), JSON.stringify(snap));
  const rr = byId(run(['--only', 'rural-resort-counties'], dir))['rural-resort-counties'];
  fs.rmSync(dir, { recursive: true });
  assert.strictEqual(rr.status, 'mismatch');
  const chfa = rr.differences.find((d) => d.startsWith('data/chfa-income-rent-limits-2026.json'));
  assert(chfa && /clear creek/.test(chfa), rr.differences.join('; '));
});

test('a status that differs is a mismatch; matching statuses are not reported', () => {
  const p = res['prop123-rural-resort-petitions'];
  assert.strictEqual(p.status, 'mismatch');
  assert.deepStrictEqual(p.differences.length, 1, p.differences.join('; '));
  assert(/frisco \[town\] is approved on the site, in_review on the owner/.test(p.differences[0]), p.differences[0]);
});

test('a city and a county of the same name stay two places (Codex, HA #3592)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-lists-'));
  const snap = JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/owner-lists/prop123-rural-resort-petitions.json'), 'utf8'));
  snap.statuses['Town of Frisco'] = 'Approved';
  snap.statuses['Ouray County'] = snap.statuses['City of Ouray'];
  delete snap.statuses['City of Ouray'];
  fs.writeFileSync(path.join(dir, 'prop123-rural-resort-petitions.json'), JSON.stringify(snap));
  const p = byId(run(['--only', 'prop123-rural-resort-petitions'], dir))['prop123-rural-resort-petitions'];
  fs.rmSync(dir, { recursive: true });
  assert.strictEqual(p.status, 'mismatch');
  assert(p.differences.some((d) => /ouray \[city\] is on the site/.test(d)), p.differences.join('; '));
  assert(p.differences.some((d) => /ouray \[county\] is withdrawn on the owner's list, missing on the site/.test(d)), p.differences.join('; '));
});

test('a missing and an extra id are both named', () => {
  const q = res['qct-2027'];
  assert.strictEqual(q.status, 'mismatch');
  assert(q.differences.some((d) => /missing 1 on the owner's list: 08999999999/.test(d)), q.differences.join('; '));
  assert(q.differences.some((d) => /1 not on the owner's list/.test(d)), q.differences.join('; '));
});

test('a DDA missing from a ZIP that two areas share is caught: area code and ZIP compare together (Codex, HA #3592)', () => {
  const d = res['dda-2027'];
  assert.strictEqual(d.status, 'mismatch');
  assert(d.differences.some((x) => /1 not on the owner's list: METRO14500M14500 \| 80516/.test(x)), d.differences.join('; '));
});

test('a stale browser read, a blocked page and an offline cloud read are unconfirmed, never a match', () => {
  assert.strictEqual(res['thiz-facilities'].status, 'unconfirmed');
  assert(/days old/.test(res['thiz-facilities'].detail));
  assert.strictEqual(res['local-commitment'].status, 'unconfirmed');
  assert.strictEqual(res['prop123-jurisdictions'].status, 'unconfirmed');
  assert(!r.results.some((x) => x.status === 'match' && !x.read_at), 'a match always carries the date read');
});

test('an owner copy that is not what it should be (an HTML page) is unconfirmed, and the run goes on (Codex, HA #3592)', () => {
  assert.strictEqual(res['opportunity-zones-2027'].status, 'unconfirmed');
  assert(/unreadable/.test(res['opportunity-zones-2027'].detail), res['opportunity-zones-2027'].detail);
  assert.strictEqual(r.results.length, reg.lists.length, 'every list is reported');
});

test('lists with no machine-readable owner copy are reported every week', () => {
  for (const l of reg.lists.filter((x) => x.compare === 'manual')) assert.strictEqual(res[l.id].status, 'manual');
});

test('open "confirm this" rows older than 7 days are listed; closed ones are not', () => {
  for (const c of confirms.rows) {
    assert(c.id && c.what && c.thread && /^\d{4}-\d{2}-\d{2}$/.test(c.opened), 'row ' + c.id);
    if (c.status === 'closed') assert(c.closed_on && c.quote, c.id + ' closes with a date and a quote');
  }
  const day = (d) => Date.parse(d + 'T00:00:00Z') / 864e5;
  const due = (today) => confirms.rows.filter((c) => c.status === 'open' && day(today) - day(c.opened) > 7).map((c) => c.id).sort();
  assert.deepStrictEqual(r.open_confirms.map((c) => c.id).sort(), due('2027-01-04'));
  const later = run(['--today', '2027-01-20', '--only', 'urban-renewal-authorities']);
  assert.deepStrictEqual(later.open_confirms.map((c) => c.id).sort(), due('2027-01-20'));
  assert(later.open_confirms.length > 0, 'the seeded rows are listed once they are a week old');
});

test('the check leaves the working tree as it found it', () => {
  assert.strictEqual(gitData(), before);
});

console.log(`\nowner-lists-check: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
