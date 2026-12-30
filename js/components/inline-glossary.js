/**
 * inline-glossary.js — COHO Analytics (F152)
 * ─────────────────────────────────────────────────────────────────
 * A lightweight, no-dependency component that decorates inline
 * housing-terminology mentions with hover/focus tooltips.
 *
 * USAGE (recommended): annotate at write-time
 *   <abbr data-glossary="AMI">AMI</abbr>
 *   <abbr data-glossary="LIHTC">LIHTC</abbr>
 *
 * AUTO-DECORATION (opt-in): on pages that include this script,
 * the FIRST occurrence of each known term inside elements with
 * class `js-glossary-auto` will be wrapped in an <abbr> tag.
 *
 * Opt-out per page:
 *   <body data-inline-glossary="off">
 *
 * Why a separate component (and not js/glossary.js)?
 *   js/glossary.js renders the modal launcher used in the header.
 *   This component is targeted at *inline* term-on-first-use
 *   plain-English tooltips for new public pages (F152 a developer
 *   Pipeline + audit checklist additions to HNA/PMA/OF/Compare).
 *   Keeping them separate avoids tangling the modal launcher's
 *   DOM with inline tooltips.
 *
 * Accessibility:
 *   - Uses native <abbr title> as a fallback so screen readers and
 *     non-JS readers still see the definition.
 *   - The custom tooltip is keyboard-focusable (tabindex=0) and
 *     dismissable with Escape.
 *   - aria-describedby wires the tooltip to the term.
 */
(function (global) {
  'use strict';

  if (global.InlineGlossary) return; // idempotent

  // ─────────────────────────────────────────────────────────────────
  // Plain-English term dictionary, written from the `short` field of
  // data/glossary.json by scripts/sync-glossary.mjs. Edit the JSON and
  // run that script; test/glossary-sync.test.mjs fails if this list
  // differs. Definitions kept under ~40 words.
  // ─────────────────────────────────────────────────────────────────
  var TERMS = {
    'LIHTC': 'Low-Income Housing Tax Credit — the main federal program funding affordable rental housing. States award the credits each year; investors buy them, and that equity lets the project keep rents affordable for 30+ years.',
    'QCT': 'Qualified Census Tract — a HUD-designated tract where at least 50% of households earn under 60% of AMI, or the poverty rate is at least 25%. LIHTC projects here qualify for a 30% basis boost.',
    'DDA': 'Difficult Development Area — a HUD-designated place where construction, land and utility costs are high relative to local incomes. LIHTC projects here qualify for a 30% basis boost.',
    'CHFA': 'Colorado Housing and Finance Authority — the state agency that allocates federal LIHTC credits, issues bonds, makes first-mortgage loans, and funds affordable housing in Colorado.',
    'AMI': 'Area Median Income — the median family income for a county or metro, estimated yearly by HUD. Programs use percentages of it (like 60% AMI) to set who qualifies and the maximum rents.',
    'PMA': 'Primary Market Area — the area a proposed project will draw most renters from, usually defined by drive time, school district, or natural boundaries. The market study measures supply and demand inside it.',
    'HUD': 'Department of Housing and Urban Development — the federal agency that runs Section 8, CDBG and HOME, and publishes the income limits, Fair Market Rents and tax credit designations other programs rely on.',
    'FRED': 'Federal Reserve Economic Data — the St. Louis Fed\'s free public time-series database covering housing, prices, employment, and rates.',
    'CPI': 'Consumer Price Index — Bureau of Labor Statistics measure of inflation in the prices households pay for a representative basket of goods and rent.',
    'FMR': 'Fair Market Rent — HUD\'s annual estimate of rent for a modest unit, by county and bedroom size. Used to set voucher payments and benchmark LIHTC rents.',
    'AHCIA': 'Affordable Housing Credit Improvement Act — federal LIHTC legislation, partly enacted: its 12% increase in 9% credit allocations and lower (25%) bond-financing test became law in July 2025; its remaining provisions (such as an automatic basis boost in rural and Tribal areas) are still pending in Congress.',
    'DOLA': 'Department of Local Affairs — Colorado state agency that runs the Division of Housing, the State Demography Office, and tracks Prop 123 commitments.',
    'ACS': 'American Community Survey — the Census Bureau\'s rolling survey. 1-year estimates for places 65,000+; 5-year averages for smaller places.',
    'CHAS': 'Comprehensive Housing Affordability Strategy — HUD\'s custom ACS tabulation showing housing need at specific AMI bands. Cleanest public read on the gap by income tier.',
    'CDP': 'Census Designated Place — an unincorporated community with Census data but no local government. Planning targets that lack a city council or municipal staff.',
    'TDC': 'Total Development Cost — every dollar to build the project: land, construction, design, financing, reserves, and developer fee.',
    'QAP': 'Qualified Allocation Plan — CHFA\'s rulebook for awarding 9% LIHTC: threshold requirements, scoring criteria and priorities (rural, preservation, opportunity, deeply affordable).',
    'LTV': 'Loan-to-Value — the ratio of mortgage debt to property value. Lenders cap it, and the cap varies by loan program.',
    'IRR': 'Internal Rate of Return — the discount rate at which a project\'s cash flows sum to zero. Investors compare LIHTC equity returns against this benchmark.',
    'NOI': 'Net Operating Income — annual rental income minus operating expenses, before debt payments. The main measure of whether a building covers its mortgage.',
    'OZ': 'Opportunity Zone — a federally designated low-income census tract where investors get capital gains tax benefits in exchange for long-term investment.',
    'TIF': 'Tax Increment Financing — local public financing tool that diverts future property-tax growth from a defined district to pay for current redevelopment.',
    'EPA SLD': 'EPA Smart Location Database — a national geodatabase scoring walkability, transit access, and built-environment characteristics by census block group.',
    'Cap Rate': 'Capitalization Rate — annual net operating income divided by project value or cost. It helps compare the income a property produces with the capital invested.',
    'Eligible Basis': 'The portion of project cost that may be used to calculate federal housing tax credits. Land, commercial space and certain other costs are excluded.',
    'qualified basis': 'Eligible Basis after applying the applicable fraction and any allowed basis boost. The credit rate is applied to this amount.',
    'applicable fraction': 'Under IRC §42(c)(1)(B), the smaller of the low-income unit fraction or low-income floor-space fraction. It sets how much Eligible Basis qualifies for credits in a mixed-income project.',
    'basis boost': 'A 30% increase in eligible basis (to 130%), which raises the tax credits a project can claim. Automatic in QCTs and DDAs, or by state designation. Often decides whether a deal pencils.',
    'Developer Fee': 'Payment to the sponsor for assembling, financing, and delivering the project. Its size and any deferred portion (repaid from operations) affect both project cost and the closing gap.',
    'Hard costs': 'Direct physical construction expenses for labor, materials, site work, and installed building systems. They are usually the largest part of the development budget.',
    'Soft costs': 'Development expenses outside physical construction, including design, engineering, legal work, permits, financing, and insurance.',
    'Debt Service': 'The principal and interest a project must pay on its loans during a year. Comparing it with NOI shows whether the mortgage is supportable.',
    'Vacancy': 'The share of potential rent assumed to be lost because units are empty or rent is not collected. A higher assumption lowers effective income.',
    'Replacement Reserve': 'Money set aside each year for future major repairs and building-system replacement. It protects the property but reduces cash available for debt payments today.',
    'credit price': 'The amount an investor pays for each dollar of housing tax credit. Small pricing changes can move project equity substantially over the ten-year credit stream.',
    'Equity pricing': 'The investor price for a stream of housing tax credits and related tax benefits. It is a market assumption, not a guaranteed offer.',
    'placed in service': 'The date a building is ready and available for residential use. It starts the credit and compliance timelines and sets the applicable income-limit table.',
    'PIS': 'The date a building is ready and available for residential use. It starts the credit and compliance timelines and sets the applicable income-limit table.',
    'compliance period': 'The first 15 taxable years of federal LIHTC affordability requirements under IRC §42(i)(1); noncompliance can trigger credit recapture. An extended use period in the recorded LURA keeps rents affordable at least 15 more years.',
    'extended use': 'The affordability period continuing after initial compliance under IRC §42(h)(6). It generally keeps restrictions in place for at least 30 years in total.',
    'gap financing': 'The dollars needed to close the difference between project cost and what private debt and tax credit equity will fund. Filled with soft debt, grants, or fee waivers; often the hardest dollars to secure.',
    'amortization': 'Scheduled repayment of loan principal over time. A longer period lowers annual Debt Service but leaves principal outstanding for longer.',
    'Operating expenses': 'Recurring costs of running the property, excluding mortgage payments and usually capital replacements. They are subtracted from revenue to calculate NOI.',
    'concessions': 'Temporary incentives such as free rent or reduced move-in costs. They lower collected revenue during lease-up or a soft market.',
    'stabilization': 'The point when a property reaches a sustainable occupancy and operating pattern after lease-up. Long-term financing is tested against stabilized results.',
    'deed restriction': 'A legal restriction on a property\'s title that locks in affordability by capping rent or sale price. It survives changes of ownership.',
    'LODES': 'LEHD Origin-Destination Employment Statistics — federal commuter-flow data used to map where workers live versus where they work.',
    'SDO': 'State Demography Office — Colorado state office within DOLA producing population, housing-unit, and labor-force estimates and projections by county and place.',
    'MTSP': 'Multifamily Tax Subsidy Projects — HUD\'s yearly income limits for LIHTC and tax-exempt bond projects. They set the maximum rent allowed at each AMI tier.',
    'BPS': 'Census Building Permits Survey — the federal count of new homes authorized by building permits, by state, metro area, county and place.',
    'DOH': 'Colorado Division of Housing — the state agency within DOLA that funds and regulates affordable housing.',
    'CDOH': 'Colorado Division of Housing — the state agency within DOLA that funds and regulates affordable housing.',
    'PBV': 'Project-Based Voucher — federal rental assistance tied to specific units (not a tenant). Gives the project a stable rent stream that supports deeper affordability.',
    'ZORI': 'Zillow Observed Rent Index — Zillow\'s asking-rent index for the middle of the market (35th to 65th percentile). Free monthly downloads at zillow.com/research.',
    'Zillow ZORI': 'Zillow Observed Rent Index — Zillow\'s asking-rent index for the middle of the market (35th to 65th percentile). Free monthly downloads at zillow.com/research.',
    'FHFA': 'Federal Housing Finance Agency — regulates Fannie Mae, Freddie Mac, and the Federal Home Loan Banks, and publishes the House Price Index (HPI) used to track home-price changes by state and metro.',
    'HPI': 'House Price Index — FHFA\'s quarterly measure of single-family home price change, computed from repeat-sales transactions on conforming-conventional mortgages.',
    'IZ': 'Inclusionary Zoning — a local policy requiring or encouraging affordable units in new market-rate residential development.',
    'HERA': 'Housing and Economic Recovery Act of 2008 — federal law behind the HERA Special income limits, which HUD publishes only for LIHTC projects in service in 2007 or 2008.',
    'DSCR': 'Debt Service Coverage Ratio — annual NOI divided by annual loan payments. CHFA\'s 2027–28 QAP requires at least 1.15, meaning income 15% above the payments.',
    'DCR': 'Debt Service Coverage Ratio — annual NOI divided by annual loan payments. CHFA\'s 2027–28 QAP requires at least 1.15, meaning income 15% above the payments.',
    'MIHTC': 'Middle Income Housing Tax Credit — a Colorado state program for households between 80% and 120% AMI (workforce: teachers, nurses, first responders).',
    'PILOT': 'Payment in Lieu of Taxes — an agreement under which an affordable project pays a reduced, fixed amount instead of normal property taxes. Lowers operating costs.',
    'CDOT': 'Colorado Department of Transportation — state agency publishing traffic counts and transit data used in site-suitability analysis.',
    'TIGER': 'Topologically Integrated Geographic Encoding and Referencing — the Census Bureau\'s geographic boundary files (states, counties, tracts, places).',
    'RD': 'USDA Rural Development — federal financing programs (Section 515 / 538 / 502) supporting affordable rental and owner-occupied housing in rural communities.',
    'USDA RD': 'USDA Rural Development — federal financing programs (Section 515 / 538 / 502) supporting affordable rental and owner-occupied housing in rural communities.',
    'CDBG': 'Community Development Block Grant — a flexible annual HUD formula grant to states and large cities for affordable-housing rehab, homebuyer assistance, infrastructure and other community development.',
    'TOD': 'Transit-Oriented Development — projects within a ½-mile walk of transit. Earns 5 CHFA QAP points under the adopted 2027–28 QAP (§5.B.2.b), which also counts TOC sites; the 2025–26 QAP gave 3.',
    'HOME': 'HOME Investment Partnerships Program — annual HUD formula grant funding affordable-housing acquisition, new construction, rehab, and tenant rental assistance.',
    '9% LIHTC': '9% LIHTC — the competitive federal credit. Worth about 70% of a building\'s eligible cost in present value, but states only get a limited annual allocation, so projects compete through a scored CHFA application.',
    '4% LIHTC': '4% LIHTC — the non-competitive federal credit, paired with tax-exempt bonds. Worth about 30% of a building\'s eligible cost in present value. Available year-round subject to a state bond cap.',
    'rent burden': 'A renter paying more than 30% of gross income on rent and utilities. Over 50% is "severely rent-burdened." HUD\'s standard measure of affordability stress.',
    'cost burden': 'Renters or owners spending more than 30% of income on housing (rent or mortgage plus utilities). Over 50% is "severely cost-burdened." HUD\'s standard affordability measure for both tenure types.',
    'absorption': 'How fast a market leases up newly built units, expressed as units per month. Used to project lease-up time and size the construction loan; slow absorption signals weak demand.',
    'for-sale market study': 'A study of whether enough local households can afford to buy a for-sale project\'s homes at its prices: qualified buyers, capture and resale limits. The full study on this site is a member tool.',
    'market study': 'A third-party report, by a CHFA-approved analyst for CHFA applications, testing whether a project has enough qualifying renters and reasonable rents. Required for LIHTC and by most lenders; a weak study can kill a deal.',
    'Prop 123': 'A 2022 Colorado ballot measure setting aside state income tax revenue equal to up to 0.1% of taxable income (estimated at $290M a year from 2023-24) for affordable housing: 60% to OEDIT\'s Affordable Housing Financing Fund (run by CHFA), 40% to DOLA. For most of the money (homelessness programs and modular-manufacturer loans are exempt), the local government must file a commitment with DOLA: 3% growth a year for 2024–2026, then a permit-based goal from 2027.',
    'State LIHTC': 'Colorado\'s state Affordable Housing Tax Credit, allocated by CHFA alongside the federal credit. A full six-year allocation equals 30% of qualified basis.',
    'soft debt': 'A loan with below-market interest, deferred payments, or repayment only from project cash flow. Cities, counties, and Prop 123 use it to fill financing gaps.',
    'linkage fee': 'A fee on new commercial or market-rate residential development, paid into an affordable housing fund. Set per square foot.',
    'capture rate': 'The share of income-qualified renters in a market area a proposed project needs to lease its units. CHFA counts renters whose income fits the unit\'s AMI limit and who would pay no more than 40% of income in rent, and its 2027–28 QAP will not accept capture above 85% without more demand data.',
    'GEOID': 'The standard federal identifier the Census Bureau uses to keep data joined cleanly across sources. Every county or place has a unique GEOID.',
    'QA/QC': 'Quality Assurance / Quality Control — the discipline of verifying that data inputs are current, complete, and reconcile across sources before any conclusion is drawn.',
    'COSTHPI': 'FRED series ID for FHFA\'s Colorado House Price Index — the quarterly repeat-sales index for Colorado, downloadable from FRED at fred.stlouisfed.org.',
    'BLS': 'Bureau of Labor Statistics — the federal agency that publishes the Consumer Price Index (CPI), employment data, and wage statistics.',
    'BEA': 'Bureau of Economic Analysis — the federal agency that publishes Gross Domestic Product (GDP), personal income, and regional economic accounts.',
    'IRS': 'Internal Revenue Service — the federal tax authority. For affordable housing, IRS administers the LIHTC program rules under Section 42 of the Internal Revenue Code.',
    'FHA': 'Federal Housing Administration — HUD division that insures multifamily mortgage loans (221(d)(4), 223(f)) used for affordable housing construction and refinance.',
    'GSE': 'Government-Sponsored Enterprise — Fannie Mae, Freddie Mac and the Federal Home Loan Banks. They finance affordable housing through LIHTC equity and below-market debt.',
    'HMDA': 'Home Mortgage Disclosure Act — federal law requiring lenders to report loan origination and denial data by census tract; the canonical source for mortgage-credit access analysis.',
    'AHTC': 'Affordable Housing Tax Credit — alternate name some states use for the federal LIHTC program (or for layered state credits).',
    'NCHMA': 'National Council of Housing Market Analysts — the industry body that publishes professional standards for LIHTC market studies (capture-rate methodology, comparable selection, demand calculations).',
    'GDP': 'Gross Domestic Product — the standard measure of total economic output. This site tracks state GDP from the Bureau of Economic Analysis.',
    'B25064': 'ACS table B25064 — median gross rent by census tract or place. The cleanest free per-place rent figure available.',
    'B25004': 'ACS table B25004 — vacant housing units by reason vacant. Used to compute vacancy rate at tract level.',
    'B25003': 'ACS table B25003 — tenure (owner vs. renter occupied) by census tract.',
    'B25070': 'ACS table B25070 — gross rent as a percentage of household income (rent-burden distribution) by tract.',
    'B19001': 'ACS table B19001 — household income distribution (all tenures). Retained as the AMI-gap model\'s legacy all-household series and population proxy.',
    'B25118': 'ACS table B25118 — tenure by household income. The renter-household bins are the AMI-gap model\'s demand side: renter households at each AMI band.',
    'B19013': 'ACS table B19013 — median household income by census tract.',
    'LTC': 'Loan-to-Cost — the ratio of mortgage debt to total development cost (TDC). Used in construction-loan sizing.',
    'BMR': 'Below Market Rate — a unit restricted to rent or sell at less than market price, usually via deed restriction, inclusionary zoning, or covenant.',
    'CBRE': 'CBRE — a global commercial real-estate services firm whose Multifamily Outlook publishes Denver-area rent, vacancy, and concession data quarterly.',
    'ATTOM': 'ATTOM Data Solutions — a real-estate data aggregator whose Foreclosure Activity Report tracks default, auction, and bank-owned filings by metro.',
    'CoStar': 'CoStar — a paid commercial real-estate data subscription tracking rent, vacancy, sales comps, and pipeline by submarket.',
    'AAMD': 'Apartment Association of Metro Denver — the trade group whose quarterly Vacancy & Rent Survey is the standard read on Denver-area apartment performance.',
    'CDLE': 'Colorado Department of Labor and Employment — state agency publishing unemployment, wage, and labor-force data by county.',
    'CDPHE': 'Colorado Department of Public Health and Environment — state agency tracking environmental and public-health indicators used in site-screening.',
    'GVRHA': 'Gunnison Valley Regional Housing Authority — the regional housing authority that served Gunnison County and Crested Butte. Its work has moved to the Gunnison County Housing Authority.',
    'APCHA': 'Aspen Pitkin County Housing Authority — the resort-area housing authority that operates Aspen\'s deed-restricted workforce-housing program.',
    'SMRHA': 'San Miguel Regional Housing Authority — the regional housing authority serving Telluride and Mountain Village.',
    'YVHA': 'Yampa Valley Housing Authority — the regional housing authority serving Steamboat Springs and surrounding Routt County.',
    'Section 8': 'HUD\'s federal rental-assistance program. Includes Housing Choice Vouchers (tenant-based) and Project-Based Vouchers (unit-based).',
    'Section 42': 'Section 42 of the federal Internal Revenue Code — the law that creates the LIHTC program and defines its rules (basis, income limits, rent caps, compliance).',
    'IRC §42': 'Section 42 of the federal Internal Revenue Code — the law that creates the LIHTC program and defines its rules (basis, income limits, rent caps, compliance).',
    '§42': 'Section 42 of the federal Internal Revenue Code — the law that creates the LIHTC program and defines its rules (basis, income limits, rent caps, compliance).',
    'Section 515': 'USDA Rural Development Section 515 — low-interest loans for affordable rental housing in rural areas. Often combined with LIHTC equity.',
    'Section 538': 'USDA Rural Development Section 538 — loan guarantee program supporting privately financed rural affordable rental housing.',
    'Section 221(d)(4)': 'FHA mortgage insurance program for new construction or substantial rehabilitation of multifamily rental housing.',
    'Section 223(f)': 'FHA mortgage insurance program for acquisition or refinance of existing multifamily rental properties.',
    'rental help': 'Help that comes with the home (project-based vouchers or a rent contract), so renters with very low or no income can live there.'
  };

  // Aliases — alternate forms map to the same definition.
  var ALIASES = {
    'area median income': 'AMI',
    'low-income housing tax credit': 'LIHTC',
    'low income housing tax credit': 'LIHTC',
    'qualified census tract': 'QCT',
    'difficult development area': 'DDA',
    'primary market area': 'PMA',
    'fair market rent': 'FMR',
    'project-based voucher': 'PBV',
    'qualified allocation plan': 'QAP',
    'net operating income': 'NOI',
    'debt service coverage ratio': 'DSCR',
    'total development cost': 'TDC',
    'census designated place': 'CDP'
  };

  // Terms a page adds with InlineGlossary.define(): looked up for explicit
  // <abbr data-glossary> marks only, never auto-decorated, so a page-specific
  // word ("signal") cannot be wrapped on a page that uses it loosely.
  var EXTRA = {};

  function lookup(term) {
    if (!term) return null;
    if (TERMS[term]) return TERMS[term];
    if (EXTRA[term]) return EXTRA[term];
    if (EXTRA[String(term).toLowerCase()]) return EXTRA[String(term).toLowerCase()];
    var alias = ALIASES[String(term).toLowerCase().trim()];
    if (alias && TERMS[alias]) return TERMS[alias];
    return null;
  }

  function decorateExplicit(root) {
    var nodes = (root || document).querySelectorAll('abbr[data-glossary]');
    nodes.forEach(function (el) {
      if (el.__igDecorated) return;
      var key = el.getAttribute('data-glossary');
      var def = lookup(key);
      if (!def) return;
      el.setAttribute('title', def);
      el.classList.add('ig-term');
      el.setAttribute('tabindex', '0');
      el.setAttribute('aria-label', key + ' — ' + def);
      // A tap on a phone focuses the term, which opens its bubble (there is no hover).
      el.addEventListener('click', function () { el.focus(); });
      el.__igDecorated = true;
    });
  }

  function autoDecorate(root) {
    var scope = root || document;
    // Opt-out at body level.
    if (document.body && document.body.getAttribute('data-inline-glossary') === 'off') return;
    var containers = Array.prototype.slice.call(scope.querySelectorAll('.js-glossary-auto'));
    // Dynamic renderers explicitly pass their mount node after inserting
    // content. Treat that call itself as opt-in and scan the mount; the
    // initial DOMContentLoaded pass necessarily saw it while it was empty.
    if (scope.nodeType === 1) {
      containers.unshift(scope);
    }
    if (!containers.length) return;
    // Build a regex matching any TERM token. Sort longest-first so
    // "9% LIHTC" wins over "LIHTC".
    var keys = Object.keys(TERMS).sort(function (a, b) { return b.length - a.length; });
    // Escape regex chars.
    function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    var pattern = new RegExp('\\b(' + keys.map(esc).join('|') + ')\\b');
    var seen = {}; // first-occurrence-only per container
    containers.forEach(function (container) {
      seen = {};
      var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) {
          var p = n.parentNode;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (p.tagName === 'SCRIPT' || p.tagName === 'STYLE' || p.tagName === 'ABBR') return NodeFilter.FILTER_REJECT;
          if (p.closest && p.closest('.no-glossary')) return NodeFilter.FILTER_REJECT;
          // An <abbr> inside SVG <text> is not rendered: it blanks the label.
          if (p.closest && p.closest('svg')) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      var node;
      var toReplace = [];
      while ((node = walker.nextNode())) {
        var m = node.nodeValue.match(pattern);
        if (m && !seen[m[1]]) {
          seen[m[1]] = true;
          toReplace.push({ node: node, term: m[1], index: m.index });
        }
      }
      toReplace.forEach(function (r) {
        var n = r.node;
        var t = n.nodeValue;
        var before = t.slice(0, r.index);
        var after = t.slice(r.index + r.term.length);
        var abbr = document.createElement('abbr');
        abbr.setAttribute('data-glossary', r.term);
        abbr.textContent = r.term;
        var frag = document.createDocumentFragment();
        if (before) frag.appendChild(document.createTextNode(before));
        frag.appendChild(abbr);
        if (after) frag.appendChild(document.createTextNode(after));
        n.parentNode.replaceChild(frag, n);
      });
      decorateExplicit(container);
    });
  }

  function ensureStyles() {
    if (document.getElementById('inline-glossary-styles')) return;
    var s = document.createElement('style');
    s.id = 'inline-glossary-styles';
    s.textContent = [
      '.ig-term {',
      '  border-bottom: 1px dotted var(--accent, #096e65);',
      '  cursor: help;',
      '  text-decoration: none;',
      '  position: relative;',
      '}',
      '.ig-term:focus { outline: 2px solid var(--accent, #096e65); outline-offset: 2px; }',
      // Native abbr tooltip is the baseline; on focus or hover we
      // upgrade to a richer styled bubble for users on devices that
      // support it. We keep this lightweight (no JS positioning).
      '.ig-term:hover::after, .ig-term:focus::after {',
      '  content: attr(title);',
      '  position: absolute;',
      '  left: 0;',
      '  top: 100%;',
      '  margin-top: 6px;',
      '  width: max-content;',
      '  max-width: min(34ch, 90vw);',
      '  background: var(--card, #1c1c1c);',
      '  color: var(--text, #e8e8e8);',
      '  border: 1px solid var(--border, #2a2a2a);',
      '  border-radius: 6px;',
      '  padding: 0.55rem 0.7rem;',
      '  font-size: .8125rem;',
      '  line-height: 1.45;',
      '  font-weight: 400;',
      '  z-index: 1500;',
      '  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);',
      '  pointer-events: none;',
      '  white-space: normal;',
      '}',
      // On a phone the bubble opens from a tap and would run off the right edge
      // (and widen the page) for a term near it: pin it across the bottom instead.
      '@media (max-width: 600px) {',
      '  .ig-term:hover::after, .ig-term:focus::after {',
      '    position: fixed; left: 16px; right: 16px; top: auto; bottom: 16px;',
      '    width: auto; max-width: none; margin-top: 0;',
      '  }',
      '}'
    ].join('\n');
    document.head.appendChild(s);
  }

  var InlineGlossary = {
    lookup: lookup,
    decorate: function (root) {
      ensureStyles();
      decorateExplicit(root);
      autoDecorate(root);
    },
    // Explicit <abbr data-glossary> marks only: for terms added by define() and
    // for re-rendered mounts, without a second automatic first-use scan.
    decorateMarks: function (root) {
      ensureStyles();
      decorateExplicit(root);
    },
    terms: function () { return Object.assign({}, TERMS); },
    define: function (terms) {
      Object.keys(terms || {}).forEach(function (k) { EXTRA[k] = terms[k]; });
    }
  };

  global.InlineGlossary = InlineGlossary;

  function boot() {
    InlineGlossary.decorate(document);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})(typeof window !== 'undefined' ? window : this);
