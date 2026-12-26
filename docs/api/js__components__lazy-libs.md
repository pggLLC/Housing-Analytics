# `js/components/lazy-libs.js`

lazy-libs.js — loads the big libraries a page needs only now and then, when they are needed.

The Deal Calculator used to load Chart.js, html2canvas and jsPDF (about 235 KB gzipped) before it
could draw anything, though most visits never make a PDF and the chart sits far down the page.
Now the PDF libraries load on the first PDF press and the chart library when the chart comes near
the screen (or a PDF needs it). Same files, same versions; no figure changes.

  CohoLazy.load('pdf')   -> Promise: html2canvas + jsPDF (and Chart.js, so the PDF shows the chart)
  CohoLazy.load('chart') -> Promise: Chart.js, then the site chart theme

A library already on the page is never loaded again. A load that fails or stalls rejects, so each
caller's own fallback (print dialog, no-chart note) still runs.

_No documented symbols — module has a file-header comment only._
