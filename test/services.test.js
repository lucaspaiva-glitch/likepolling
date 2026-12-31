'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const services = readFileSync(join(__dirname, '../services.html'), 'utf8');
const i18nSource = readFileSync(join(__dirname, '../assets/i18n.js'), 'utf8');
const scriptSource = readFileSync(join(__dirname, '../assets/services.js'), 'utf8');

function loadI18n(lang, textNodes = []) {
  const listeners = {};
  const switcher = { setAttribute(name, value) { this[name] = value; }, addEventListener() {}, querySelectorAll: () => [] };
  const window = {};
  const context = {
    window,
    document: {
      title: 'Like Polling',
      body: { nodeType: 1, closest: () => null, hasAttribute: () => false },
      head: { appendChild() {} },
      documentElement: {},
      createElement: (tag) => tag === 'div' ? switcher : {},
      createTreeWalker: () => { let i = 0; return { nextNode: () => textNodes[i++] ?? null }; },
      querySelector: () => null,
      getElementById: () => null,
      addEventListener: (type, listener) => { listeners[type] = listener; },
      dispatchEvent: (event) => listeners[event.type]?.(),
    },
    location: { search: '' },
    localStorage: { getItem: () => lang, setItem() {} },
    navigator: { language: 'en' },
    NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4 },
    MutationObserver: class { observe() {} disconnect() {} },
    CustomEvent: class { constructor(type) { this.type = type; } },
    URLSearchParams,
    fetch: () => new Promise(() => {}),
  };
  runInNewContext(i18nSource, context);
  const languages = [...switcher.innerHTML.matchAll(/data-lang="([^"]+)"/g)].map(([, code]) => code);
  return { languages, t: window.LP_I18N.t, setLang: window.LP_I18N.setLang, switcher };
}

test('the Pocket Bot hero leads with the product, price per bot and private local work', () => {
  assert.match(services, /<h1>Like Polling’s live brain, inside your bot<\/h1>/);
  assert.match(services, /€5 once\. No subscription/);
  assert.match(services, /Original files stay on your device\./);
  assert.match(services, /Offline tools run locally\./);
  assert.match(services, /Public YouTube links are fetched on lookup; optional online chat uses Gemini\./);
  assert.doesNotMatch(services, /robot of brand management|100% local/i);
  assert.match(scriptSource, /const POCKET_BOT_GUMROAD_URL = 'https:\/\/lucaspoll\.gumroad\.com\/l\/pocket-bot';/);
  assert.match(services, /<script src="\/assets\/services\.js\?v=[^"]+" defer><\/script>/);
});


test('the three editions, local workflows, studio and device setup are distinct', () => {
  assert.deepEqual([...services.matchAll(/<li data-bot="([^"]+)"/g)].map(([, id]) => id),
    ['carlos', 'arnold', 'alan']);
  for (const label of ['remembers your brand between sessions', 'finished PDF, sheet, slide deck or PNG',
    'Hooks, copy, creative briefs', 'Margins, runway, CSV math', 'WAV fixes, mixing, mastering',
    'Paste any YouTube video or channel', 'answers from what it learned',
    'Connect once to activate with your Gumroad key, then work offline']) {
    assert.ok(services.includes(label), label);
  }
  for (const retired of ['Windows (.exe)', 'macOS (.dmg)', 'Android (.apk)', 'Use an installer']) {
    assert.ok(!services.includes(retired), retired + ' should be gone');
  }
  assert.match(services, /href="\/pocket-bot\/ios"/);
});

test('the retired report and CSV products are gone from the page', () => {
  for (const slug of ['udjsyu', 'ijixxs', 'linzh', 'like-polling-report-pack', 'like-polling-country-csv', 'like-polling-brand-csv', 'like-polling-dataset-pack']) {
    assert.ok(!services.includes(slug), `${slug} should no longer be linked`);
  }
  for (const label of ['Buy country report', 'Buy people report', 'Buy company report', '3-report pack', '10-year CSV packs', 'Download free 12-month CSV', 'Brazil vs Portugal']) {
    assert.ok(!services.includes(label), `"${label}" should be gone`);
  }
  assert.doesNotMatch(services, /wikipedia|lemon\s*squeezy|svc-chart|services-phase1/i);
  const gumroadLinks = [...services.matchAll(/https:\/\/lucaspoll\.gumroad\.com\/l\/([\w-]+)/g)].map(([, slug]) => slug);
  assert.deepEqual(gumroadLinks, ['pocket-bot'], 'Pocket Bot is the only product on the page');
});

test('the checkout works without JavaScript and the tracker uses the same destination', () => {
  const anchor = services.match(/<a class="btn" id="pb-cta" href="([^"]+)">Buy Pocket Bot<\/a>/);
  assert.ok(anchor);
  const window = {};
  runInNewContext(scriptSource, { window });
  assert.equal(anchor[1], `${window.LP_POCKET_BOT_URL}?utm_source=lp_services`);
});

test('every Services text label is covered in every site language', () => {
  const markup = services.slice(services.indexOf('<main>'), services.indexOf('</main>'))
    .replace(/<[^>]*data-no-i18n[^>]*>[\s\S]*?<\/[^>]+>/g, '');
  const staticText = markup
    .split(/<[^>]+>/)
    .map((s) => s.trim())
    .filter((s) => /[a-z]{2}/i.test(s) && !['Like Polling', 'Dior', '· CC BY 4.0', 'SEC EDGAR filings. Open data only.'].includes(s));
  const texts = staticText.map((data) => ({ nodeType: 3, data, parentElement: { closest: () => null, hasAttribute: () => false } }));
  const { languages, setLang, t, switcher } = loadI18n('en', texts);
  const chart = ['Seasonal news coverage', 'Real GDP growth', 'Chart temporarily unavailable.', 'Loading the sample…'];
  for (const lang of [...languages.filter((l) => !l.startsWith('en')), 'en-GB', 'en']) {
    setLang(lang);
    const english = lang.startsWith('en');
    for (const [i, label] of staticText.entries()) {
      const expected = texts[i].data;
      assert.equal(expected, t(label), `${lang}: ${label}`);
      const sameSpelling = label === 'Portugal' || (lang === 'fr' && ['Contact', 'Questions'].includes(label));
      if (!english && !sameSpelling) {
        assert.notEqual(expected, label, `${lang}: ${label}`);
      }
    }
    for (const label of chart) {
      assert.equal(t(label) === label, english, `${lang}: ${label}`);
    }
    assert.equal(switcher['aria-label'] === 'Language', english, lang);
  }
  assert.deepEqual(texts.map((n) => n.data), staticText);
});

test('the page title translates in every language', () => {
  const title = services.match(/<title>([^<]+)<\/title>/)[1];
  assert.equal(title, 'Pocket Bot · Like Polling');
  const row = i18nSource.match(new RegExp(`'${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}': \\[([^\\]]+)\\]`));
  assert.ok(row, 'the title needs a TITLES row');
  assert.equal(row[1].split(',').length, 10, 'one translation per dictionary column');
});
