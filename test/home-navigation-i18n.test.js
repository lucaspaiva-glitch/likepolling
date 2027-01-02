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

test('Popular Shorts uses a localized top-level section heading', () => {
  const widget = read('assets/news-wire-widget.js');
  assert.match(widget, /<div class="nw-head">\s*<h2 id="nw-shorts-title" class="nw-title" data-no-i18n>\$\{S_TITLE\}<\/h2>/);
  assert.match(widget, /credits\.setAttribute\('aria-labelledby', 'nw-shorts-title'\)/);
  assert.match(widget, /sBox\.querySelector\('#nw-shorts-title'\)\.textContent = tr\(S_TITLE\)/);
});

test('Gaming heading, status, rank and view counts cover every translation column', () => {
  const i18n = read('assets/i18n.js');
  const dictionaries = ['Gaming Index', 'Loading Gaming Index…', 'The Gaming Index is unavailable right now.'];
  const patterns = [
    i18n.split('\n').find((line) => line.includes("on YouTube['’]s chart")),
    i18n.split('\n').find((line) => line.includes(' views$/u')),
  ];
  for (const row of [...dictionaries.map((key) => i18n.split('\n').find((line) => line.includes(`"${key}":`))), ...patterns]) {
    assert.ok(row);
    const translations = JSON.parse(row.slice(row.indexOf('["'), row.lastIndexOf(']') + (row.includes('$/u') ? 0 : 1)));
    assert.equal(translations.length, 10);
    assert.ok(translations.every((value) => value && !dictionaries.includes(value)));
    if (patterns.includes(row)) assert.ok(translations.every((value) => value.includes('$1')));
  }
  const html = read('index.html');
  assert.match(html, /id="gaming-title">Gaming Index<\/h2>/);
  assert.match(html, /id="gaming-status" role="status">Loading Gaming Index…<\/p>/);
});

test('homepage keeps the core sections plus the Lucas-approved index sections', () => {
  const html = read('index.html');
  for (const id of ['newsstand', 'news-front', 'yt-trending', 'yt-music']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  for (const id of ['fashion', 'food', 'gaming']) {
    assert.match(html, new RegExp(`<section[^>]*id="${id}"`));
  }
  for (const id of ['surfing', 'marketing', 'edu', 'ai-builders']) {
    assert.doesNotMatch(html, new RegExp(`<section[^>]*id="${id}"`));
  }
  assert.doesNotMatch(html, /<script src="\/assets\/ad-sign\.js" defer><\/script>/);
  const widget = read('assets/news-wire-widget.js');
  assert.doesNotMatch(widget, /nw-pick-flag" src=""/);
  assert.match(widget, /const worldMode = world \|\| worldOnly/);
  assert.match(widget, /rows = world \? inLang\(await loadWorld\(cc\)\) : \[\]/);
});
