/** Field explanations for the screening calculator. Source metadata is bound at prefill time. */
(function (root) {
  'use strict';
  var fields = {};
  function add(id, definition, status, why) {
    fields[id] = { definition: definition, status: status || 'assumption',
      why: why || 'A starting assumption for screening. Replace it with your project evidence.' };
  }
  var definitions = {
    'dc-tdc': 'Total cost to develop the project, in dollars.',
    'dc-gross-sf': 'Total building floor area, including circulation and common areas.',
    'dc-gsf-standard': 'Bedroom-size benchmark used for the optional floor-area estimate.',
    'dc-gsf-efficiency': 'Residential net area divided by gross building area.',
    'dc-units': 'Total homes in the project.',
    'dc-sale-target-ami': 'Income target for the ownership affordability screen, as a percent of AMI.',
    'dc-rent-limit-regime': 'The rent-limit source used for this scenario.',
    'dc-prop123-program': 'The Prop 123 program whose income and rent rules apply.',
    'dc-prop123-petition': 'An approved rural resort petition that replaces the program\u2019s AMI limit.',
    'dc-rural-resort-assume': 'Your assumption that the county is rural resort, which opens the 130% and 140% AMI rows with estimated limits; the state Division of Housing classifies counties.',
    'dc-minimum-set-aside': 'The selected federal LIHTC minimum set-aside test.',
    'dc-county-select': 'County whose income limits and rent benchmarks apply to the site.',
    'dc-coords-lat': 'Latitude of the project site.',
    'dc-coords-lon': 'Longitude of the project site.',
    'dc-noi': 'Annual net operating income entered for the manual NOI option.',
    'dc-vacancy': 'Share of scheduled revenue lost to vacancy, in percent.',
    'dc-rep-reserve': 'Annual replacement reserve per home.',
    'dc-prop-tax': 'Annual property tax per home before the selected exemption.',
    'dc-ha-partner': 'Whether a housing authority is a partner in the owner, and its role; decides the property tax exemption and DOH grant or loan. Not answered by default.',
    'dc-tax-exempt': 'Share of property taxes exempted in the scenario.',
    'dc-senior-mode': 'Size the senior loan from NOI or keep an entered principal amount.',
    'dc-senior-lender-type': 'The first mortgage\'s loan type in DOH\'s key: Conventional, Tax-exempt or Federal financing.',
    'dc-pf-cap-rate': 'Capitalization rate used to value NOI for DOH\'s maximum-loan check, in percent.',
    'dc-pf-cap-lvr': 'Loan-to-value ratio applied to the cap-rate value, in percent.',
    'dc-pf-appraised': 'The property\'s value from an appraisal you have, for DOH\'s maximum-loan check.',
    'dc-pf-appraised-lvr': 'Loan-to-value ratio applied to the value from an appraisal, in percent.',
    'dc-senior-amount': 'Entered senior loan principal; coverage is measured, not assumed.',
    'dc-senior-type': 'Selected senior repayment obligation; verify the loan agreement.',
    'dc-senior-maturity': 'Year principal becomes due, separately from amortization.',
    'dc-senior-io-years': 'Years of interest-only payments before amortization starts.',
    'dc-senior-priority': 'Payment priority within must-pay or contingent loans.',
    'dc-senior-cfpay': 'Percentage of remaining positive cash paid to a contingent senior loan.',
    'dc-dcr': 'Required net operating income divided by annual debt service.',
    'dc-rate': 'Annual interest rate assumed for the permanent mortgage.',
    'dc-perm-kind': 'Permanent loan type: taxable at the interest rate above, or tax-exempt bonds kept as the permanent loan (4% deals).',
    'dc-te-rate': 'Annual rate on tax-exempt bonds kept as the permanent loan; no default, enter a lender or issuer quote.',
    'dc-term': 'Permanent mortgage amortization period, in years.',
    'dc-equity-price': 'Dollars of investor equity assumed per dollar of tax credit.',
    'dc-asset-mgmt-fee': 'Asset management fee paid from cash flow in year 1, in dollars a year.',
    'dc-asset-mgmt-growth': 'Yearly increase in the asset management fee, in percent.',
    'dc-bridge-ds': 'Bridge-loan debt service paid from operations each year, in dollars.',
    'dc-bridge-years': 'Number of years, from year 1, that bridge-loan debt service is paid from operations.',
    'dc-exit-hold': 'Years until the modeled sale.',
    'dc-exit-cap': 'Capitalization rate used to estimate resale value from NOI.',
    'dc-own-resale-years': 'Years before the ownership resale screen.',
    'dc-own-resale-principal': 'Mortgage principal at the start of the resale scenario.',
    'dc-own-resale-costs': 'Transaction costs in the ownership resale scenario.',
    'dc-own-resale-appreciation': 'Annual price appreciation assumed in the resale scenario.',
    'dc-const-rent-stress': 'Rent reduction in the standalone stress scenario, in percent.',
    'dc-const-vac-stress': 'Vacancy increase in the standalone stress scenario, in percentage points.',
    'dc-const-opex-stress': 'Expense increase in the standalone stress scenario, in percent.',
    'dc-const-comb-rent': 'Rent reduction in the combined stress scenario, in percent.',
    'dc-const-comb-vac': 'Vacancy increase in the combined stress scenario, in percentage points.',
    'dc-const-comb-opex': 'Expense increase in the combined stress scenario, in percent.',
    'dc-const-rent-burden': 'Income share allocated to gross rent in the non-CHFA formula.',
    'dc-const-owner-piti': 'Income share allocated to ownership housing costs.',
    'dc-const-owner-down': 'Buyer down payment share.',
    'dc-const-owner-rate': 'Interest rate assumed for the buyer mortgage.',
    'dc-const-owner-term': 'Buyer mortgage amortization period.',
    'dc-const-owner-tax': 'Annual property tax rate assumed for ownership.',
    'dc-const-owner-ins': 'Annual insurance rate assumed for ownership.',
    'dc-const-owner-hoa': 'Monthly homeowner association cost.',
    'dc-wf-lp-equity': 'Limited partner equity contribution.',
    'dc-wf-catchup': 'Selected general partner catch-up treatment.',
    'dc-wf-lp-ops-share': 'Investor share of yearly cash left after loan payments and the deferred fee.',
    'dc-wf-exit': 'How the investor leaves the partnership at the end of the hold: a sale split by the waterfall, or a sponsor buyout.',
    'dc-wf-buyout': 'Price the sponsor pays for the investor\'s interest in a buyout, after the loans and the deferred fee.',
    'pf-rent-growth': 'Annual rent growth in the pro forma.',
    'pf-exp-growth': 'Annual expense growth in the pro forma.',
    'pf-years': 'Projection horizon in years.',
    'dc-formula-ceiling-eg': 'Gross monthly rent ceiling for a two-bedroom home at 60% AMI.',
    'dc-rent-limit-example': 'Gross monthly rent ceiling for a two-bedroom home at 60% AMI.',
    'dc-fmr-note': 'Gross monthly rent ceilings by income tier for two-bedroom homes.',
    'dc-rent-ach-fmr-grid': 'HUD fair market rents by bedroom size.',
    'dc-rent-allowance-status': 'Utility allowance and fees used to convert gross rent to contract rent.',
    'dc-noi-allowance-status': 'Utility allowance basis used in scheduled rent revenue.',
    'dc-res-sf': 'Floor area of all residential rental units, excluding common areas.',
    'dc-restricted-sf': 'Floor area of the units counted as LIHTC units, for the floor-space fraction. Leave out restricted units that are not LIHTC units.',
    'dc-boost-designation': 'The QCT, DDA, SADDA or CHFA designation claimed for the basis boost (30% for QCT, DDA or SADDA; up to 30% for CHFA).',
    'dc-boost-evidence': 'Evidence supporting the basis-boost designation.',
    'dc-building-type': 'Elevator or walk-up building, which sets CHFA\'s per-unit cost basis limit (Method Three).',
    'dc-boost-pct': 'Basis boost percentage in CHFA\'s letter (CHFA state designation only, up to 30%).',
    'dc-credit-requested': 'Annual federal credit requested in the application.',
    'dc-credit-awarded': 'Annual federal credit awarded by CHFA.',
    'dc-ioi': 'Whether the builder has an identity of interest with the developer or owner.',
    'dc-bond-amount': 'Tax-exempt private activity bonds that finance the building and land, in dollars; used for the 4% aggregate basis test.',
    'dc-bond-post2025': 'Whether the bonds are part of an issue dated after December 31, 2025, which allows the 25% route of the bond test.',
    'dc-constr-loan': 'Construction loan amount, in dollars, including the tax-exempt bonds.',
    'dc-constr-rate': 'Construction loan interest rate, in percent.',
    'dc-constr-months': 'Months the construction loan is outstanding, from closing to payoff at conversion.',
    'dc-constr-draw': 'Average share of the construction loan drawn over its term, in percent.',
    'dc-chfa-sec8-full': 'Whether every home has a project-based Section 8 contract, which changes CHFA\'s vacancy and operating cost minimums.',
    'dc-chfa-senior': 'Whether the project is senior housing, which changes CHFA\'s replacement reserve minimum.',
    'dc-draw-curve': 'How construction spending runs over the build: an S-curve, a straight line, or front-loaded.',
    'dc-draw-convert-months': 'Months from construction completion to conversion to the permanent loan.',
    'dc-draw-retainage': 'Share of each contractor draw held back until completion, in percent.',
    'dc-draw-fee-closing': 'Share of the developer fee paid in cash (not deferred) that is paid at closing, in percent.',
    'dc-draw-soft-closing': 'Share of soft costs paid at closing; the rest is spread over the build, in percent.',
    'dc-draw-soft-sources': 'Whether the soft loans and grants fund at closing or at conversion.',
    'dc-conv-rate-bp': 'Rise in the permanent loan rate before conversion, in basis points, for the conversion test.',
    'dc-conv-noi-cut': 'How far operating income could come in below plan at conversion, in percent.',
    'dc-conv-credit-delivered': 'Share of the priced credits delivered at stabilization, in percent; below 100% reduces the last equity payment.',
    'dc-pf-mgmt-pct': 'Management fee as a share of collected income, split out of the operating budget, in percent.',
    'dc-pf-tax-growth': 'Yearly property tax growth in the 15-year budget, in percent.',
    'dc-pf-reserve-growth': 'Yearly growth of the replacement reserve deposit, in percent.',
    'dc-pf-capital-needs': 'Capital needs by year from a capital needs assessment, written year:amount.',
    'dc-pf-reserve-yield': 'Interest earned on the replacement reserve account, in percent a year.',
    'dc-after-taxes': 'The investor\'s taxes on a sale, for the minimum purchase price under 26 U.S.C. 42(i)(7)(B).',
    'dc-after-refi-rate': 'Interest rate of a refinance after the hold period, in percent.',
    'dc-after-refi-term': 'Amortization of a refinance loan, in years.',
    'dc-after-refi-dcr': 'Debt coverage the refinance lender sizes the loan on.',
    'dc-after-refi-cost': 'Refinance costs as a share of the new loan, in percent.',
    'dc-after-land-pct': 'Land share of a resyndication purchase price, which earns no acquisition credit, in percent.',
    'dc-after-rehab-per-home': 'Rehabilitation cost per home in a resyndication, in dollars.',
    'dc-after-rehab-rate': 'Credit rate on resyndication rehabilitation cost, in percent.',
    'dc-after-resyn-price': 'Dollars of investor equity per dollar of resyndication credit.',
    'dc-cb-build-per-home': 'Construction cost per home, starting at the Census permit value per apartment (building only); used once to build the hard-cost lines, which feed the deal.',
    'dc-cb-build-escalation': 'A multiplier taking your per-home cost to the construction year; 1 means none.',
    'dc-cb-build-premium': 'A multiplier for a local bidder premium; 1 means none.',
    'dc-op-fill-total': 'A per-home operating total used once to fill the lines you have not typed, by typical shares; the lines, not this total, feed the deal.',
    'dc-opex-target': 'An operating expense target per unit per year, checked against the line items and never used in place of them.',
    'dc-state-awarded': 'Whether CHFA has awarded the state credit entered; only an award counts as a source.',
    'dc-state-qb-increase': 'Whether CHFA approved a state credit above 30% of qualified basis over six years (2027-2028 QAP 3.P.1).',
    'dc-grant-acq': 'Federal grant dollars that paid for the building purchase; needed when a grant covers both acquisition and other basis on a 9% deal, where the two earn different credit rates, or under a basis boost, which skips acquisition basis.',
    'dc-grant-outside': 'Federal grant dollars that paid for costs outside eligible basis, such as land, reserves or fees above CHFA\'s limits; a federal grant reduces basis only by what it paid for in basis.',
    'dc-acq-42d2': 'Whether an existing building purchase meets 26 U.S.C. 42(d)(2), including a rehabilitation that earns its own credit under 42(e), so its price can count in eligible basis.',
    'dc-special-pop': 'Whether the project serves people experiencing homelessness or special populations (CHFA developer fee base).',
    'dc-state-path': 'Which CHFA state credit application the state credit comes from; each has its own limit.',
    'dc-qap-year': 'The CHFA credit year, which sets the per-project federal and state credit limits (2025-2026 or 2027-2028 Qualified Allocation Plan, 3.L).',
    'dc-deferred-repay-cap': 'Whether the deferred developer fee is limited to what cash flow repays in years 1 to 15 (CHFA reviews this under QAP 2.B, Criteria for Approval).',
    'dc-fill-psh': 'Whether the application is a CHFA Supportive Housing application, which qualifies for DOH\'s 3.B.9 pilot money whatever the AMI midpoint (gap suggestion).',
    'dc-pilot-gap': 'Whether state gap funds are available through CHFA\'s 3.B.9 pilot: 3.L limits apply when they are, 3.L.1 limits when they are not.',
    'dc-state-annual': 'Annual state housing tax credit for the project.',
    'dc-state-standard-annual': 'Annual standard state credit paired with a Round Two accelerated credit.',
    'dc-state-price': 'Dollars of investor equity per dollar of state credit.',
    'dc-state-fees': 'Total investor fees on the state credit; they come out of its equity. Blank means none.',
    'dc-mihtc-units': 'Homes reserved for households earning 80% to 120% of area income (140% in rural resort counties) under Colorado\u2019s middle-income credit. Blank means none.',
    'dc-mihtc-rate': 'Middle-income credit rate as a percent of eligible costs over five years. CHFA uses 30%; up to 40% only to reach its minimum request.',
    'dc-mihtc-price': 'Dollars an investor pays per dollar of middle-income credit. No public Colorado price exists, so there is no starting value.',
    'dc-mihtc-fees': 'Total investor fees on the middle-income credit; they come out of its equity. Blank means none.',
    'dc-add-kind': 'A credit added to the stack: Transit Zone, another location- or designation-based credit, or another credit.',
    'dc-add-evidence': 'Evidence that the site qualifies for a location- or designation-based credit; without it, eligibility is unknown.',
    'dc-add-annual': 'Annual amount of the added credit.',
    'dc-add-years': 'Number of years the added credit is claimed, in equal annual amounts.',
    'dc-add-price': 'Dollars of investor equity per dollar of the added credit.',
    'dc-add-fees': 'New investor fees on the added credit, which come out of its net new equity. Enter $0 if none.',
    'dc-add-program-year': 'Program year of the added credit award.',
    'dc-add-mode': 'Whether the added credit adds to the other credits or replaces part of one.',
    'dc-add-displaces': 'The credit the added credit replaces.',
    'dc-add-displaced-annual': 'Annual amount of the credit the added credit replaces.',
    'dc-plan-cost-limit': 'Whether the credit is held to CHFA\'s cost basis limit (Method Three) when that is the lowest of the three methods CHFA uses to reserve credit (2027-28 QAP, 3.M.1).',
    'dc-rent-cap-studio': 'Most the market pays a month for a restricted studio, after utilities, from a market study; blank means no cap.',
    'dc-rent-cap-1br': 'Most the market pays a month for a restricted one-bedroom home, after utilities, from a market study; blank means no cap.',
    'dc-rent-cap-2br': 'Most the market pays a month for a restricted two-bedroom home, after utilities, from a market study; blank means no cap.',
    'dc-rent-cap-3br': 'Most the market pays a month for a restricted three-bedroom home, after utilities, from a market study; blank means no cap.',
    'dc-rent-cap-4br': 'Most the market pays a month for a restricted four-bedroom home, after utilities, from a market study; blank means no cap.',
    'dc-rent-cap-source': 'The market study or survey, with its date, that supports the rent cap.',
    'dc-add-fed-cut': 'Annual federal credit the allocator cuts because of the added credit, if any. Blank means no cut.'
  };
  Object.keys(definitions).forEach(function (id) { add(id, definitions[id]); });
  ['dc-tdc', 'dc-units', 'dc-noi'].forEach(function (id) {
    fields[id].status = 'illustrative';
    fields[id].why = 'A worked example to demonstrate the screen, not a value for decisions. Enter your project figure.';
  });
  ['dc-gross-sf', 'dc-county-select', 'dc-coords-lat', 'dc-coords-lon'].forEach(function (id) {
    fields[id].status = 'needs-source'; fields[id].why = 'No project-specific source has been supplied.';
  });
  [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140].forEach(function (tier) {
    add('dc-units-' + tier, 'Homes assigned to the ' + tier + '% AMI tier.', 'illustrative',
      'An example unit allocation; replace it with your project mix or prefill from local need.');
    add('dc-br-' + tier, 'Bedroom size for the ' + tier + '% AMI tier when the split grid is off.');
    ['studio', '1br', '2br', '3br', '4br'].forEach(function (br) {
      add('dc-units-' + tier + '-' + br, br + ' homes at ' + tier + '% AMI in the split grid.', 'illustrative',
        'An empty example allocation, not a measured local need.');
    });
  });
  add('dc-market-bedroom', 'Bedroom size for unrestricted homes when the grid has no bedroom mix.');
  add('dc-market-rent-mode', 'Use local ZORI distributed by HUD FMR ratios and ACS renter bedroom mix or your sourced market-rent overrides.');
  add('dc-market-rent-source', 'Source, date and geography supporting your unrestricted market-rent overrides.', 'needs-source', 'An override requires its survey or comparable-rent citation.');
  ['studio', '1br', '2br', '3br', '4br'].forEach(function (br) {
    add('dc-market-rent-' + br, 'Monthly rent for unrestricted ' + br + ' homes; no utility allowance is deducted.', 'needs-source', 'Local ZORI and renter bedroom mix or your market-rent source is required.');
    fields['dc-market-rent-' + br].dataSource = 'county-zori-bedroom-estimate';
  });
  // Only these fields can be derived from a page-owned source record.
  ['dc-formula-ceiling-eg', 'dc-rent-limit-example', 'dc-fmr-note', 'dc-rent-ach-fmr-grid'].forEach(function (id) {
    fields[id].dataSource = 'rent-limit-table';
  });
  ['dc-units', 'dc-vacancy'].forEach(function (id) { fields[id].dataSource = 'subject-schedule'; });
  ['dc-rent-allowance-status', 'dc-noi-allowance-status'].forEach(function (id) { fields[id].dataSource = 'subject-allowance'; });
  Object.keys(fields).filter(function (id) { return /^dc-(units|br)-\d/.test(id); }).forEach(function (id) {
    fields[id].dataSource = 'local-need-or-schedule';
  });
  var tranche = {
    prog: 'Soft-funding program selected for this tranche.', amount: 'Dollars assigned to this soft-funding tranche.',
    rate: 'Annual interest rate for this tranche.', term: 'Amortization period for this tranche.',
    cfpay: 'Share of remaining positive cash after must-pay debt, for a contingent loan.',
    type: 'Repayment obligation; forgiveness assumes the agreement conditions are met.',
    maturity: 'Year principal is due or conditionally forgiven.', io: 'Interest-only years before amortization starts.',
    accrue: 'Whether tranche interest is paid currently or accrued until exit.', priority: 'Payment order in the cash-flow waterfall.'
  };
  tranche.doh = 'Where this source counts in DOH\'s Permanent Financing Sources; the program sets the starting group.';
  tranche.fed = 'Whether this source contains federal money; a federally funded grant reduces eligible basis.';
  tranche.activity = 'The DOH cost category this source pays for, or the whole project.';
  tranche.status = 'Whether this source is committed or still pending approval.';
  tranche.state = 'Whether this source is a request for state funds; DOLA HTF and Prop 123 start as yes.';
  tranche.p123path = 'For Prop 123 money, whether it is the award made with the tax credit application (QAP 3.B.9 pilot, a fixed amount a home) or OEDIT\'s open-round Gap Finance loan after a credit award (1.05 coverage, 10% of cost, $6,000,000; Guidelines 18 Oct 2026). Starts as the pilot award.';
  Object.keys(tranche).forEach(function (key) { add('tranche-' + key, tranche[key]); });
  ['fed', 'state', 'add'].forEach(function (src) {
    ['closing', 'completion', 'stabilization'].forEach(function (stage) {
      add('dc-' + src + '-payin-' + stage, 'Share of ' + ({ fed: 'federal', state: 'state', add: 'added' })[src] + ' credit equity paid in at ' + stage + ', in percent.');
    });
  });
  ['dc-rent-cap-studio', 'dc-rent-cap-1br', 'dc-rent-cap-2br', 'dc-rent-cap-3br', 'dc-rent-cap-4br', 'dc-rent-cap-source'].forEach(function (id) {
    fields[id].status = 'needs-source'; fields[id].why = 'Only a market study or rent survey for this site can supply it.';
  });
  ['dc-res-sf', 'dc-restricted-sf', 'dc-boost-evidence', 'dc-pf-appraised'].forEach(function (id) {
    fields[id].status = 'needs-source'; fields[id].why = 'No project-specific source has been supplied.';
  });
  // For-sale sizing panel: every box starts blank except the income target. No cost is assumed.
  [1, 2, 3, 4].forEach(function (b) {
    var label = b === 1 ? 'one-bedroom' : b === 2 ? 'two-bedroom' : b === 3 ? 'three-bedroom' : 'four-bedroom';
    add('dc-size-homes-' + b, 'Number of ' + label + ' homes for sale in the sizing panel.', 'needs-source', 'Your planned mix.');
    add('dc-size-sf-' + b, 'Living area of each ' + label + ' home, in square feet.', 'needs-source', 'Your plans or the size you want to test.');
    add('dc-size-ami-' + b, 'Income target for ' + label + ' buyers, as a percent of area median income (CHFA 2026 limits).');
  });
  add('dc-size-cost-sf', 'Cost to build one square foot of home, before land and soft costs.', 'needs-source',
    'No dated public figure covers your region; use a contractor estimate. Denver and resort references are shown beside the box.');
  add('dc-size-soft-pct', 'Soft costs and fees (design, permits, tap fees, financing, developer fee) as a percent of building cost.', 'needs-source', 'No project-specific source has been supplied.');
  add('dc-size-land', 'Land and site work cost for each home, in dollars.', 'needs-source', 'No project-specific source has been supplied.');
  add('dc-size-land-writedown', 'Land value given up per home by a public or nonprofit owner, in dollars. Blank means none.', 'needs-source', 'Only a land deal or award can supply it.');
  add('dc-size-hoa', 'Monthly HOA dues or land-trust ground lease the buyer pays, in dollars. Blank means none.', 'needs-source', 'No project-specific source has been supplied.');
  // #2160: itemized cost lines (js/deal-cost-basis.js). The prefilled amounts
  // are an INVENTED example budget, so they are illustrative.
  add('cost-amount', 'Dollars on this development budget line.', 'illustrative',
    'An invented example budget line; replace it with your project budget.');
  add('cost-basis', 'Whether this cost line is in eligible basis, partly in it, or not in it.');
  add('cost-eligible', 'The part of this cost line that is in eligible basis.', 'illustrative',
    'An invented example; replace it with your cost certification or budget.');
  add('cost-used', 'Contingency proposed for use so far.', 'illustrative', 'An invented example; replace it with your draw records.');
  function costKey(id) {
    var m = /^dc-cost-[a-z_]+(-basis|-eligible|-used)?$/.exec(id);
    return m ? 'cost-' + (m[1] ? m[1].slice(1) : 'amount') : null;
  }
  // DOH PR 2: operating budget lines (js/deal-operating-budget.js). The prefilled
  // amounts are an INVENTED example, so they are illustrative.
  add('op-amount', 'Dollars per unit per year on this operating budget line.', 'illustrative',
    'An invented example budget line; replace it with your operating budget.');
  add('op-income', 'Other income per unit per year from this source, added to rent before vacancy.', 'illustrative',
    'An invented example; replace it with your project\'s other income.');
  function opKey(id) {
    if (/^dc-op-income-[a-z_]+$/.test(id)) return 'op-income';
    return /^dc-op-[a-z_]+$/.test(id) ? 'op-amount' : null;
  }
  function get(id) { return fields[id] || fields[id.replace(/^ip-tr-\d+-/, 'tranche-')] || fields[costKey(id)] || fields[opKey(id)] || null; }
  var api = { fields: fields, get: get };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.DealCalculatorInputRegistry = api;
}(typeof window !== 'undefined' ? window : null));
