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

test('the Pocket Bot hero leads with the functional benefit, price promise and a configured checkout', () => {
  assert.match(services, /<h1 data-no-i18n>Pocket Bot\.<\/h1>/);
  assert.match(services, /Turn PDFs and market signals into clear brand decisions — offline, on your device\./);
  assert.match(services, /€5 once · Offline · No subscription/);
  const cta = services.match(/<span class="btn" id="pb-cta" aria-disabled="true">([^<]+)<\/span>/);
  assert.ok(cta, 'the static markup stays inert until the checkout script runs');
  assert.equal(cta[1], 'Launching on Gumroad');
  assert.match(scriptSource, /const POCKET_BOT_GUMROAD_URL = 'https:\/\/lucaspoll\.gumroad\.com\/l\/pocket-bot';/);
  assert.match(services, /<script src="\/assets\/services\.js\?v=20261227-pocket-bot" defer><\/script>/);
});


test('the concept card follows the approved four-part positioning', () => {
  const concept = services.match(/<section class="svc-section" id="concept"[\s\S]*?<\/section>/)[0];
  assert.match(concept, /<span class="concept-step">Insight<\/span>/);
  assert.match(concept, /<span class="concept-step">Product \+ proof<\/span>/);
  assert.match(concept, /<span class="concept-step">Benefits<\/span>/);
  assert.match(concept, /<span class="concept-step">End line<\/span>/);
  assert.match(concept, /SQLite brain across 6 Like Polling domains/);
  assert.match(concept, /Sub-1s local PDF extraction/);
  assert.match(concept, /Feel calm and in control — your files stay with you\./);
  assert.equal((concept.match(/€5 once · Offline · No subscription/g) || []).length, 2);
});

test('the ad spot keeps its live €20/week Gumroad checkout', () => {
  const ad = services.match(/<section class="svc-section svc-ad"[\s\S]*?<\/section>/)[0];
  assert.match(ad, /<strong>€20<\/strong> \/ <span>week<\/span>/);
  assert.match(ad, /href="https:\/\/lucaspoll\.gumroad\.com\/l\/laijtn">Book an ad spot<\/a>/);
});

test('the retired report and CSV products are gone from the page', () => {
  for (const slug of ['udjsyu', 'ijixxs', 'linzh', 'like-polling-report-pack', 'like-polling-country-csv', 'like-polling-brand-csv', 'like-polling-dataset-pack']) {
    assert.ok(!services.includes(slug), `${slug} should no longer be linked`);
  }
  for (const label of ['Buy country report', 'Buy people report', 'Buy company report', '3-report pack', '10-year CSV packs', 'Download free 12-month CSV', 'Brazil vs Portugal']) {
    assert.ok(!services.includes(label), `"${label}" should be gone`);
  }
  assert.ok(!/wikipedia/i.test(services), 'no Wikipedia references');
  const gumroadLinks = [...services.matchAll(/https:\/\/lucaspoll\.gumroad\.com\/l\/([\w-]+)/g)].map(([, slug]) => slug);
  assert.deepEqual(gumroadLinks, ['laijtn'], 'the ad spot is the only live Gumroad link on the page');
});

test('the configured Gumroad URL turns the CTA into a real checkout link', () => {
  const span = { replaceWith(link) { this.link = link; } };
  const anchor = { className: '', id: '', href: '', textContent: '' };
  const window = { LP_I18N: { t: (s) => `tr:${s}` } };
  const context = {
    window,
    document: {
      getElementById: (id) => id === 'pb-cta' ? span : null,
      createElement: () => anchor,
      addEventListener() {},
    },
  };
  runInNewContext(scriptSource, context);
  assert.equal(anchor.href, 'https://lucaspoll.gumroad.com/l/pocket-bot?utm_source=lp_services');
  assert.equal(anchor.textContent, 'tr:Buy Pocket Bot');
  assert.equal(span.link, anchor);
});

test('an empty Gumroad URL leaves the inert launching label untouched', () => {
  const withoutUrl = scriptSource.replace("const POCKET_BOT_GUMROAD_URL = 'https://lucaspoll.gumroad.com/l/pocket-bot';", "const POCKET_BOT_GUMROAD_URL = '';");
  assert.notEqual(withoutUrl, scriptSource);
  const span = { replaceWith() { throw new Error('should not replace'); } };
  const context = {
    window: {},
    document: { getElementById: () => span, createElement: () => ({}), addEventListener() {} },
  };
  runInNewContext(withoutUrl, context);
});

test('every Services text label is covered in every site language', () => {
  const markup = services.slice(services.indexOf('<main>'), services.indexOf('</main>'))
    .replace(/<[^>]*data-no-i18n[^>]*>[\s\S]*?<\/[^>]+>/, '');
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
