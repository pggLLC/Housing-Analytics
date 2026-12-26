# `js/deal-report-pdf.js`

Deal Calculator report PDF: a short written report of the deal, not a
printout of the page.

Why (29 Nov 2026): the calculator PDFs were screenshots cut into page strips
(blank on phones, 7-11 MB). A first text version printed every label and
help line on the page, which read as machine output (paul, 29 Nov). This
writes what a reader needs, in this order:
  - the deal at a glance: one plain paragraph and the key figures;
  - rental: homes and rents by income limit and size, sources and uses, the
    year-1 operating budget, the cash flow and the main assumptions;
  - for-sale: what a buyer can pay, the cost, how the gap might be paid and
    the resale rules compared;
  - an appendix with every input and its source, word for word from the
    deal file's report record.
Blank and zero lines are left out. It computes nothing new: figures are the
calculator's own results, and the page's own display text where it has one.

window.DealReportPdf.build(jsPDF, { title, subtitle, link, place, snapshot, sections }) -> Promise<{ pdf }>

_No documented symbols — module has a file-header comment only._
