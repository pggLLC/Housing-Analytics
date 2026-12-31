# `js/gap-fillers.js`

js/gap-fillers.js
Which usual Colorado gap sources a tax credit project qualifies for, and why
(paul, 28 Dec 2026: "check project qualifications for gap funding").

One rule for every place that suggests gap money: the full Deal Calculator
(deal-calculator.js) and the quick estimate (hub/deal-quick.js, which carries
the same rules until it is moved onto this module). test/gap-fillers.test.js
holds the two to the same answers.

Rules, each from its own source:
  CHFA state credit   QAP 2027-2028 3.L (the fixed amount paired with a 9% application; Round Two amounts for 4%) and 3.M.1
                      (last paragraph: CHFA sizes the state credit with a three-test method).
  State pilot award   QAP 3.B.9: DOH at or under the AMI midpoint line (48% Round One, 52% Round Two)
                      or for a Supportive Housing application, a grant for a nonprofit or public
                      housing authority applicant, otherwise a 2% cash-flow loan; above the line,
                      OEDIT's Prop 123 loan (2.5%, 40 years, must-pay) only in a Proposition 123
                      eligible jurisdiction; outside one, DOH's 2.5%, 40-year must-pay loan, whose
                      amount the QAP does not set.
  Prop 123 standing   DOLA's 2027-2029 commitment status sheet, as data/policy/prop123_jurisdictions.json
                      keeps it (next_cycle.filings), matched to a place by LocalIncentivesData.
  CHFA CMF and HOF    data/policy/soft-funding-status.json (cap, term, status, eligible credit types,
                      restrictions). Not sized: the rate comes from CHFA's term sheet.
  Local money         named, never sized.

fit is 'yes' (qualifies, sized), 'check' (may qualify, or qualifies but is not sized here),
'no' (does not qualify, with the reason) or 'have' (already entered). Text is plain; the page escapes it.
No DOM, no fetch, no clock.

## Symbols

### `p123Place(L, p123j, geoConfig, where)`

The town's (or, with no town, the unincorporated county's) Prop 123 standing for the credit year.
L = LocalIncentivesData; p123j = prop123_jurisdictions.json; geoConfig = data/hna/geo-config.json.
Returns null without the data or a county.

### `pilotAward(ctx)`

CHFA's pilot award for the deal (QAP 3.B.9), or null outside the pilot.
ctx: { rules (lihtc-underwriting-rules.json), year, round ('round_one'|'round_two'|null), units, midpoint, psh, j123 }

### `midpoint(homes)`

The AMI midpoint (QAP 3.B.9): the sum of each unit's AMI over the units. homes: { '30': n, ... }

### `roundTwoAmounts(rules, year, pilotOff)`

Every usual source with whether the project qualifies.
d: { rules, soft (soft-funding-status.json), year, credit ('9'|'4'), stateRoundTwo (4% with Round Two state credit),
     units, midpoint, psh, owner ('nonprofit'|'for_profit'|null), j123 (p123Place), entered: { state, doh, p123, cmf, hof, local } }
