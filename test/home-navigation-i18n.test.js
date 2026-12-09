const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('homepage navigation labels are available to the translator', () => {
  const swipe = read('assets/country-swipe.js');
  const arrows = swipe.match(/const arrow = \(dir, label, ch\) => \{([\s\S]*?)\n    \};/);
  assert.ok(arrows);
  assert.match(arrows[1], /setAttribute\('aria-label', label\)/);
  assert.doesNotMatch(arrows[1], /data-no-i18n/);
  const i18n = read('assets/i18n.js');
  for (const label of ['Like Polling home', 'Previous country', 'Next country']) {
    const row = i18n.match(new RegExp(`"${label}": (\\[.*?\\]),`));
    assert.ok(row, label);
    const translations = JSON.parse(row[1]);
    assert.equal(translations.length, 10);
    assert.ok(translations.every((value) => value && value !== label));
  }
});
