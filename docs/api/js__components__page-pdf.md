# `js/components/page-pdf.js`

page-pdf.js — "Download PDF" for a reading page (research briefs, guides, papers).

Why (paul, 4 Dec 2026: "allow each research page to have a download", "utterly ux
professional"): the browser's print dialog is not a download, and a picture of the
page is not a document. This writes a real PDF from the page's own text, the way a
research publisher's file reads:
  - page 1: the COHO Analytics cover band (js/components/coho-brand.js), then the
    title, the publisher and dates, and the page's text in order;
  - headings, paragraphs, lists and tables as text (searchable, copyable), each
    table with its header repeated on a new page;
  - figures (pictures, charts and diagrams drawn on the page) numbered, with their
    captions, so a figure cut out of the file still carries its source;
  - links in the Sources written out in full, and clickable;
  - a "How to cite" line at the end; the running head and a footer with the
    publisher, web address, download date and page of pages on every page.
It reads what is on the page and works out nothing. Closed folds are included:
the file is the whole page. Controls, menus and maps are left out (a map says
where to see it).

window.CohoPagePdf.build({ root, title, kind, meta, url, cite }) -> Promise<jsPDF>
window.CohoPagePdf.download(opts) -> Promise (saves opts.filename or a name from the title)
window.CohoPagePdf.button(opts) -> an HTML string for the page's Download PDF button

_No documented symbols — module has a file-header comment only._
