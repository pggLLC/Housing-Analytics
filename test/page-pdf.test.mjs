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

test('guide cards: a bold name and its note are joined, flow arrows sit under their box, a list keeps one number, a bar of boxes is not stray numbers', () => {
  const dom = new JSDOM(`<!doctype html><main id="g">
    <ol class="kit-flow-steps"><li><span aria-hidden="true">1</span><div><b>CHFA awards the credits</b><span>14 of 32 funded.</span><span role="img" aria-label="14 of 32"><i></i></span><a href="https://example.org/s">CHFA award reports</a></div></li></ol>
    <ol class="dg-stack"><li><strong>CHFA</strong><span>Colorado's tax credit agency</span></li><li><span aria-hidden="true">\u2193</span> awards the credits</li><li><strong>The project</strong><span>The developer builds it</span></li></ol>
    <ol><li>1. Will bonds finance half?</li><li>2. Can it win?</li></ol>
    <figure><figcaption>Equity pays 56%</figcaption><div role="img" aria-label="Equity 56%, Loan 30%"><span><b>56%</b></span><span><b>30%</b></span></div><ul><li>Equity $14.0M \u00B7 56%</li><li>Loan $7.5M \u00B7 30%</li></ul></figure>
    <div role="img" aria-label="Rents rose 20% in ten years"><span>20%</span></div>
    <figure><figcaption>Pays 56%</figcaption><div role="img" aria-label="Pays 56%"><b>56%</b></div></figure>
    <figure><p class="sr-only">A long hidden description of the bar that the file does not print</p><div role="img" aria-label="Vacancy fell to 3%"><b>3%</b></div></figure>
  </main>`, { runScripts: 'outside-only', url: 'https://cohoanalytics.com/policy-hub.html' });
  dom.window.eval(SRC);
  const steps = dom.window.CohoPagePdf._collect(dom.window.document.getElementById('g'));
  const b = steps.filter((s) => s.kind === 'bullet').map((s) => s.marker + ' ' + s.depth + ' ' + s.text);
  assert.deepEqual(Array.from(b.slice(0, 6)), [
    '1. 0 CHFA awards the credits \u00B7 14 of 32 funded. \u00B7 CHFA award reports',
    '1. 0 CHFA \u00B7 Colorado\'s tax credit agency',
    '- 1 awards the credits',
    '2. 0 The project \u00B7 The developer builds it',
    '1. 0 Will bonds finance half?',
    '2. 0 Can it win?'
  ]);
  const paras = steps.filter((s) => s.kind === 'para').map((s) => s.text);
  assert.ok(!paras.some((t) => /^56% 30%$|^Equity 56%, Loan 30%$/.test(t)), 'a bar with its own key prints neither its labels nor its description');
  assert.ok(paras.includes('Rents rose 20% in ten years'), 'a bar alone prints its description');
  assert.ok(paras.filter((x) => x === 'Pays 56%').length <= 1, 'a short caption that says it is not repeated (Codex P2 #3206)');
  assert.ok(paras.includes('Vacancy fell to 3%'), 'hidden text in the figure does not hide the description (Codex P2 #3206)');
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

// Codex whole-site review V4 (6 Dec 2026): a file whose last page would hold only its closing lines (a short
// note and How to cite) is written again a little tighter, so the ending stays with the text before it.
// Nothing is dropped; a file that cannot be saved a page is left at the normal spacing.
function fitRun(paras) {
  const body = Array.from({ length: paras }, (_, i) => `<p>Paragraph ${i + 1} ${'word '.repeat(60)}</p>`).join('');
  const dom = new JSDOM(`<!doctype html><html><body><main><article id="a"><h2>Body</h2>${body}<h2>Closing</h2><p>Last note.</p></article></main></body></html>`,
    { runScripts: 'outside-only', url: 'https://cohoanalytics.com/research-brief.html?id=x' });
  const w = dom.window, made = [];
  w.jspdf = { jsPDF: function () {
    const doc = { pages: 1, lines: [],
      internal: { pageSize: { getWidth: () => 612, getHeight: () => 792 } },
      setFont() {}, setFontSize() {}, setTextColor() {}, setDrawColor() {}, setLineWidth() {}, setFillColor() {}, line() {}, rect() {}, addImage() {}, setProperties() {},
      getTextWidth: (t) => String(t).length * 5,
      splitTextToSize: (t, wd) => { const out = []; let line = ''; String(t).split(' ').forEach((x) => { if ((line + ' ' + x).length * 5 > wd && line) { out.push(line); line = x; } else line = line ? line + ' ' + x : x; }); if (line) out.push(line); return out; },
      text(t) { doc.lines.push([].concat(t).join(' ')); }, textWithLink(t) { doc.lines.push(t); },
      addPage() { doc.pages++; }, save() {} };
    made.push(doc); return doc;
  } };
  w.CohoBrand = { ready: () => Promise.resolve(), pdfCover: () => 100, pdfFinish: () => {} };
  w.eval(SRC);
  return w.CohoPagePdf.build({ root: w.document.getElementById('a'), title: 'T' }).then((pdf) => ({ pdf, made }));
}

test('a last page holding only the closing lines is pulled back onto the page before; nothing is dropped', async () => {
  let saved = null, normal = 0;
  for (let n = 4; n <= 60; n++) {
    const { pdf, made } = await fitRun(n);
    if (made.length === 1) normal++;
    else if (!saved && pdf.pages < made[0].pages) saved = { n, pdf, first: made[0] };
  }
  assert.ok(normal > 5, 'most files are written once, at the normal spacing');
  assert.ok(saved, 'some length leaves an orphaned ending that a tighter pass saves');
  const all = saved.pdf.lines.join('\n');
  for (let i = 1; i <= saved.n; i++) assert.ok(all.includes('Paragraph ' + i + ' '), 'paragraph ' + i + ' kept');
  assert.ok(all.includes('Last note.') && /How to cite/.test(all), 'the closing note and How to cite are kept');
  assert.equal(saved.pdf.pages, saved.first.pages - 1, 'one page saved');
});
