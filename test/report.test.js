const test = require('node:test');
const assert = require('node:assert/strict');
const report = require('../lib/report');
const { createHandler } = require('../api/report');
const ideas = require('../scripts/report-ideas-routine');

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_KEY: 'secret' };
const NOW = new Date('2026-11-20T12:00:00Z');
let ipSeq = 0;
function mockRes() {
  const res = { statusCode: 0, headers: {}, body: undefined };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  res.setHeader = (k, v) => { res.headers[k] = v; };
  return res;
}
const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
const WIKI = [
  { day: '2026-11-19', project: 'pt.wikipedia', article: 'Lula', views_ceil: 900 },
  { day: '2026-11-01', project: 'pt.wikipedia', article: 'Lula', views_ceil: 800 },
  { day: '2026-11-18', project: 'pt.wikipedia', article: 'Halloween', views_ceil: 500 },
  { day: '2026-11-18', project: 'pt.wikipedia', article: 'Wikipédia:Página_principal', views_ceil: 9e6 },
  { day: '2026-11-18', project: 'pt.wikipedia', article: 'Main_Page', views_ceil: 9e6 },
  { day: '2026-11-18', project: 'pt.wikipedia', article: 'XVideos', views_ceil: 9e6 },
];
const PAIRS = [{ actor1_cc: 'BR', actor2_cc: 'PT', articles: 7 }, { actor1_cc: 'US', actor2_cc: 'BR', articles: 9 }, { actor1_cc: 'PT', actor2_cc: 'ES', articles: 3 }];
// Fake Supabase: wiki/gdelt rows for any country, nothing else.
function db(extra = {}) {
  const seen = [];
  const fetchDb = async (url) => {
    seen.push(url);
    if (url.includes('wiki_top_daily')) return json(url.includes('offset=0') ? WIKI : []);
    if (url.includes('gdelt_country_daily')) return json(url.includes('offset=0') ? [{ root_code: '04', articles: 60 }, { root_code: '19', articles: 40 }] : []);
    if (url.includes('gdelt_pairs_daily')) {
      const cc = url.match(/actor1_cc\.eq\.([A-Z]{2})/)[1];
      return json(url.includes('offset=0') ? PAIRS.filter((r) => r.actor1_cc === cc || r.actor2_cc === cc) : []);
    }
    if (url.includes('report_insights')) return json([{ ideas: [{ title: 'T', idea: 'I', based_on: 'B' }], generated_at: '2026-11-17T05:17:00Z' }]);
    return json([]);
  };
  return Object.assign(async (url, init) => (extra.route && (await extra.route(url, init))) || fetchDb(url), { seen });
}

test('parseCountries keeps up to 2 known countries, isSample is order-free', () => {
  assert.deepEqual(report.parseCountries('br, pt,XX,US'), ['BR', 'PT']);
  assert.deepEqual(report.parseCountries(''), []);
  assert.ok(report.isSample(['PT', 'BR']));
  assert.ok(!report.isSample(['BR']));
});

test('newsFocus and partners turn GDELT counts into shares and other countries', () => {
  assert.deepEqual(report.newsFocus([{ root_code: '04', articles: 60 }, { root_code: '19', articles: 40 }]),
    { articles: 100, cooperation_pct: 60, topics: [{ topic: 'Talks and meetings', pct: 60 }, { topic: 'Fighting', pct: 40 }] });
  assert.deepEqual(report.partners([{ actor1_cc: 'BR', actor2_cc: 'PT', articles: 7 }, { actor1_cc: 'US', actor2_cc: 'BR', articles: 9 }], 'BR'),
    [{ country: 'US', articles: 9 }, { country: 'PT', articles: 7 }]);
});

test('a comparison report uses open data only and adds what both countries share', async () => {
  const f = db();
  const out = await report.buildReport(report.rest(env, f), ['BR', 'PT'], NOW);
  assert.equal(out.countries.length, 2);
  assert.equal(out.shared.articles_together, 7);
  assert.equal(out.countries[0].ideas[0].title, 'T');
  assert.ok(!('all_partners' in out.countries[0]));
  assert.ok(f.seen.every((u) => /wiki_top_daily|gdelt_|report_insights|trends_daily|holidays|report_snapshots|news_coverage_monthly|news_archive|github_ai_builders_monthly/.test(u)), 'no YouTube tables, only the news archive');
  assert.deepEqual(out.countries[0].searches, { top: [], days: 0 });
  assert.deepEqual(out.countries[0].holidays, []);
});

test('GET serves only the Brazil vs Portugal sample', async () => {
  const handler = createHandler({ env, fetch: db(), now: () => NOW.getTime() });
  let res = mockRes();
  await handler({ method: 'GET', query: { country: 'US' }, headers: {} }, res);
  assert.equal(res.statusCode, 403);
  res = mockRes();
  await handler({ method: 'GET', query: { country: 'PT', compare: 'BR' }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.sample, true);
});

test('ideas routine sends only open data to Gemini and saves cleaned ideas', async () => {
  const prompts = [];
  const saved = [];
  const f = db({ route: async (url, init) => (url.includes('report_insights?on_conflict') ? (saved.push(JSON.parse(init.body)), json(null, 201)) : null) });
  const out = await ideas.run({ ...env, GEMINI_API_KEY: 'g' }, {
    fetch: f, log: () => {}, countries: ['BR'],
    ask: async (p) => { prompts.push(p); return [1, 2, 3, 4, 5, 6].map((n) => ({ title: `Idea ${n}`, idea: 'Do it', based_on: 'Lula' })); },
  });
  assert.deepEqual(out.done, ['BR']);
  assert.equal(saved[0].ideas.length, 3);
  assert.doesNotMatch(prompts[0], /wikipedia/i);
  assert.doesNotMatch(prompts[0], /youtube/i);
});

test('ideas routine fails the job when most countries fail', async () => {
  await assert.rejects(ideas.run({ ...env, GEMINI_API_KEY: 'g' }, { fetch: db(), log: () => {}, countries: ['BR'], ask: async () => [] }), /Most countries failed/);
});

// Fake Gumroad License API.
const GKEY = 'A1B2C3D4-E5F60718-9ABCDEF0-1234ABCD';
const genv = { GUMROAD_PRODUCT_ID: 'gp==', REPORT_TOKEN_SECRET: 'test-secret' };
function groute(state, calls = []) {
  return async (url, init) => {
    if (!url.startsWith('https://api.gumroad.com/')) return null;
    const p = Object.fromEntries(new URLSearchParams(init.body));
    calls.push(p);
    if (p.license_key !== GKEY || p.product_id !== 'gp==') return json({ success: false, message: 'That license does not exist for the provided product.' }, 404);
    if (p.increment_uses_count === 'true') state.uses = (state.uses || 0) + 1;
    return json({ success: true, uses: state.uses || 0, purchase: { email: 'buyer@example.com', refunded: !!state.refunded, disputed: false, chargebacked: false } });
  };
}
async function gpost(state, body, envOver = {}) {
  const calls = [];
  const handler = createHandler({ env: { ...env, ...genv, ...envOver }, fetch: db({ route: groute(state, calls) }), now: () => NOW.getTime() });
  const res = mockRes();
  await handler({ method: 'POST', body, headers: { 'x-forwarded-for': `10.2.0.${++ipSeq}` } }, res);
  return { res, calls };
}

test('a paid report is saved as a dated snapshot, once per day', async () => {
  const saved = [];
  const route = groute({});
  const history = Array.from({ length: 24 }, (_, i) => ({
    day: new Date(Date.UTC(2024, 10 + i, 1)).toISOString().slice(0, 10),
    articles: i + 12,
  }));
  const handler = createHandler({ env: { ...env, ...genv }, now: () => NOW.getTime(), fetch: db({ route: async (url, init) => {
    if (url.includes('gdelt_country_daily?select=day,articles&')) return json([...history, { day: '2026-10-30', articles: 7 }, { day: '2026-11-01', articles: 2 }]);
    if (url.includes('trends_daily?') && !url.includes('day=gte.')) return json([{ day: '2026-10-31', query: 'Restricted query', traffic: 500 }]);
    if (url.includes('news_archive?')) return json([{ country_code: 'BR', first_seen: '2026-10-31', last_seen: '2026-10-31', title_en: 'Restricted headline', link: 'https://example.test/story' }]);
    if (url.includes('report_snapshots')) { saved.push({ url, row: JSON.parse(init.body)[0], prefer: init.headers.Prefer }); return json(null, 201); }
    return route(url, init);
  } }) });
  const res = mockRes();
  await handler({ method: 'POST', body: { key: GKEY, countries: 'BR,PT' }, headers: { 'x-forwarded-for': '10.9.0.1' } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(saved.length, 1);
  assert.match(saved[0].url, /on_conflict=day,kind,subjects/);
  assert.match(saved[0].prefer, /ignore-duplicates/);
  assert.deepEqual([saved[0].row.day, saved[0].row.kind, saved[0].row.subjects], [NOW.toISOString().slice(0, 10), 'country', 'BR,PT']);
  assert.deepEqual(saved[0].row.body.countries.map((c) => c.country), ['BR', 'PT']);
  const country = res.body.countries[0];
  assert.deepEqual(country.through_time.at(-2), { month: '2026-10', news_articles: 42 });
  assert.equal(saved[0].row.body.countries[0].through_time.at(-2).searches[0].query, 'Restricted query');
  assert.equal(saved[0].row.body.countries[0].through_time.at(-2).top_story.title, 'Restricted headline');
  assert.equal(country.coverage_projection.unit, 'articles');
  assert.deepEqual(country.coverage_projection.history.at(-1), { date: '2026-10-01', value: 42 });
  assert.deepEqual(country.coverage_projection.forecast[0], { date: '2026-11-01', value: 18, low: 12, high: 24 });
});

test('Gumroad key: first visit picks countries once, then a signed instance reopens them', async () => {
  const state = {};
  let { res } = await gpost(state, { key: GKEY });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.need_countries, true);
  ({ res } = await gpost(state, { key: GKEY, countries: 'BR,PT' }));
  assert.equal(res.statusCode, 200);
  assert.equal(state.uses, 1);
  assert.match(res.body.instance_id, /^g-BR-PT-[0-9a-f]{32}$/);
  assert.deepEqual(res.body.countries.map((c) => c.country), ['BR', 'PT']);
  assert.ok(res.body.countries.every((c) => Array.isArray(c.coverage_projection.forecast) && !('searches' in c)));
  assert.ok(!JSON.stringify(res.body).includes('buyer@example.com'));
  const inst = res.body.instance_id;
  let calls;
  ({ res, calls } = await gpost(state, { key: GKEY, instance: inst, countries: 'US' }));
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.countries.map((c) => c.country), ['BR', 'PT']);
  assert.ok(calls.every((c) => c.increment_uses_count === 'false'));
  assert.equal(state.uses, 1);
});

test('Gumroad key: forged instance, used key elsewhere, unknown and refunded keys are refused', async () => {
  const state = { uses: 1 };
  assert.equal((await gpost(state, { key: GKEY, instance: `g-US-${'0'.repeat(32)}`, countries: 'US' })).res.statusCode, 409);
  assert.equal((await gpost(state, { key: GKEY, countries: 'US' })).res.statusCode, 409);
  assert.equal((await gpost({}, { key: 'ZZZZZZZZ-ZZZZZZZZ' })).res.statusCode, 404);
  assert.equal((await gpost({ refunded: true }, { key: GKEY })).res.statusCode, 403);
  assert.equal((await gpost({}, { key: 'x' })).res.statusCode, 400);
  assert.equal((await gpost({}, { key: GKEY }, { GUMROAD_PRODUCT_ID: '' })).res.statusCode, 503);
});

// Fake Google Trends for artist and company reports.
const entity = require('../lib/entity-report');
const TOPICS = { anitta: [{ mid: '/g/11f10lszn1', title: 'Anitta', type: 'Singer' }], ludmilla: [{ mid: '/m/0ludm', title: 'Ludmilla', type: 'Singer' }] };
const gtext = (body) => ({ ok: true, status: 200, text: async () => `)]}'\n${JSON.stringify(body)}`, json: async () => body });
function trendsRoute(url) {
  if (!url.startsWith('https://trends.google.com/')) return null;
  const req = () => JSON.parse(new URL(url).searchParams.get('req'));
  if (url.includes('/api/autocomplete/')) return gtext({ default: { topics: TOPICS[decodeURIComponent(url.split('/api/autocomplete/')[1].split('?')[0]).toLowerCase().split(' ')[0]] || [] } });
  if (url.includes('/api/explore?')) return gtext({ widgets: [{ id: 'TIMESERIES', token: 't', request: { n: req().comparisonItem.length } }, { id: 'GEO_MAP', token: 'g', request: {} }] });
  if (url.includes('/widgetdata/multiline')) {
    const { n } = req();
    return gtext({ default: { timelineData: Array.from({ length: 60 }, (_, i) => ({ time: String(Date.UTC(2025, 8, 21) / 1000 + i * 7 * 86400), value: Array.from({ length: n }, (_, k) => (k ? 20 : 40) + (i >= 56 ? 10 : 0)) })) } });
  }
  if (url.includes('/widgetdata/comparedgeo')) return gtext({ default: { geoMapData: [{ geoCode: 'BR', geoName: 'Brazil', value: [100] }, { geoCode: 'PT', geoName: 'Portugal', value: [40] }] } });
  return gtext({});
}

test('a report pack has three persistent slots, including across browsers and concurrent redemption', async () => {
  const slots = [];
  let refunded = false;
  const fetch = db({ route: async (url, init) => {
    if (url.startsWith('https://api.gumroad.com/')) {
      const p = new URLSearchParams(init.body);
      if (p.get('product_id') !== 'pack==' || p.get('license_key') !== GKEY) return json({ success: false }, 404);
      assert.equal(p.get('increment_uses_count'), 'false');
      return json({ success: true, purchase: { sale_id: 'sale-1', refunded } });
    }
    if (url.includes('/report_pack_slots')) {
      if (init.method !== 'POST') return json(slots.slice());
      const row = JSON.parse(init.body);
      assert.match(row.license_digest, /^[a-f0-9]{64}$/);
      assert.ok(!init.body.includes(GKEY));
      assert.equal(init.headers.Prefer, 'resolution=ignore-duplicates,return=representation');
      if (slots.some((saved) => saved.slot === row.slot)) return json([], 201);
      slots.push(row);
      return json([row], 201);
    }
    return trendsRoute(url);
  } });
  const post = async (body) => {
    const handler = createHandler({ env: { ...env, ...genv, GUMROAD_REPORT_PACK_PRODUCT_ID: 'pack==' }, fetch, now: () => NOW.getTime() });
    const res = mockRes();
    await handler({ method: 'POST', body: { key: GKEY, ...body }, headers: { 'x-forwarded-for': `10.5.0.${++ipSeq}` } }, res);
    return res;
  };
  assert.deepEqual((await post({})).body.pack_slots, []);
  assert.equal((await post({ slot: 1, report_type: 'country' })).body.need_countries, true);
  const race = await Promise.all(['BR', 'PT'].map((countries) => post({ slot: 1, report_type: 'country', countries })));
  assert.deepEqual(race.map((r) => r.statusCode).sort(), [200, 409]);
  assert.equal(race.find((r) => r.statusCode === 200).body.instance_id, 'p-1');
  const saved = slots[0].selection[0];
  assert.equal((await post({ instance: 'p-1', countries: 'US' })).body.countries[0].country, saved);
  assert.equal((await post({ slot: 2, report_type: 'artist', choice: { subject: 'Anitta' } })).body.confirm.title, 'Anitta');
  assert.equal((await post({ slot: 2, report_type: 'artist', choice: { subject: 'Anitta', confirm: true } })).body.subject.title, 'Anitta');
  assert.equal((await post({ slot: 3, report_type: 'country', countries: 'US' })).body.instance_id, 'p-3');
  assert.equal((await post({ slot: 4, report_type: 'country', countries: 'US' })).body.pack_slots.length, 3);
  assert.equal((await post({ slot: 2, report_type: 'country', countries: 'PT' })).body.subject.title, 'Anitta');
  refunded = true;
  assert.equal((await post({ instance: 'p-1' })).statusCode, 403);
});

test('parseChoice keeps a subject and up to 3 different peers', () => {
  assert.deepEqual(entity.parseChoice({ subject: ' Nike,_Inc. ', peers: ['Adidas', 'Nike, Inc.', 'Puma', 'Asics', 'Fila'] }), { subject: 'Nike, Inc.', peers: ['Adidas', 'Puma', 'Asics'] });
  assert.equal(entity.parseChoice({ subject: '' }), null);
  assert.equal(entity.parseChoice('x'), null);
});

test('artist sample: Google searches, no Wikipedia and no YouTube', async () => {
  const f = db({ route: async (url) => trendsRoute(url) });
  const handler = createHandler({ env, fetch: f, now: () => NOW.getTime() });
  const res = mockRes();
  await handler({ method: 'GET', query: { type: 'artist' }, headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.sample, true);
  assert.equal(res.body.subject.title, 'Anitta');
  assert.equal(res.body.subject.now, 50);
  assert.equal(res.body.subject.change_pct, 25);
  assert.equal(res.body.world[0].code, 'BR');
  assert.ok(f.seen.every((u) => !/youtube|wikipedia|wikimedia/i.test(u)));
});

test('Gumroad artist key: picks the artist once, then a signed instance reopens it', async () => {
  const state = {};
  const aenv = { GUMROAD_ARTIST_PRODUCT_ID: 'ga==' };
  const route = async (url, init) => {
    const w = trendsRoute(url);
    if (w) return w;
    if (!url.startsWith('https://api.gumroad.com/')) return null;
    const p = Object.fromEntries(new URLSearchParams(init.body));
    if (p.license_key !== GKEY || p.product_id !== 'ga==') return json({ success: false }, 404);
    if (p.increment_uses_count === 'true') state.uses = (state.uses || 0) + 1;
    return json({ success: true, uses: state.uses || 0, purchase: { email: 'buyer@example.com' } });
  };
  const call = async (body) => {
    const handler = createHandler({ env: { ...env, ...genv, ...aenv }, fetch: db({ route }), now: () => NOW.getTime() });
    const res = mockRes();
    await handler({ method: 'POST', body, headers: { 'x-forwarded-for': `10.3.0.${++ipSeq}` } }, res);
    return res;
  };
  let res = await call({ key: GKEY });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.need_choice, 'artist');
  res = await call({ key: GKEY, choice: { subject: 'Nobody Here' } });
  assert.equal(res.statusCode, 404);
  assert.equal(state.uses, undefined, 'a wrong name does not use up the key');
  res = await call({ key: GKEY, choice: { subject: 'Anitta', peers: ['Ludmilla'] } });
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.confirm.title, 'Anitta', 'a typed name is confirmed before the key is used');
  assert.equal(state.uses, undefined);
  res = await call({ key: GKEY, choice: { subject: 'anitta', peers: ['Nobody Here', 'ludmilla'], confirm: true } });
  assert.equal(res.statusCode, 200);
  assert.equal(state.uses, 1);
  assert.match(res.body.instance_id, /^g-a\.[A-Za-z0-9_-]+\.[0-9a-f]{32}$/);
  assert.equal(res.body.peers_chosen, true);
  assert.deepEqual(res.body.subject, { title: 'anitta' });
  assert.deepEqual(res.body.peers, [{ title: 'ludmilla' }]);
  assert.ok(!('searches' in res.body));
  assert.ok(!('youtube_yearly' in res.body));
  assert.ok(!('share_pct' in res.body.subject));
  assert.ok(!JSON.stringify(res.body).includes('buyer@example.com'));
  const inst = res.body.instance_id;
  res = await call({ key: GKEY, instance: inst, choice: { subject: 'Someone Else' } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.subject.title, 'anitta');
  assert.deepEqual(res.body.peers, [{ title: 'ludmilla' }]);
  assert.equal(state.uses, 1);
  res = await call({ key: GKEY, instance: inst.replace(/.$/, (c) => (c === '0' ? '1' : '0')) });
  assert.equal(res.statusCode, 409);
});

test('country report adds World Bank GDP by year when available', async () => {
  const wb = (id, cc, date, value) => ({ indicator: { id }, country: { id: cc }, date, value });
  const rows = ['2021', '2022', '2023', '2024'].flatMap((y, i) => [wb('NY.GDP.MKTP.CD', 'BR', y, 1e12 + i * 1e11), wb('NY.GDP.PCAP.CD', 'BR', y, 9000 + i * 100), wb('NY.GDP.MKTP.KD.ZG', 'BR', y, i ? 2.345 : null)]);
  const f = db({ route: async (url) => (url.startsWith('https://api.worldbank.org/') ? json([{}, rows]) : null) });
  const out = await report.buildReport(report.rest(env, f), ['BR', 'PT'], NOW, { fetchImpl: f });
  const br = out.countries.find((c) => c.country === 'BR');
  assert.deepEqual(br.gdp.map((g) => g.year), [2021, 2022, 2023, 2024]);
  assert.deepEqual(br.gdp[3], { year: 2024, usd: 1.3e12, per_person: 9300, growth_pct: 2.3 });
  assert.equal(br.gdp[0].growth_pct, undefined);
  assert.equal(out.countries.find((c) => c.country === 'PT').gdp, undefined);
});

test('company report ranks the subject in its narrowest shared Wikipedia category', async () => {
  const brands = ['Adidas', 'Puma (brand)', 'Asics', 'Reebok', 'Fila (company)'];
  const route = async (url) => {
    if (url.startsWith('https://wikimedia.org/api/rest_v1/metrics/pageviews/')) {
      const title = decodeURIComponent(url.split('/user/')[1].split('/')[0]).replace(/_/g, ' ');
      const base = title === 'Nike, Inc.' ? 500 : 100 - brands.indexOf(title) * 10;
      return json({ items: Array.from({ length: 60 }, (_, i) => ({ timestamp: `${new Date(Date.UTC(2026, 8, 21) + i * 864e5).toISOString().slice(0, 10).replace(/-/g, '')}00`, views: base })) });
    }
    if (!url.startsWith('https://en.wikipedia.org/w/api.php')) return null;
    const q = Object.fromEntries(new URL(url).searchParams);
    if (q.list === 'search') return json({ query: { search: brands.map((title) => ({ title })) } });
    if (q.prop === 'categories' && q.clcategories) return json({ query: { pages: q.titles.split('|').map((title) => ({ title, categories: [{ title: 'Category:Athletic shoe brands' }, { title: 'Category:Shoe brands' }] })) } });
    if (q.prop === 'categories') return json({ query: { pages: [{ title: q.titles, categories: ['1964 establishments in Oregon', 'Athletic shoe brands', 'Shoe brands', 'Nike brands'].map((c) => ({ title: `Category:${c}` })) }] } });
    if (q.prop === 'categoryinfo') return json({ query: { pages: [{ title: 'Category:Athletic shoe brands', categoryinfo: { pages: 81 } }, { title: 'Category:Shoe brands', categoryinfo: { pages: 210 } }] } });
    if (q.generator === 'categorymembers') return json({ query: { pages: [{ title: 'Nike, Inc.', description: 'American athletic equipment company', length: 9e4 }, ...brands.map((title, i) => ({ title, description: 'sportswear brand', length: 5e4 - i })), { title: 'Air Jordan', description: 'Basketball shoe line', length: 6e4 }] } });
    if (q.prop === 'langlinks') return json({ query: { pages: [{ title: q.titles, langlinks: q.titles.startsWith('Category:') ? [{ lang: 'pt', title: 'Categoria:Marcas de calçado esportivo' }] : [] }] } });
    if (q.prop === 'revisions') return json({ query: { pages: [{ revisions: [] }] } });
    return json({ query: { pages: q.titles.split('|').map((title) => ({ title, description: 'American athletic equipment company' })) } });
  };
  const body = await entity.buildEntityReport(null, 'company', { subject: 'Nike, Inc.', peers: [] }, { fetchImpl: route, now: NOW });
  assert.equal(body.field.name, 'Athletic shoe brands');
  assert.equal(body.field.names.pt, 'Marcas de calçado esportivo');
  assert.equal(body.field.rank, 1);
  assert.equal(body.field.compared, 6);
  assert.equal(typeof body.subject.yoy_pct, 'number');
  assert.ok(body.peers.every((p) => 'year_ago' in p));
  assert.ok(!body.field.ranked.some((p) => p.title === 'Air Jordan'));
  assert.deepEqual(body.peers.map((p) => p.title), ['Adidas', 'Puma (brand)', 'Asics']);
});

test('searches adds up Google Trends traffic and trending days per search', () => {
  const s = report.searches([{ day: '2026-11-05', query: 'Flamengo', traffic: 500 }, { day: '2026-11-06', query: 'flamengo', traffic: 2000 }, { day: '2026-11-06', query: 'Enem', traffic: 1000 }]);
  assert.deepEqual(s.top, [{ query: 'Flamengo', days: 2, traffic: 2500 }, { query: 'Enem', days: 1, traffic: 1000 }]);
  assert.equal(s.days, 2);
});

test('typed names resolve to the right page: "Nike" -> Nike, Inc.; "Apple" as a company -> Apple Inc.', async () => {
  const pagesFor = { Nike: { title: 'Nike', description: 'Topics referred to by the same term', pageprops: { disambiguation: '' } }, Apple: { title: 'Apple', description: 'Edible fruit' }, Shakira: { title: 'Shakira', description: 'Colombian singer-songwriter' } };
  const results = {
    Nike: [{ title: 'Nike (mythology)', description: 'Greek goddess of victory' }, { title: 'Nike, Inc.', description: 'American athletic footwear and apparel company' }, { title: 'Nike', description: 'Topics referred to by the same term', pageprops: {} }],
    Apple: [{ title: 'Apple', description: 'Edible fruit' }, { title: 'Apple Inc.', description: 'American multinational technology company' }, { title: 'List of apple cultivars', description: '' }],
    Shakira: [{ title: 'Shakira', description: 'Colombian singer-songwriter' }, { title: 'Shakira discography', description: '' }],
  };
  const fetchImpl = async (url) => {
    const q = Object.fromEntries(new URL(url).searchParams);
    const body = q.generator === 'search' ? { query: { pages: results[q.gsrsearch].map((p, i) => ({ ...p, index: i + 1 })) } } : { query: { pages: [pagesFor[q.titles]] } };
    return { ok: true, status: 200, json: async () => body };
  };
  const nike = await entity.resolveSubject('company', 'Nike', { fetchImpl });
  assert.equal(nike.page.title, 'Nike, Inc.');
  assert.ok(!nike.options.some((o) => o.title === 'Nike' || o.title === 'Nike, Inc.'));
  const apple = await entity.resolveSubject('company', 'Apple', { fetchImpl });
  assert.equal(apple.page.title, 'Apple Inc.');
  assert.deepEqual(apple.options.map((o) => o.title), ['Apple']);
  const shakira = await entity.resolveSubject('artist', 'Shakira', { fetchImpl });
  assert.equal(shakira.page.title, 'Shakira');
});

// Fake Wikipedia -> Wikidata (SEC CIK, stock exchange) -> SEC EDGAR for the company business section.
function secRoute(url) {
  const u = new URL(url);
  const q = Object.fromEntries(u.searchParams);
  if (u.host === 'en.wikipedia.org') return json({ query: { pages: [{ title: q.titles, pageprops: q.titles === 'Nike, Inc.' ? { wikibase_item: 'Q483915' } : { wikibase_item: 'Q147662' } }] } });
  if (u.host === 'www.wikidata.org' && q.action === 'wbgetclaims') {
    if (q.entity !== 'Q483915') return json({ claims: {} });
    if (q.property === 'P5531') return json({ claims: { P5531: [{ rank: 'normal', mainsnak: { datavalue: { value: '0000320187' } } }] } });
    return json({ claims: { P414: [{ rank: 'normal', mainsnak: { datavalue: { value: { id: 'Q13677' } } }, qualifiers: { P249: [{ datavalue: { value: 'NKE' } }] } }] } });
  }
  if (u.host === 'www.wikidata.org') return json({ entities: { Q13677: { labels: { en: { value: 'New York Stock Exchange' } } } } });
  if (u.host === 'data.sec.gov') {
    const c = u.pathname.split('/').pop().replace('.json', '');
    const fy = (y, val, form = '10-K') => ({ start: `${y - 1}-06-01`, end: `${y}-05-31`, val, form, filed: `${y}-07-20` });
    if (c === 'SalesRevenueNet') return json({ units: { USD: [fy(2015, 30e9), fy(2016, 32e9)] } });
    if (c === 'RevenueFromContractWithCustomerExcludingAssessedTax') return json({ units: { USD: [fy(2017, 34e9), fy(2018, 36e9), { ...fy(2018, 9e9), start: '2018-03-01' }, fy(2019, 39e9, '10-Q')] } });
    if (c === 'NetIncomeLoss') return json({ units: { USD: [fy(2016, 3.8e9), fy(2017, 4.2e9), fy(2018, -1e9)] } });
    return json({}, 404);
  }
  return json({}, 404);
}

test('company business: yearly SEC sales and profit from the SEC number, none without one', async () => {
  const get = async (url) => { const r = secRoute(url); return r.status === 404 ? null : r.json(); };
  const nike = await entity.business(get, { cik: '320187', listings: [{ exchange: 'New York Stock Exchange', ticker: 'NKE' }] });
  assert.equal(nike.ticker, 'NKE');
  assert.equal(nike.exchange, 'New York Stock Exchange');
  assert.deepEqual(nike.years, [{ year: 2015, revenue: 30e9, profit: null }, { year: 2016, revenue: 32e9, profit: 3.8e9 }, { year: 2017, revenue: 34e9, profit: 4.2e9 }, { year: 2018, revenue: 36e9, profit: -1e9 }]);
  assert.equal(await entity.business(get, null), null);
});

test('company business: Like Polling\'s saved history comes before the live SEC', async () => {
  const seen = [];
  const get = async (url) => { seen.push(url); const r = secRoute(url); return r.status === 404 ? null : r.json(); };
  const rest = async (path) => (path.startsWith('company_financials') && path.includes('cik=eq.320187') && path.includes('offset=0') ? [{ year: 2026, revenue: 46e9, profit: 3e9 }, { year: 2025, revenue: 46e9, profit: null }, { year: 2024, revenue: 51e9, profit: 5e9 }] : []);
  const nike = await entity.business(get, { cik: '320187', listings: [] }, rest);
  assert.deepEqual(nike.years.map((y) => y.year), [2024, 2025, 2026]);
  assert.equal(nike.years[1].profit, null);
  assert.ok(!seen.some((u) => u.includes('data.sec.gov')));
});

test('people reports: sponsors come from the Wikipedia infobox, with links where the page links them', async () => {
  const wikitext = "{{Infobox surfer\n| name = John John Florence\n| sponsors = Florence, Machu Picchu Energy, VEIA Supplies<ref>x</ref>, [[Yeti Holdings|Yeti]] and Pyzel surfboards\n| website = x\n}}";
  const get = async (url) => (new URL(url).searchParams.get('action') === 'parse' ? { parse: { wikitext } } : null);
  const list = await entity.sponsorsOf(get, 'John John Florence');
  assert.deepEqual(list.map((x) => x.name), ['Florence', 'Machu Picchu Energy', 'VEIA Supplies', 'Yeti', 'Pyzel surfboards']);
  assert.equal(list[3].link, 'https://en.wikipedia.org/wiki/Yeti_Holdings');
  assert.deepEqual(await entity.sponsorsOf(async () => ({ parse: { wikitext: '{{Infobox person\n| name = X\n}}' } }), 'X'), []);
});

test('company business: no SEC number on Wikidata -> the same name in the saved SEC list', async () => {
  const rest = async () => [{ cik: 1341766, name: 'Celsius Holdings, Inc.' }, { cik: 9, name: 'Celsius Coffee Co' }];
  assert.equal(await entity.cikByName(rest, 'Celsius Holdings'), '1341766');
  assert.equal(await entity.cikByName(async () => [{ cik: 317540, name: 'COCA-COLA CONSOLIDATED, INC.' }], 'Coca-Cola'), null);
});

test('throughTime groups searches and news coverage by month', () => {
  const { throughTime } = require('../lib/report');
  const out = throughTime([{ day: '2026-10-25', query: 'q', traffic: 100 }, { day: '2026-11-03', query: 'r', traffic: 50 }],
    [{ day: '2026-10-27', articles: 7 }, { day: '2026-10-28', articles: 3 }]);
  assert.deepEqual(out.map((m) => m.month), ['2026-10', '2026-11']);
  assert.equal(out[0].news_articles, 10);
  assert.equal(out[0].searches[0].query, 'q');
  assert.equal(out[1].searches[0].query, 'r');
});

test('sinceLast lists new and dropped searches against the earlier snapshot', () => {
  const { sinceLast } = require('../lib/report');
  const now = { searches: { top: [{ query: 'x' }, { query: 'y' }] } };
  const prev = { searches: { top: [{ query: 'X' }, { query: 'z' }] } };
  assert.deepEqual(sinceLast(now, prev, '2026-11-14'), { day: '2026-11-14', new_searches: ['y'], gone_searches: ['z'] });
  assert.equal(sinceLast(now, now, '2026-11-14').same, true);
  assert.equal(sinceLast(now, null, null), null);
});

test('topStories keeps, per country and month, the #1 story that stayed longest', () => {
  const { topStories } = require('../lib/report');
  const out = topStories([
    { country_code: 'BR', first_seen: '2026-10-02T00:00:00Z', last_seen: '2026-10-02T03:00:00Z', title_en: 'Short', link: 'a' },
    { country_code: 'BR', first_seen: '2026-10-05T00:00:00Z', last_seen: '2026-10-06T00:00:00Z', title_en: 'Long', title_tr: { pt: 'Longa' }, link: 'b' },
    { country_code: 'BR', first_seen: '2026-11-01T00:00:00Z', last_seen: '2026-11-01T01:00:00Z', title_en: 'Nov', link: 'c' },
    { country_code: 'PT', first_seen: '2026-10-01T00:00:00Z', last_seen: '2026-10-01T01:00:00Z', title_en: '', link: 'd' },
  ]);
  assert.equal(out.BR['2026-10'].title, 'Long');
  assert.deepEqual(out.BR['2026-10'].title_tr, { pt: 'Longa' });
  assert.equal(out.BR['2026-11'].title, 'Nov');
  assert.equal(out.PT, undefined);
});

test('youtubeYearly matches the company to its fashion channel and averages views per video', async () => {
  const { youtubeYearly } = require('../lib/entity-report');
  const rows = [
    { name: 'Dior', year: 2024, videos: 10, views: 1000 },
    { name: 'Dior', year: 2025, videos: 4, views: 1000 },
    { name: 'Gucci', year: 2025, videos: 1, views: 5 },
  ];
  const rest = async () => rows;
  assert.deepEqual(await youtubeYearly(rest, 'Dior (company)', NOW), [{ year: 2024, avg_views: 100 }, { year: 2025, avg_views: 250 }]);
  assert.equal(await youtubeYearly(rest, 'Gucci', NOW), null);
  assert.equal(await youtubeYearly(rest, 'Nike, Inc.', NOW), null);
});
