# `js/components/coho-brand.js`

coho-brand.js — the COHO Analytics logo on every file the site makes.

Why (paul, 4 Dec 2026): "all downloads should have a cohoanalytics logo", to a
research publisher's standard. One helper so every PDF, Excel workbook, CSV and
chart picture carries the same mark in the same place:
  - PDF: a white cover band on page 1 (full logo top left, clear space at least
    half the mark's height on every side, the kind of document at right), a
    running head with the short title and the small mark on every later page,
    and a footer on every page: "COHO Analytics · cohoanalytics.com" and
    "page of pages".
  - Excel: an "About" cover sheet first, with the logo picture at the top.
  - CSV: the table keeps its header on line 1; two brand lines go after one
    blank line under the data, so data tools still read it cleanly.
  - Chart and map pictures: a white strip under the picture with the source at
    left and the logo at right, never over the data.

The logo files are assets/brand/: coho-logo-white.jpg and coho-mark-white.jpg
(on white, for PDFs, workbooks and pictures: small and opaque), coho-logo.png
and coho-mark.png (see-through, for the web pages and print).

If the logo files cannot be read (offline, blocked), every function still
works and writes the name "COHO Analytics" in words instead of the picture:
a download never fails because of the brand.

window.CohoBrand = { ready, pdfCover, pdfFinish, csvTail, csvAppend,
                     xlsxCover, canvasStrip, NAME, URL, TAGLINE, FILES }

_No documented symbols — module has a file-header comment only._
