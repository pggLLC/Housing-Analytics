/** Report disclosures from the page's existing provenance and methodology registries. */
(function (root) {
  'use strict';
  var LIMITATIONS = 'Screening only — not underwriting, an appraisal or a formal market study.';
  function present(value) { return value != null && String(value).trim() !== ''; }
  function text(value) { return present(value) ? String(value) : 'unavailable'; }
  function visible(el) {
    for (var node = el; node && node.nodeType === 1; node = node.parentElement) {
      if (node.hidden || root.getComputedStyle(node).display === 'none') return false;
    }
    return true;
  }
  function fieldValue(el, record) {
    if ('value' in el) return present(el.value) ? el.value : null;
    // Non-input source displays were bound when the source was applied.
    // Retain that record instead of scraping their formatted markup.
    return present(record.origin.value) ? record.origin.value : null;
  }
  // A for-sale deal reports only what bears on it (Codex audit #3275, 6 Dec 2026): inputs in the page's rental-only
  // parts (LIHTC set-aside and mix, rents, vacancy, operating budget, debt, basis) are left out, while the budget's
  // amounts (and contingency used) stay, since they set the development cost; their basis columns go.
  function rentalOnly(el) {
    var doc = el.ownerDocument || root.document;
    var modeEl = doc.querySelector('input[name="dc-deal-mode"]:checked');
    if (!(modeEl && modeEl.value === 'ownership')) return false;
    if (/^dc-cost-[a-z0-9_]+(-used)?$/.test(el.id)) return false;
    if (/^dc-cost-[a-z0-9_]+-(basis|eligible)$/.test(el.id)) return true;
    return !!(el.closest && el.closest('[data-dc-mode="rental"]'));
  }
  function mihtcLine(m) {
    if (!m || !m.limits || !m.limits.length) return '';
    if (m.counted === false) return 'Middle-income credit (MIHTC): not counted in the sources. ' + m.limits.join(' ');
    return 'Middle-income credit (MIHTC): ' + (m.conditional ? 'a conditional estimate that could not be requested as it stands. ' : '') + m.limits.join(' ');
  }
  function buildReportMeta(result) {
    result = result || (root.__DealCalc && root.__DealCalc.getResult ? root.__DealCalc.getResult() : null);
    var doc = root.document, scope = doc.getElementById('dealCalcMount') || doc;
    var report = { sources: [], assumptions: [], needsSource: [], methodology: [], limitations: LIMITATIONS, sharedUnverified: [] };
    // The middle-income credit's limits travel with its equity in every export (Codex audit #3273).
    var mi = result && result.costBasis && result.costBasis.mihtc;
    if (mi && mi.entered) {
      report.mihtc = { annual: mi.annual, equity: mi.equity, counted: mi.compatible !== false, notCountedReason: mi.notCountedReason || null,
        conditional: !!mi.conditional, belowMinimum: !!mi.belowMinimum,
        cappedAnnual: !!mi.cappedAnnual, rateRaised: !!mi.rateRaised, methodThreeRun: false, payInTimingModeled: false,
        reason: mi.reason || null, limits: (mi.limits || []).slice() };
      report.limitations = LIMITATIONS + ' ' + mihtcLine(report.mihtc);
    }
    // A for-sale deal names how the buyer's price was worked out, so the price can be reproduced from the report
    // alone (audit CX-49): the income used, the share of it for housing and each loan term, with the mortgage rate's
    // dated source. These are OwnershipFinance's defaults, the ones the calculator passes to its price kernel.
    var modeEl = doc.querySelector('input[name="dc-deal-mode"]:checked');
    var fsale = result && result.forSale;
    var OF = root.OwnershipFinance;
    if (modeEl && modeEl.value === 'ownership' && fsale && OF && OF.DEFAULTS) {
      var d = OF.DEFAULTS, mr = OF.MORTGAGE_RATE || {};
      report.ownershipPrice = { targetAmiPct: fsale.targetAmiPct, buyerIncome4Person: fsale.buyerIncome4Person, buyerIncomeSource: fsale.buyerIncomeSource,
        housingCostShare: d.frontEndRatio, mortgageRate: d.rateAnnual, mortgageRateSource: mr.source || null, mortgageRateWeek: mr.week || null,
        termYears: d.termYears, downPaymentRate: d.downPaymentRate, propertyTaxRate: d.propertyTaxRate, insuranceRate: d.insuranceRate,
        pmiRate: d.pmiRate, hoaMonthly: d.hoaMonthly, maxAffordablePrice: fsale.maxAffordableSalePrice };
    }
    // Itemized lines that add to more than the total are not used: every result uses the total (audit CX-49).
    if (modeEl && modeEl.value === 'ownership' && result && result.budget && result.budget.reason) report.budgetNotUsed = result.budget.reason + ' Every result uses the total development cost; the itemized budget lines are listed as entered and are not used.';
    report.outputs = root.__DealCalc && root.__DealCalc.getOutputRecords
      ? root.__DealCalc.getOutputRecords(result) : {};
    var sourceIndex = new Map();
    scope.querySelectorAll('[data-provenance]').forEach(function (el) {
      var record = root.InputProvenance && root.InputProvenance.get(el);
      if (!record || rentalOnly(el)) return;
      var meta = record.origin.meta;
      var entry = root.DealCalculatorInputRegistry && root.DealCalculatorInputRegistry.get(el.id) || {};
      var field = { id: el.id, value: fieldValue(el, record), definition: entry.definition || meta.definition || el.id, status: record.status };
      if (record.sharedUnverified) {
        report.sharedUnverified.push(Object.assign({}, field, { verified: false, notice: 'From shared link — not re-checked here.', senderClaim: record.senderClaim || null,
          senderOriginalValue: record.senderOriginalValue == null ? null : record.senderOriginalValue }));
      }
      if (record.status === 'data' && !record.sharedUnverified) {
        var source = { source: meta.source, sourceUrl: meta.sourceUrl, vintage: meta.vintage, geography: meta.geography,
          effectiveDate: meta.effectiveDate || null, countyFips: meta.countyFips || null };
        var key = JSON.stringify(source);
        if (!sourceIndex.has(key)) {
          source.fields = []; sourceIndex.set(key, source); report.sources.push(source);
        }
        sourceIndex.get(key).fields.push(field);
      } else if (['assumption', 'illustrative', 'yours'].indexOf(record.status) !== -1) {
        report.assumptions.push(field);
      } else if (record.status === 'needs-source') {
        report.needsSource.push(Object.assign({}, field, { reason: meta.why || entry.why || 'A source has not been supplied.' }));
      }
    });
    if (!root.InputProvenance) report.needsSource.push({ id: 'input-provenance', value: null,
      definition: 'Input sources and assumptions', reason: 'The input provenance registry is unavailable.' });
    var registry = root.MethodologyExplainer && root.MethodologyExplainer.REGISTRY || {};
    doc.querySelectorAll('[data-methodology-key]').forEach(function (el) {
      if (!visible(el)) return;
      var key = el.dataset.methodologyKey, entry = registry[key] || {};
      var contextEl = el.methodologyContext ? el : doc.getElementById(entry.contextElementId) || el;
      var context = typeof contextEl.methodologyContext === 'function' ? contextEl.methodologyContext() : contextEl.methodologyContext;
      var calculation = entry.compute ? entry.compute(context) : null;
      var reason = calculation && calculation.unavailableReason || 'A current with-your-numbers explanation is not available for this figure.';
      var available = calculation && typeof calculation.result === 'number' && Number.isFinite(calculation.result) && !calculation.unavailableReason;
      report.methodology.push({ id: el.id || null, key: key, title: entry.title || key,
        what: entry.what || 'Explanation unavailable.', how: entry.how || 'Method unavailable.',
        caveats: entry.caveats || null,
        source: entry.source || null, currentSource: context && context.sources || null,
        withYourNumbers: available ? { result: calculation.result, formattedResult: calculation.formattedResult, text: calculation.text, unavailableReason: null }
          : { result: null, formattedResult: null, text: 'unavailable — ' + reason, unavailableReason: reason } });
    });
    return report;
  }
  // Both text-PDF and print render this same ordered content, from one captured record.
  function sections(report) {
    function fieldLine(field) { return field.definition + ': ' + text(field.value) + ' [' + field.status + ']'; }
    function item(content, fields) { return { text: content, fieldIds: (fields || []).map(function (field) { return field.id; }).filter(Boolean) }; }
    var shared = new Map(report.sharedUnverified.map(function (field) { return [field.id, field]; }));
    var assumptions = new Map(report.assumptions.map(function (field) { return [field.id, field]; }));
    shared.forEach(function (field, id) { assumptions.set(id, field); });
    return [
      { key: 'sources', heading: 'Sources & vintages', entries: report.sources.map(function (source) {
        return item(source.source + ' · ' + text(source.sourceUrl) + ' · Vintage: ' + text(source.vintage) +
          ' · Geography: ' + text(source.geography) + (source.effectiveDate ? ' · Effective: ' + source.effectiveDate : '') +
          ' · Fields: ' + source.fields.map(function (field) { return field.definition; }).filter(function (definition, index, all) { return all.indexOf(definition) === index; }).join('; '), source.fields);
      }), empty: 'No source-confirmed fields are available.' },
      report.ownershipPrice ? { key: 'ownershipPrice', heading: 'How the buyer’s price is figured', entries: ownershipPriceLines(report.ownershipPrice).map(function (line) { return item(line); }) } : null,
      report.budgetNotUsed ? { key: 'budgetNotUsed', heading: 'Budget lines not used', entries: [item(report.budgetNotUsed)] } : null,
      { key: 'assumptions', heading: 'Assumptions you should review', entries: Array.from(assumptions.values()).map(function (field) {
        return item(fieldLine(field) + (shared.has(field.id) ? ' · ' + field.notice + ' Sender claimed source: ' + text(field.senderClaim) +
          (field.senderOriginalValue != null ? ' · Sender original value: ' + field.senderOriginalValue : '') : ''), [field]);
      }), empty: 'No assumptions, illustrative values or personal entries to review.' },
      { key: 'needsSource', heading: 'Missing sources', entries: report.needsSource.map(function (field) {
        return item(field.definition + ' — ' + field.reason, [field]);
      }), empty: 'No fields are waiting for a source.' },
      { key: 'methodology', heading: 'How each figure was calculated', entries: report.methodology.map(function (figure) {
        return item(figure.title + '\nWhat: ' + figure.what + '\nHow: ' + figure.how +
          '\nWith your numbers: ' + figure.withYourNumbers.text +
          (figure.currentSource || figure.source ? '\nInputs: ' + (figure.currentSource || figure.source) : '') +
          (figure.caveats ? '\nCaveats: ' + figure.caveats : ''), [figure]);
      }), empty: 'No figures with methodology are visible in this view.' },
      { key: 'limitations', heading: 'Limitations', entries: [item(report.limitations)] }
    ].filter(Boolean);
  }
  function ownershipPriceLines(o) {
    var pct = function (v, dp) { if (v == null || !isFinite(v)) return 'unavailable'; var t = (v * 100).toFixed(dp == null ? 2 : dp); return (t.indexOf('.') > -1 ? t.replace(/\.?0+$/, '') : t) + '%'; };
    var money = function (v) { return v == null || !isFinite(v) ? 'unavailable' : '$' + Math.round(v).toLocaleString('en-US'); };
    return [
      'Buyer income: ' + money(o.buyerIncome4Person) + ' a year, household of four at ' + pct(o.targetAmiPct, 0) + ' of area median income (' +
        (o.buyerIncomeSource === 'chfa-published-limit' ? 'CHFA published income limit' : o.buyerIncomeSource === 'hud-median-times-target' ? 'HUD median times the target' : 'source unavailable') + ')',
      'Share of income for housing: ' + pct(o.housingCostShare, 0) + ' (principal, interest, taxes, insurance and mortgage insurance)',
      'Mortgage rate: ' + pct(o.mortgageRate) + (o.mortgageRateSource ? ', ' + o.mortgageRateSource : ''),
      'Loan term: ' + (o.termYears == null ? 'unavailable' : o.termYears + ' years') + '; down payment ' + pct(o.downPaymentRate, 0) + ' of the price',
      'Taxes and insurance: property tax ' + pct(o.propertyTaxRate) + ' and homeowner insurance ' + pct(o.insuranceRate) + ' of the price a year; mortgage insurance ' + pct(o.pmiRate) + ' of the loan a year; HOA ' + money(o.hoaMonthly) + ' a month',
      'Price that buyer can pay: ' + money(o.maxAffordablePrice)
    ];
  }
  root.DealCalculatorReportMeta = { buildReportMeta: buildReportMeta, sections: sections, ownershipPriceLines: ownershipPriceLines, mihtcLine: mihtcLine, rentalOnly: rentalOnly };
}(window));
