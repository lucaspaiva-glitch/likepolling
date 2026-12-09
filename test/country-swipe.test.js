const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const swipe = fs.readFileSync(path.join(__dirname, '..', 'assets/country-swipe.js'), 'utf8');

test('country switcher keeps section headers clear of the sticky ticker on scroll', () => {
  assert.match(swipe, /\.wrap > section,\s*\.wrap > \[id\]\s*\{\s*scroll-margin-top:\s*46px;\s*\}/);
  assert.match(swipe, /const topClearance = \(\) => \{[\s\S]*?\.yt-ticker[\s\S]*?return h \+ 12;/);
  assert.match(swipe, /const revealTop = \(panel\) => \{[\s\S]*?scrollMarginTop[\s\S]*?getBoundingClientRect\(\)\.top < clear[\s\S]*?scrollIntoView/);
  assert.doesNotMatch(swipe, /getBoundingClientRect\(\)\.top < 0/);
});

test('country pill shows a dropdown chevron and matches arrow height on phones', () => {
  assert.match(swipe, /const caret = mk\('lp-cs-caret'\);[\s\S]*?caret\.textContent = '▾';/);
  assert.match(swipe, /grp\.append\([^\n]*pos,\s*caret,\s*sel\)/);
  const mobile = swipe.match(/@media \(max-width: 560px\) \{([\s\S]*?)\n    \}/);
  assert.ok(mobile, 'mobile media query present');
  const arr = mobile[1].match(/\.lp-cs-arr\s*\{[^}]*height:\s*(\d+px)/);
  const grp = mobile[1].match(/\.lp-cs-grp\s*\{[^}]*height:\s*(\d+px)/);
  assert.ok(arr && grp, 'mobile arrow and group heights defined');
  assert.equal(grp[1], arr[1]);
});
