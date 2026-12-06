#!/usr/bin/env node
'use strict';
// The Deal Calculator report never ends on a page holding only its last line or two (Codex whole-site review V4,
// 6 Dec 2026: the invented MIHTC PDF's tenth page held only "Limitations" and one sentence).
//
// js/deal-report-pdf.js writes the report; when its last page would be filled less than a quarter, it writes it
// again with a little less space between lines and blocks, and keeps that copy only if it saves the page. Checked
// here with a jsPDF stand-in that records every line of text, its page and its height on the page:
//   - an orphaned last page is pulled back, and the shorter file has every line of the normal one, in order;
//   - a file whose last page cannot be saved keeps the normal spacing;
//   - a file that ends well is written once, at the normal spacing;
//   - the spacing is back to normal for the next report.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'deal-report-pdf.js'), 'utf8');
const g = { document: { querySelectorAll: () => [], getElementById: () => null } };
g.window = g;
vm.createContext(g);
vm.runInContext(src, g);

let made = [];
function StubPdf() {
  const doc = { pages: 1, lines: [] };
  const api = {
    doc,
    internal: { pageSize: { getWidth: () => 612, getHeight: () => 792 }, getNumberOfPages: () => doc.pages },
    addPage() { doc.pages++; return api; },
    text(t, x, y) { doc.lines.push({ page: doc.pages, y, text: [].concat(t).join(' ') }); return api; },
    textWithLink(t, x, y) { doc.lines.push({ page: doc.pages, y, text: t }); return api; },
    splitTextToSize(t, w) {
      const out = []; let line = '';
      String(t).split(' ').forEach((x) => { if ((line + ' ' + x).length * 4.5 > w && line) { out.push(line); line = x; } else line = line ? line + ' ' + x : x; });
      if (line) out.push(line);
      return out;
    },
    getTextWidth: (t) => String(t).length * 4.5,
    setFont() { return api; }, setFontSize() { return api; }, setTextColor() { return api; }, setDrawColor() { return api; },
    setLineWidth() { return api; }, line() { return api; }, setFillColor() { return api; }, rect() { return api; }, setPage() { return api; }
  };
  made.push(doc);
  return api;
}

// A for-sale report with no figures and an appendix of `n` method notes, then the limitations line.
async function report(n) {
  made = [];
  const sections = [
    { key: 'methodology', heading: 'How each figure was calculated', entries: Array.from({ length: n }, (_, i) => ({ text: 'Figure ' + (i + 1) + ': ' + 'word '.repeat(20).trim() })) },
    { key: 'limitations', heading: 'Limitations', entries: [{ text: 'Screening only - not underwriting, an appraisal or a formal market study.' }] }
  ];
  const out = await g.DealReportPdf.build(StubPdf, { result: {}, snapshot: { dealMode: 'ownership', outputs: {} }, sections });
  return { doc: out.pdf.doc, passes: made.slice() };
}
const words = (doc) => doc.lines.map((l) => l.text);
const lastPageLines = (doc) => doc.lines.filter((l) => l.page === doc.pages).length;

(async () => {
  // 60 notes end part way down a page: written once, at the normal spacing.
  const fine = await report(60);
  assert.equal(fine.passes.length, 1, 'a file that ends well is written once');

  // 84 notes: at the normal spacing the fourth page holds only the limitations heading and its sentence.
  const orphan = await report(84);
  const normal = orphan.passes[0];
  assert.equal(normal.pages, 4, 'the case should overflow by a line or two at the normal spacing');
  assert.ok(lastPageLines(normal) <= 3, 'the normal pass should leave only a line or two on its last page, not ' + lastPageLines(normal));
  assert.equal(orphan.doc.pages, 3, 'an orphaned last page is pulled back: ' + orphan.doc.pages + ' pages');
  assert.notEqual(orphan.doc, normal, 'the tighter copy is the one kept');
  assert.deepEqual(words(orphan.doc), words(normal), 'the shorter file has every line of the normal one, in the same order');
  assert.ok(words(orphan.doc).includes('Limitations'), 'the limitations heading is still written');

  // 91 notes: nine lines on the last page, more than a little tightening can bring back; the normal file is kept.
  const stuck = await report(91);
  assert.ok(stuck.passes.length > 1, 'an underfilled last page is tried tighter');
  assert.equal(stuck.doc, stuck.passes[0], 'a tighter copy that saves no page is not used');
  assert.equal(stuck.doc.pages, 4);

  // The same report again after the tight runs above: the same lines at the same heights (spacing back to normal).
  const again = await report(60);
  assert.deepEqual(again.doc.lines, fine.doc.lines, 'the spacing is back to normal for the next report');

  console.log('deal-report-pdf-last-page: 4 cases passed (orphan pulled back with every line kept; no saving kept normal; normal written once; spacing reset)');
})().catch((e) => { console.error(e); process.exit(1); });
