const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const { createHandler } = require('../api/share-bars');
const { resolveGenres, musicShares } = require('../lib/share-bars');

test('homepage does not mount the video share bar or load its script', () => {
  const homepage = readFileSync(require.resolve('../index.html'), 'utf8');
  assert.doesNotMatch(homepage, /id=["'](?:share-bars|video-share-panel)["']/);
  assert.doesNotMatch(homepage, /src=["'][^"']*\/share-bars\.js\b/);
});

const json = (body, status = 200) => Response.json(body, { status });
function run(handler, country, method = 'GET') {
  const res = {
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; },
  };
  return handler({ method, query: { country } }, res);
}

test('returns video chart composition by count, including Unknown and not weighting by views', async () => {
  const handler = createHandler({ env: {}, fetch: async (url) => {
    assert.match(url, /youtube_trending\?select=category_id&country_code=eq\.BR&rank=lte\.50&order=rank&limit=50/);
    return json([{ category_id: '20' }, { category_id: '20' }, { category_id: '24' }, { category_id: null }]);
  } });
  const { code, body } = await run(handler, 'br');
  assert.equal(code, 200);
  assert.deepEqual(body, {
    country: 'BR',
    video: [{ label: 'Gaming', count: 2 }, { label: 'Entertainment', count: 1 }, { label: 'Unknown', count: 1 }],
  });
});

test('returns empty video chart for Russia, China and an empty snapshot', async () => {
  const calls = [];
  const handler = createHandler({ env: {}, fetch: async (url) => { calls.push(url); return json([]); } });
  for (const country of ['RU', 'CN', 'US']) {
    const result = await run(handler, country);
    assert.equal(result.code, 200);
    assert.deepEqual(result.body, { country, video: [] });
  }
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('country_code=eq.US'));
});

test('preview reads and caches 50 live video entries without updating a short snapshot', async () => {
  const youtube = [];
  const handler = createHandler({ env: { VERCEL_ENV: 'preview', YOUTUBE_API_KEY: 'test' }, fetch: async (url, options) => {
    assert.equal(options.method, undefined);
    const u = new URL(url);
    if (u.hostname !== 'www.googleapis.com') return json([{ category_id: '10' }]);
    youtube.push(u.searchParams);
    return json({ items: Array.from({ length: 50 }, () => ({ snippet: { channelTitle: 'Artist', categoryId: '10' } })) });
  } });
  for (let i = 0; i < 2; i++) {
    const { body } = await run(handler, 'BR');
    assert.deepEqual(body.video, [{ label: 'Music', count: 50 }]);
  }
  assert.equal(youtube.length, 1);
  assert.equal(youtube[0].get('maxResults'), '50');
  assert.equal(youtube[0].get('regionCode'), 'BR');
});

test('keeps the honest snapshot if preview lookup fails and does not request live charts in production', async () => {
  for (const env of ['preview', 'production']) {
    let calls = 0;
    const handler = createHandler({ env: { VERCEL_ENV: env, YOUTUBE_API_KEY: 'test' }, fetch: async (url) => {
      if (!url.startsWith('https://www.googleapis.com/')) return json([{ category_id: '10' }]);
      calls++;
      return json({}, 403);
    } });
    const { body } = await run(handler, 'US');
    assert.deepEqual(body.video, [{ label: 'Music', count: 1 }]);
    assert.equal(calls, env === 'preview' ? 1 : 0);
  }
});

test('rejects invalid requests and distinguishes an upstream error from a missing chart', async () => {
  const handler = createHandler({ env: {}, fetch: async () => json({}, 503) });
  assert.equal((await run(handler, 'XX')).code, 400);
  assert.equal((await run(handler, 'US', 'POST')).code, 405);
  const result = await run(handler, 'US');
  assert.equal(result.code, 502);
  assert.equal(result.headers['Cache-Control'], 'no-store');
});

test('resolves exact artist matches from P136, caches them, and retries lookup errors', async () => {
  const cache = new Map();
  const calls = [];
  const rows = [
    { country_code: 'BR', channel_title: 'Artist - Topic' }, { country_code: 'BR', channel_title: 'Artist' },
    { country_code: 'BR', channel_title: 'No genre' }, { country_code: 'BR', channel_title: 'Error' },
  ];
  const lookup = async (url, options) => {
    const params = new URL(url).searchParams;
    const name = params.get('search');
    calls.push(name || params.get('ids'));
    assert.match(options.headers['User-Agent'], /^LikePolling\/1\.0/);
    if (name === 'Error') return json({}, 429);
    if (name) return json({ search: name === 'Artist' ? [
      { id: 'Q2', match: { text: 'Different artist' } }, { id: 'Q1', match: { text: name } },
    ] : [] });
    if (params.get('ids') === 'Q1') return json({ entities: { Q1: { claims: { P136: [{ mainsnak: { datavalue: { value: { id: 'Q3' } } } }] } } } });
    assert.equal(params.get('ids'), 'Q3');
    return json({ entities: { Q3: { labels: { en: { value: 'Samba' } } } } });
  };
  const resolve = async () => (await resolveGenres(rows, { cache, fetch: lookup })).map((r) => r.genre);
  assert.deepEqual(await resolve(), ['Samba', 'Samba', 'Unknown', null]);
  assert.deepEqual(calls, ['Artist', 'No genre', 'Error', 'Q1', 'Q3']);
  calls.length = 0;
  assert.deepEqual(await resolve(), ['Samba', 'Samba', 'Unknown', null]);
  assert.deepEqual(calls, ['Error']);
  const [cleaned] = await resolveGenres([{ country_code: 'BR', channel_title: 'ArtistVEVO - Oficial Official Artist Channel' }], { cache, fetch: lookup });
  assert.equal(cleaned.genre, 'Samba');
  assert.deepEqual(calls, ['Error']);
});

test('uses credited names, matching channel IDs and sourced genre metadata without guessing', async () => {
  const claim = (value) => ({ mainsnak: { datavalue: { value } } });
  const idClaim = (id) => claim({ id });
  const act = (kind, genre, youtube) => ({
    claims: {
      P31: [idClaim(kind)],
      ...(genre ? { P136: [idClaim(genre)] } : {}),
      ...(youtube ? { P2397: [claim(youtube)] } : {}),
    },
  });
  const names = {
    'Jamie Miller': ['Q1'], Ferrugem: ['Q2', 'Q3'], Artist: ['Q4', 'Q5'],
    'Krept & Konan': ['Q6'], Solo: ['Q7'], 'Solo & Same': [],
    Same: ['Q8'], 'Solo & Different': [], Different: ['Q9'],
  };
  const source = {
    Q1: act('Q5', 'Q10'), Q2: act('Q11424', 'Q11'), Q3: act('Q5', 'Q12'),
    Q4: act('Q5', 'Q11', 'other-channel'), Q5: act('Q5', 'Q12', 'matching-channel'),
    Q6: { ...act('Q215380'), descriptions: { en: { value: 'British hip hop duo' } } },
    Q7: act('Q5', 'Q10'), Q8: act('Q5', 'Q10'), Q9: act('Q5', 'Q12'),
  };
  const labels = { Q10: 'pop music', Q11: 'drama', Q12: 'samba' };
  const lookup = async (url) => {
    const p = new URL(url).searchParams;
    const name = p.get('search');
    if (name) return json({ search: (names[name] || []).map((id) => ({ id, match: { text: name } })) });
    return json({ entities: Object.fromEntries(p.get('ids').split('|').map((id) => [
      id, labels[id] ? { labels: { en: { value: labels[id] } } } : source[id],
    ])) });
  };
  const tagged = await resolveGenres([
    { channel_title: 'JamieMillerVEVO', title: 'Jamie Miller - Babydoll (Official Music Video)', genre: 'Unknown' },
    { channel_title: 'Ferrugem', title: 'Ferrugem - Você Me Vira A Cabeça' },
    { channel_title: 'Artist', channel_id: 'matching-channel' },
    { channel_title: 'Artist' },
    { channel_title: 'Krept & Konan' },
    { channel_title: 'Solo & Same' },
    { channel_title: 'Solo & Different' },
    { channel_title: 'Label', title: 'Unknown performer - New song' },
    { channel_title: 'Not needed', genre: 'reggaeton' },
  ], { fetch: lookup, cache: new Map() });
  assert.deepEqual(musicShares(tagged), [
    { label: 'Unknown', count: 3 }, { label: 'Pop Music', count: 2 }, { label: 'Samba', count: 2 },
    { label: 'Hip-Hop', count: 1 }, { label: 'Reggaeton', count: 1 },
  ]);
});

async function renderBars(charts, i18n = {}) {
  class Element extends EventTarget {
    children = [];
    style = { setProperty() {} };
    setAttribute() {}
    toggleAttribute() {}
    append(...children) { this.children.push(...children.filter((child) => typeof child !== 'string')); }
    replaceChildren(...children) { this.children = children; }
    contains(node) { return node === this || this.children.some((child) => child.contains(node)); }
  }
  const document = new Element();
  const elements = new Map();
  document.getElementById = (id) => {
    if (!elements.has(id)) elements.set(id, Object.assign(new Element(), { id, textContent: '' }));
    return elements.get(id);
  };
  document.getElementById('share-bars').querySelector = document.getElementById;
  document.createElement = () => new Element();
  const urls = [];
  runInNewContext(readFileSync(require.resolve('../assets/share-bars.js'), 'utf8'), {
    document, AbortController,
    window: { LP_I18N: { country: 'US', locale: () => 'en', t: (s) => s, ...i18n } },
    fetch: async (url) => { urls.push(url); return charts; },
  });
  await new Promise(setImmediate);
  return Object.assign(document.getElementById, { urls });
}

test('renders video share percentages and reveals count details on tap and hover', async () => {
  const charts = json({
    video: [{ label: 'Gaming', count: 20 }, { label: 'Music', count: 30 }],
  });
  const get = await renderBars(charts, {
    t: (key) => key === '$1 of $2 videos' ? '$1 de $2 vídeos' : key,
  });
  assert.deepEqual(get.urls, ['/api/share-bars?country=US']);
  const copies = get('video-share-top').children[0].children;
  const headline = (copy) => copy.children.map((el) => el.children.map((part) => part.textContent));
  assert.deepEqual(headline(copies[0]), [['Music', '60%'], ['Gaming', '40%']]);
  assert.deepEqual(headline(copies[1]), headline(copies[0]));
  const lead = copies[0].children[0];
  lead.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }));
  assert.equal(get('video-share-hover').hidden, false);
  assert.match(get('video-share-hover').textContent, /Music: 30 de 50 vídeos/);
  lead.dispatchEvent(new Event('pointerleave'));
  assert.equal(get('video-share-hover').hidden, true);
  lead.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'touch' }));
  assert.equal(get('video-share-hover').hidden, true);
  lead.dispatchEvent(new Event('click'));
  assert.equal(get('video-share-panel').open, true);
  lead.dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }));
  assert.equal(get('video-share-hover').hidden, false);
  lead.dispatchEvent(new Event('pointerleave'));
  const [track, legend] = get('video-share-result').children;
  const [, leadDetail] = legend.children[1].children;
  assert.equal(leadDetail.hidden, false);
  lead.dispatchEvent(new Event('click'));
  const [button, detail] = legend.children[0].children;
  assert.equal(button.children[2].textContent, '40%');
  assert.equal(detail.hidden, true);
  button.dispatchEvent(new Event('click'));
  assert.equal(detail.hidden, false);
  assert.equal(detail.textContent, '20 de 50 vídeos');
  button.dispatchEvent(new Event('click'));
  assert.equal(detail.hidden, true);
  track.children[0].dispatchEvent(Object.assign(new Event('pointerenter'), { pointerType: 'mouse' }));
  assert.equal(detail.hidden, false);
  track.children[0].dispatchEvent(new Event('pointerleave'));
  assert.equal(detail.hidden, true);
});

test('shows empty and unavailable messages for video share bar', async () => {
  const empty = await renderBars(json({ video: [] }), { country: 'RU' });
  assert.equal(empty('video-share-result').children[1].textContent, 'No YouTube chart data for this country');
  assert.equal(empty('video-share-top').textContent, 'No YouTube chart data for this country');
  assert.equal(empty('video-share-top').children.length, 0);
  const error = await renderBars(json({}, 502));
  assert.equal(error('video-share-result').children[1].textContent, 'YouTube chart data is unavailable right now');
});

test('keeps an all-Unknown video chart inspectable without a headline percentage', async () => {
  const get = await renderBars(json({ video: [{ label: 'Unknown', count: 3 }] }));
  assert.equal(get('video-share-top').textContent, '—');
  assert.equal(get('video-share-result').children[0].children.length, 1);
  assert.equal(get('video-share-result').children[1].children[0].children[0].children[2].textContent, '100%');
});
