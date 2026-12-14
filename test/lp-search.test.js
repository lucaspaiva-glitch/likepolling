'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { MAIN } = require('../lib/countries');
const { COUNTRIES } = require('../lib/report');

const script = readFileSync(join(__dirname, '../assets/lp-search.js'), 'utf8');
const i18nScript = readFileSync(join(__dirname, '../assets/i18n.js'), 'utf8');
const months = [{ month: '2026-08', value: 95 }, { month: '2026-09', value: 60 }, { month: '2026-10', value: 80 }];

function loadI18n(nodes = []) {
  const window = {};
  const document = {
    title: 'Like Polling',
    body: { nodeType: 1, closest: () => null, hasAttribute: () => false },
    head: { appendChild() {} },
    documentElement: {},
    createElement: () => ({ setAttribute() {}, addEventListener() {}, querySelectorAll: () => [] }),
    createTreeWalker: () => { let i = 0; return { nextNode: () => nodes[i++] ?? null }; },
    querySelector: () => null,
    dispatchEvent() {},
  };
  runInNewContext(i18nScript, {
    window,
    document,
    location: { search: '' },
    navigator: { language: 'en' },
    NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4 },
    MutationObserver: class { observe() {} disconnect() {} },
    CustomEvent: class {},
    URLSearchParams,
  });
  return { ...window, document };
}

test('search titles translate country subjects and stay on the subject when the language changes', () => {
  const { LP_I18N: i18n, document } = loadI18n();
  i18n.setLang('pt-PT');
  i18n.setSubjectTitle('Brazil', true);
  assert.equal(document.title, 'Brasil · Like Polling');
  i18n.setLang('de');
  assert.equal(document.title, 'Brasilien · Like Polling');
  i18n.setLang('en');
  assert.equal(document.title, 'Brazil · Like Polling');
  i18n.setSubjectTitle('Jordan', false);
  i18n.setLang('de');
  assert.equal(document.title, 'Jordan · Like Polling');
});

test('Brazil sample country labels use the Portuguese country name and grammar', () => {
  const window = loadI18n();
  for (const lang of ['pt', 'pt-PT']) {
    window.LP_I18N.setLang(lang);
    assert.equal(window.LP_I18N.t('Brazil'), 'Brasil');
    assert.equal(window.LP_I18N.t('Brazil’s economy in numbers'), 'A economia do Brasil em números');
    assert.equal(window.LP_I18N.t('Portugal’s economy in numbers'), 'A economia de Portugal em números');
    assert.equal(window.LP_I18N.t('Norway’s economy in numbers'), 'A economia da Noruega em números');
  }
  window.LP_I18N.setLang('en');
  assert.equal(window.LP_I18N.t('Brazil’s economy in numbers'), 'Brazil’s economy in numbers');
  assert.equal(window.LP_I18N.t('Norway’s economy in numbers'), 'Norway’s economy in numbers');
});

test('Portuguese economy headings use the contraction for each report and World News country', () => {
  const { LP_I18N: i18n } = loadI18n();
  const expected = {
    BR: 'do Brasil', CN: 'da China', DE: 'da Alemanha', ES: 'da Espanha', FR: 'da França',
    GB: 'do Reino Unido', IN: 'da Índia', JP: 'do Japão', KR: 'da Coreia do Sul', MX: 'do México',
    PT: 'de Portugal', RU: 'da Rússia', UA: 'da Ucrânia', US: 'dos Estados Unidos',
    IL: 'de Israel', NL: 'dos Países Baixos', PH: 'das Filipinas', SG: 'de Singapura',
  };
  const en = new Intl.DisplayNames('en', { type: 'region' });
  for (const lang of ['pt', 'pt-PT']) {
    i18n.setLang(lang);
    for (const code of new Set([...MAIN, ...COUNTRIES, 'IL', 'NL', 'PH', 'SG'])) {
      assert.equal(i18n.t(`${en.of(code)}’s economy in numbers`), `A economia ${expected[code]} em números`, `${lang}: ${code}`);
    }
    assert.equal(i18n.t('United States of America’s economy in numbers'), 'A economia dos Estados Unidos em números');
    assert.equal(i18n.t('Atlantis’s economy in numbers'), 'A economia de Atlantis em números');
  }
});

test('the World News source link tells readers it opens the original article', () => {
  const { LP_I18N: i18n } = loadI18n();
  for (const [lang, label] of Object.entries({ fr: 'Ouvrir l’article original', zh: '打开原文', hi: 'मूल लेख खोलें' })) {
    i18n.setLang(lang);
    assert.equal(i18n.t('Open original article'), label);
  }
});

test('politicians tab and current services data-source FAQ have translations in all locales', () => {
  const { LP_I18N: i18n } = loadI18n();
  const politicians = 'Trending politicians';
  const politics = readFileSync(join(__dirname, '../assets/politics-widget.js'), 'utf8');
  const [, note] = politics.match(/<p class="lp-pol-note">([^<]+)<\/p>/);
  const services = readFileSync(join(__dirname, '../services.html'), 'utf8');
  const [, faq] = services.match(/<summary>Where does the data come from\?<\/summary><p>([^<]+)<\/p>/);
  for (const lang of ['pt', 'pt-PT', 'es', 'fr', 'de', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja']) {
    i18n.setLang(lang);
    assert.notEqual(i18n.t(politicians), politicians, lang);
    assert.notEqual(i18n.t(note), note, lang);
    for (const label of ['Result', 'Next', 'Previous country', 'Next country']) assert.notEqual(i18n.t(label), label, lang);
    assert.notEqual(i18n.t(faq), faq, lang);
    assert.match(i18n.t(faq), /GDELT/);
    assert.match(i18n.t(faq), /SEC EDGAR/);
  }
  i18n.setLang('pt-PT');
  assert.equal(i18n.t('United States'), 'Estados Unidos');
  assert.equal(i18n.t('Previous country'), 'País anterior');
  assert.match(politics, /<span>\$\{esc\(region\(cc\)\)\}<\/span>/);
  assert.match(politics, /aria-label="Previous country".*aria-label="Next country"/);
  assert.equal(i18n.t('Philippines'), 'Filipinas');
  assert.equal(i18n.t('Open my report'), 'Abrir o meu relatório');
  assert.equal(i18n.t('Contact'), 'Contacto');
  assert.match(i18n.t('Download the sample (PDF)'), /^Descarregar/);
  assert.equal(i18n.t(politicians), 'Políticos em destaque');
  assert.match(i18n.t(note), /^Mais mencionados nas manchetes/);
  assert.equal(i18n.t('Result'), 'Resultado');
  assert.equal(i18n.t('Norway'), 'Noruega');
  assert.match(i18n.t(faq), /cobertura noticiosa do GDELT.*O exemplo CSV/);
  assert.equal(i18n.t(''), '');
  assert.equal(i18n.t('Like Polling'), 'Like Polling');
  for (const lang of ['en', 'en-GB']) {
    i18n.setLang(lang);
    assert.equal(i18n.t(politicians), politicians);
    assert.equal(i18n.t(faq), faq);
  }
});

test('search UI localizes country subjects but not namesakes when switching languages', () => {
  const makeText = (data, country = true) => ({
    nodeType: 3, data,
    parentElement: { closest: () => null, hasAttribute: (attr) => country && attr === 'data-i18n-country' },
  });
  const english = ['Is Canada searched more?', 'Where do people search for Canada?',
    'The latest headlines that name Canada (Google News).', 'Is Jordan searched more?', 'Is Shakira searched more?'];
  const nodes = english.map((text, i) => makeText(text, i < 3));
  const { LP_I18N: i18n } = loadI18n(nodes);
  i18n.setLang('pt-PT');
  assert.deepEqual(nodes.map((n) => n.data), [
    'Há mais pesquisas por Canadá?', 'Onde as pessoas pesquisam Canadá?',
    'Os últimos títulos que referem Canadá (Google News).', 'Há mais pesquisas por Jordan?', 'Há mais pesquisas por Shakira?',
  ]);
  i18n.setLang('pt');
  assert.equal(nodes[0].data, 'Há mais buscas por Canadá?');
  i18n.setLang('en');
  assert.deepEqual(nodes.map((n) => n.data), english);
});

test('free search localizes peak dates and preserves text stats without rendering graphs', async () => {
  const events = {};
  const date = { dateTime: '2026-08-16' };
  const page = {
    querySelector: (selector) => selector === '.lps-bar' ? { firstElementChild: {} } : null,
    querySelectorAll: (selector) => {
      if (selector === '[data-lps-date]') return [date];
      return [];
    },
  };
  const i18n = { lang: 'pt-PT', locale: () => i18n.lang };
  const data = {
    name: 'IKEA', description: 'Furniture retail company', cat: 'brand',
    searches: { months, peak: { day: '2026-08-16' } },
    world: [
      { code: 'US', name: 'United States', value: 100 }, { code: 'PH', name: 'Philippines', value: 93 },
      { code: 'DK', name: 'Denmark', value: 62 }, { code: 'GE', name: 'Georgia', value: 57 },
    ],
    key_stats: { kind: 'country', source: 'World Bank', link: 'https://example.test',
      series: { label: 'GDP per year', unit: 'usd', points: months.map(({ month, value }) => ({ x: month, y: value })) },
      split: { a: { name: 'A', votes: 60 }, b: { name: 'B', votes: 40 } },
      tiles: [
      { label: 'Economy size (GDP)', unit: 'usd', value: 200, year: 2025, note: 'Official data', change: 4.3 },
    ] },
  };
  runInNewContext(script, {
    document: {
      querySelector: () => null,
      getElementById: (id) => id === 'lps-page' ? page : null,
      documentElement: { classList: { contains: () => true } },
      addEventListener: (type, listener) => { events[type] = listener; },
    },
    location: { pathname: '/s', search: '?find=IKEA' },
    window: { LP_I18N: i18n },
    URLSearchParams,
    fetch: async () => ({ ok: true, json: async () => data }),
    setInterval() {},
    clearInterval() {},
    requestAnimationFrame() {},
    matchMedia: () => ({ matches: true }),
  });
  await new Promise(setImmediate);
  assert.match(page.innerHTML, /datetime="2026-08-16" data-lps-date data-no-i18n>(?:16\/08|16 de ago\.?)<\/time>/);
  assert.doesNotMatch(page.innerHTML, /lps-chart|lps-cols|lps-split|lps-bars|<svg|<canvas/);
  assert.match(page.innerHTML, /<small><span data-no-i18n>2025 · Official data<\/span> <em class="up"><span data-no-i18n>▲ 4\.3%<\/span> vs year before<\/em>/);
  assert.match(page.innerHTML, /<b class="txt">United States<\/b><span>searches for it most, for its size<\/span>/);
  assert.match(page.innerHTML, /<span>Philippines<\/span><b data-no-i18n>93<\/b>/);
  for (const { code } of data.world) {
    const path = `/assets/flags/${code.toLowerCase()}.svg`;
    assert.ok(page.innerHTML.includes(`src="${path}"`));
    assert.match(readFileSync(join(__dirname, '..', path), 'utf8'), /^<svg\b/);
  }
  assert.match(page.innerHTML, /<h1 data-no-i18n>IKEA<\/h1><p data-no-i18n>Furniture retail company<\/p>/);
  i18n.lang = 'en';
  events['lp:lang']();
  assert.equal(date.textContent, '16 Aug');
});

async function render(data, pathname = '/s') {
  const page = {
    querySelector: (selector) => selector === '.lps-bar' ? { firstElementChild: {} } : selector === '.lps-dl' ? { addEventListener() {} } : null,
    querySelectorAll: () => [],
  };
  runInNewContext(script, {
    document: {
      querySelector: () => null,
      getElementById: (id) => id === 'lps-page' ? page : null,
      documentElement: { classList: { contains: () => true } },
      addEventListener() {},
    },
    location: { pathname, search: '?find=' + data.name },
    window: { addEventListener() {} },
    URLSearchParams,
    fetch: async () => ({ ok: true, json: async () => data }),
    setInterval() {},
    clearInterval() {},
    requestAnimationFrame() {},
    matchMedia: () => ({ matches: true }),
  });
  await new Promise(setImmediate);
  return page.innerHTML;
}

test('free search offers the matching Gumroad report and price for all purchasable entity types', async () => {
  for (const [cat, name, price, slug] of [
    ['country', 'Norway', 7, 'udjsyu'], ['person', 'Radiohead', 7, 'ijixxs'], ['brand', 'IKEA', 9, 'linzh'],
  ]) {
    const page = await render({ cat, name });
    assert.ok(page.includes(`href="https://lucaspoll.gumroad.com/l/${slug}" target="_blank" rel="noopener">Get the full history · €${price}</a>`));
  }
  const topic = await render({ cat: 'topic', name: 'Christmas' });
  assert.doesNotMatch(topic, /gumroad\.com/);
  assert.match(topic, /Full history for this kind of search is coming soon/);
});

test('free search CTA translations preserve each report price', () => {
  const { LP_I18N: i18n } = loadI18n();
  for (const lang of ['pt', 'pt-PT', 'es', 'fr', 'de', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja']) {
    i18n.setLang(lang);
    for (const price of [7, 9]) {
      const cta = `Get the full history · €${price}`;
      assert.notEqual(i18n.t(cta), cta, lang);
      assert.match(i18n.t(cta), new RegExp(`€${price}|${price} €`), lang);
    }
  }
  i18n.setLang('pt-PT');
  assert.equal(i18n.t('Get the full history · €9'), 'Obter o histórico completo · €9');
});

test('unlocked sample routes still render key stats graphs and embed the full report', async () => {
  const page = await render({
    name: 'Brazil', countries: [{ country: 'BR' }],
    key_stats: {
      kind: 'country', source: 'World Bank', link: 'https://example.test',
      tiles: [{ label: 'Economy size (GDP)', unit: 'usd', value: 200 }],
      series: { label: 'GDP per year', unit: 'usd', points: months.map(({ month, value }) => ({ x: month, y: value })) },
    },
  }, '/s/brazil');
  assert.match(page, /class="lps-cols lps-kcols"/);
  assert.match(page, /<iframe[^>]+src="\/report\?embed=1"/);
  assert.doesNotMatch(page, /Get the full history ·/);
});

test('country headings and match statuses can translate without changing provider data', async () => {
  const country = {
    name: 'Norway', cat: 'country', description: 'country in Northern Europe',
    searches: { months, change_pct: 2 }, world: [{ code: 'NO', name: 'Norway', value: 100 }, { code: 'SE', name: 'Sweden', value: 45 }],
    headlines: [{ title: 'Norway news headline', link: 'https://example.test', source: 'Example' }],
  };
  const club = {
    name: 'Benfica', cat: 'sport', key_stats: {
      kind: 'club', source: 'TheSportsDB', link: 'https://example.test',
      tiles: [{ label: 'League', value: 'Portuguese Primeira Liga' }],
      list: { label: 'Latest and next matches', items: [
        { title: 'Benfica 2–1 Porto', sub: 'Result · Portuguese Primeira Liga' },
        { title: 'Benfica vs Porto', sub: 'Next · Portuguese Primeira Liga' },
      ] },
    },
  };
  const page = await render(country);
  assert.match(page, /<h1>Norway<\/h1><p data-no-i18n>country in Northern Europe<\/p>/);
  assert.match(page, /<h2 data-i18n-country>Is Norway searched more\?<\/h2>/);
  assert.match(page, /<h2 data-i18n-country>Where do people search for Norway\?<\/h2>/);
  assert.match(page, /<p class="lps-sub" data-i18n-country>The latest headlines that name Norway/);
  assert.doesNotMatch(await render({ ...country, cat: 'brand' }), /data-i18n-country/);
  const matches = await render(club);
  assert.match(matches, /<b data-no-i18n>Benfica 2–1 Porto<\/b><span>Result<span data-no-i18n> · Portuguese Primeira Liga<\/span><\/span>/);
  assert.match(matches, /<b data-no-i18n>Benfica vs Porto<\/b><span>Next<span data-no-i18n> · Portuguese Primeira Liga<\/span><\/span>/);
});
