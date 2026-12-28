/**
 * js/gap-fillers.js
 * Which usual Colorado gap sources a tax credit project qualifies for, and why
 * (paul, 28 Dec 2026: "check project qualifications for gap funding").
 *
 * One rule for every place that suggests gap money: the full Deal Calculator
 * (deal-calculator.js) and the quick estimate (hub/deal-quick.js, which carries
 * the same rules until it is moved onto this module). test/gap-fillers.test.js
 * holds the two to the same answers.
 *
 * Rules, each from its own source:
 *   CHFA state credit   QAP 2027-2028 3.L (the fixed amount paired with a 9% application; Round Two amounts for 4%) and 3.M.1
 *                       (last paragraph: CHFA sizes the state credit with a three-test method).
 *   State pilot award   QAP 3.B.9: DOH at or under the AMI midpoint line (48% Round One, 52% Round Two)
 *                       or for a Supportive Housing application, a grant for a nonprofit or public
 *                       housing authority applicant, otherwise a 2% cash-flow loan; above the line,
 *                       OEDIT's Prop 123 loan (2.5%, 40 years, must-pay) only in a Proposition 123
 *                       eligible jurisdiction; outside one, DOH's 2.5%, 40-year must-pay loan, whose
 *                       amount the QAP does not set.
 *   Prop 123 standing   DOLA's 2027-2029 commitment status sheet, as data/policy/prop123_jurisdictions.json
 *                       keeps it (next_cycle.filings), matched to a place by LocalIncentivesData.
 *   CHFA CMF and HOF    data/policy/soft-funding-status.json (cap, term, status, eligible credit types,
 *                       restrictions). Not sized: the rate comes from CHFA's term sheet.
 *   Local money         named, never sized.
 *
 * fit is 'yes' (qualifies, sized), 'check' (may qualify, or qualifies but is not sized here),
 * 'no' (does not qualify, with the reason) or 'have' (already entered). Text is plain; the page escapes it.
 * No DOM, no fetch, no clock.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.GapFillers = api;
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  function money(n) { return '$' + Math.round(n).toLocaleString('en-US'); }

  var P123_STATUS = {
    'Approved': 'DOLA approved its 2027-2029 commitment',
    'Contingent Approval': 'DOLA approves its 2027-2029 commitment only once it is fully compliant with 2024-2026, and missing that goal loses Prop 123 eligibility for 2027',
    'Pending': 'DOLA is still reviewing its 2027-2029 commitment'
  };

  var placeIdx = null;
  /**
   * The town's (or, with no town, the unincorporated county's) Prop 123 standing for the credit year.
   * L = LocalIncentivesData; p123j = prop123_jurisdictions.json; geoConfig = data/hna/geo-config.json.
   * Returns null without the data or a county.
   */
  function p123Place(L, p123j, geoConfig, where) {
    var nc = p123j && p123j.next_cycle;
    if (!L || !nc || !geoConfig || !where || !where.county) return null;
    if (!placeIdx || placeIdx.d !== p123j || placeIdx.g !== geoConfig) {
      var geo = L.geographies(geoConfig), by = {};
      (nc.filings || []).forEach(function (f) { var id = L.resolveFilingName(f.name, geo); if (id) by[L.canonicalGeoid(id)] = f; });
      placeIdx = { d: p123j, g: geoConfig, geo: geo, by: by };
    }
    var g = where.place ? placeIdx.geo.get(where.place) : null, town = !!(g && g.kind === 'place');
    var id = town ? where.place : where.county, at = placeIdx.geo.get(id);
    var name = at ? String(at.name).replace(/ \((city|town|CDP)\)$/i, '') : (town ? 'this town' : 'this county');
    if (!town) name = 'unincorporated ' + name;
    var f = placeIdx.by[L.canonicalGeoid(id)] || null, yr = Number(where.year);
    var fit = f ? (f.status === 'Approved' ? 'yes' : 'check') : yr >= 2028 ? 'check' : 'no';
    var why = f ? name + ': ' + (P123_STATUS[f.status] || 'DOLA status ' + f.status) + ' (filed ' + f.submitted + ')'
      : name + ' is not on DOLA\u2019s 2027-2029 commitment sheet' + (yr >= 2028 ? '; it can still file by 1 November 2027 for 2028' : ', so it is not a Prop 123 eligible jurisdiction in 2027');
    return { fit: fit, town: town, county: !town, name: name, status: f ? f.status : null, why: why,
      asOf: p123j.updated || null, url: (p123j.sources && p123j.sources.cycle1_filings && p123j.sources.cycle1_filings.page) || p123j.source_url || null };
  }

  /**
   * CHFA's pilot award for the deal (QAP 3.B.9), or null outside the pilot.
   * ctx: { rules (lihtc-underwriting-rules.json), year, round ('round_one'|'round_two'|null), units, midpoint, psh, j123 }
   */
  function pilotAward(ctx) {
    var r = ctx && ctx.rules && ctx.rules.rules && ctx.rules.rules.state_gap_pilot;
    if (!r || !ctx.round || !(ctx.units > 0) || ctx.midpoint == null) return null;
    var y = r.by_year && r.by_year[String(ctx.year)], line = r.doh_terms && r.doh_terms.ami_midpoint_max && r.doh_terms.ami_midpoint_max[ctx.round];
    if (!y || !y.doh || !y.doh[ctx.round] || !(line > 0)) return null;
    var j = ctx.j123 || null;
    var agency = ctx.midpoint <= line || ctx.psh ? 'doh' : j && j.fit === 'no' ? 'doh_loan' : 'oedit';
    var cap = function (t) { return t ? Math.min(t.per_unit * ctx.units, t.max) : null; };
    return { agency: agency, line: line, midpoint: Math.round(ctx.midpoint * 10) / 10, psh: !!ctx.psh && ctx.midpoint > line,
      doh: y.doh[ctx.round], oedit: y.oedit && y.oedit[ctx.round] || null, dohMax: cap(y.doh[ctx.round]), oeditMax: cap(y.oedit && y.oedit[ctx.round]),
      terms: r.doh_terms, oeditTerms: r.oedit_terms, j123: j, year: String(ctx.year), round: ctx.round === 'round_one' ? 'Round One' : 'Round Two' };
  }

  /** The AMI midpoint (QAP 3.B.9): the sum of each unit's AMI over the units. homes: { '30': n, ... } */
  function midpoint(homes) {
    var u = 0, s = 0;
    Object.keys(homes || {}).forEach(function (k) { var n = Math.round(Number(homes[k]) || 0); var ami = /^\d+(\.\d+)?$/.test(String(k)) ? parseFloat(k) : NaN; if (n > 0 && ami > 0) { u += n; s += n * ami; } });
    return { units: u, midpoint: u > 0 ? s / u : null };
  }

  /**
   * Every usual source with whether the project qualifies.
   * d: { rules, soft (soft-funding-status.json), year, credit ('9'|'4'), stateRoundTwo (4% with Round Two state credit),
   *      units, midpoint, psh, owner ('nonprofit'|'for_profit'|null), j123 (p123Place), entered: { state, doh, p123, cmf, hof, local } }
   */
  function roundTwoAmounts(rules, year, pilotOff) {
    var r = rules && rules.rules, y = String(year), pick = function (k) {
      var b = r && r[k] && r[k].by_year && r[k].by_year[y]; if (!b) return null;
      return pilotOff && b.without_pilot && b.without_pilot.annual_cap != null ? b.without_pilot.annual_cap : b.annual_cap;
    };
    var a = pick('credit_cap_state_round_two_accelerated'), s = pick('credit_cap_state_round_two_standard');
    return a != null && s != null ? { accelerated: a, standard: s } : null;
  }

  function evaluate(d) {
    var rows = [], e = d.entered || {}, recs = (d.soft && d.soft.programs) || {};
    var sr = d.rules && d.rules.rules && d.rules.rules.credit_cap_state_with_9pct, yb = sr && sr.by_year && sr.by_year[String(d.year)];
    var fixed = yb && yb.fixed_annual != null ? yb.fixed_annual : sr && Number(d.year) === Number(sr.default_year) ? sr.fixed_annual : null;
    // Without the pilot's state gap funds, 3.L pairs a different fixed amount; the engine requires it (Codex on #3514).
    if (d.pilotOff && yb && yb.without_pilot && yb.without_pilot.fixed_annual != null) fixed = yb.without_pilot.fixed_annual;
    if (e.state) rows.push({ k: 'state', fit: 'have', label: 'CHFA\u2019s state credit', text: 'already entered.' });
    else if (d.credit === '9') rows.push({ k: 'state', fit: 'yes', label: 'CHFA\u2019s state credit', annual: fixed, path: 'with_9pct',
      text: (fixed ? money(fixed) + ' a year, the' : 'The') + ' fixed amount CHFA pairs with a 9% application (QAP 3.L), sized to what the deal needs, as CHFA sizes the state credit (QAP 3.M.1, last paragraph).' });
    else {
      // 3.L's Round Two amounts for the year (and without the pilot, where 3.L sets others), from the rules file the
      // engine uses. Never switched on for the reader.
      var r2 = roundTwoAmounts(d.rules, d.year, d.pilotOff);
      rows.push({ k: 'state', fit: 'check', label: 'CHFA\u2019s state credit', text: r2
        ? 'a 4% deal can apply for it in Round Two: a fixed ' + money(r2.accelerated) + ' a year of accelerated state credit, paired with up to ' + money(r2.standard) +
          ' of standard state credit (QAP 3.L, ' + d.year + (d.pilotOff ? ', without the pilot' : '') + '). Pick Round Two under Colorado state credit, enter them and tick awarded to count it' +
          (d.pilotOff ? '.' : '; that also opens CHFA\u2019s Round Two pilot award.')
        : 'a 4% deal can apply for it in Round Two, at the amounts QAP 3.L sets for ' + d.year + '. Pick Round Two under Colorado state credit and enter them to count it.' });
    }

    var round = d.credit === '9' ? 'round_one' : d.stateRoundTwo ? 'round_two' : null;
    var pa = pilotAward({ rules: d.rules, year: d.year, round: round, units: d.units, midpoint: d.midpoint, psh: d.psh, j123: d.j123 });
    var pr = { k: 'pilot', label: 'State pilot gap award' };
    if (e.doh || e.p123) { pr.fit = 'have'; pr.text = 'already entered.'; }
    else if (d.pilotOff) { pr.fit = 'no'; pr.text = 'state gap funds through CHFA\u2019s 3.B.9 pilot are marked not available for this deal.'; }
    else if (!pa) {
      pr.fit = 'no';
      pr.text = !round ? 'CHFA\u2019s pilot covers a 4% deal only in Round Two with state credit (QAP 3.B.9).'
        : 'CHFA\u2019s pilot covers 2027 and 2028 credits only (QAP 3.B.9), not ' + d.year + '.';
    } else if (pa.agency === 'doh') {
      pr.fit = 'yes'; pr.k = 'doh'; pr.label = 'DOH Housing Development Grant'; pr.amt = pa.dohMax;
      pr.grant = d.owner === 'nonprofit';
      pr.text = money(pa.dohMax) + ' (' + money(pa.doh.per_unit) + ' a home, up to ' + money(pa.doh.max) + '). It qualifies because ' +
        (pa.psh ? 'it is a Supportive Housing application' : 'its AMI midpoint is ' + pa.midpoint + '%, at or under DOH\u2019s ' + pa.line + '% line for ' + pa.round) + '. ' +
        (d.owner === 'nonprofit' ? 'A grant, for a nonprofit or housing authority owner. It is entered as state money, an assumption the QAP does not state; a grant with federal money would reduce eligible basis.'
          : 'A 2% cash-flow loan for a for-profit owner; a grant for a nonprofit or housing authority.') + ' (QAP 3.B.9)';
    } else if (pa.agency === 'oedit') {
      var jj = pa.j123;
      pr.k = 'p123'; pr.label = 'Prop 123 LIHTC Gap Finance (OEDIT)'; pr.amt = pa.oeditMax; pr.fit = jj ? jj.fit : 'check';
      pr.text = money(pa.oeditMax) + ', a 2.5%, 40-year must-pay loan that lowers the first mortgage. It goes to deals above DOH\u2019s ' + pa.line + '% line in a Prop 123 eligible jurisdiction (QAP 3.B.9): ' +
        (jj ? jj.why + '.' + (jj.county ? ' If the site is inside a town, that town\u2019s filing decides.' : '') : 'pick the town to check its Prop 123 commitment.') +
        (pr.fit === 'check' ? ' Not added until that is settled; enter it once it is.' : '');
    } else {
      pr.fit = 'check'; pr.k = 'doh_loan'; pr.label = 'DOH must-pay loan';
      pr.text = 'OEDIT\u2019s loan needs a Prop 123 eligible jurisdiction, and ' + pa.j123.why + '. DOH provides a 2.5%, 40-year must-pay loan instead (QAP 3.B.9), at an amount the QAP does not set: enter the award.' +
        (pa.j123.county ? ' If the site is inside a town, that town\u2019s filing decides.' : '');
    }
    rows.push(pr);
    [['cmf', 'CHFA-CMF', 'CHFA Capital Magnet Fund', 'it does not need CHFA as the senior lender'], ['hof', 'CHFA-HOF', 'CHFA Housing Opportunity Fund', 'CHFA must be the senior lender']].forEach(function (x) {
      var rec = recs[x[1]] || {}, ok = (rec.eligibleExecution || []).indexOf(d.credit + '%') > -1;
      if (e[x[0]]) return rows.push({ k: x[0], fit: 'have', label: x[2], text: 'already entered.' });
      rows.push({ k: x[0], fit: !ok || rec.status !== 'active' ? 'no' : 'check', label: x[2], url: rec.source_url || null,
        text: !ok ? 'not offered for a ' + d.credit + '% deal.' : rec.status !== 'active' ? 'not taking applications (status: ' + (rec.status || 'unknown') + ').' :
          'may fit: ' + ((rec.max_rule && rec.max_rule.text) || 'see the program') + ' Must-pay over ' + (rec.term_years || 30) + ' years, so it lowers the first mortgage; ' + x[3] + '. The rate comes from CHFA\u2019s term sheet, so enter the amount and rate to count it.' });
    });
    rows.push({ k: 'local', fit: e.local ? 'have' : 'check', label: 'City, county or housing authority',
      text: e.local ? 'already entered.' : 'fee waivers, land, a local trust fund or a housing authority loan differ by place, so none is sized. Ask the town, the county and the housing authority.' });
    return { rows: rows, pilot: pa, j123: d.j123 || null };
  }

  return { evaluate: evaluate, roundTwoAmounts: roundTwoAmounts, pilotAward: pilotAward, p123Place: p123Place, midpoint: midpoint, P123_STATUS: P123_STATUS };
}));
