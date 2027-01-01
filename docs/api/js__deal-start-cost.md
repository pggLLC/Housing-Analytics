# `js/deal-start-cost.js`

js/deal-start-cost.js: the Deal Calculator's starting total development cost, for pages that do not load the
quick estimate (hub/deal-quick.js). The rule, its application list and its growth index are copied from
hub/deal-quick.js word for word, and test/deal-start-cost.test.js fails if the two ever differ, so the full
calculator and the quick estimate start from the same figure (deal calculator deep dive stage 1, paul "build
stage 1", 28 Dec 2026; Methods #m-quick-cost). The full calculator used to start at a flat, invented $20,000,000.

_No documented symbols — module has a file-header comment only._
