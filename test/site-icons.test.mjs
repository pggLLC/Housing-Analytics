// The site's tab icon, phone icon and share picture (paul, 4 Dec 2026: the logo on the site too).
// Each must exist, be the size the platform asks for, ship in the public build, and carry no gold.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f));
const pngSize = (buf) => (assert.equal(buf.toString('ascii', 1, 4), 'PNG'), { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });
const build = read('scripts/build-public-site.mjs').toString();
const shipped = [...build.slice(build.indexOf('const PUBLIC_ROOT_FILES')).split(']);')[0].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('the tab icon is the simple house and rising arrow in the logo teal, with no gold', () => {
  const svg = read('favicon.svg').toString();
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 32 32">/);
  assert.match(svg, /fill="#1d7480"/);
  const colors = [...svg.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0].toLowerCase());
  assert.ok(colors.length >= 2);
  for (const c of colors) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    assert.ok(!(r > g && g > b && r - b > 60), `${c} reads as gold or amber`);
  }
  assert.ok(shipped.includes('favicon.svg'));
});

test('the phone home-screen icon is 180 by 180 and ships at the site root', () => {
  assert.deepEqual(pngSize(read('apple-touch-icon.png')), { w: 180, h: 180 });
  assert.ok(shipped.includes('apple-touch-icon.png'), 'build-public-site.mjs does not ship apple-touch-icon.png');
});

test('the share picture is 1200 by 630, the size link previews use', () => {
  assert.deepEqual(pngSize(read('assets/og-image.png')), { w: 1200, h: 630 });
  assert.ok(read('assets/og-image.png').length < 200000, 'keep the share picture small');
});
