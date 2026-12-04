/** ExportPanel PDF: one page-sized JPEG per page, not the whole capture again on every page
 * (the Deal Calculator "Export PDF" made a ~490 MB file), and the caller learns when it is done. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'js/components/export-panel.js'), 'utf8');

function load({ captureHeight = 9000, captureWidth = 1200, brand = null } = {}) {
  const added = [];
  let saved = null;
  let prints = 0;
  const fakeCanvas = (w, h) => ({ width: w, height: h, toDataURL: (type) => 'data:' + type + ',' + w + 'x' + h });
  const document = {
    querySelector: () => ({}),
    documentElement: {},
    createElement: () => {
      const c = fakeCanvas(0, 0);
      c.getContext = () => ({ fillRect() {}, drawImage() {}, set fillStyle(v) {} });
      c.toDataURL = (type) => 'data:' + type + ',' + c.width + 'x' + c.height;
      return c;
    },
    addEventListener() {},
  };
  class JsPDF {
    constructor() { this.pages = 1; this.internal = { pageSize: { getWidth: () => 612, getHeight: () => 792 } }; }
    addPage() { this.pages++; }
    addImage(data, fmt, x, y, w, h) { added.push({ page: this.pages, data, fmt, y, h }); }
    save(name) { saved = { name, pages: this.pages }; }
  }
  const window = {
    document,
    getComputedStyle: () => ({ getPropertyValue: () => '#fff' }),
    html2canvas: async () => fakeCanvas(captureWidth, captureHeight),
    jspdf: { jsPDF: JsPDF },
    print: () => { prints++; },
    console,
  };
  if (brand) window.CohoBrand = brand;
  window.window = window;
  vm.runInNewContext(SRC, Object.assign({}, window, { window, globalThis: window, self: window, getComputedStyle: window.getComputedStyle, Blob: class {}, URL: { createObjectURL() { return ''; }, revokeObjectURL() {} } }));
  return { ExportPanel: window.ExportPanel, added, saved: () => saved, prints: () => prints };
}

test('Deal Calculator PDF is page-sized JPEG slices, and exportDeal returns a promise', async () => {
  const { ExportPanel, added, saved, prints } = load();
  assert.ok(ExportPanel, 'ExportPanel did not load');
  const made = ExportPanel.exportDeal({});
  assert.equal(typeof (made && made.then), 'function', 'exportDeal must return a promise so the page can leave print layout');
  await made;
  const pagePx = 1200 * (792 / 612);
  const pages = Math.ceil(9000 / pagePx);
  assert.equal(saved().pages, pages);
  assert.equal(added.length, pages, 'one image per page');
  for (const img of added) {
    assert.equal(img.fmt, 'JPEG');
    assert.equal(img.y, 0, 'each page draws its own slice from the top, not the whole capture offset');
    assert.ok(img.h <= 792 + 612 / 1200, 'a slice is no taller than a page (to within one rounded pixel)');
  }
  const total = added.reduce((t, img) => t + img.h, 0);
  assert.ok(Math.abs(total - 9000 * (612 / 1200)) < 0.01, 'the slices cover the whole capture, nothing lost or repeated');
  assert.equal(prints(), 0);
});

// With the COHO Analytics brand (js/components/coho-brand.js): the picture sits inside 40 pt margins, below the cover
// band on page 1 and the running head after it, and every page gets the footer; still nothing lost or repeated.
test('Branded PDF keeps the picture inside the margins, under the cover band, and finishes every page', async () => {
  const calls = { cover: 0, finish: 0 };
  const brand = {
    ready: () => Promise.resolve(),
    pdfCover: () => { calls.cover++; return 100; },
    pdfFinish: () => { calls.finish++; },
  };
  const { ExportPanel, added, saved } = load({ brand });
  await ExportPanel.exportDeal({});
  assert.equal(calls.cover, 1, 'one cover band, on page 1');
  assert.equal(calls.finish, 1, 'the running head and footer are drawn once, over every page');
  const ratio = (612 - 80) / 1200;
  for (const img of added) {
    assert.equal(img.y, img.page === 1 ? 100 : 40, 'page 1 starts under the cover band, later pages at the top margin');
    assert.ok(img.y + img.h <= 792 - 40 + ratio, 'the slice ends above the bottom margin (to within one rounded pixel)');
  }
  const total = added.reduce((t, img) => t + img.h, 0);
  assert.ok(Math.abs(total - 9000 * ratio) < 0.01, 'the slices cover the whole capture, nothing lost or repeated');
  assert.equal(saved().pages, added.length, 'one picture per page');
});
