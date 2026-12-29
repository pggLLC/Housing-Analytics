// Back button for the home-screen app (paul, 28 Dec 2026: "when added to home page on iphone there is no back
// button"). Since iOS 26 every site added to the Home Screen opens as a web app with no Safari bar. js/app-back.js puts
// a Back button in front of the logo in that mode only; js/navigation.js and hub/nav.js load it only in that mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = fs.readFileSync(path.join(ROOT, 'js/app-back.js'), 'utf8');

function page({ app, url = 'https://cohoanalytics.com/chfa-portfolio.html', historyLength = 2 }) {
  const dom = new JSDOM('<!doctype html><html><head><script src="js/app-back.js"></script></head><body>' +
    '<header class="site-header"><a class="brand" href="index.html">COHO Analytics</a><button class="menu-toggle">Menu</button></header></body></html>',
  { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w.navigator, 'standalone', { get: () => app });
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  Object.defineProperty(w.history, 'length', { get: () => historyLength });
  w.eval(SRC);
  return w;
}

test('a browser tab gets no Back button and no extra styles', () => {
  const w = page({ app: false });
  assert.equal(w.document.querySelector('.app-back'), null);
  assert.equal(w.document.documentElement.classList.contains('home-screen-app'), false);
  w.close();
});

test('the home-screen app gets one Back button, in front of the logo, 44px and named for screen readers', () => {
  const w = page({ app: true });
  const b = w.document.querySelectorAll('.app-back');
  assert.equal(b.length, 1);
  assert.equal(b[0].nextElementSibling.className, 'brand');
  assert.equal(b[0].getAttribute('aria-label'), 'Back');
  assert.equal(b[0].getAttribute('type'), 'button');
  assert.match(SRC, /min-height:44px;min-width:44px/);
  w.close();
});

test('Back goes back a page when there is one', () => {
  const w = page({ app: true });
  let backs = 0;
  w.history.back = () => { backs += 1; };
  w.document.querySelector('.app-back').click();
  assert.equal(backs, 1);
  // No timed jump Home: a page that is slow to come back is still on its way (Codex, HA #3524).
  assert.doesNotMatch(SRC, /setTimeout/);
  w.close();
});

test('the app opened on Home has nothing behind it, so no Back button there', () => {
  const w = page({ app: true, url: 'https://cohoanalytics.com/', historyLength: 1 });
  assert.equal(w.document.querySelector('.app-back'), null);
  w.close();
});

// hub/nav.js (the lab's site/nav.js, carried by the port) loads it the same way; the lab's qa/app-back.test.js checks that.
test('the public pages\' header loads it, and only in home-screen mode', () => {
  for (const f of ['js/navigation.js']) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const at = s.indexOf("'js/app-back.js'");
    assert.ok(at > 0, f + ' loads js/app-back.js');
    const before = s.slice(s.lastIndexOf('(function () {', at), at);
    assert.match(before, /navigator\.standalone === true/, f + ' checks home-screen mode first');
    assert.match(before, /display-mode: standalone/, f);
  }
});
