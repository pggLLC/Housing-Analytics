// js/components/page-pdf.js: the research-page "Download PDF" reads the page's own text in order,
// joins a source's title to its publisher instead of running them together, says where to see a
// live map, leaves controls out, and writes the COHO Analytics cover and footer on the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'js/components/page-pdf.js'), 'utf8');

const PAGE = `<!doctype html><html><body><main><article id="a">
  <header><h1>Fee reductions</h1><p class="brief-meta">Published Sep 26, 2026<button class="brief-download-top" data-page-pdf="#a">Making the PDF…</button></p></header>
  <section><h2>Takeaway</h2><p>Towns waive fees — some of them… ≤ 50%.</p></section>
  <section><h2>Rules</h2><ul><li>One</li><li>Two<ul><li>Two, inner</li></ul></li></ul>
    <table><caption>How the fee changes</caption><thead><tr><th>Type</th><th>Records</th></tr></thead>
      <tbody><tr><td>Waived</td><td>53</td></tr></tbody></table>
    <div class="brief-map"><button>All of Colorado</button><ul><li>Awarded (9)</li></ul></div>
    <button>Open the table</button>
    <details><summary>More detail</summary><p>Hidden fold text.</p></details>
  </section>
  <section><h2>Sources</h2><ol><li><a href="https://example.org/a">Title A</a><p class="brief-meta">Publisher · 2026-06-10</p></li></ol>
    <p><a href="data/policy_briefs_curated.json">Download the data (JSON)</a></p></section>
</article></main></body></html>`;

function load(withPdf) {
  const dom = new JSDOM(PAGE, { runScripts: 'outside-only', url: 'https://cohoanalytics.com/research-brief.html?id=x' });
  const w = dom.window;
  const calls = { text: [], pages: 1, cover: 0, finish: 0, links: [], saved: null };
  if (withPdf) {
    w.jspdf = { jsPDF: function () {
      return {
        internal: { pageSize: { getWidth: () => 612, getHeight: () => 792 } },
        setFont() {}, setFontSize() {}, setTextColor() {}, setDrawColor() {}, setLineWidth() {}, setFillColor() {}, line() {}, rect() {}, addImage() {},
        setProperties(p) { calls.props = p; },
        getTextWidth: (t) => String(t).length * 5,
        splitTextToSize: (t, wd) => { const out = []; let line = ''; String(t).split(' ').forEach((x) => { if ((line + ' ' + x).length * 5 > wd && line) { out.push(line); line = x; } else line = line ? line + ' ' + x : x; }); if (line) out.push(line); return out; },
        text(t) { calls.text.push([].concat(t).join(' ')); },
        textWithLink(t, x, y, o) { calls.links.push(o.url); calls.text.push(t); },
        addPage() { calls.pages++; },
        save(name) { calls.saved = name; }
      };
    } };
    w.CohoBrand = { ready: () => Promise.resolve(), pdfCover: () => { calls.cover++; return 100; }, pdfFinish: () => { calls.finish++; } };
  }
  w.eval(SRC);
  return { w, calls };
}

test('reads the page in order: headings, text, nested lists, tables, folds; leaves controls and map buttons out', () => {
  const { w } = load(false);
  const steps = w.CohoPagePdf._collect(w.document.getElementById('a'));
  const flat = steps.map((s) => s.kind + ':' + (s.text || (s.rows && s.rows.map((r) => r.join('|')).join('/')) || s.url || ''));
  const want = ['para:Published Sep 26, 2026', 'heading:Takeaway', 'heading:Rules', 'bullet:One', 'bullet:Two', 'bullet:Two, inner',
    'table:Type|Records/Waived|53', 'para:Map: open this page on cohoanalytics.com to see it.', 'heading:More detail', 'para:Hidden fold text.',
    'heading:Sources', 'bullet:Title A · Publisher · 2026-06-10', 'para:Download the data (JSON)', 'link:https://cohoanalytics.com/data/policy_briefs_curated.json'];
  for (const x of want) assert.ok(flat.includes(x), `missing ${x}\n${flat.join('\n')}`);
  assert.ok(flat.indexOf('heading:Takeaway') < flat.indexOf('heading:Rules') && flat.indexOf('heading:Rules') < flat.indexOf('heading:Sources'));
  assert.equal(steps.find((s) => s.text === 'Two, inner').depth, 1);
  assert.equal(steps.find((s) => s.kind === 'table').headRows, 1);
  assert.equal(steps.find((s) => /^Title A/.test(s.text || '')).url, 'https://example.org/a');
  assert.ok(!flat.some((x) => /All of Colorado|Awarded \(9\)|Open the table|Making the PDF|Fee reductions$/.test(x)), 'controls (including a button inside the date line, Codex P1 #3203), map key or the title (it is on the cover) leaked in');
});

test('text the standard PDF fonts cannot draw is swapped, never dropped silently into boxes', () => {
  const { w } = load(false);
  assert.equal(w.CohoPagePdf._clean('a — b … ≤ 5 “q” 🏠'), 'a - b ... <= 5 "q"');
});

test('the file has the COHO cover and footer, the title, every source address as a link, and How to cite', async () => {
  const { w, calls } = load(true);
  const root = w.document.getElementById('a');
  await w.CohoPagePdf.download({ root, title: 'Fee reductions', kind: 'Research brief', url: 'cohoanalytics.com/research-brief.html?id=x' });
  assert.equal(calls.cover, 1);
  assert.equal(calls.finish, 1);
  assert.equal(calls.saved, 'coho-fee-reductions.pdf');
  assert.equal(calls.props.author, 'COHO Analytics');
  const all = calls.text.join('\n');
  for (const t of ['Fee reductions', 'Takeaway', 'Towns waive fees - some of them... <= 50%.', 'Waived', 'Hidden fold text.', 'How to cite: COHO Analytics, "Fee reductions," cohoanalytics.com/research-brief.html?id=x'])
    assert.ok(all.includes(t), `missing ${t}`);
  assert.deepEqual(calls.links, ['https://example.org/a', 'https://cohoanalytics.com/data/policy_briefs_curated.json']);
  assert.equal(root.querySelector('details').open, false, 'a closed fold is put back closed');
});
