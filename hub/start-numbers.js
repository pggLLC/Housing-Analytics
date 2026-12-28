// Starting numbers for a new project (paul, 14 Nov 2026: option A, "renter-pool mix, cost on request", with his
// changes). Once a project has a place, each scenario that has no homes saved yet shows a probable first project
// there: how many homes, who they are for, their rents, the residents' utility allowance, vacancy and, in Mesa
// County, a local cost. Each number names its rule and its dated source, and one button puts them on the Homes
// form (and the cost on Financials). Nothing is saved to the project until the user saves the Homes form.
//
// Every figure is read from the public site's own files and engines:
//   renters who qualify, by band  PMAMarketScoring.chfaQualifiedRenters, called the way Market check calls it
//   market area                   the user's pick of: the scenario's saved market area (a market-snapshot's tracts),
//                                 the census tracts mostly inside the place (data/hna/place-tract-membership.json,
//                                 by area), or the whole county; the first that exists is the default, widened
//                                 to the county when the place's tracts cannot carry the homes
//   size                          CHFA's tax credit property list (data/chfa-lihtc.json)
//   bedrooms                      Census ACS B25042, renter homes by bedrooms (data/market/acs_renter_bedrooms_co.json)
//   rent ceilings                 ChfaRentLimits.maxGrossRent on CHFA's 2026 table; HUD FY2027 Fair Market Rents
//   vacancy                       CHFA's minimum (data/policy/lihtc-underwriting-rules.json, pro_forma_vacancy)
//   cost lines                    the Deal Calculator's example budget scaled to the total (LabDealQuick.scaledLines),
//                                 as the live quick estimate scales it
// Two published figures that are not in the site's data yet are written below with their sources: the Division
// of Housing's 2026 apartment utility allowance for its Area 1, and the project costs in Grand Junction's
// December 2024 linkage fee study. The capture lines (10% and 20%) are COHO starting rules, and the page says so.
(function (global) {
  'use strict';

  var Shell = global.LabShell;
  var P = global.LabProjects;
  var esc = Shell.esc;
  var BANDS = [30, 40, 50, 60];
  // The bands Financials' capture check can step a weak band down to: the unit grid's bands up to 80%.
  var STEP_BANDS = [20, 30, 40, 50, 60, 70, 80];
  var SIZES = ['efficiency', '1BR', '2BR', '3BR'];
  // The capture engine's names for the same sizes.
  var SIZE_KEYS = ['0br', '1br', '2br', '3br'];
  var SIZE_PLURAL = { efficiency: ['studio', 'studios'], '1BR': ['one-bedroom', 'one-bedrooms'], '2BR': ['two-bedroom', 'two-bedrooms'], '3BR': ['three-bedroom', 'three-bedrooms'] };
  var SHORT = { efficiency: 'Studio', '1BR': '1 BR', '2BR': '2 BR', '3BR': '3 BR' };
  var FMR_KEY = { efficiency: 'efficiency', '1BR': 'one_br', '2BR': 'two_br', '3BR': 'three_br' };
  // COHO starting rules, not published standards. CHFA sets no capture line of its own; its only line is 85%
  // penetration (Market check shows it).
  var GOOD = 0.10, VERY_THIN = 0.20;
  var SINCE = 2015;
  var FILES = {
    placeTracts: 'data/hna/place-tract-membership.json',
    bedrooms: 'data/market/acs_renter_bedrooms_co.json',
    rules: 'data/policy/lihtc-underwriting-rules.json'
  };

  // Colorado Division of Housing, Utility Allowance Schedule, Area 1, Multi-Family (Apartment), effective
  // 1 January 2026 (form HUD-52667). Residents pay electricity only; the owner pays water, sewer and trash.
  // Garfield County is left out because the schedule covers only "Garfield West".
  var DOH_UA = {
    url: 'https://doh.colorado.gov/schedules', effective: '2026-01-01',
    reference: 'Colorado Division of Housing 2026 utility allowance schedule, Area 1, apartments; residents pay electricity (heat, cooking, water heating, other electric, service fee)',
    counties: ['08009', '08011', '08017', '08025', '08027', '08029', '08055', '08061', '08063', '08071', '08073', '08075', '08077',
      '08085', '08089', '08091', '08093', '08095', '08099', '08101', '08103', '08115', '08119', '08121', '08125'],
    // Studio, 1, 2 and 3 bedrooms: electric heating, electric cooking, other electric, electric water heating, and
    // the electricity service fee.
    items: [['Heating', [25, 29, 39, 49]], ['Cooking', [6, 7, 10, 14]], ['Lights and appliances', [23, 27, 38, 48]],
      ['Water heating', [16, 19, 24, 29]], ['Electricity service fee', [8, 8, 8, 8]]],
    paid: ['heat', 'cooking', 'water_heating', 'other_electric']
  };
  function uaFor(fips) {
    if (DOH_UA.counties.indexOf(fips) < 0) return null;
    var out = {};
    SIZES.forEach(function (k, i) { out[k] = DOH_UA.items.reduce(function (t, it) { return t + it[1][i]; }, 0); });
    return out;
  }

  // TischlerBise for the City of Grand Junction, Draft Affordable Housing Linkage Fee Support Study, 13 December
  // 2024, Figure 23, "Multifamily Rental Unit Development Cost" (p. 21; the study's own source: City of Grand
  // Junction and Grand Junction Housing Authority). The starting cost is the average of the two projects the study
  // calls all affordable; the study's own figure, $342,000, also counts market-rate and partly affordable projects.
  var GJ_COST = {
    counties: ['08077'],
    url: 'https://engagegj.org/impact-fees-study', date: '2024-12-13',
    source: 'City of Grand Junction, Draft Affordable Housing Linkage Fee Support Study (TischlerBise), 13 December 2024, Figure 23',
    projects: [['Mother Teresa’s Place', '2023', 14457857, 40, 'all affordable'], ['The Current', '2024', 26393832, 54, 'all affordable'],
      ['The Terminal', '2024 estimate', 35960234, 106, 'partly affordable'], ['Liberty Apartments', '2024 estimate', 20667214, 72, 'partly affordable'],
      ['Market Street', '2022', 23976000, 72, 'market rate'], ['Struthers', '2022', 16992000, 48, 'market rate'], ['The Junction', '2022', 82898639, 256, 'market rate']],
    studyFigure: 342000
  };
  function localCost(fips) {
    if (GJ_COST.counties.indexOf(fips) < 0) return null;
    var aff = GJ_COST.projects.filter(function (r) { return r[4] === 'all affordable'; });
    var cost = aff.reduce(function (t, r) { return t + r[2]; }, 0), homes = aff.reduce(function (t, r) { return t + r[3]; }, 0);
    return { perHome: Math.round(cost / homes), projects: aff };
  }

  function money(n) { return n == null ? '—' : '$' + Math.round(n).toLocaleString('en-US'); }
  function num(n) { return n == null ? '—' : Math.round(n).toLocaleString('en-US'); }
  function pct(x) { return x == null || !isFinite(x) ? '—' : (Math.round(x * 1000) / 10).toFixed(1).replace(/\.0$/, '') + '%'; }
  function sum(o) { return Object.keys(o).reduce(function (t, k) { return t + (Number(o[k]) || 0); }, 0); }
  function norm(s) { return String(s || '').toLowerCase().replace(/\s+(town|city|cdp)$/, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  function plural(n, k) { return n + ' ' + SIZE_PLURAL[k][n === 1 ? 0 : 1]; }

  // Whole numbers that add up to `total`, shared by weight; the largest remainders get the leftover.
  function spread(total, weights, keys) {
    var w = keys.map(function (k) { return Math.max(0, Number(weights[k]) || 0); }), all = w.reduce(function (a, b) { return a + b; }, 0), out = {};
    keys.forEach(function (k) { out[k] = 0; });
    if (!(all > 0) || !(total > 0)) return out;
    var exact = w.map(function (x) { return total * x / all; });
    keys.forEach(function (k, i) { out[k] = Math.floor(exact[i]); });
    var left = total - sum(out);
    keys.map(function (k, i) { return [exact[i] - Math.floor(exact[i]), k]; }).sort(function (a, b) { return b[0] - a[0]; })
      .slice(0, left).forEach(function (r) { out[r[1]] += 1; });
    return out;
  }

  // Homes by band and size that keep both totals: each cell starts at its share, then the largest remainders fill in.
  function grid(byBand, bySize) {
    var n = sum(byBand), cell = {}, rowLeft = {}, colLeft = {}, order = [];
    BANDS.forEach(function (b) { cell[b] = {}; SIZES.forEach(function (k) {
      var x = n ? byBand[b] * bySize[k] / n : 0; cell[b][k] = Math.floor(x); order.push([x - Math.floor(x), b, k]);
    }); });
    BANDS.forEach(function (b) { rowLeft[b] = byBand[b] - sum(cell[b]); });
    SIZES.forEach(function (k) { colLeft[k] = bySize[k] - BANDS.reduce(function (t, b) { return t + cell[b][k]; }, 0); });
    order.sort(function (a, b) { return b[0] - a[0]; }).forEach(function (o) {
      if (rowLeft[o[1]] > 0 && colLeft[o[2]] > 0) { cell[o[1]][o[2]] += 1; rowLeft[o[1]] -= 1; colLeft[o[2]] -= 1; }
    });
    BANDS.forEach(function (b) {
      while (rowLeft[b] > 0) {
        var k = SIZES.filter(function (s) { return colLeft[s] > 0; })[0] || '2BR';
        cell[b][k] += 1; rowLeft[b] -= 1; if (colLeft[k] > 0) colLeft[k] -= 1;
      }
    });
    return cell;
  }

  // The engine options the live Market Analysis passes (js/market-analysis.js _chfaQualifiedRenters), as Market check builds them.
  var opts = null;
  function engineOpts(x) {
    if (opts && opts.from === x) return opts.o;
    var idx = {}; ((x.acs && x.acs.tracts) || []).forEach(function (m) { idx[m.geoid] = m; });
    opts = { from: x, o: { acsIdx: Object.keys(idx).length ? idx : null, sizeIdx: x.sizes && x.sizes.tracts ? x.sizes.tracts : null } };
    return opts.o;
  }

  // The homes at each band from the saved market area's project (its shown block), or null when it has none, it is out
  // of date, or a level falls outside 30-60% AMI.
  function marketProject(p, s) {
    var a = p.attachments.filter(function (x) { return x.scenarioId === s.scenarioId && x.kind === 'market-snapshot' && x.state !== 'replaced'; })[0];
    var pj = a && a.state !== 'stale' && a.snapshot && a.snapshot.shown && a.snapshot.shown.project;
    if (!pj || pj.population === 'older-adult') return null;
    var bands = {}, n = 0, ok = true;
    if (pj.mix) Object.keys(pj.mix).forEach(function (t) { var x = Math.round(+pj.mix[t]) || 0; if (x <= 0) return; if (BANDS.indexOf(+t) < 0) ok = false; bands[+t] = x; n += x; });
    else if (BANDS.indexOf(+pj.tier) > -1) { bands[+pj.tier] = Math.round(+pj.homes) || 0; n = bands[+pj.tier]; } else ok = false;
    return ok && n >= 1 && n <= 1000 ? { bands: bands, homes: n } : null;
  }
  function savedArea(p, s) {
    var a = p.attachments.filter(function (x) { return x.scenarioId === s.scenarioId && x.kind === 'market-snapshot' && x.state !== 'replaced'; })[0];
    if (!a) return null;
    var snap = a.snapshot || {};
    if (!Array.isArray(snap.tracts) || !snap.tracts.length) return null;
    return { att: a, stale: a.state === 'stale', tracts: snap.tracts, label: snap.areaLabel || a.label, site: snap.site || null };
  }

  // The tracts that lie mostly inside the place (over half their area, TIGER 2024, the overlaps the site's own
  // Opportunity Finder reads); a place smaller than every tract gets the one tract that covers most of it.
  function placeArea(pt, geoid) {
    var rec = pt && pt.places && pt.places[geoid];
    if (!rec || !rec.tracts || !rec.tracts.length) return null;
    var most = rec.tracts.filter(function (t) { return t.share_of_tract_area >= 0.5; });
    var rule = 'mostly';
    if (!most.length) { most = [rec.tracts.reduce(function (a, b) { return b.share_of_place_area > a.share_of_place_area ? b : a; })]; rule = 'largest'; }
    return { tracts: most.map(function (t) { return t.tract_geoid; }), rule: rule };
  }

  function typicalSize(lihtc, fips, placeName, countyName) {
    var built = lihtc.features.map(function (f) { return f.properties; }).filter(function (q) {
      return q.ProjectType === 'New Construction' && +q.AwardYear >= SINCE && q.N_UNITS > 0;
    });
    var tiers = [];
    if (placeName) tiers.push([built.filter(function (q) { return q.CNTY_FIPS === fips && norm(q.PROJ_CTY) === norm(placeName); }), placeName]);
    tiers.push([built.filter(function (q) { return q.CNTY_FIPS === fips; }), countyName]);
    tiers.push([built, 'Colorado']);
    for (var i = 0; i < tiers.length; i++) {
      var list = tiers[i][0];
      if (list.length < 3) continue;
      var u = list.map(function (q) { return q.N_UNITS; }).sort(function (a, b) { return a - b; }), m = u.length >> 1;
      return { homes: Math.round(u.length % 2 ? u[m] : (u[m - 1] + u[m]) / 2), count: list.length, where: tiers[i][1] };
    }
    return { homes: 60, count: 0, where: null };
  }

  // Which band's rent each band is underwritten at. A band whose homes would take more than VERY_THIN of the renters
  // who qualify for it uses the rent of the next lower band that, with those homes added, stays at GOOD or less.
  // Bands are taken from the highest down; a band no lower band can take is listed in tooBig and keeps its own rent.
  // bands (sorted, lowest first) defaults to the panel's BANDS; Financials passes every band it counts.
  function moves(byBand, pool, bands) {
    bands = bands || BANDS;
    var at = {}, load = {}, tooBig = [];
    bands.forEach(function (b) { load[b] = byBand[b] || 0; at[b] = b; });
    bands.slice().reverse().forEach(function (b) {
      var n = byBand[b] || 0, c = n > 0 ? (pool[b] > 0 ? n / pool[b] : Infinity) : 0;
      if (!(n > 0) || !(c > VERY_THIN)) return;
      for (var i = bands.indexOf(b) - 1; i >= 0; i--) {
        var l = bands[i];
        if (pool[l] > 0 && (load[l] + n) / pool[l] <= GOOD) { at[b] = l; load[l] += n; load[b] -= n; return; }
      }
      tooBig.push(b);
    });
    return { at: at, tooBig: tooBig };
  }

  // Market capture for any homes by band (paul, 14 Nov 2026): how many renters who qualify each band needs to stay
  // at the good line, which bands are weak (above it), and for each weak band the next band down that is not weak
  // once that band's homes are counted against its renters, as moves() counts them. The panel and Financials both
  // show it; the recommendation changes no figure on its own.
  // step (optional, Financials): { sizesByBand, poolFor(band, sizes) }. With it, a lower band is tested for the sizes
  // of the homes that would move there together with the sizes already there, so a 60% two-bedroom moved to 50% is
  // counted against 50% renters a two-bedroom fits (Codex P1 on HA #3016, the calculator's market test). Without it
  // (the panel), every band is counted for the same sizes.
  function captureCheck(byBand, pool, step) {
    var sizesAt = {};
    if (step) Object.keys(step.sizesByBand || {}).forEach(function (b) { sizesAt[b] = (step.sizesByBand[b] || []).slice(); });
    var bands = Object.keys(byBand).map(Number).filter(function (b) { return byBand[b] > 0; }).sort(function (a, b) { return a - b; });
    var load = {}; Object.keys(pool).forEach(function (b) { load[b] = byBand[b] || 0; });
    var rows = bands.map(function (b) {
      var n = byBand[b], q = pool[b] || 0, share = q > 0 ? n / q : Infinity, needed = Math.ceil(n / GOOD - 1e-9);
      return { band: b, homes: n, renters: q, share: share, needed: needed, short: Math.max(0, needed - Math.round(q)),
        level: share === Infinity ? 'none' : share > VERY_THIN ? 'very thin' : share > GOOD ? 'thin' : 'good', down: null };
    });
    rows.slice().reverse().forEach(function (r) {
      if (r.level === 'good') return;
      var lower = Object.keys(pool).map(Number).filter(function (l) { return l < r.band; }).sort(function (a, b) { return b - a; });
      for (var i = 0; i < lower.length; i++) {
        var l = lower[i];
        var q = pool[l], merged = null;
        if (step) {
          merged = SIZE_KEYS.filter(function (k) { return (sizesAt[l] || []).indexOf(k) >= 0 || (sizesAt[r.band] || []).indexOf(k) >= 0; });
          q = step.poolFor(l, merged);
        }
        if (q > 0 && (load[l] + r.homes) / q <= GOOD) {
          load[l] += r.homes; r.down = { band: l, share: load[l] / q };
          if (merged) sizesAt[l] = merged;
          return;
        }
      }
    });
    return { rows: rows, weak: rows.filter(function (r) { return r.level !== 'good'; }) };
  }
  // The bands no lower band can take: past the very-thin line (or with no renters) and with nowhere to step down.
  // With step (sizes), the step-down is sized as captureCheck sizes it, so area widening and the check agree
  // (Codex P2 on HA #3020); without it, as moves() counts it for the panel.
  function stuckBands(byBand, pool, bands, step) {
    if (!step) return moves(byBand, pool, bands).tooBig;
    return captureCheck(byBand, pool, step).weak.filter(function (r) { return r.level !== 'thin' && !r.down; }).map(function (r) { return r.band; });
  }
  // A table cell: the share, with its level under it when weak (HTML; the level words are fixed).
  function captureLevel(r) { return r.level === 'none' ? 'No renters qualify' : pct(r.share) + (r.level === 'good' ? '' : '<small class="cap-level">' + r.level + '</small>'); }
  // The plain warning under a capture table, or '' when every band is at the good line. moved: the panel's own rent
  // moves (band -> the band whose rent it uses), so a band it already moved says so.
  function captureWarning(chk, areaLabel, moved) {
    if (!chk.weak.length) return '';
    var lines = chk.weak.map(function (r) {
      var head = 'The ' + r.band + '% band: ' + r.homes + ' home' + (r.homes === 1 ? '' : 's') + (r.level === 'none'
        ? ', and no renter in ' + areaLabel + ' qualifies for it.'
        : ' would need ' + pct(r.share) + ' of its ' + num(r.renters) + ' qualifying renters. Staying at ' + pct(GOOD) + ' takes about ' + num(r.needed) + ', ' + num(r.short) + ' more than this area counts.');
      var done = moved && moved[r.band] != null && moved[r.band] !== r.band;
      return '<li>' + esc(head) + ' <strong>' + esc(done ? 'Its rents below already use the ' + moved[r.band] + '% rent.' : r.down ? 'Recommended: rent these homes at the ' + r.down.band + '% rent, where they would take ' + pct(r.down.share) + ' of that band’s renters.'
        : r.renters > 0 ? 'No lower band has room. About ' + num(Math.floor(GOOD * r.renters + 1e-9)) + ' homes in this band would stay at ' + pct(GOOD) + ', or count renters in a wider or different market area.'
        : 'No lower band has room. Count renters in a wider or different market area.') + '</strong></li>';
    });
    return '<div class="callout capture-warning" data-role="capture-warning"><p><strong>Weak capture.</strong> A band that needs more than ' + pct(GOOD) + ' of the renters who qualify for it is a lease-up risk, and a lender or CHFA’s market analyst will ask who moves in.</p><ul>' +
      lines.join('') + '</ul><p class="note">The ' + pct(GOOD) + ' and ' + pct(VERY_THIN) + ' lines are COHO starting rules, not a published standard. CHFA’s own line is 85% penetration (Market check shows it).</p></div>';
  }

  // Financials' check for a deal's own homes (byBand: homes by AMI band). The area is the user's pick on Financials,
  // else as the panel picks it (the same test as plan()): a saved market check's area, else the place's tracts,
  // widened to the county when a band there is past the very-thin line with no lower band to take it.
  // bedrooms: the sizes the deal's homes come in, as the engine names them ('0br' to '3br'); none counts the engine's
  // 1-3BR default, as the panel does.
  // sizesByBand (optional): the sizes each band's own homes come in, so a band counts only renters a home in that band
  // fits (Codex P1 on HA #3016: 30% one-bedrooms do not add 60% renters who need a one-bedroom). Bands with no homes,
  // the ones a weak band could step down to, are counted for every size the deal offers (bedrooms).
  function marketFor(p, s, byBand, pick, bedrooms, sizesByBand) {
    var c = context(p);
    if (c.wait || c.error) return c;
    // Every band a weak band could step down to is counted, whether or not the deal has homes in it (Codex P2 on
    // HA #2863): the unit grid's bands up to 80% that CHFA's table carries for the county, and the deal's own bands.
    var reg = c.limits[c.fips] && c.limits[c.fips].regular_tiers || {};
    var areas = areasFor(p, s, c), bands = BANDS.slice();
    STEP_BANDS.forEach(function (b) { if (reg[String(b)] && bands.indexOf(b) < 0) bands.push(b); });
    Object.keys(byBand).forEach(function (b) { b = Number(b); if (bands.indexOf(b) < 0) bands.push(b); });
    bands.sort(function (a, b) { return a - b; });
    var area = areas.filter(function (a) { return a.key === pick; })[0], widened = null;
    if (!area) {
      area = areas[0];
      if (area.key === 'place') {
        var pp = poolOf(c, area, bands, bedrooms, sizesByBand);
        // With sizes, the widening test is the same sized step-down the check shows: a band past the very-thin line
        // with no lower band that has room for the sizes that would move (Codex P2 on HA #3020). Without sizes, as
        // the panel tests it.
        if (!(sum(pp) > 0) || stuckBands(byBand, pp, bands, stepFor(area)).length) { widened = area; area = areas[areas.length - 1]; }
      }
    }
    function stepFor(a) { return sizesByBand ? { sizesByBand: sizesByBand, poolFor: function (b, br) { return poolOf(c, a, [b], br)[b]; } } : null; }
    var pool = poolOf(c, area, bands, bedrooms, sizesByBand);
    return { area: area, areas: areas, widened: widened, staleSaved: areas.staleSaved, pool: pool, check: captureCheck(byBand, pool, stepFor(area)), countyName: c.countyName, name: c.name };
  }

  function draftOf(p, s) { var o = p.overrides[s.scenarioId] && p.overrides[s.scenarioId].startDraft; return o ? JSON.parse(JSON.stringify(o)) : { homes: '', bands: null, cost: false }; }

  // The public data both the panel and Financials' capture check read, or { wait } / { error } while it loads.
  function context(p) {
    var Pl = global.LabPlaces, M = global.LabMarket, UI = global.LabUI, E = global.PMAMarketScoring, C = global.ChfaRentLimits;
    if (!Pl || !M || !UI || !C) return { error: 'The page did not finish loading. Reload to try again.' };
    if (!E || !E.chfaQualifiedRenters) return { error: 'The site\u2019s capture engine did not load.' };
    if (!p.jurisdiction) return { error: 'The project has no place yet.' };
    var geoid = p.jurisdiction.geoid;
    var shared = Pl.data(), extra = UI.load(M.EXTRA), mine = UI.load(FILES);
    var err = shared.error || extra.error || mine.error;
    if (err) return { error: err };
    if (!shared.data || !extra.data || !mine.data) return { wait: true };
    var d = shared.data, x = extra.data, f = mine.data;
    var isCounty = String(geoid).length === 5;
    var facts = Pl.placeFacts(geoid, d);
    var fips = isCounty ? geoid : facts && facts.rec && facts.rec.containing_county_fips;
    if (!fips) return { error: 'No county is on file for ' + p.jurisdiction.name + '.' };
    var county = Pl.countyFacts(fips, d);
    var countyName = county.county ? String(county.county.county_name).replace(/ County$/, '') + ' County' : 'the county';
    var entry = Pl.entryFor(geoid);
    var name = isCounty ? countyName : M.shortName(entry ? entry.label : p.jurisdiction.name);
    var limits = {}; (d.chfa.counties || []).forEach(function (c) { limits[c.fips] = c; });
    return { E: E, C: C, M: M, geoid: geoid, d: d, x: x, f: f, isCounty: isCounty, fips: fips, county: county, countyName: countyName, name: name, limits: limits };
  }

  // The areas renters can be counted in: a saved market check's area, the tracts mostly inside the place, the
  // whole county. Each area counts its renters band by band, once, the CHFA market-study way (poolOf).
  function areasFor(p, s, c) {
    var x = c.x, name = c.name;
    var saved = savedArea(p, s);
    var inDemand = function (list) { return list.filter(function (g) { return x.demand.tracts && x.demand.tracts[g]; }); };
    var areas = [];
    if (saved && !saved.stale) areas.push({ key: 'saved', tracts: inDemand(saved.tracts), label: saved.label, saved: saved });
    var pa = !c.isCounty ? placeArea(c.f.placeTracts, c.geoid) : null;
    if (pa) areas.push({ key: 'place', tracts: inDemand(pa.tracts), label: pa.rule === 'mostly' ? (pa.tracts.length === 1 ? 'the census tract' : 'the ' + pa.tracts.length + ' census tracts') + ' mostly inside ' + name : 'the census tract that covers most of ' + name, placeRule: pa.rule });
    areas.push({ key: 'county', tracts: Object.keys(x.demand.tracts || {}).filter(function (g) { return g.slice(0, 5) === c.fips; }), label: 'all of ' + c.countyName });
    // A saved area with the same tracts as a built-in one is the same choice: list it once, as the saved one
    // (paul, 1 Dec 2026: "all county twice?"). The saved one says where it came from.
    var key = function (a) { return a.tracts.slice().sort().join(','); };
    var out = areas[0] && areas[0].saved
      ? [areas[0]].concat(areas.slice(1).filter(function (a) { return key(a) !== key(areas[0]); }))
      : areas;
    out.forEach(function (a) { a.choice = a.saved ? a.label + ' (saved from Market check)' : a.label; });
    out.staleSaved = saved && saved.stale ? saved : null;
    return out;
  }
  // Renters who qualify in an area, band by band, for the bedroom sizes given (none: the engine's 1-3BR default).
  // Kept on the area for each set of sizes.
  // sizesByBand (optional): a band listed there is counted for its own sizes instead.
  function poolOf(c, a, bands, bedrooms, sizesByBand) {
    a.pools = a.pools || {};
    var list = a.tracts.map(function (g) { return { geoid: g }; }), out = {};
    bands.forEach(function (b) {
      var own = sizesByBand && sizesByBand[b], br = own && own.length ? own : bedrooms;
      var key = br && br.length ? br.join(',') : '';
      var cache = a.pools[key] = a.pools[key] || {};
      if (!(b in cache)) { var q = c.E.chfaQualifiedRenters(c.x.demand, c.limits, list, [b], key ? br : undefined, engineOpts(c.x)); cache[b] = q && q.value > 0 ? q.value : 0; }
      out[b] = cache[b];
    });
    return out;
  }

  // Everything the panel shows and the button writes, or { wait } / { error } while the data loads.
  function plan(p, s) {
    var c = context(p);
    if (c.wait || c.error) return c;
    var C = c.C, d = c.d, f = c.f, isCounty = c.isCounty, fips = c.fips, county = c.county, countyName = c.countyName, name = c.name, geoid = c.geoid;

    // Size: the typical new building here, or the homes the user typed or set band by band.
    var dr = draftOf(p, s);
    var size = typicalSize(d.lihtc, fips, isCounty ? null : name, countyName);
    var custom = dr.bands && BANDS.some(function (b) { return dr.bands[b] !== '' && dr.bands[b] != null; });
    var setBands = {};
    if (custom) BANDS.forEach(function (b) { setBands[b] = Math.max(0, Math.round(Number(dr.bands[b]) || 0)); });
    // Until the user types a size here, the homes and levels the saved market check ran on (paul, 27 Dec 2026, "build
    // the handoff fixes"), when they fall in these bands; otherwise the typical size, as before.
    var fromMk = !custom && !dr.homes ? marketProject(p, s) : null;
    if (fromMk) { custom = true; BANDS.forEach(function (b) { setBands[b] = fromMk.bands[b] || 0; }); }
    var homes = custom ? sum(setBands) : Math.max(1, Math.min(1000, Math.round(Number(dr.homes)) || size.homes));

    // Market area: the user picks among the areas this page can count (a saved market check's area, the tracts
    // mostly inside the place, the whole county). With no pick, a saved area comes first, then the place's tracts;
    // when those hold too few renters for the homes (a band past the very-thin line with no lower band to take it),
    // the default widens to the county and the page says why.
    var areas = areasFor(p, s, c);
    var poolsIn = function (a) { return poolOf(c, a, BANDS); };
    var bandsIn = function (pl) { return custom ? setBands : spread(homes, pl, BANDS); };
    var area = areas.filter(function (a) { return a.key === dr.area; })[0], widened = null;
    if (!area) {
      area = areas[0];
      if (area.key === 'place') {
        var pp = poolsIn(area);
        if (!(sum(pp) > 0) || moves(bandsIn(pp), pp).tooBig.length) { widened = area; area = areas[areas.length - 1]; }
      }
    }
    if (areas.staleSaved) area.staleSaved = areas.staleSaved;
    var pool = poolsIn(area), poolAll = sum(pool);
    var byBand = bandsIn(pool);
    var capture = {}; BANDS.forEach(function (b) { capture[b] = byBand[b] > 0 ? (pool[b] > 0 ? byBand[b] / pool[b] : Infinity) : 0; });

    // Bedrooms from renter homes in the place (or county); 4 bedrooms and up are counted as 3.
    // A record whose counts are all zero (a small place the survey found no renters in) is passed over for the
    // county's; with neither, sizes are split evenly and the page says so.
    var weights = function (rec) {
      var b = rec && rec.bedrooms;
      if (!b) return null;
      var w = { efficiency: Number(b.studio) || 0, '1BR': Number(b['1br']) || 0, '2BR': Number(b['2br']) || 0, '3BR': (Number(b['3br']) || 0) + (Number(b['4br']) || 0) + (Number(b['5plus']) || 0) };
      return sum(w) > 0 ? w : null;
    };
    var brPlace = !isCounty && f.bedrooms.places ? f.bedrooms.places[geoid] : null, brCounty = f.bedrooms.counties ? f.bedrooms.counties[fips] : null;
    var br = weights(brPlace) ? brPlace : weights(brCounty) ? brCounty : null;
    var bw = weights(br) || { efficiency: 1, '1BR': 1, '2BR': 1, '3BR': 1 };
    var brNote = br ? (br === brCounty && brPlace ? 'the survey counts no renter homes by size in ' + name + ', so ' : '') : null;
    var bySize = spread(homes, bw, SIZES);
    var cells = grid(byBand, bySize);

    // Rents: CHFA's ceiling, capped at HUD's Fair Market Rent; a very thin band is underwritten at the rent of the
    // next lower band with good capture, counting the moved homes against that band's renters.
    var step = function (b, k) {
      var c = C.maxGrossRent(d.chfa, fips, b, k, {}), ceiling = c && c.grossRent != null ? c.grossRent : null;
      var fmr = county.hud && county.hud.fmr ? county.hud.fmr[FMR_KEY[k]] : null;
      if (ceiling == null) return { rent: null };
      return fmr != null && fmr < ceiling ? { rent: fmr, ceiling: ceiling, fmr: fmr, capped: true } : { rent: ceiling, ceiling: ceiling, fmr: fmr, capped: false };
    };
    var mv = moves(byBand, pool), at = mv.at, tooBig = mv.tooBig;
    var rent = {};
    BANDS.forEach(function (b) { rent[b] = {}; SIZES.forEach(function (k) { var r = step(at[b], k); r.from = at[b]; rent[b][k] = r; }); });
    var fit = Math.floor(GOOD * poolAll);

    var ua = uaFor(fips), cost = localCost(fips);
    var vacRule = f.rules && f.rules.rules && f.rules.rules.pro_forma_vacancy, vacSrc = vacRule && f.rules.sources && f.rules.sources[vacRule.source];
    return {
      name: name, geoid: geoid, fips: fips, countyName: countyName, isCounty: isCounty, area: area, areas: areas, widened: widened, pool: pool, poolAll: poolAll,
      // No renter in the area qualifies for any band (a small place whose tracts the CHFA count finds empty): there
      // is no mix to propose, so the panel says so and offers no button.
      noPool: !(poolAll > 0),
      size: size, homes: homes, custom: custom, fromMarket: !!fromMk, byBand: byBand, capture: capture, bySize: bySize, cells: cells, bedroomsFrom: br, brNote: brNote || '',
      at: at, rent: rent, tooBig: tooBig, fit: fit, ua: ua, cost: cost, wantCost: !!dr.cost && !!cost,
      vacancy: vacRule && isFinite(vacRule.rate) ? vacRule.rate : 0.07, vacSrc: vacSrc, vacWhere: vacRule && vacRule.location,
      chfa: d.chfa.meta, hud: d.hud.meta, lihtcAt: d.lihtc.fetchedAt, bedroomsMeta: f.bedrooms.meta, ptMeta: f.placeTracts.meta
    };
  }

  function scheduleState(p, s) { return P.stateOf(p.projectId, s.scenarioId, 'rent-schedule'); }

  // ---------------- the panel ----------------
  // The way to a specific site: offered only once Market check can save a site's market area to this scenario and
  // come back (LabMarket.useHref); until then the panel's own area choice is the test it offers.
  function siteLink(p, s, words) {
    var M = global.LabMarket;
    if (!M || typeof M.useHref !== 'function') return '';
    var href = M.useHref(null, { g: p.jurisdiction.geoid, project: p.projectId, scenario: s.scenarioId, back: '#/project/' + p.projectId });
    return href ? '<a class="button-link secondary" href="' + esc(href) + '">' + esc(words) + '</a>' : '';
  }

  // Each scenario shows its own panel, so every control carries an id unique to its scenario: the shell puts focus
  // back after a redraw by id, and a shared name alone would find the first scenario's control.
  function fid(at, n) { return 'start-' + String(at).replace(/[^A-Za-z0-9_-]/g, '_') + '-' + n; }

  // Where the renters are counted, stated as the biggest assumption, with the areas the user can switch between.
  function areaBlock(p, s, r, at) {
    var a = r.area;
    var lead = a.saved
      ? '<p><strong>Market area: ' + esc(a.label) + '.</strong> Saved from Market check ' + esc(Shell.when(a.saved.att.attachedAt)) + '.</p>'
      : r.widened
        ? '<p><strong>Biggest assumption: the market area.</strong> No site is picked yet. ' + esc(r.widened.label.charAt(0).toUpperCase() + r.widened.label.slice(1)) + ' (Census 2024 boundaries) ' + (/census tracts /.test(r.widened.label) ? 'hold' : 'holds') + ' too few renters who qualify for ' + r.homes + ' homes: a band would pass the ' + pct(VERY_THIN) + ' line with no lower band to take it. So these numbers count renters in ' + esc(a.label) + '. A real market area is drawn round the site from whole census tracts.</p>'
        : '<p><strong>Biggest assumption: the market area.</strong> No site is picked yet, so these numbers count renters in ' + esc(a.label) + (a.placeRule ? ' (Census 2024 boundaries)' : '') + '. A real market area is drawn round the site from whole census tracts.</p>';
    var choice = r.areas.length > 1
      ? '<form class="start-area-form" data-start="' + at + '" novalidate><fieldset><legend>Count renters in</legend>' +
        r.areas.map(function (o) {
          return '<label class="check-line"><input type="radio" id="' + fid(at, 'area-' + o.key) + '" name="area" value="' + o.key + '"' + (o.key === a.key ? ' checked' : '') + '> ' + esc(o.choice.charAt(0).toUpperCase() + o.choice.slice(1)) + '</label>';
        }).join('') + '</fieldset></form>' +
        '<p class="note">Incomes and rent ceilings are set for the whole county, so the area changes how many renters qualify, the income mix and which bands are thin, and a thin band moves its rents down.</p>'
      : '';
    return '<div class="callout start-area">' + lead + choice +
      (a.staleSaved ? '<p>The market area saved for the old place is out of date, so it is not used.</p>' : '') +
      siteLink(p, s, a.saved ? 'Try another site' : 'Check a site') + '</div>';
  }

  function section(p, s) {
    if (!p.jurisdiction) return '';
    if (p.overrides[s.scenarioId] && p.overrides[s.scenarioId].manualMix) return '';
    if (scheduleState(p, s) !== 'not attached') return '';
    var head = '<details class="start-numbers" open><summary>Starting numbers for ' + esc(p.jurisdiction.name) + '</summary>';
    var r = plan(p, s);
    if (r.wait) return head + '<p role="status" class="note">Loading the public data for ' + esc(p.jurisdiction.name) + '…</p></details>';
    if (r.error) return head + '<p class="callout">' + esc(r.error) + '</p></details>';
    var at = esc(p.projectId) + '/' + esc(s.scenarioId);
    var dr = draftOf(p, s);
    var area = areaBlock(p, s, r, at);
    if (r.noPool) {
      return head + area + '<p class="callout">No renters counted in ' + esc(r.area.label) + ' qualify for homes at 30% to 60% of area median income in the data the site’s capture engine reads (HUD CHAS 2019–2023, Census ACS 2020–2024), so there is no income mix to start from' +
        (r.areas.length > 1 ? '. Count renters in a wider area above, or set the homes on the Homes form yourself.' : '. Set the homes on the Homes form yourself.') + '</p></details>';
    }

    var ideal = global.LabTpl.aAn(r.homes) + ' ' + r.homes + '-home, 9% tax credit building for renters at 30% to 60% of area median income: ' +
      SIZES.filter(function (k) { return r.bySize[k] > 0; }).map(function (k) { return plural(r.bySize[k], k); }).join(', ').replace(/, ([^,]*)$/, ' and $1') + '.';

    var chk = captureCheck(r.byBand, r.pool);
    var bandRows = BANDS.map(function (b) {
      var c = r.capture[b], v = r.custom ? r.byBand[b] : (dr.bands && dr.bands[b] != null && dr.bands[b] !== '' ? dr.bands[b] : r.byBand[b]);
      var mark = c === Infinity ? 'No renters qualify' : c > VERY_THIN ? pct(c) + '<small class="cap-level">very thin</small>' : c > GOOD ? pct(c) + '<small class="cap-level">thin</small>' : pct(c);
      var need = r.byBand[b] > 0 ? num(Math.ceil(r.byBand[b] / GOOD - 1e-9)) : '\u2014';
      return '<tr><th scope="row">' + b + '%</th><td class="num">' + num(r.pool[b]) + '</td><td class="num">' + need + '</td>' +
        '<td class="num"><input id="' + fid(at, 'b' + b) + '" name="b' + b + '" type="number" min="0" max="1000" step="1" inputmode="numeric" value="' + esc(String(v)) + '" aria-label="Homes at ' + b + '% of area median income"></td>' +
        '<td class="num">' + mark + '</td></tr>';
    }).join('');
    var sizeWhy = r.fromMarket ? r.homes + ' homes, at the levels your saved market check ran on.' : r.size.where ? r.size.homes + ' is the middle size of the ' + r.size.count + ' new tax credit buildings awarded in ' + esc(r.size.where) + ' since ' + SINCE + ' (CHFA property list, read ' + esc(String(r.lihtcAt || '').slice(0, 10)) + ').' : '60 is a starting size; no list of local buildings was found.';

    var rentRows = SIZES.filter(function (k) { return r.bySize[k] > 0; }).map(function (k) {
      return '<tr><th scope="row">' + esc(SHORT[k]) + ' (' + r.bySize[k] + ')</th>' + BANDS.map(function (b) {
        var x = r.rent[b][k], tags = (r.at[b] !== b ? ' ↓' : '') + (x.capped ? ' *' : '');
        return '<td class="num">' + (x.rent == null ? '—' : esc(money(x.rent)) + (tags ? '<span class="start-tag">' + esc(tags) + '</span>' : '')) + '</td>';
      }).join('') + '</tr>';
    }).join('');
    var moved = BANDS.filter(function (b) { return r.at[b] !== b; });
    var capped = BANDS.some(function (b) { return SIZES.some(function (k) { return r.bySize[k] > 0 && r.rent[b][k].capped; }); });

    var uaText = r.ua
      ? '<p>The owner pays water, sewer and trash. Residents pay electricity, so the allowance is ' + SIZES.map(function (k) { return money(r.ua[k]); }).join(', ') +
        ' a month for a studio to a 3-bedroom: the Colorado Division of Housing’s 2026 apartment schedule for its Area 1, which covers ' + esc(r.countyName) + ', for an all-electric building. ' +
        '<a href="' + DOH_UA.url + '">Source</a>, effective 1 January 2026. If the local housing authority’s own schedule applies, enter it on the Homes form.</p>'
      : '<p>The owner pays water, sewer and trash; residents pay electricity. The allowance schedule this page carries does not cover ' + esc(r.countyName) + ', so the Homes form will ask for the local housing authority’s electric allowance before it prices the homes.</p>';

    var costText;
    if (r.cost) {
      var total = r.cost.perHome * r.homes;
      costText = '<p>Grand Junction’s two all-affordable projects in the city’s December 2024 linkage fee study cost ' + esc(money(r.cost.perHome)) + ' a home on average: ' +
        r.cost.projects.map(function (q) { return esc(q[0]) + ' (' + q[1] + ', ' + q[3] + ' homes, ' + esc(money(q[2] / q[3])) + ' a home)'; }).join(' and ') + '. ' +
        'The study’s own figure, ' + esc(money(GJ_COST.studyFigure)) + ', also counts market-rate and partly affordable projects. These are 2023 and 2024 costs, not brought forward. ' +
        '<a href="' + GJ_COST.url + '">Source</a>.</p>' +
        '<label class="check-line"><input type="checkbox" id="' + fid(at, 'cost') + '" name="cost"' + (r.wantCost ? ' checked' : '') + '> Also put ' + esc(money(total)) + ' (' + r.homes + ' homes at ' + esc(money(r.cost.perHome)) + ') on Financials</label>' +
        '<p class="note">Financials needs the cost in lines to count tax credits. The total is split the way the Deal Calculator’s example budget splits it, which is a made-up example, not a local project. Replace the lines with your own budget.</p>';
    } else {
      costText = '<p>No public, local cost per home was found for ' + esc(r.countyName) + ', so costs stay blank. Financials then shows the rents, operating income and the loan they carry, but no credits or gap until you enter costs. A statewide average is not used.</p>';
    }

    return head +
      '<p class="lede start-ideal">' + esc(ideal) + '</p>' +
      '<p class="note">Each number below comes from public data with its rule. Change any of them here or on the Homes form, then save there.</p>' +
      area +
      '<form class="start-form" data-start="' + at + '" novalidate>' +
      '<h4>Homes and incomes</h4>' +
      '<label class="field"><span>Homes in the project</span><input id="' + fid(at, 'homes') + '" name="homes" type="number" min="1" max="1000" step="1" inputmode="numeric" value="' + r.homes + '"></label>' +
      '<p class="note">' + sizeWhy + '</p>' +
      '<div class="table-scroll"><table class="start-table" data-no-sort><caption>Who the homes are for (share = homes \u00f7 renters who qualify; needed = the renters a ' + pct(GOOD) + ' share takes)</caption><thead><tr><th scope="col">Band</th><th scope="col" class="num">Renters who qualify</th><th scope="col" class="num">Needed</th><th scope="col" class="num">Homes</th><th scope="col" class="num">Share</th></tr></thead><tbody>' + bandRows + '</tbody></table></div>' +
      '<p class="note">' + (r.fromMarket ? 'The homes and levels your saved market check ran on. Change the total to spread them by renters instead. ' : r.custom ? 'You set the homes in each band. Change the total to spread them by renters again. ' : 'Homes are spread in proportion to the renters who qualify for each band, so each band takes about the same share of its renters. ') +
      'A household can qualify for more than one band, so the counts overlap. Counted the CHFA market-study way by the site’s own engine (HUD CHAS 2019–2023, Census ACS 2020–2024).</p>' +
      captureWarning(chk, r.area.label, r.at) +
      (r.tooBig.length ? '<p class="callout">Too many homes for this market area: no lower band has room for the ' + r.tooBig.map(function (b) { return b + '%'; }).join(' and ') + ' band’s homes. About ' + num(r.fit) + ' homes would keep every band at 10% or less of its renters.</p>' : '') +
      '<h4>Rents</h4>' +
      '<p>Each rent, utilities included, is the lower of CHFA’s 2026 ceiling and HUD’s Fair Market Rent for ' + esc(r.countyName) + '. Where a band would take more than ' + pct(VERY_THIN) + ' of the renters who qualify for it (very thin), its homes are underwritten at the rent of the next lower band that stays at ' + pct(GOOD) + ' or less (good capture). The ' + pct(GOOD) + ' and ' + pct(VERY_THIN) + ' lines are COHO starting rules, not a published standard.</p>' +
      '<div class="table-scroll"><table class="start-table" data-no-sort><caption>Gross rent a month, by size (homes) and band</caption><thead><tr><th scope="col">Size</th>' + BANDS.map(function (b) { return '<th scope="col" class="num">' + b + '%</th>'; }).join('') + '</tr></thead><tbody>' + rentRows + '</tbody></table></div>' +
      '<p class="note">' + (capped ? '* Held to HUD’s Fair Market Rent, below CHFA’s ceiling. ' : '') +
      (moved.length ? '↓ ' + moved.map(function (b) { return b + '% homes at the ' + r.at[b] + '% rent'; }).join('; ') + '. ' : 'No band is very thin, so no rent moves down. ') +
      '<a href="' + esc(r.chfa.source_url) + '">CHFA 2026 limits</a>, effective ' + esc(r.chfa.effective_date) + '; <a href="' + esc(r.hud.url_fmr) + '">HUD FY' + esc(String(r.hud.fiscal_year)) + ' Fair Market Rents</a>. ' + (r.bedroomsFrom
        ? 'Bedrooms: ' + esc(r.brNote) + 'sizes follow renter homes in ' + esc(String(r.bedroomsFrom.name || r.countyName).replace(/ \((city|town|CDP)\)$/, '')) + ' (Census ACS 2020–2024, table B25042); 4 bedrooms and up count as 3.'
        : 'Bedrooms: no count of renter homes by size was found for ' + esc(r.name) + ' or ' + esc(r.countyName) + ', so the homes are split evenly by size.') + '</p>' +
      '<h4>Utilities</h4>' + uaText +
      '<h4>Vacancy</h4><p>' + pct(r.vacancy) + ', CHFA’s minimum for project income' + (r.vacSrc ? ' (<a href="' + esc(r.vacSrc.url) + '">' + esc(r.vacSrc.title) + '</a>' + (r.vacWhere ? ', ' + esc(r.vacWhere) : '') + ')' : '') + '.</p>' +
      '<h4>Cost</h4>' + costText +
      '<div class="actions"><button type="submit">Put these on the Homes form</button>' +
      (dr.homes || dr.bands || dr.cost ? '<button type="button" class="quiet" data-start-reset="' + at + '">Start over</button>' : '') + '</div>' +
      '</form></details>';
  }

  // ---------------- writing the Homes form and Financials ----------------
  function homesDraft(r) {
    var rows = [];
    BANDS.forEach(function (b) { SIZES.forEach(function (k) {
      var n = r.cells[b][k];
      if (!(n > 0)) return;
      var x = r.rent[b][k];
      rows.push({ bedrooms: k, ami_tier: b, count: String(n), proposed_gross_rent: x.rent == null ? '' : String(x.rent), utility_allowance: r.ua ? String(r.ua[k]) : '', fees: '' });
    }); });
    return {
      county_fips: r.fips, total_units: String(r.homes), vacancy_rate: String(Math.round(r.vacancy * 1000) / 10), use_hera_special: false,
      utility_allowance_basis: r.ua ? { method: 'pha', reference: DOH_UA.reference, effective_date: DOH_UA.effective, resident_paid: DOH_UA.paid.slice(), bound_county_fips: r.fips }
        : { method: '', reference: '', effective_date: '', resident_paid: [] },
      unit_mix: rows.length ? rows : [{ bedrooms: '2BR', ami_tier: 60, count: '', proposed_gross_rent: '', utility_allowance: '', fees: '' }]
    };
  }

  function costDraft(p, s, r) {
    var F = global.LabFinancials, Q = global.LabDealQuick, B = global.DealCostBasis;
    if (!F || !Q || !B || !r.cost) return null;
    var total = r.cost.perHome * r.homes, d = F.draftFor(p, s.scenarioId);
    d.fields['dc-tdc'] = String(total);
    Q.scaledLines(B, total).forEach(function (l) {
      if (!(l.id in d.costs)) return;
      d.costs[l.id] = l.amount == null ? '' : String(l.amount);
      if (l.eligibleAmount != null) { d.parts = d.parts || {}; d.parts[l.id] = String(l.eligibleAmount); }
      if (l.used != null) { d.used = d.used || {}; d.used[l.id] = String(l.used); }
    });
    return d;
  }

  function apply(pid, sid) {
    var p = P.get(pid), s = p && p.scenarios.filter(function (x) { return x.scenarioId === sid; })[0];
    if (!s || !p.jurisdiction) return false;
    var r = plan(p, s);
    if (r.wait || r.error || r.noPool) return false;
    P.setOverride(pid, sid, 'homesDraft', homesDraft(r));
    var cd = r.wantCost ? costDraft(p, s, r) : null;
    if (cd) P.setOverride(pid, sid, 'financialsDraft', cd);
    P.setOverride(pid, sid, 'startUsed', { at: new Date().toISOString(), place: p.jurisdiction.name, area: r.area.label, homes: r.homes, cost: cd ? r.cost.perHome : null });
    location.hash = '#/homes/' + pid + '/' + sid;
    return true;
  }

  // One line on the Homes form while it holds starting numbers that are not saved yet.
  function homesNote(p, s) {
    var u = p.overrides[s.scenarioId] && p.overrides[s.scenarioId].startUsed;
    if (!u) return '';
    var saved = p.attachments.filter(function (a) { return a.scenarioId === s.scenarioId && a.kind === 'rent-schedule' && a.state !== 'replaced'; })[0];
    if (saved && saved.attachedAt > u.at) return '';
    return '<p class="callout start-note" role="status">These are starting numbers for ' + esc(u.place) + ', counted in ' + esc(u.area) + '. Check each one, change what you know better, then save. ' +
      '<a href="#/project/' + esc(p.projectId) + '">How they were set</a>' + (u.cost ? '. The cost, ' + esc(money(u.cost)) + ' a home, is on Financials.' : '.') + '</p>';
  }

  // ---------------- events ----------------
  function redraw() { if (global.LabRedraw && global.LabRedraw.after) global.LabRedraw.after(Shell.render); else Shell.render(); }
  var main = document.getElementById('main');
  if (main) {
    main.addEventListener('change', function (ev) {
      var form = ev.target && ev.target.form;
      if (!form || !form.dataset || !form.dataset.start) return;
      var ids = form.dataset.start.split('/'), p = P.get(ids[0]);
      if (!p) return;
      var dr = draftOf(p, { scenarioId: ids[1] }), n = ev.target.name;
      if (n === 'homes') { dr.homes = ev.target.value; dr.bands = null; }
      else if (/^b\d+$/.test(n)) {
        dr.bands = {}; BANDS.forEach(function (b) { var el = form.querySelector('[name="b' + b + '"]'); dr.bands[b] = el ? el.value : ''; });
        dr.homes = String(sum(dr.bands));
      } else if (n === 'cost') dr.cost = ev.target.checked;
      else if (n === 'area') dr.area = ev.target.value;
      else return;
      P.setOverride(ids[0], ids[1], 'startDraft', dr);
      redraw();
    });
    main.addEventListener('submit', function (ev) {
      var form = ev.target;
      if (!form.dataset || !form.dataset.start) return;
      ev.preventDefault();
      if (!form.classList.contains('start-form')) return;
      var ids = form.dataset.start.split('/');
      apply(ids[0], ids[1]);
    });
    main.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('[data-start-reset]');
      if (!b) return;
      var ids = b.dataset.startReset.split('/');
      P.setOverride(ids[0], ids[1], 'startDraft', { homes: '', bands: null, cost: false });
      Shell.render();
    });
  }

  global.LabStart = { section: section, plan: plan, apply: apply, homesNote: homesNote, homesDraft: homesDraft, spread: spread, grid: grid, moves: moves, stuckBands: stuckBands, uaFor: uaFor, localCost: localCost,
    captureCheck: captureCheck, captureWarning: captureWarning, captureLevel: captureLevel, marketFor: marketFor,
    GOOD: GOOD, VERY_THIN: VERY_THIN, DOH_UA: DOH_UA, GJ_COST: GJ_COST, BANDS: BANDS };
})(window);
