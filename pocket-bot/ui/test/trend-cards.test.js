const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {normalizeRowToDocument} = require('../../../lib/pocket-brain-export.js');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const load = globals => {
  const sandbox = vm.createContext(globals);
  vm.runInContext(read('native.js'), sandbox);
  return sandbox;
};

test('consumer and creator trend questions route to public data; writing requests do not', () => {
  const sandbox = load({});
  for (const [text, query, domain, country] of [
    ['gaming trends in Brazil', 'youtube trending Gaming', 'rankings', 'BR'],
    ['music charts in Germany', 'youtube music', 'rankings', 'DE'],
    ['consumer demand in Japan', 'YouTube Trending', 'rankings', 'JP'],
    ['tech trends', 'github', 'github_ai'],
    ['top technology trends on YouTube', 'YouTube technology', 'rankings'],
    ['macro stats for Brazil', 'Brazil GDP', 'world_bank'],
    ['economic data on unemployment in Brazil', 'Brazil Unemployment', 'world_bank'],
    ['economy data on population in Japan', 'Japan Population', 'world_bank']
  ]) {
    const route = sandbox.nativeBrainChatQuery(text);
    assert.deepEqual([route?.query, route?.domain, route?.country], [query, domain, country], text);
  }
  assert.deepEqual([...sandbox.nativeBrainChatQuery('economic data on unemployment and population in Brazil').queries],
    ['Brazil Unemployment', 'Brazil Population']);
  for (const text of ['Write a post about gaming trends', 'What should our music demand plan be?']) {
    assert.equal(sandbox.nativeBrainChatQuery(text), undefined, text);
  }
});

test('offline brain rows lead with a buyer takeaway and plain numbers, without raw codes', () => {
  const sandbox = load({});
  const video = normalizeRowToDocument('youtube_trending', {country_code: 'BR', rank: 1, video_id: 'abc',
    title: 'New game trailer', channel_title: 'Studio', category_id: 20, view_count: 1234567, like_count: 61728,
    published_at: '2026-01-01T00:00:00Z', fetched_at: '2026-01-02T00:00:00Z'});
  const docs = [video,
    normalizeRowToDocument('country_indicators', {country_code: 'BR', indicator: 'NY.GDP.MKTP.CD', year: 2024, value: 2185821610689}),
    normalizeRowToDocument('gdelt_country_daily', {day: '2026-01-01', country_code: 'BR', root_code: '04', events: 1500, articles: 9000}),
    normalizeRowToDocument('company_financials', {cik: 1, year: 2025, name: 'Acme', revenue: 1250000000, profit: -3000000}),
    normalizeRowToDocument('github_new_devs_weekly', {day: '2026-01-01', country_code: 'BR', accounts: 12345})];
  for (const doc of docs) {
    const shown = [sandbox.buyerTakeaway([doc]), ...sandbox.nativeBrainRow(doc)].join('\n');
    assert.match(shown, /^Takeaway: /);
    assert.doesNotMatch(shown, /NY\.GDP|Event code|View momentum|Title hook|youtube trending|gdelt country|2185821610689|1234567/);
  }
  assert.match(sandbox.buyerTakeaway([video]), /New game trailer.*Brazil, about 1\.2M views a day/);
  assert.deepEqual([...sandbox.nativeBrainRow(video)],
    ['New game trailer', 'Studio · Brazil · #1 · about 1.2M views a day · 5.0% of viewers liked it']);
  assert.match(sandbox.nativeBrainRow(docs[3])[1], /Revenue \$1\.3B · Profit −\$3M/);
  assert.equal(sandbox.buyerTakeaway([]), '');
});

test('offline trend results keep the requested market and chart', async () => {
  const video = (table, category_id, title) => normalizeRowToDocument(table, {country_code: 'BR', rank: 1,
    video_id: title, title, category_id, fetched_at: '2026-01-02T00:00:00Z'});
  const documents = [video('youtube_trending', 20, 'Game'), video('youtube_trending', 22, 'Gaming vlog'),
    video('youtube_music_chart', 10, 'Song')];
  const calls = [];
  const sandbox = load({pocketBridge: {brain_query: async args => {
    calls.push(args);
    return {available: true, documents};
  }}});
  for (const [text, titles] of [['gaming trends in Brazil', ['Game']], ['music trends in Brazil', ['Song']]]) {
    const result = await sandbox.queryNativeBrain(sandbox.nativeBrainChatQuery(text));
    assert.deepEqual([...result.documents].map(doc => doc.title), titles);
  }
  assert.deepEqual({...calls[0]}, {query: 'youtube trending Gaming', domain: 'rankings', country: 'BR'});
});

// Records written by brain_refresh.rs: no table label, category_id or video category.
const refreshed = (source_table, category, title) => ({source_table, title,
  country_code: category === 'Worldwide Trending' ? null : 'US', ref_date: '2026-01-02',
  body: `YouTube · ${category}\nRank 1\nMaker\nTopics: ${category}; ${title}\nTitle hook: ${title}`,
  metadata_json: JSON.stringify({rank: 1, video_id: title, category, hook: title})});

test('offline trend searches match refreshed records as well as exported ones', async () => {
  const exported = normalizeRowToDocument('youtube_trending', {country_code: 'US', rank: 2, video_id: 'x',
    title: 'National hit', category_id: 22, fetched_at: '2026-01-02T00:00:00Z'});
  const records = [exported, refreshed('youtube_trending', 'Trending', 'Gaming night'),
    refreshed('youtube_music_chart', 'Music', 'New song'),
    refreshed('youtube_worldwide', 'Worldwide Trending', 'World hit')];
  let bundle = records;
  // Same all-words rule as the FTS search in brain.rs.
  const words = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  const sandbox = load({pocketBridge: {brain_query: async ({query, country}) => ({available: true,
    documents: bundle.filter(doc => (!country || doc.country_code === country) &&
      words(query).every(word => words(doc.title + ' ' + doc.body).includes(word)))})}});
  const titles = async text => [...(await sandbox.queryNativeBrain(sandbox.nativeBrainChatQuery(text))).documents]
    .map(doc => doc.title);
  assert.deepEqual(await titles('gaming trends in US'), ['Gaming night']);
  assert.deepEqual(await titles('music trends in US'), ['New song']);
  assert.deepEqual(await titles('worldwide consumer trends'), ['World hit']);
  bundle = [exported];
  assert.deepEqual(await titles('global consumer trends'), ['National hit']);
});

test('live gaming and music questions use their own charts and open with a takeaway', async () => {
  const paths = [];
  const sandbox = load({
    navigator: {onLine: true}, curLang: 'en', AbortSignal,
    fetch: async url => {
      paths.push(url);
      const items = [{title: 'Top clip', channel_title: 'Maker', view_count: 2500000, views_per_day: 500000}];
      return {ok: true, json: async () => url.endsWith('gaming')
        ? {countries: {BR: [{title: 'Top game', channel_title: 'Player', view_count: 2500000}]}} : {items}};
    }
  });
  const ask = text => sandbox.webPublicDataReply(text, sandbox.webPublicDataQuery(text));
  assert.match(await ask('gaming trends in Brazil'),
    /^Takeaway: “Top game” tops YouTube gaming in BR, 2\.5M views so far\..*\n\n.*\n\n1\. Top game · Player · 2\.5M views$/s);
  assert.match(await ask('music trends in Brazil'), /^Takeaway: “Top clip” tops YouTube music in BR, about 500K views a day\./);
  assert.match(await ask('top YouTube music videos in Brazil'), /YouTube music in BR/);
  assert.deepEqual(paths, ['/api/v1/gaming', '/api/v1/music?country=BR', '/api/v1/music?country=BR']);
});

test('intake shares the full-height chat stream and the worker cache is refreshed', () => {
  assert.match(read('living-office.css'),
    /\.chat-card:is\(\[data-view=chat\], \[data-view=intake\]\) \.chat-stream \{[^}]*position: absolute;\s*inset: 0;/);
  assert.doesNotMatch(read('native.css'), /\[data-view=intake\] \.office-room/);
  assert.match(read('sw.js'), /pocket-bot-shell-/);
});

test('Pocket Bot formats current Like Polling headlines on web and from the native bridge', async () => {
  const requests = [];
  const data = {updated_at: '2026-12-31T12:00:00Z', items: [{title: 'Brazil story', source: 'Newsroom'}]};
  const sandbox = load({navigator: {onLine: true}, curLang: 'en', AbortSignal,
    fetch: async url => { requests.push(url); return Response.json(data); }});
  const query = 'Show me the latest news in Brazil';
  const args = sandbox.webPublicDataQuery(query);
  assert.equal(args.domain, 'news');
  assert.match(await sandbox.webPublicDataReply(query, args), /headlines · BR · 2026-12-31\n1\. Brazil story · Newsroom/);
  assert.match(await sandbox.webPublicDataReply(query, args, async ({endpoint}) => {
    requests.push(endpoint);
    return data;
  }), /Brazil story/);
  assert.deepEqual(requests, ['/api/v1/news?country=BR', '/api/v1/news?country=BR']);
  assert.doesNotMatch(await sandbox.webPublicDataReply(query, args, async () => ({})), /Brazil story/);
});
