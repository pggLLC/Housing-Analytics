// Guide template: a written page from the live site, word for word, set in the lab's design.
// The text comes from site/guides/<slug>.json (scripts/build-guide-pages.js); the lab adds the
// page head, the key facts with their sources, a contents list, one diagram and the Next box.
(function (global) {
  'use strict';

  var Shell = global.LabShell, T = global.LabTpl;
  var esc = Shell.esc;
  var cache = {};

  // Per guide: where it sits, its key facts (each quoted from the guide, with the guide's own source),
  // and where to go next. Facts and the diagram are the lab's additions and say so on the page.
  function aboutToMethods(title, more) {
    return function (html) {
      var T = global.LabTpl;
      if (!T || !T.summary) return html;
      return T.summary({ from: 'How the numbers are made (Methods)', href: '#/guide/methods', title: title, more: more }) +
        '<details class="counted"><summary>The short version on this page</summary>' + html + '</details>';
    };
  }

  var GUIDES = {
    'lihtc-basics': {
      menu: 'deal', says: { 'key-concepts': '4% or 9%: which path; the compliance period and what comes after; what stops deals closing; how credits become equity; and Colorado’s state credit.', resources: 'Reports and pages for further reading.' },
      // Plain words for a newcomer (paul, 25 Nov 2026: "does this make sense, is it intuitive?").
      facts: [
        { value: 'About $90K a year', label: 'in 9% credits for each $1M of eligible basis (building costs, not land), for 10 years, when every home is affordable (about $740K of equity at $0.82)', source: 'IRC §42(b); Novogradac 2026-Q2', href: 'https://www.law.cornell.edu/uscode/text/26/42' },
        { value: 'About $40K a year', label: 'in 4% credits for each $1M of eligible basis, for 10 years, when every home is affordable (about $330K of equity at $0.83)', source: 'IRC §42(b); Novogradac 2026-Q2', href: 'https://www.law.cornell.edu/uscode/text/26/42' },
        { value: '14 of 32', label: 'applications for 9% credits that CHFA funded in 2026', source: 'CHFA applicant and award reports', href: 'https://www.chfainfo.com/rental-housing/housing-credit/awards' },
        { value: '9 of 26', label: 'applications for 4% credits with state credit that CHFA funded in Round Two, 2026', source: 'CHFA applicant and award reports', href: 'https://www.chfainfo.com/rental-housing/housing-credit/awards' },
        { value: '40 / 30 years', label: 'minimum affordability in Colorado: 40 for 9% deals, 30 for 4% deals', source: 'CHFA 2027–28 QAP, Threshold #14', href: 'https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US' }
      ],
      // Read in this order, under plain headings; the words inside each part are the live page's own.
      introTitle: 'Who\u2019s involved',
      order: ['key-concepts', 'housing-authorities', 'developers', 'investors', 'resources'],
      titles: { 'key-concepts': 'Key terms', 'housing-authorities': 'How CHFA awards credits', developers: 'For developers: structuring a deal', investors: 'For investors: what to check', resources: 'More sources' },
      diagram: function (g) { return partners() + payStack(g) + creditCompare(g); },
      // What a newcomer needs stays open; every other panel folds shut behind a one-line summary.
      // Keys are section id / panel number. The summaries are the lab's, from each panel's own text.
      // Word plan (paul 4 Dec 2026, "go with your picks"): the flow above now carries the first screen, so the two
      // panels that stayed open fold too, each behind a line from its own text. Nothing is removed.
      open: [],
      // The three parties in words fold under the drawing of them.
      introFold: 'The three parties, in words: the developer, the housing agency and the investor',
      // How a tax credit becomes homes, in five stations. Each station carries one of the guide's key facts with
      // its source, so the flow replaces the facts strip without losing a figure.
      flow: function () {
        var T = global.LabTpl, F = GUIDES['lihtc-basics'].facts;
        if (!T || !T.flow) return '';
        return T.flow({ id: 'lihtc-flow', title: 'How a tax credit becomes homes', steps: [
          { title: 'CHFA awards the credits', text: F[2].value + ' ' + F[2].label + '.', html: T.dots(32, 14, '14 of 32 applications funded'), src: [F[2].source, F[2].href] },
          { title: 'Or bonds bring them', text: 'The 4% path: tax-exempt bonds carry the credits. ' + F[3].value + ' ' + F[3].label + '.', src: [F[3].source, F[3].href] },
          { title: 'A syndicator sells them', text: 'to investors, usually banks, who pay cash up front for credits they claim over 10 years.' },
          // The two credit facts in one line: same figures and conditions as the facts above, shorter.
          { title: 'The cash builds the homes', text: 'For each $1M of eligible basis (building costs, not land), when every home is affordable: about $90K a year in 9% credits or $40K in 4% credits, for 10 years. At $0.82 and $0.83 per credit dollar that is about $740K or $330K of cash up front. Less debt means lower rents.', src: [F[0].source, F[0].href] },
          { title: 'Rents stay low', text: F[4].value + ': ' + F[4].label + '.', src: [F[4].source, F[4].href] }
        ] });
      },
      fold: {
        'key-concepts/0': 'Same federal credit, two ways in: 9% is won in CHFA\u2019s yearly contest, 4% comes with tax-exempt bonds. Two questions decide which, with award counts for 2024 to 2026 and a side-by-side table.',
        'key-concepts/1': 'Not \u201c15 years and done\u201d: credits for 10 years, compliance for 15, then an extended use agreement for 30 or more, and why qualified-contract exits are rare in Colorado.',
        'developers/0': 'The timeline phase by phase, from site and market study through construction, lease-up and compliance.',
        'developers/1': 'A sample $25M, 100-home budget: tax credit equity covers 56% and the permanent loan 30%.',
        'key-concepts/2': 'An award does not guarantee closing. The risks that stall Colorado deals, such as water supply, with the Colorado rule behind each.',
        'key-concepts/3': 'Credits become cash when a syndicator sells them to investors; the price per credit dollar sets the equity.',
        'key-concepts/4': 'Colorado\u2019s state credit (HB 24-1434) adds a second equity layer on top of the federal credit.',
        'key-concepts/5': 'Two podcasts for keeping current: Tax Credit Tuesday and UCLA Housing Voice.',
        'housing-authorities/0': 'CHFA writes the QAP, scores applications and runs two competitive rounds a year: 9% with state credit in Round One (applications February 1, 2027) and 4% with state credit in Round Two (August 2, 2027). The 2027–28 caps and gap money for both rounds.',
        'housing-authorities/1': 'The largest scoring lines for CHFA\u2019s 2027 Round One, led by low-income targeting.',
        'investors/0': 'What investors get: credits over 10 years, depreciation and a passive ownership share.',
        'investors/1': 'A numbered checklist, starting with the development team and the market and site.',
        'investors/2': '2026 pricing: $0.82 national for 9%, $0.83 for 4%, $0.81 Colorado median (Novogradac 2026-Q2).',
        'resources/0': 'Related COHO pages and outside sources: Novogradac, HUD, NCSHA and others.'
      },
      next: [{ href: '#/deal-calculator', label: 'Test a LIHTC deal in the Quick tax credit estimate →' }, { href: '#/guide/deal-team', label: 'Who does what on a deal', secondary: true }]
    },
    // Article pages copied word for word by scripts/build-guide-pages.js (mode 'h2'). No facts strip: a fact
    // would have to quote the page, and these pages lead with their own short answer.
    'deal-team': { menu: 'deal',
      // Picture kit (paul 4 Dec 2026, "more graphic"): the team drawn in the order it joins a deal, each station a
      // restatement of the intro's own sourced line; the intro in words folds under the who-works-for-whom drawing.
      introFold: 'Each role in words, with the rule that creates it',
      flow: function () {
        var T = global.LabTpl, QAP = 'https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US';
        if (!T || !T.flow) return '';
        return T.flow({ id: 'dt-flow', title: 'The team, in the order it joins a deal', steps: [
          { title: 'Community development', text: 'Before applying: meetings and hearings win the town’s yes. Every application must describe its outreach.', href: '#/guide/deal-team?at=dt-community', jump: 'dt-community', src: ['CHFA 2027–28 QAP, Thresholds 13 and 15', QAP] },
          { title: 'Lawyers', text: 'Before applying: form the ownership entity and draft the partnership with the syndicator.', href: '#/guide/deal-team?at=dt-legal', jump: 'dt-legal', src: ['CHFA 2027–28 QAP, section 3.D.2', QAP] },
          { title: 'Investment bankers', text: 'On bond deals: sell the tax-exempt bonds behind most larger (4%) deals. They sell bonds, not tax credits.', href: '#/guide/deal-team?at=dt-bankers', jump: 'dt-bankers', src: ['26 U.S.C. 103', 'https://www.law.cornell.edu/uscode/text/26/103'] },
          { title: 'Syndicator and banks', text: 'Turn the federal credit into cash from investors, mostly banks, then watch the property through year 15.', href: '#/guide/deal-team?at=dt-syndicators', jump: 'dt-syndicators', src: ['26 U.S.C. 42', 'https://www.law.cornell.edu/uscode/text/26/42'] },
          { title: 'Rents stay low', text: 'For at least 40 years on 9% deals and 30 on 4% deals, under CHFA’s recorded restriction.', src: ['CHFA 2027–28 QAP, Threshold 14', QAP] }
        ] });
      },
      inserts: { 'dt-cra': function (html, params) { return global.LabCra ? global.LabCra.insert(html, params) : html; } }, diagram: cardsFrom({ from: 'dt-team', rows: true, title: 'Who works for whom on a deal', max: 9 }), introTitle: 'In short', next: [{ href: '#/guide/lihtc-basics', label: 'LIHTC basics \u2192' }, { href: '#/deal-calculator', label: 'Test a LIHTC deal', secondary: true }] },
    // Part of the live Deal calculator page: its reading sections, below the calculator there.
    'deal-reading': { menu: 'deal', diagram: cardsFrom({ from: 'what-makes-lihtc-deals-actually-hard', title: 'What makes LIHTC deals hard' }), introTitle: 'In short', next: [{ href: '#/deal-calculator', label: 'Back to the Quick tax credit estimate \u2192' }, { href: '#/guide/lihtc-basics', label: 'LIHTC basics', secondary: true }] },
    'green-building': { answer: 'What CHFA asks of every tax credit building on energy and green design, what it costs, and what still earns points.', menu: 'deal', diagram: cardsFrom({ from: 'gb-requirements', title: 'What CHFA requires of every project' }), introTitle: 'In short', next: [{ href: '#/deal-calculator', label: 'Test a LIHTC deal \u2192' }, { href: '#/guide/lihtc-basics', label: 'LIHTC basics', secondary: true }] },
    'resident-services': { menu: 'deal', diagram: cardsFrom({ from: 'rs-how', kind: 'flow', title: 'How services help, step by step' }), introTitle: 'In short', next: [{ href: '#/guide/deal-team', label: 'Who does what on a deal \u2192' }, { href: '#/deal-calculator', label: 'Test a LIHTC deal', secondary: true }] },
    // The legislation watch reads the same record as Legislation: one card here, the full list one tap down
    // (one-home proposal item 16, paul "go remaining duplicates", 18 Nov 2026). Scopes as the live page lists them.
    'cra-pricing': { menu: 'deal', inserts: { 'tax-credit-legislation-watch': function (html) {
      var T = global.LabTpl, E = global.LabEquity;
      if (!T || !E || !E.lawWatch || !global.LabUI) return html;
      var s = global.LabUI.load({ law: E.FILES.law });
      return (s.data ? E.lawWatch(s.data.law, ['cra', 'lihtc', 'nmtc', 'itc-ptc']) : '') + '<details class="counted"><summary>Every law and rule on this page</summary>' + html + '</details>';
    } }, diagram: craBars, introTitle: 'In short', next: [{ href: '#/deal-calculator', label: 'Test equity prices in the Quick tax credit estimate \u2192' }, { href: '#/guide/deal-team', label: 'Which banks invest', secondary: true }] },
    'ahcia': { menu: 'policy', diagram: cardsFrom({ from: 'key-provisions-impacting-lihtc-productio', title: 'The key provisions for tax credit production' }), introTitle: 'In short', next: [{ href: '#/equity-pricing', label: 'What credits sell for now \u2192' }, { href: '#/guide/lihtc-basics', label: 'LIHTC basics', secondary: true }] },
    'fair-housing': { answer: 'What the 2025 to 2026 federal changes did to fair housing enforcement, and what still protects renters and buyers.', menu: 'policy', diagram: cardsFrom({ from: 'what-is-changing-and-what-is-not', title: 'What survives, and what has gone' }), introTitle: 'In short', next: [{ href: '#/places', label: 'See a place\u2019s needs \u2192' }, { href: '#/guide/housing-authority', label: 'Starting a housing authority', secondary: true }] },
    // Read from the live page at a newer commit than the pin (latest: true in the build); it has no intro before its first heading.
    'federal-rules': { menu: 'policy', introTitle: 'In short',
      // Picture kit (paul 4 Dec 2026): the ranked changes drawn as five aims, each station opening its part of the
      // guide; the law-by-law table of what already changed folds behind one line. Words unchanged.
      flow: function () {
        var T = global.LabTpl, R = '#/guide/federal-rules?at=g-';
        if (!T || !T.flow) return '';
        function st(id, title, text) { return { title: title, text: text, href: R + id, jump: 'g-' + id }; }
        return T.flow({ id: 'fr-flow', title: 'The changes, ranked, in five aims', steps: [
          st('1-targeting-help-at-those-in-most-need', 'Aim at those in most need', 'Point federal money at the households with the least.'),
          st('2-cutting-cost-with-rate-programs-like-w', 'Cut the cost of borrowing', 'Rate programs like Wyoming\u2019s.'),
          st('3-overhead-and-operating-fixes-that-stre', 'Cut overhead', 'Fixes that strengthen gap financing: small federal dollars, USDA Section 538, energy programs.'),
          st('4-other-states-programs-including-the-mo', 'Learn from other states', 'Including the move to all-electric housing.'),
          st('5-a-national-mobile-home-park-stabilizat', 'Keep homes people own', 'Mobile home parks and shared equity for renters and owners.')
        ] });
      },
      inserts: (function () {
        function wrap(label) { return function (html) {
          var mins = Math.max(1, Math.round(html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length / 220));
          return '<details class="kit-fold"><summary>' + label + ' <span class="note">(about ' + mins + ' min)</span></summary>' + html + '</details>'; }; }
        var o = { '0-what-already-changed': wrap('What Congress and HUD already changed, law by law'), 'what-we-could-not-confirm': wrap('What we could not confirm') };
        ['1-targeting-help-at-those-in-most-need', '2-cutting-cost-with-rate-programs-like-w', '3-overhead-and-operating-fixes-that-stre', '3a-small-federal-dollars-that-federalize',
          '3b-making-usda-section-538-easier-to-use', '3c-bringing-back-the-federal-energy-prog', '4-other-states-programs-including-the-mo', '5-a-national-mobile-home-park-stabilizat',
          '5b-a-federal-shared-equity-program-for-r'].forEach(function (id) { o[id] = wrap('The detail, with sources'); });
        return o;
      })(), next: [{ href: '#/legislation', label: 'Laws COHO tracks \u2192' }, { href: '#/guide/fair-housing', label: 'Fair housing', secondary: true }] },
    'housing-authority': { facts: [{ value: '3', label: 'Ways to form one: city or town, county, or joint', source: 'C.R.S. 29-4 and 29-1-204.5', href: 'https://leg.colorado.gov/colorado-revised-statutes' }, { value: 'Up to 11', label: 'Commissioners on a county authority (up to 9 for a city or town)', source: 'C.R.S. 29-4-204, 29-4-504', href: 'https://leg.colorado.gov/colorado-revised-statutes' }, { value: 'Up to 1%', label: 'Sales or use tax a joint authority can levy with voter approval, or up to 5 mills', source: 'C.R.S. 29-1-204.5', href: 'https://leg.colorado.gov/colorado-revised-statutes' }], menu: 'policy', diagram: cardsFrom({ from: 'ha-routes', rows: true, title: 'Three ways to form a housing authority' }), introTitle: 'In short', next: [{ href: '#/places', label: 'Check your place\u2019s needs \u2192' }, { href: '#/guide/deal-team', label: 'Who does what in a deal', secondary: true }] },
    'white-paper': { menu: 'policy', download: true, says: true, ledeAsNote: true, answer: 'A guide for planners: free housing data for every Colorado county, town and unincorporated community, and the five questions it answers, in order.', diagram: cardsFrom({ from: 'five-questions-and-why-they-are-different', kind: 'flow', title: 'Five questions, in the order the site asks them', max: 5 }), introTitle: 'In short', next: [{ href: '#/guide/working-paper', label: 'The working paper \u2192' }, { href: '#/places', label: 'Find a place', secondary: true }] },
    'working-paper': { menu: 'policy', download: true, says: true, ledeAsNote: true, answer: 'What building a housing-data system for every Colorado town taught: county averages hide what a town needs, and a blank is not a zero.', diagram: cardsFrom({ from: '01-what-the-data-taught-us', title: 'Three lessons from the data' }), introTitle: 'In short', next: [{ href: '#/guide/white-paper', label: 'The white paper \u2192' }, { href: '#/places', label: 'Find a place', secondary: true }] },
    'methods': { menu: 'data', says: true, ledeAsNote: true, answer: 'How every figure on the site is worked out, with the known gaps listed: the conventions, capture rates, the rental and ownership screen, homes needed, and methods retired and replaced.', diagram: cardsFrom({ from: '10-why-this-method-and-not-another', title: 'Why this method and not another' }), introTitle: 'In short', next: [{ href: '#/data/sources', label: 'Every source and how fresh it is \u2192' }, { href: '#/places', label: 'See the numbers for a place', secondary: true }] },
    // The renter page sits under Housing help, which is not one of the five menus.
    'renter-help': { answer: 'Where Colorado renters can get help now: rent help, eviction and legal help, an affordable place to rent, and vouchers.', facts: [{ value: '2-1-1', label: 'Shelter, food and rent help; or text your ZIP code to 898-211', source: '2-1-1 Colorado', href: 'https://www.211colorado.org/' }, { value: '1-844-926-6632', label: 'Evictions and lease questions', source: 'Colorado Housing Connects', href: 'https://coloradohousingconnects.org/' }, { value: '(303) 838-1200', label: 'Behind on rent with an eviction notice: CARE Center, weekdays 8:30 to 5:30', source: 'Division of Housing', href: 'https://doh.colorado.gov/emergency-rental-assistance' }], diagram: cardsFrom({ from: 'start-here', kind: 'phones', title: 'Who to call' }), crumbs: [{ label: 'Home', href: '#/' }, { label: 'Housing help', href: '#/assistance' }], introTitle: 'In short', next: [{ href: '#/assistance', label: 'Help to buy or keep a home \u2192' }, { href: '#/places', label: 'Housing need in your town', secondary: true }] },
    // The full homebuyer page: every program card (open, expired and proposed) and the local help list, as its own
    // page draws them from the site's program file. Housing help (#/assistance) is the short way in.
    'homebuyer-help': { answer: 'Down payment help, grants, tax credits and property tax relief you can apply for as a Colorado homebuyer.', ledeAsNote: true, crumbs: [{ label: 'Home', href: '#/' }, { label: 'Housing help', href: '#/assistance' }], introTitle: 'Start here', next: [{ href: '#/assistance', label: 'All housing help \u2192' }, { href: '#/for-sale', label: 'What a household can afford to buy', secondary: true }] },
    // Batch 2 (paul 15 Nov, one home per analysis): how the numbers are made lives on Methods. About's Methodology
    // part becomes a card to it (Site Calculations stays: Methods does not hold those formulas), with About's own short text kept in a fold beneath, so nothing is lost.
    'about': { menu: 'data', inserts: { 'methodology': aboutToMethods('How COHO builds its figures', 'Town figures from HUD’s place file, cost burden, the seven ownership models, the scoring chain, how missing figures are handled, and why each method was chosen.') },
      diagram: cardsFrom({ from: 'core-sources', title: 'Where the data comes from' }), introTitle: 'In short', next: [{ href: '#/guide/methods', label: 'How the numbers are made \u2192' }, { href: '#/data/sources', label: 'Data sources', secondary: true }] },
    // Its words are on the site's own page (preservation-guide.html), written from the primary sources each section links.
    'preservation': {
      menu: 'policy', introTitle: 'Why it matters',
      facts: [
        { value: 'Nearly 21,000', label: 'Restricted rental homes whose restrictions end in the next 15 years (Dec 2024)', source: 'CHFA, Preservation', href: 'https://www.chfainfo.com/rental-housing/preservation' },
        { value: '40 years', label: 'Minimum affordability after a local government buys under HB24-1175', source: 'HB24-1175', href: 'https://content.leg.colorado.gov/sites/default/files/2024a_1175_signed.pdf' },
        { value: '120 days', label: 'For mobile home park residents to make an offer after notice', source: 'Division of Housing', href: 'https://doh.colorado.gov/sell-a-park' },
        { value: '243 homes', label: 'Preserved by CHFA\u2019s CAHP fund as of Sept 2024', source: 'CHFA, CAHP', href: 'https://www.chfainfo.com/rental-housing/multifamily-lending/affordable-housing-preservation-fund' }
      ],
      next: [{ href: '#/opportunity/preservation', label: 'Preservation inventory \u2192' }, { href: '#/deal-calculator', label: 'Test an acquisition and rehab deal', secondary: true }]
    },
    // How to use this site (paul, 29 Dec 2026, "publish one guide"): its words are the site's own page (site-guide.html).
    'site-guide': {
      menu: 'policy', introTitle: 'Start here',
      // Drawings (paul 29 Dec 2026: "shouldn't the guide be more graphic / have flow charts"). Each one is drawn from
      // the guide's own table or list, so its words are the guide's words and a change to the page carries into it.
      diagram: function (g) { return sgMenus(g); },
      inserts: {
        'sg-steps': function (html) { return sgSteps(html) + html; },
        'sg-tax-credit': sgPath, 'sg-need': sgPath, 'sg-plan': sgPath, 'sg-for-sale': sgPath, 'sg-site': sgPath,
        'sg-rent-help': sgPath, 'sg-buy-help': sgPath, 'sg-middle-income': sgPath
      },
      next: [{ href: '#/places', label: 'Pick a place \u2192' }, { href: '#/projects', label: 'Build a deal', secondary: true }]
    }
  };

  // Who is involved in a typical 9% deal and what passes between them (paul, 25 Nov 2026: the old three-box picture
  // was presumptuous; name CHFA, show the syndicator, say a local housing authority is a different body, and note
  // the 4% path). Roles per IRC §42 and CHFA's 2027–28 QAP; minimum terms from QAP Threshold #14.
  function partners() {
    return '<figure class="lab-diagram" aria-labelledby="partners-cap">' +
      '<p class="g-cards-title">How a typical 9% tax credit deal is put together</p>' +
      '<svg viewBox="0 0 820 340" role="img" aria-label="CHFA awards the credits to the project. Investors pay a syndicator cash; the syndicator pays the project equity in stages and passes the credits back over 10 years. The developer builds and runs the homes for residents.">' +
      box(425, 14, 200, 72, 'CHFA', 'Colorado\u2019s tax credit agency: scores and awards', false, 28) +
      box(10, 180, 150, 92, 'Investors', 'Usually banks, seeking tax credits and CRA credit', false, 21) +
      box(225, 180, 150, 92, 'Syndicator', 'Pools investors, pays equity in stages', false, 21) +
      box(440, 174, 170, 110, 'The project', 'The developer (nonprofit, for-profit or housing authority) builds and runs it', true, 24) +
      box(675, 180, 140, 92, 'Residents', 'Homes at capped rents for 30 to 40+ years', false, 19) +
      arrow('M525 86 L525 170', 'awards the credits', 537, 132, 'start') +
      arrow('M160 204 L221 204', 'cash', 190, 196, 'middle') +
      arrow('M221 250 L160 250', 'credits', 190, 268, 'middle') +
      arrow('M375 204 L436 204', 'equity', 405, 196, 'middle') +
      arrow('M436 250 L375 250', 'credits', 405, 268, 'middle') +
      arrow('M610 226 L671 226', 'homes', 640, 218, 'middle') +
      '<text x="410" y="318" class="dg-box-sub" text-anchor="middle">Credits flow back to investors over 10 years; the cash up front lowers the debt, which is what makes lower rents possible.</text>' +
      '</svg>' +
      // Phones get the same parties and flows as a stacked list: real text at body size, no sideways scroll.
      '<ol class="dg-stack">' +
      stackBox('CHFA', 'Colorado\u2019s tax credit agency: scores applications and awards the credits') +
      stackFlow('\u2193', 'awards the credits') +
      stackBox('The project', 'The developer (a nonprofit, a for-profit or a local housing authority) builds and runs it', true) +
      stackFlow('\u2193', 'homes') +
      stackBox('Residents', 'Homes at capped rents for 30 to 40+ years') +
      '</ol>' +
      '<ol class="dg-stack dg-stack--then">' +
      stackBox('Investors', 'Usually banks, seeking tax credits and CRA credit') +
      stackFlow('\u2193', 'pay cash to a syndicator') +
      stackBox('Syndicator', 'Pools investors and pays the project equity in stages') +
      stackFlow('\u2193', 'equity to the project; the credits pass back to the investors over 10 years') +
      '</ol>' +
      '<ul class="dg-notes">' +
      '<li><strong>A local housing authority is not CHFA.</strong> It can be the developer, a co-owner, the land source or the holder of the vouchers that help pay rent.</li>' +
      '<li><strong>The 4% path:</strong> no competitive award. Tax-exempt bonds from CHFA or a local issuer bring the credits with them, often paired with Colorado\u2019s state credit.</li>' +
      '<li><strong>Other structures exist:</strong> preservation and rehab deals, deals with HUD or USDA rental help, and owner-builders who keep the credits.</li>' +
      '</ul>' +
      '<figcaption id="partners-cap">Sources: <a href="https://www.law.cornell.edu/uscode/text/26/42" target="_blank" rel="noopener">IRC §42</a>; <a href="https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US" target="_blank" rel="noopener">CHFA 2027–28 QAP</a> (Threshold #14 for the 30- and 40-year minimums).</figcaption></figure>';
  }
  // How a tax credit deal is paid for (Gemini round 5, q16): the guide's own sample sources table drawn as one
  // stacked bar. Read from the page's table so the picture never says something the table does not.
  function sampleSources(g) {
    var html = (g && g.sections || []).map(function (x) { return x.html || ''; }).join(' ');
    var at = html.indexOf('Example Sources of Funds'); if (at < 0) return null;
    var end = html.indexOf('TOTAL SOURCES', at); if (end < 0) return null;
    var rows = [], re = /<tr>([\s\S]*?)<\/tr>/g, m, part = html.slice(at, end);
    while ((m = re.exec(part))) {
      var td = (m[1].match(/<td>[\s\S]*?<\/td>/g) || []).map(function (c) { return c.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(); });
      var amt = td[1] && td[1].match(/\$([\d.]+)M/), pct = td[2] && td[2].match(/(\d+)%/);
      if (td.length >= 3 && amt && pct) rows.push({ name: td[0], m: +amt[1], pct: +pct[1] });
    }
    var tot = html.slice(at).match(/\$([\d.]+)M budget/);
    return rows.length >= 3 ? { rows: rows, total: tot ? +tot[1] : rows.reduce(function (t, r) { return t + r.m; }, 0) } : null;
  }
  var STACK_CLASS = ['ps-eq', 'ps-loan', 'ps-fee', 'ps-gap', 'ps-gap'];
  function payStack(g) {
    var d = sampleSources(g); if (!d) return '';
    var big = d.rows[0];
    return '<figure class="pay-stack" aria-labelledby="ps-cap"><figcaption id="ps-cap"><strong>In this sample, tax credit equity pays ' + big.pct + '% of a $' + d.total + 'M, 100-home project</strong></figcaption>' +
      '<div class="ps-bar" role="img" aria-label="' + esc(d.rows.map(function (r) { return r.name + ' ' + r.pct + '%'; }).join(', ')) + '">' +
      d.rows.map(function (r, i) { return '<span class="' + STACK_CLASS[i] + '" style="flex:' + r.pct + '">' + (r.pct >= 10 ? '<b>' + r.pct + '%</b>' : '') + '</span>'; }).join('') + '</div>' +
      '<ul class="ps-key">' + d.rows.map(function (r, i) { return '<li><i class="' + STACK_CLASS[i] + '"></i>' + esc(r.name) + ' <b>$' + r.m.toFixed(1) + 'M</b> · ' + r.pct + '%</li>'; }).join('') + '</ul>' +
      '<p class="metric-source">Sample amounts from the budget under “The LIHTC development process” below. Real deals vary; rural deals often need more gap money.</p></figure>';
  }
  // 9% against 4% for one sample 60-home project (q17). Rates and prices are the ones this guide cites:
  // about 9% and 4% of eligible basis a year for 10 years (IRC §42(b)); $0.82 and $0.83 per credit dollar
  // (Novogradac 2026-Q2). The cost and basis are labelled samples.
  function creditCompare() {
    var COST = 15, BASIS = 12, PRICE = { 9: 0.82, 4: 0.83 };
    function side(r) {
      var credits = BASIS * r / 100 * 10, eq = credits * PRICE[r], pct = Math.round(eq / COST * 100);
      return { r: r, credits: credits, eq: eq, pct: pct };
    }
    var S = [side(9), side(4)];
    // The 4% + state row draws only its federal part: no public source prices Colorado's state credit.
    var HOW = {
      9: 'Won in CHFA’s competitive Round One. 14 of 32 applications were funded in 2026.',
      4: 'Bonds alone: not a contest while bond cap lasts. CHFA takes these all year except February, August and December. Loans and soft funds fill more.',
      '4s': 'Bonds plus Colorado state credit, won in CHFA’s competitive Round Two (applications due August 2, 2027). 9 of 21 were funded in 2025. Per project in 2027: a fixed $1,000,000 a year of accelerated state credit plus up to $675,000 of standard. No public source prices the state credit, so the bar shows only the federal part.'
    };
    function row(x, key) {
      return '<li><span class="cc-t">' + (key === '4s' ? '4% + state' : x.r + '% credit') + '</span>' +
        '<span class="cc-bar"><span class="cc-eq" style="width:' + x.pct + '%"><b>$' + x.eq.toFixed(1) + 'M</b></span></span>' +
        '<span class="cc-v"><b>' + x.pct + '%</b> ' + (key === '4s' ? '+ state credit' : 'of the cost') + '</span>' +
        '<span class="cc-how">' + HOW[key || x.r] + '</span></li>';
    }
    return '<figure class="credit-compare" aria-labelledby="cc-cap"><figcaption id="cc-cap"><strong>A 9% credit pays about twice as much of a project as a 4% credit</strong>' +
      '<span>Sample: 60 homes costing $' + COST + 'M, $' + BASIS + 'M of it eligible basis. Bars show credit equity as a share of the cost.</span></figcaption>' +
      '<ol class="cc-rows">' + row(S[0]) + row(S[1]) + row(S[1], '4s') + '</ol>' +
      '<p class="metric-source">Credit: about ' + S.map(function (x) { return x.r + '% of basis a year for 10 years ($' + x.credits.toFixed(1) + 'M)'; }).join(' or ') + ', <a href="https://www.law.cornell.edu/uscode/text/26/42" target="_blank" rel="noopener">IRC §42(b)</a>. Price: $0.82 (9%) and $0.83 (4%) per credit dollar, Novogradac 2026-Q2 national averages. Round Two dates and state credit caps: <a href="https://www.chfainfo.com/getContentAsset/fc0028b4-7a54-457d-9a68-050da03ffb89/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-2028-QAP.pdf?language=en-US" target="_blank" rel="noopener">CHFA 2027–28 QAP</a> §3.B.2 (p. 15) and §3.L (p. 31); Round Two counts: CHFA applicant and award reports.</p></figure>';
  }
  function stackBox(title, sub, strong) {
    return '<li class="dg-stack-box' + (strong ? ' dg-stack-box--main' : '') + '"><strong>' + esc(title) + '</strong><span>' + esc(sub) + '</span></li>';
  }
  function stackFlow(mark, label) {
    return '<li class="dg-stack-flow"><span aria-hidden="true">' + mark + '</span> ' + esc(label) + '</li>';
  }
  function box(x, y, w, h, title, sub, strong, max) {
    return '<g class="dg-box' + (strong ? ' dg-box--main' : '') + '"><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="10"/>' +
      '<text x="' + (x + w / 2) + '" y="' + (y + 28) + '" class="dg-box-title" text-anchor="middle">' + esc(title) + '</text>' +
      wrap(sub, max || 30).map(function (line, i) { return '<text x="' + (x + w / 2) + '" y="' + (y + 48 + i * 16) + '" class="dg-box-sub" text-anchor="middle">' + esc(line) + '</text>'; }).join('') + '</g>';
  }
  function arrow(d, label, lx, ly, anchor) {
    return '<path d="' + d + '" class="dg-arrow" marker-end="url(#dg-head)"/><text x="' + lx + '" y="' + ly + '" class="dg-arrow-label" text-anchor="' + anchor + '">' + esc(label) + '</text>' +
      (arrow.defs ? '' : (arrow.defs = true, '<defs><marker id="dg-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" class="dg-head"/></marker></defs>'));
  }
  function wrap(text, max) {
    var lines = [''];
    text.split(' ').forEach(function (w) {
      var last = lines[lines.length - 1];
      if ((last + ' ' + w).trim().length > max) lines.push(w); else lines[lines.length - 1] = (last + ' ' + w).trim();
    });
    return lines;
  }


  // ---- Site guide drawings (paul 29 Dec 2026) ----
  function sgBox(html) { var box = document.createElement('div'); box.innerHTML = html || ''; return box; }
  // The four menus as four doors, from the guide's menu table: menu name, who it is for, what is there.
  var SG_MENU = { 'Town or county': ['place', '#/places'], 'Build a deal': ['credit', '#/projects'], 'Learn': ['report', '#/guides'], 'Get help': ['renter', '#/assistance'] };
  function sgMenus(g) {
    var s = (g.sections || []).filter(function (x) { return x.id === 'sg-menus'; })[0];
    if (!s) return '';
    var I = global.LabIcon, rows = [];
    Array.prototype.forEach.call(sgBox(s.html).querySelectorAll('tbody tr'), function (tr) {
      var td = tr.querySelectorAll('td'), name = td[0] ? td[0].textContent.trim() : '', m = SG_MENU[name];
      if (m && td.length > 2) rows.push({ name: name, icon: m[0], href: m[1], who: td[1].textContent.trim(), what: td[2].textContent.trim() });
    });
    if (rows.length < 2) return '';
    return '<figure class="sg-menus" data-no-source="definition" aria-labelledby="sg-menus-t"><p class="g-cards-title" id="sg-menus-t">Four menus, one for each kind of visitor</p><ul>' + rows.map(function (r) {
      return '<li><a href="' + esc(r.href) + '">' + (I ? I.svg(r.icon, 'kit-ic') : '') + '<span class="sg-menu-t">' + esc(r.name) + '</span>' +
        '<span class="sg-menu-who">' + esc(r.who) + '</span><span class="sg-menu-what">' + esc(r.what) + '</span></a></li>';
    }).join('') + '</ul></figure>';
  }
  // The five steps as a flow chart, from the guide's step table: steps 1, 2 and 5 are shared; steps 3 and 4 fork
  // into the three kinds of building, in the table's own column order and names.
  function sgSteps(html) {
    var box = sgBox(html), kinds = [];
    Array.prototype.forEach.call(box.querySelectorAll('thead th'), function (th, i) { if (i) kinds.push(th.textContent.trim()); });
    var steps = [];
    Array.prototype.forEach.call(box.querySelectorAll('tbody tr'), function (tr) {
      var td = tr.querySelectorAll('td'); if (!td.length) return;
      var m = td[0].textContent.trim().match(/^(\d)\s+(.*)$/); if (!m) return;
      var shared = td[1] && +td[1].getAttribute('colspan') > 1;
      steps.push({ n: m[1], name: m[2], shared: shared, text: shared ? td[1].textContent.trim() : '',
        each: shared ? [] : Array.prototype.slice.call(td, 1).map(function (c) { var b = c.querySelector('strong'); return (b || c).textContent.replace(/\s*\(.*\)$/, '').replace(/^The /, '').trim(); }) });
    });
    if (steps.length < 3 || kinds.length !== 3) return '';
    var K = ['tc', 'mid', 'sale'];
    return '<figure class="sg-steps" data-no-source="definition" aria-labelledby="sg-steps-t"><p class="g-cards-title" id="sg-steps-t">The five steps, for each kind of building</p>' +
      '<ul class="sg-kinds" aria-label="Kinds of building">' + kinds.map(function (k, i) { return '<li class="sg-k-' + K[i] + '">' + esc(k) + '</li>'; }).join('') + '</ul><ol class="sg-flow">' +
      steps.map(function (st) {
        return '<li class="' + (st.shared ? 'sg-shared' : 'sg-fork') + '"><span class="g-card-n" aria-hidden="true">' + esc(st.n) + '</span><strong>' + esc(st.name) + '</strong>' +
          (st.shared ? '<span class="sg-note">' + esc(firstSentence(st.text.split(';')[0])) + '</span>'
            : '<ul>' + sgJoin(st.each).map(function (g) {
              // Kinds that use the same tool share one box, with a stripe for each kind (paul 29 Dec: "two rental market checks").
              return '<li class="sg-k-n' + g.at.length + g.at.map(function (k, n) { return ' sg-s' + n + '-' + K[k]; }).join('') + '">' + esc(g.name) +
                '<span class="sg-for">' + esc(g.at.map(function (k) { return kinds[k]; }).join(' and ')) + '</span></li>';
            }).join('') + '</ul>') + '</li>';
      }).join('') + '</ol><figcaption>From the table below. Pick the kind on the step bar beside <strong>Building:</strong> from step 3 on.</figcaption></figure>';
  }
  // Neighbouring kinds that use the same tool: [{ name, at: [kind indexes] }].
  function sgJoin(each) {
    var out = [];
    each.forEach(function (e, i) { var last = out[out.length - 1]; if (last && last.name === e) last.at.push(i); else out.push({ name: e, at: [i] }); });
    return out;
  }
  // A how-to's steps as a path of numbered stops, from the bold first words of each step in its list.
  function sgPath(html) {
    var items = [];
    Array.prototype.forEach.call(sgBox(html).querySelectorAll('ol > li'), function (li) {
      var b = li.firstElementChild;
      if (b && b.tagName === 'STRONG' && li.firstChild === b) items.push(b.textContent.replace(/[.:]\s*$/, '').trim());
    });
    if (items.length < 2) return html;
    return '<ol class="sg-path" data-no-source="definition" aria-label="The steps in this how-to">' + items.map(function (t, i) {
      return '<li><span class="g-card-n" aria-hidden="true">' + (i + 1) + '</span>' + esc(t) + '</li>';
    }).join('') + '</ol>' + html;
  }

  // A picture of one part of the guide, drawn from that part's own headings and first lines, so the
  // words on the cards are the guide's words. o: { from: section id, title, kind: 'flow'|'grid'|'phones',
  // rows: true to read a table's rows (row heading, first cell) instead of h3 headings, max }.
  function cardsFrom(o) {
    return function (g) {
      var s = (g.sections || []).filter(function (x) { return x.id === o.from; })[0];
      if (!s) return '';
      var box = document.createElement('div');
      box.innerHTML = s.html;
      var items = [];
      if (o.rows) {
        Array.prototype.forEach.call(box.querySelectorAll('tbody tr'), function (tr) {
          var th = tr.querySelector('th'), td = tr.querySelector('td');
          if (!th) return;
          var head = th.childNodes[0] && th.childNodes[0].nodeType === 3 ? th.childNodes[0].textContent : th.textContent;
          items.push({ t: head.trim(), d: td ? td.textContent.trim() : '' });
        });
      } else {
        Array.prototype.forEach.call(box.querySelectorAll('h3'), function (h) {
          var d = '', n = h.nextElementSibling;
          while (n && !d && !/^H[1-6]$/.test(n.tagName)) {
            if (/^(P|UL|OL)$/.test(n.tagName)) d = (n.tagName === 'P' ? n : n.querySelector('li') || n).textContent;
            else if (n.tagName === 'DIV') { var inner = n.querySelector('p, li'); if (inner) d = inner.textContent; }
            n = n.nextElementSibling;
          }
          if (!d && h.parentNode) { var p = h.parentNode.querySelector('p'); d = p ? p.textContent : ''; }
          if (o.kind === 'phones' && h.parentNode) {
            // Phone cards show the numbers in that block, as written there.
            var nums = h.parentNode.textContent.match(/\(\d{3}\) \d{3}-\d{4}|\b1-\d{3}-\d{3}-\d{4}\b|\b2-1-1\b/g);
            if (nums) d = nums.filter(function (x, i) { return nums.indexOf(x) === i; }).slice(0, 2).join(' or ');
          }
          items.push({ t: h.textContent.replace(/:$/, '').trim(), d: firstSentence(d) });
        });
      }
      items = items.filter(function (x) { return x.t; }).slice(0, o.max || 8);
      if (items.length < 2) return '';
      var kind = o.kind || 'grid';
      return '<figure class="lab-diagram g-cards g-cards--' + kind + '" style="--n:' + items.length + '"><p class="g-cards-title">' + esc(o.title) + '</p><ol>' +
        items.map(function (x, i) {
          return '<li><span class="g-card-n" aria-hidden="true">' + (i + 1) + '</span><strong>' + esc(x.t) + '</strong>' + (x.d ? '<span>' + esc(x.d) + '</span>' : '') + '</li>';
        }).join('') + '</ol><figcaption>From this guide: <a href="#/' + esc(location.hash.slice(2).split('?')[0]) + '?at=g-' + esc(s.id) + '" data-jump="g-' + esc(s.id) + '">' + esc(s.title) + '</a>.</figcaption></figure>';
    };
  }
  function firstSentence(t) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    var m = t.match(/^.{20,}?[.!?](?=\s|$)/);
    t = (m ? m[0] : t).replace(/:$/, '.');
    return t.length > 160 ? t.slice(0, 157).replace(/\s+\S*$/, '') + '…' : t;
  }

  // The 9% price paths in the CRA guide, read from the guide's own chart-data sentence.
  function craBars(g) {
    var s = (g.sections || []).filter(function (x) { return x.id === 'four-scenarios'; })[0];
    var line = s && (s.html.match(/at 2027-Q4,([^<]*)/) || [])[1];
    var Viz = global.LabViz;
    if (!line || !Viz || !Viz.orderedBars) return '';
    // The starting price is the guide's own too ("all scenarios start at the 2026-Q2 benchmark $0.82").
    var from = s.html.match(/start at the (\d{4}-Q\d) benchmark \$(\d\.\d\d)/);
    var rows = [from ? [from[1] + ' benchmark', Number(from[2])] : ['2026-Q2 benchmark', 0.82]];
    line.replace(/([A-Z][A-Za-z ()]+?) \$(\d\.\d\d)/g, function (_, name, v) { rows.push([name.trim(), Number(v)]); });
    if (rows.length < 3) return '';
    return Viz.orderedBars({ title: '9% credit price after six quarters, by scenario', answer: 'Scenarios, not a forecast: each moves the 2026-Q2 national benchmark by its stated range.',
      rows: rows, noShare: true, color: 'var(--c-blue)', fmt: function (v) { return '$' + v.toFixed(2); },
      source: 'Novogradac LIHTC equity pricing, 2026-Q2 benchmark; scenario ranges from this guide' });
  }

  // Long parts of an article guide show their opening, then fold the rest behind one button.
  // The words are unchanged; the contents list opens a folded part when it jumps there.
  function shortened(s, html) {
    var words = html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;
    if (words < 160) return html;
    var box = document.createElement('div');
    box.innerHTML = html;
    var root = box;
    while (root.children.length === 1 && /^(SECTION|DIV)$/.test(root.children[0].tagName)) root = root.children[0];
    var kids = Array.prototype.slice.call(root.children), keep = 0, seen = 0;
    // Keep the opening (about 45 words), and always leave at least one block to fold.
    while (keep < kids.length - 1 && (keep === 0 || seen < 45)) { seen += kids[keep].textContent.split(/\s+/).filter(Boolean).length; keep++; }
    if (!keep) return html;
    var d = document.createElement('details');
    d.className = 'g-more';
    d.innerHTML = '<summary>Read more <span class="note">(about ' + Math.max(1, Math.round((words - seen) / 220)) + ' min)</span></summary>';
    kids.slice(keep).forEach(function (k) { d.appendChild(k); });
    root.appendChild(d);
    return box.innerHTML;
  }

  // A guide's text names the site's own data file where a reader needs the publisher; say who publishes it.
  function clean(html) {
    return html.replace('Chart data is computed from the latest benchmark price in data/market/novogradac-equity-pricing.json.',
      'Chart data: the latest benchmark price in Novogradac’s LIHTC equity pricing survey.');
  }

  // Each top-level block of a section that has a heading (a panel) folds behind its summary,
  // unless the guide keeps it open. The words inside are unchanged.
  function folded(s, conf) {
    if (!conf.fold) return shortened(s, clean(s.html));
    var box = document.createElement('div');
    box.innerHTML = clean(s.html);
    var n = 0;
    Array.prototype.slice.call(box.children).forEach(function (el) {
      var h = el.querySelector('h3');
      if (!h) return;
      var key = s.id + '/' + (n++);
      if ((conf.open || []).indexOf(key) > -1 || !conf.fold[key]) return;
      var d = document.createElement('details');
      d.className = 'fold';
      var title = el.classList.contains('panel') ? h.textContent : s.title;
      if (el.classList.contains('panel')) h.remove();
      d.innerHTML = '<summary><span class="fold-title">' + esc(title.trim()) + '</span><span class="fold-take">' + esc(conf.fold[key]) + '</span></summary>';
      el.parentNode.replaceChild(d, el);
      d.appendChild(el);
    });
    return box.innerHTML;
  }

  // The guides whose live page has its own layout, or whose scripts write some of its words and tables.
  var PAGE_MODE = { 'lihtc-basics': 'lihtc' };
  var PAGE_RENDERED = { 'lihtc-basics': true, 'green-building': true, 'resident-services': true, 'cra-pricing': true, 'about': true, 'ahcia': true, 'homebuyer-help': true };
  var PAGE_PATHS = { 'working-paper': true, 'methods': true };
  // A read that fails (a dropped connection; Safari calls it "Load failed") is tried once more on its own. If
  // that fails too the page says so with a Try again button, and the failure is not kept as the answer: opening
  // the guide again reads it again, as the hub's data loads do (components.js load()).
  function load(slug, again) {
    var had = cache[slug];
    if (had && !(had.error && Date.now() - had.failedAt > 5000)) return had;
    var c = cache[slug] = {};
    var done = function (g) { if (cache[slug] === c) { c.guide = g; Shell.render(); } };
    var fail = function (e) {
      if (cache[slug] !== c) return;
      if (!again) { delete cache[slug]; setTimeout(function () { if (!cache[slug]) load(slug, true); }, 1500); return; }
      c.error = 'The guide did not load (' + ((e && e.message) || 'no reply') + ').'; c.failedAt = Date.now(); Shell.render();
    };
    // Inside the public site the guide is read from its own page, cut the same way the lab's copy is
    // (site/guide-extract.js), so it never shows a frozen copy (format review F3).
    var X = global.LabGuideExtract, P = global.LAB_PORT, page = P && P.GUIDES && P.GUIDES[slug];
    if (page && X && global.DOMParser) {
      var o = { routes: X.ROUTES, live: '', self: '#/guide/' + slug, keepPaths: !!PAGE_PATHS[slug], mode: PAGE_MODE[slug], rendered: !!PAGE_RENDERED[slug] };
      var mine = function (b) { b.sections.forEach(function (x) { delete x.liveFilled; }); b.slug = slug; b.live = page; b.here = true; return b; };
      var read = function (rendered) {
        o.rendered = rendered;
        // Figures that arrive after the first read (a slow connection) redraw the guide when they land.
        return X.fromPage(page, o, function (late) { done(mine(late)); }).then(function (b) {
          // A part the page's scripts fill, on a page not yet marked as such: read the page again once it has drawn.
          if (!rendered && b.sections.some(function (x) { return x.liveFilled; })) return read(true);
          return mine(b);
        });
      };
      read(o.rendered).then(done, fail);
      return c;
    }
    fetch('guides/' + slug + '.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(done, fail);
    return c;
  }

  if (global.document) global.document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-guide-retry]');
    if (!b) return;
    delete cache[b.getAttribute('data-guide-retry')];
    Shell.render();
  });
  // A phone that brings the page back from its back-forward cache (Safari) has cancelled any read in flight:
  // read again the guides that failed or were still loading.
  if (global.addEventListener) global.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    Object.keys(cache).forEach(function (k) { if (!cache[k].guide) delete cache[k]; });
    Shell.render();
  });

  function guideView(params, parts) {
    var slug = parts[1];
    var conf = GUIDES[slug];
    if (!conf) return '<h1>Guide not found</h1><p class="lede">There is no guide at this address.</p><p><a href="#/guides">Policy &amp; research</a></p>';
    var c = load(slug);
    if (c.error) return '<h1>Guide</h1><div class="callout" role="alert"><p>' + esc(c.error) + ' The connection may have dropped.</p>' +
      '<p><button type="button" class="button-link secondary" data-guide-retry="' + esc(slug) + '">Try again</button></p></div>';
    if (!c.guide) return '<h1>Loading the guide</h1><p role="status" class="note">Loading…</p>';
    var g = c.guide;
    if (conf.order || conf.titles) {
      var rank = function (s) { var i = (conf.order || []).indexOf(s.id); return i < 0 ? 99 : i; };
      g = Object.assign({}, g, { sections: g.sections.map(function (s, i) { return Object.assign({}, s, { title: (conf.titles || {})[s.id] || s.title, _i: i }); })
        .sort(function (a, b) { return rank(a) - rank(b) || a._i - b._i; }) });
    }
    arrow.defs = false;
    var startTitle = conf.introTitle || 'The three parties';
    var hasStart = !!(String(g.intro || '').replace(/<[^>]*>/g, '').trim() || conf.diagram);
    var sections = (hasStart ? [{ id: 'g-start', title: startTitle }] : []).concat(g.sections.map(function (s) { return { id: 'g-' + s.id, title: s.title, lang: s.lang }; }));
    // Currency stamp (paul 11-09): the live page's own dates from the site's research catalog.
    var cat = global.LabUI.load({ cat: 'data/insights/catalog.json' }).data;
    var ce = cat && g.live ? (cat.cat.entries || []).filter(function (e) { return e.url && ('/' + g.live).slice(-e.url.length - 1) === '/' + e.url; })[0] : null;
    var gStamp = ce ? (ce.updated ? T.stamp('Updated', ce.updated) : ce.published ? T.stamp('Published', ce.published) : '') : '';
    // A reviewed guide the catalog does not date: the newest "checked <date>" the page itself states.
    if (!gStamp) {
      var MONS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'], best = '';
      String(g.intro || '').concat(g.sections.map(function (x) { return x.html; }).join(' ')).replace(/checked (?:on )?([A-Z][a-z]+) (\d{1,2}), (\d{4})/g, function (m, mo, d, y) {
        var i = MONS.indexOf(mo.toLowerCase()); if (i < 0) return m;
        var iso = y + '-' + ('0' + (i + 1)).slice(-2) + '-' + ('0' + d).slice(-2); if (iso > best) best = iso; return m;
      });
      if (best) gStamp = T.stamp('Checked', best);
    }
    // A part whose live page mounts a tool (the bank map) gets the lab's own tool in the same spot.
    var ins = conf.inserts || {};
    var page = T.head({
      kind: 'guide', crumbs: conf.crumbs ? conf.crumbs.concat([{ label: g.title }]) : T.trail(conf.menu, g.title), title: g.title,
      // conf.answer: the lab's one line on what the guide answers, where the live page opens with a date, a status line
      // or a disclaimer instead (first-screen sweep, paul 26 Nov). The page's own opening line follows it, or, with
      // ledeAsNote, moves to the notes under the header.
      answer: esc(conf.answer ? conf.answer + (g.lede && !conf.ledeAsNote ? ' ' + g.lede : '') : g.lede),
      meta: g.draft ? 'Written ' + esc(g.draft.written) + '. Every figure links its source.'
        : g.livePage ? 'From the full <a href="' + esc(g.live) + '">' + esc(g.livePage) + '</a> page, below the calculator.'
        // Inside the public site the guide's own page stays one link away (?classic=1 holds it open; see js/path-resolver.js).
        : g.here ? (gStamp ? gStamp + ' ' : '') + '<a class="guide-own" href="' + esc(g.live) + '?classic=1">Open this guide as its own page</a>.'
        : 'From the full <a href="' + esc(g.live) + '">' + esc(g.title) + '</a> guide.' + (gStamp ? ' ' + gStamp : ''),
      facts: conf.flow ? null : conf.facts
    }) + (conf.flow ? conf.flow() : '') + T.printBar({ pdf: 'Guide', word: conf.download ? 'coho-' + slug : null }) +
      // The live page's own header lines: its disclaimer, kind and dated byline.
      // One- to three-word kickers ("Guide", "Platform") repeat the page kind the lab already shows, so only
      // the longer lines are drawn; the record keeps them all.
      (function (lines) { return lines.length ? '<ul class="guide-notes">' + lines.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ul>' : ''; })((conf.ledeAsNote && g.lede ? [g.lede] : []).concat((g.notes || []).filter(function (n) { return n.split(' ').length > 3; }))) +
      // A guide written in two languages keeps its page's switch: a link to where the other language starts.
      (function (es) { return es ? '<p class="guide-lang"><a href="#/guide/' + esc(slug) + '?at=g-' + esc(es.id) + '" data-jump="g-' + esc(es.id) + '" lang="es" hreflang="es">Espa\u00f1ol</a></p>' : ''; })(g.sections.filter(function (x) { return x.lang === 'es'; })[0]) +
      (g.docGuide ? '<aside class="doc-guide" aria-labelledby="doc-guide-t"><p class="doc-guide-t" id="doc-guide-t">' + esc(g.docGuide.title) + '</p><ol>' + g.docGuide.items.map(function (x) {
        return '<li' + (x.here ? ' class="is-here"' : '') + '>' + (x.here ? '<strong>' + esc(x.name) + '</strong> <span class="note">You are here</span>' : '<a href="' + esc(x.href) + '">' + esc(x.name) + '</a>') +
          (x.use ? '<span class="doc-guide-use">' + esc(x.use) + '</span>' : '') + (x.about ? '<span class="doc-guide-about">' + esc(x.about) + '</span>' : '') + '</li>';
      }).join('') + '</ol></aside>' : '') +
      // A guide marked says: the list says what each part found, as one card above the text (31 Dec 2026, page overviews).
      (conf.says ? T.onThisPage(sections.map(function (x) {
        var html = x.id === 'g-start' ? g.intro : ((g.sections.filter(function (y) { return 'g-' + y.id === x.id; })[0]) || {}).html;
        var t = String(html || '').replace(/<(h[1-6]|figcaption|summary)[^>]*>[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&#39;|&rsquo;/g, '’').replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').replace(/\s+([.,;:!?])/g, '$1').trim();
        // The first sentence of five words or more: a lead-in label ("The definition.") is skipped. A guide may name its own line.
        var own = typeof conf.says === 'object' && conf.says[x.id.replace(/^g-/, '')];
        var first = own || (t.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [t]).map(function (y) { return y.trim(); }).filter(function (y) { return y.split(/\s+/).length >= 5; })[0] || t;
        return Object.assign({}, x, { say: first.length > 200 ? first.slice(0, 197).replace(/\s+\S*$/, '') + '…' : first });
      }), true) : '') +
      '<div class="guide-layout' + (conf.says ? ' guide-wide' : '') + '">' + (conf.says ? '' : T.onThisPage(sections)) +
      '<article class="guide-body">' +
      (hasStart ? '<section id="g-start" tabindex="-1"><h2>' + esc(startTitle) + '</h2>' + (conf.introFold ? (conf.diagram ? conf.diagram(g) : '') + '<details class="fold"><summary><span class="fold-title">' + esc(conf.introFold) + '</span></summary><div class="panel">' + g.intro + '</div></details>' : (conf.fold ? g.intro : shortened(null, g.intro)) + (conf.diagram ? conf.diagram(g) : '')) + '</section>' : '') +
      g.sections.map(function (s) {
        // Where the Spanish starts, the switch names the other language: "English", back to where the English
        // starts (paul, 24 Nov 2026: "espanol on spanish page should say english").
        var firstEs = s.lang === 'es' && g.sections.filter(function (x) { return x.lang === 'es'; })[0] === s;
        var enAt = hasStart ? 'g-start' : (function (x) { return x ? 'g-' + x.id : ''; })(g.sections.filter(function (x) { return x.lang !== 'es'; })[0]);
        var toEn = firstEs && enAt ? '<p class="guide-lang"><a href="#/guide/' + esc(slug) + '?at=' + esc(enAt) + '" data-jump="' + esc(enAt) + '" lang="en" hreflang="en">English</a></p>' : '';
        return '<section id="g-' + esc(s.id) + '" tabindex="-1"' + (s.lang ? ' lang="' + esc(s.lang) + '"' : '') + '><h2>' + esc(s.title) + '</h2>' + toEn + (ins[s.id] ? ins[s.id](folded(s, conf), params) : folded(s, conf)) +
          (s.liveFilled && !ins[s.id] ? '<p class="callout live-filled"><a href="' + esc(g.live) + '">More figures for this part in the full guide</a>.</p>' : '') + '</section>';
      }).join('') +
      // The research journal (HA js/components/research-journal.js, data/research-journal.json): what has changed
      // since the guide was written, who is involved, where to look next. Hidden unless the catalog entry has a record.
      (ce ? '<section id="g-journal" class="guide-journal" data-journal-id="' + esc(ce.id) + '" data-journal-manual hidden></section>' : '') +
      T.next('Next', conf.next) +
      '</article></div>';
    if (ce) setTimeout(journal, 0);
    // A section named in the hash (from the contents list) is scrolled to after the page draws.
    var at = params.get('at');
    // A wide table scrolls sideways inside its box; the box takes keyboard focus so it can be scrolled without a mouse,
    // as the table's box does on the guide's own page.
    setTimeout(function () {
      Array.prototype.forEach.call(document.querySelectorAll('.guide-body table'), function (t) {
        var d = t.parentNode;
        if (!d || d.tagName !== 'DIV' || d.hasAttribute('tabindex')) return;
        var cap = t.querySelector('caption');
        d.setAttribute('tabindex', '0'); d.setAttribute('role', 'region');
        d.setAttribute('aria-label', ((cap && cap.textContent.replace(/\s+/g, ' ').trim()) || 'Table') + ' (scrolls sideways on a narrow screen)');
      });
    }, 0);
    // An anchor from the guide's own page (its address before the move) lands on the part that holds it.
    // Once the guide is drawn, its glossary terms and column headings get their definitions (see hoverHelp).
    // Phone numbers in the guide can be tapped to call (audit CL-J09).
    setTimeout(function () { T.telLinks(document.querySelector('.guide-body')); }, 0);
    setTimeout(function () { helpFiles(function (F) { hoverHelp(document.querySelector('.guide-body'), F, !!g.termsOnce); }); }, 0);
    function land(at) {
      var held = g.sections.filter(function (x) { return x.id === at || (x.ids || []).indexOf(at) > -1; })[0];
      // The exact element the page's anchor named, when the guide kept it; else the part that held it.
      var named = Array.prototype.filter.call(document.querySelectorAll('.guide-body [data-at]'), function (n) { return n.getAttribute('data-at') === at; })[0];
      var el = document.getElementById(at) || named || (held && document.getElementById('g-' + held.id));
      if (!el) return false;
      // Every fold around it opens, so the link shows what it pointed at; a part jumped to opens its "Read more".
      for (var up = el.parentNode; up && up !== document; up = up.parentNode) if (up.tagName === 'DETAILS') up.open = true;
      if (el.tagName === 'DETAILS') el.open = true;
      Array.prototype.forEach.call(el.querySelectorAll('details.g-more'), function (d) { d.open = true; });
      el.scrollIntoView({ block: 'start' });
      return true;
    }
    if (at) setTimeout(function () { land(at); }, 0);
    here = { slug: slug, land: land };
    return page;
  }

  // ---- Hover help the guide's own page has: glossary definitions and column heading tips ----------------------
  // The site's pages get these from js/glossary.js and js/components/table-header-tips.js, which do not run here.
  // The same two files those scripts read are read here, and the same rules kept: a term is defined at its first
  // use in each part, never in a heading, link, button, table heading or code; a heading's tip is its own
  // (data-tip from the page) or the site's entry for that heading's words.
  // One read of the two files for every page that asks; a page that asks while the read is under way gets the
  // same answer when it comes (a guide opened, then Financials before the files arrive).
  var HELP = { files: null, waiting: null };
  // Draws the journal into the guide's #g-journal with the live page's own module, read from the pinned site.
  var JOURNAL = { state: '' };
  function journal() {
    var node = document.getElementById('g-journal');
    if (!node) return;
    var V = global.LAB_VENDOR || '';
    var draw = function () {
      global.ResearchJournal.mount(node, { fetch: function (u) { return fetch(V + u); } });
    };
    if (global.ResearchJournal) return draw();
    if (JOURNAL.state === 'loading') { (JOURNAL.waiting = JOURNAL.waiting || []).push(journal); return; }
    if (JOURNAL.state === 'failed') return;
    JOURNAL.state = 'loading';
    var el = document.createElement('script');
    el.src = V + 'js/components/research-journal.js';
    el.onload = function () {
      JOURNAL.state = global.ResearchJournal ? 'ready' : 'failed';
      if (global.ResearchJournal) { journal(); (JOURNAL.waiting || []).splice(0).forEach(function (f) { f(); }); }
    };
    el.onerror = function () { JOURNAL.state = 'failed'; };
    document.body.appendChild(el);
  }

  function helpFiles(then) {
    if (HELP.files) return then(HELP.files);
    if (HELP.waiting) { HELP.waiting.push(then); return; }
    HELP.waiting = [then];
    var V = global.LAB_VENDOR || '';
    var get = function (f) { return fetch(V + f).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
    Promise.all([get('data/glossary.json'), get('data/table-header-tips.json')]).then(function (all) {
      var terms = ((all[0] && all[0].terms) || []).filter(function (t) { return t && t.term && t.definition && t.autolink !== false; });
      var map = Object.create(null);
      terms.forEach(function (t) { map[t.term] = t; });
      terms.forEach(function (t) { (t.aliases || []).forEach(function (a) { if (!map[a]) map[a] = t; }); });
      var keys = Object.keys(map).sort(function (a, b) { return b.length - a.length; });
      HELP.files = {
        map: map, tips: (all[1] && (all[1].tips || all[1])) || {},
        pattern: keys.length ? new RegExp('\\b(' + keys.map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')\\b', 'g') : null
      };
      // Every term with a short definition, the ones not linked on sight included: a guide whose own page defines
      // each term once at its first use (js/components/inline-glossary.js reads the same list) does so here too.
      var once = Object.create(null);
      // A term's key there is its inline_key or its name, and each of its other spellings (scripts/sync-glossary.mjs).
      ((all[0] && all[0].terms) || []).forEach(function (t) {
        if (!t || !t.term || !t.definition || !t.short) return;
        [t.inline_key || t.term].concat(t.aliases || []).forEach(function (k) { if (k && !once[k]) once[k] = t; });
      });
      var onceKeys = Object.keys(once).sort(function (a, b) { return b.length - a.length; });
      HELP.files.once = once;
      HELP.files.oncePattern = onceKeys.length ? new RegExp('\\b(' + onceKeys.map(function (k) { return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|') + ')\\b', 'g') : null;
      var waiting = HELP.waiting; HELP.waiting = null;
      waiting.forEach(function (f) { f(HELP.files); });
    });
  }
  function clip(text, max) {
    text = String(text || '');
    if (text.length <= max) return text;
    var cut = text.slice(0, max), sp = cut.lastIndexOf(' ');
    return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:]+$/, '') + '…';
  }
  function termMark(t, text) {
    var full = t.full || t.label || t.term, a = document.createElement('abbr');
    a.className = 'g-term'; a.setAttribute('tabindex', '0'); a.setAttribute('aria-label', full);
    a.setAttribute('data-gtip', full + ': ' + clip(t.definition, 160)); a.setAttribute('data-term', t.term);
    a.textContent = text;
    return a;
  }
  function hoverHelp(body, F, termsOnce) {
    if (!body || body.getAttribute('data-help') === '1') return;
    gtipWire();
    body.setAttribute('data-help', '1');
    // Column headings: the page's own tip, else the site's entry for the heading's words.
    Array.prototype.forEach.call(body.querySelectorAll('th'), function (th) {
      var tip = th.getAttribute('data-tip') || F.tips[th.textContent.replace(/\s+/g, ' ').replace(/[▲▼↑↓⇅↕?]+\s*$/, '').trim().toLowerCase()];
      // The table sorter's arrow button is not a control of the heading's own (js/components/table-header-tips.js
      // allows it too): the sorter may run before or after this, so a sortable heading keeps its tip either way.
      if (!tip || !th.textContent.trim() || th.querySelector('a, button:not(.th-sort), input, select')) return;
      th.setAttribute('data-gtip', tip); th.classList.add('g-tip');
      if (!th.hasAttribute('tabindex')) th.setAttribute('tabindex', '0');
    });
    // A definition the guide's page already carries (an abbr with a title, written by the page's own glossary
    // script before the guide was read) opens the same way as the rest: on hover, focus or a tap.
    Array.prototype.forEach.call(body.querySelectorAll('abbr[title]:not(.g-term)'), function (a) {
      var def = a.getAttribute('title'), word = a.textContent.replace(/\s+/g, ' ').trim();
      if (!def || !word) return;
      var t = (F.once && F.once[word]) || (F.map && F.map[word]);
      a.classList.add('g-term'); a.setAttribute('data-gtip', def); a.setAttribute('data-term', t ? t.term : word);
      a.setAttribute('aria-label', word + ': ' + def); a.removeAttribute('title');
      if (!a.closest('a, button, summary')) a.setAttribute('tabindex', '0');
    });
    if (!F.pattern) return;
    // Glossary terms: first use in each part of the guide.
    var SKIP = 'a, button, abbr, th, code, pre, h1, h2, h3, h4, h5, h6, summary, figcaption, svg, select, option, textarea, input, .no-glossary, .guide-diagram, .g-cards';
    Array.prototype.forEach.call(body.querySelectorAll('.guide-section, section'), function (sec) {
      if (sec.getAttribute('lang') && sec.getAttribute('lang') !== 'en') return;
      var seen = Object.create(null), w = document.createTreeWalker(sec, 4), nodes = [], n;
      while ((n = w.nextNode())) nodes.push(n);
      nodes.forEach(function (node) {
        var par = node.parentNode;
        if (!par || !node.nodeValue || !node.nodeValue.trim() || (par.closest && par.closest(SKIP))) return;
        // A part inside this one is walked on its own turn.
        if (par.closest('.guide-section, section') !== sec) return;
        var text = node.nodeValue, last = 0, frag = null, m;
        F.pattern.lastIndex = 0;
        while ((m = F.pattern.exec(text))) {
          if (seen[m[1]]) continue;
          var t = F.map[m[1]]; if (!t) continue;
          seen[m[1]] = true;
          frag = frag || document.createDocumentFragment();
          if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
          frag.appendChild(termMark(t, m[1]));
          last = m.index + m[1].length;
        }
        if (frag) { if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last))); par.replaceChild(frag, node); }
      });
    });
    // Once in the whole guide, where its own page does the same: any term still without a definition anywhere in
    // the guide gets one at its first use. Running words are tried first; a term that is used only in a heading
    // or a column heading is defined there, as on the page.
    if (!termsOnce || !F.oncePattern) return;
    var have = Object.create(null);
    Array.prototype.forEach.call(body.querySelectorAll('abbr.g-term'), function (a) { have[a.getAttribute('data-term')] = true; });
    var LOOSE = 'a, button, abbr, code, pre, summary, svg, select, option, textarea, input, .no-glossary, .guide-diagram, .g-cards, th.g-tip';
    // Last, a term used only inside a link or a fold's title: defined on hover there, and the link or the fold
    // stays the one thing to press.
    var LINKS = LOOSE.replace(/^a, /, '').replace(' summary,', '');
    [SKIP, LOOSE, LINKS].forEach(function (skip) {
      var w = document.createTreeWalker(body, 4), nodes = [], n;
      while ((n = w.nextNode())) nodes.push(n);
      nodes.forEach(function (node) {
        var par = node.parentNode;
        if (!par || !node.nodeValue || !node.nodeValue.trim() || (par.closest && par.closest(skip))) return;
        var sec = par.closest('.guide-section, section');
        if (sec && sec.getAttribute('lang') && sec.getAttribute('lang') !== 'en') return;
        var text = node.nodeValue, last = 0, frag = null, m;
        F.oncePattern.lastIndex = 0;
        while ((m = F.oncePattern.exec(text))) {
          if (have[m[1]]) continue;
          have[m[1]] = true;
          frag = frag || document.createDocumentFragment();
          if (m.index > last) frag.appendChild(document.createTextNode(text.slice(last, m.index)));
          var mark = termMark(F.once[m[1]], m[1]);
          if (par.closest('a, summary')) mark.removeAttribute('tabindex');
          frag.appendChild(mark);
          last = m.index + m[1].length;
        }
        if (frag) { if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last))); par.replaceChild(frag, node); }
      });
    });
  }
  // One small label for both, shown on hover, focus or a tap, and closed by Escape or moving away.
  var gtip = null, gtipOn = null;
  function gtipHide() { if (gtip) gtip.hidden = true; if (gtipOn) gtipOn.removeAttribute('aria-describedby'); gtipOn = null; }
  function gtipShow(el) {
    if (gtipOn === el) return;
    gtipHide();
    if (!gtip) { gtip = document.createElement('div'); gtip.id = 'guide-tip'; gtip.className = 'viz-tip guide-tip'; gtip.setAttribute('role', 'tooltip'); document.body.appendChild(gtip); }
    gtip.textContent = el.getAttribute('data-gtip'); gtip.hidden = false;
    var r = el.getBoundingClientRect(), w = gtip.offsetWidth, h = gtip.offsetHeight, vw = document.documentElement.clientWidth;
    var left = Math.max(6, Math.min(r.left + r.width / 2 - w / 2, vw - w - 6)), top = r.top - h - 8 < 6 ? r.bottom + 8 : r.top - h - 8;
    gtip.style.left = (left + global.pageXOffset) + 'px'; gtip.style.top = (top + global.pageYOffset) + 'px';
    el.setAttribute('aria-describedby', 'guide-tip'); gtipOn = el;
  }
  // A guide's words, and any other page part marked data-hover-help (Financials, site/calc-help.js), use the same label.
  var GTIP = '.guide-body [data-gtip], [data-hover-help] [data-gtip]';
  function gtipTarget(ev) { var t = ev.target; return t && t.closest ? t.closest(GTIP) : null; }
  // Wired once, when the first guide gets its hover help (this file is also loaded where there is no page to listen on).
  var gtipWired = false;
  function gtipWire() {
    if (gtipWired) return;
    gtipWired = true;
    // A tap on a sortable heading opens its definition and does not sort the table; the sorter's arrow is the
    // separate touch target (the rule js/components/table-header-tips.js keeps on the guide's own page). A mouse
    // click, a keypress and a tap on the arrow still sort.
    var lastTouch = false;
    document.addEventListener('pointerdown', function (ev) { lastTouch = ev.pointerType === 'touch' || ev.pointerType === 'pen'; }, true);
    document.addEventListener('click', function (ev) {
      var th = ev.target && ev.target.closest ? ev.target.closest('.guide-body th[data-gtip], [data-hover-help] th[data-gtip]') : null;
      if (!th || !lastTouch || !ev.detail || ev.target.closest('.th-sort')) return;
      ev.stopPropagation(); ev.preventDefault();
      gtipShow(th);
    }, true);
    // After a touch, a stray mouse event elsewhere does not close the label; a tap elsewhere does (the click below).
    document.addEventListener('mouseover', function (ev) { var el = gtipTarget(ev); if (el) gtipShow(el); else if (gtipOn && !lastTouch) gtipHide(); });
    document.addEventListener('focusin', function (ev) { var el = gtipTarget(ev); if (el) gtipShow(el); else if (gtipOn) gtipHide(); });
    document.addEventListener('click', function (ev) { var el = gtipTarget(ev); if (el && gtipOn !== el) gtipShow(el); else if (!el && gtipOn) gtipHide(); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && gtipOn) gtipHide(); });
    global.addEventListener('hashchange', gtipHide);
  }

  // A link in the guide's words to another part of the same guide lands there without drawing the page again,
  // and works a second time (the address would not change, so the router would not hear it).
  var here = null;
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest && ev.target.closest('.guide-body a[href^="#/guide/"]');
    var m = a && here && !a.hasAttribute('data-jump') && /^#\/guide\/([a-z0-9-]+)\?at=([A-Za-z0-9_-]{1,80})$/.exec(a.getAttribute('href'));
    if (m && m[1] === here.slug && here.land(m[2])) ev.preventDefault();
  });

  Shell.views.guide = guideView;
  // hoverHelp and helpFiles are shared with Financials (site/calc-help.js), which marks its terms the same way.
  global.LabGuide = { GUIDES: GUIDES, hoverHelp: hoverHelp, helpFiles: helpFiles, hideTip: gtipHide, wireTips: gtipWire };
})(window);
