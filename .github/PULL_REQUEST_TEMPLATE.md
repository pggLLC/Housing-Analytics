## Summary
<!-- What does this PR do and why? -->


## Type
- [ ] Fix (bug, rendering, data, stability)
- [ ] Feature (new page, new module, new visualization)
- [ ] Data / pipeline (workflow, fetch script, JSON update)
- [ ] Docs / chore

## Scope check
- [ ] Fixes only — no new features bundled in
- [ ] No new CDN dependencies without a local vendor fallback in `js/vendor/`
- [ ] If page has charts inside `<details>` or hidden containers: `chart-fix.js` is loaded
- [ ] No parcel-level conclusions or award-probability scoring added
- [ ] Disclaimer present if any feasibility or screening output is new or changed

## Quality gate (every PR a visitor or member can see; paul, 4 Dec 2026)
One line each. "Not visitor-facing" is a fine answer for code or data only. Accuracy fixes come first: this gate never blocks one.
- [ ] **One copy:** does this add a second copy of a tool, page or step list? If yes, which one does it replace and forward?
- [ ] **Remove before adding:** what does it remove, merge or shorten? If it only adds, why can nothing go?
- [ ] **Answer first:** does each changed page open with its answer (or one instruction), then one next step, with detail folded?
- [ ] **Inputs explained:** does every box say what it is, its unit and why its starting value, with an example result before anything is typed?
- [ ] **Checks:** `npm run test:quality-gate` passes (banned words, menu jargon, one home per tool, one step list).
- [ ] **Open every fold:** open every fold and collapsed section of each changed page and read it; `npm run test:step-count` passes (any "N steps", "Step X of N" or "Step N" matches the step rail).
- Rural places: does anything here put the Front Range ahead of rural towns?

## Persona pass and skeptic read (if visitors see the change; see AGENTS.md)
- Phone screenshot (390px):
- Desktop screenshot (1280px): both widths, for every changed page; a phone shot alone does not count
- New to COHO, ten seconds: they understand … ; they tap next …
- How do we know? (source and method beside each new or changed claim):
- How many, out of what? (count, denominator, band or year):
- Compared to what? (other figures for the same thing, reconciled or removed):
- [ ] No unglossed jargon on a first screen; no raw fields, `null`, or "$N million" over a thousand; no doubled or run-together words

## Test plan
<!-- What should a reviewer check manually? -->
- [ ]
- [ ]
