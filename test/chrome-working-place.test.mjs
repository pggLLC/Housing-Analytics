// The new menu on pages outside the hubs opens its place links on the working place (Codex P2 on HA #3205: on
// select-jurisdiction.html?next=, "Your town's housing needs" opened Fruita, the sample, with Denver County saved).
// Every page in the member chrome (scripts/build-member-chrome.mjs) loads the step bar's working place (hub/step-bar.js)
// before the menu (hub/nav.js), and takes the picker's saved jurisdiction (WorkflowState) when the step bar has none.
// Usage: node test/chrome-working-place.test.mjs
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fails = []; let n = 0;
const check = (ok, msg) => { n++; if (!ok) fails.push(msg); };
import { SHORT_PAGES, shortPage } from '../scripts/lib/member-short-pages.mjs';
// The full member tools kept here (for-sale-market-study.html, lihtc-opportunity-finder.html) are the copies the member
// site serves, so they carry no bridge (see the end); the public site serves their short page, checked in its place.
const isMember = (html) => /<body[^>]*class="[^"]*\bmember-page\b/.test(html);
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && fs.readFileSync(path.join(ROOT, f), 'utf8').includes('<!-- member-chrome:scripts'));
const served = (f) => { const html = fs.readFileSync(path.join(ROOT, f), 'utf8'); return isMember(html) && SHORT_PAGES.has(f) ? shortPage(f, html) : html; };
check(pages.includes('select-jurisdiction.html') && pages.includes('housing-needs-assessment.html'), 'the picker and the needs assessment are not in the member chrome');
let bridge = null;
for (const f of pages) {
  const full = fs.readFileSync(path.join(ROOT, f), 'utf8'), html = served(f);
  if (isMember(full)) check(!/var S = window\.LabStep/.test(full), f + ': the full member tool carries the working-place bridge');
  if (isMember(html)) continue;
  const block = html.slice(html.indexOf('<!-- member-chrome:scripts'), html.indexOf('<!-- /member-chrome:scripts'));
  const bar = block.search(/src="\/?hub\/step-bar\.js"/), nav = block.search(/src="\/?hub\/nav\.js"/);
  check(bar > -1 && nav > bar, f + ': hub/step-bar.js does not load before hub/nav.js');
  const m = block.match(/<script>(\(function \(\) \{ var S = window\.LabStep[\s\S]*?)<\/script>/);
  check(!!m && m.index < nav, f + ': no working-place bridge before the menu');
  if (m && bridge && m[1] !== bridge) check(false, f + ': its working-place bridge differs from the other pages (rebuild it)');
  if (m) bridge = m[1];
}
// The bridge, run: no step-bar place and a saved jurisdiction -> the jurisdiction; a step-bar place wins.
const run = (working, jur, search) => {
  let set = null;
  const LabStep = { working: () => working, setWorking: (g, l) => { set = [g, l]; } };
  vm.runInNewContext(bridge, { URLSearchParams, location: { search: search || '' }, window: { LabStep, WorkflowState: { getJurisdiction: () => jur } } });
  return set;
};
check(JSON.stringify(run(null, { geoid: '08031', name: 'Denver County' })) === '["08031","Denver County"]', 'the saved jurisdiction is not taken');
check(run({ geoid: '08077', label: 'Mesa County' }, { geoid: '08031', name: 'Denver County' }) === null, 'the step bar’s place was overwritten');
check(run(null, { geoid: '12345' }) === null && run(null, null) === null, 'a bad or missing jurisdiction was taken');
// A place in the address wins over the step bar's and the picker's (Codex P2 on HA #3205: the bar named the saved
// county while the page was on another).
check(JSON.stringify(run({ geoid: '08077', label: 'Mesa County' }, { geoid: '08077' }, '?geoid=08031')) === '["08031",""]', 'the address place did not become the working place');
check(run({ geoid: '08031', label: 'Denver County' }, null, '?geoid=08031') === null, 'the same place was set again');
check(run(null, null, '?geoid=99999') === null, 'a bad address place was taken');
// On member pages (coho-backend gated/developer*.html, built with this script) the working place is also the member's
// kept site, which only "Make this my site" sets (member-place.js): a ?geoid= link or the picker's saved place must not
// write it, so their chrome loads the step bar for the menu but carries no bridge (RC deploy thread, 5 Dec 2026).
const { blocks } = await import(path.join(ROOT, 'scripts/build-member-chrome.mjs'));
const hubPage = fs.readFileSync(path.join(ROOT, 'deal-hub.html'), 'utf8'), palette = fs.readFileSync(path.join(ROOT, 'hub/palette.css'), 'utf8');
const member = blocks(hubPage, palette, {}).scripts, pub = blocks(hubPage, palette, { public: true }).scripts;
check(/src="hub\/step-bar\.js"/.test(member) && member.search(/src="hub\/step-bar\.js"/) < member.search(/src="hub\/nav\.js"/), 'a member page does not load the step bar before the menu');
check(!/setWorking|window\.LabStep/.test(member), 'a member page carries the working-place bridge, so a ?geoid= link would overwrite the member\'s kept site');
check(pub.includes(bridge || '(function () { var S = window.LabStep'), 'the public pages lost the bridge');
console.log(fails.length ? 'FAIL chrome-working-place (' + (n - fails.length) + ' of ' + n + '):\n  ' + fails.join('\n  ') : 'PASS chrome-working-place (' + n + ' checks, ' + pages.length + ' pages)');
process.exitCode = fails.length ? 1 : 0;
