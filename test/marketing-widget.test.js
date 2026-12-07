const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

const script = readFileSync(require.resolve('../assets/marketing-widget.js'), 'utf8');
const element = () => ({ children: [], append(...items) { this.children.push(...items); }, setAttribute() {} });

async function render(response) {
  const list = element();
  const mount = { hidden: true, dataset: { supabaseUrl: 'https://db.example.test', supabaseKey: 'test' }, querySelector: () => list };
  const document = { getElementById: () => mount, createElement: element, documentElement: { lang: 'en' }, addEventListener() {} };
  const requests = [];
  await runInNewContext(script, { document, URLSearchParams, fetch: async (url, options) => {
    requests.push([new URL(url), options]);
    return response;
  } });
  return { mount, list, requests };
}

test('renders linked publisher headlines from one bounded PostgREST read', async () => {
  const row = { title: '<A headline>', source: 'Publisher', link: 'https://example.test/story', published_at: '2026-12-07T10:00:00Z' };
  const { mount, list, requests } = await render(Response.json([row, row, { ...row, link: 'javascript:alert()' }]));
  assert.equal(mount.hidden, false);
  assert.equal(requests.length, 1);
  const [[url, options]] = requests;
  assert.equal(url.pathname, '/rest/v1/marketing_news');
  assert.match(url.searchParams.get('published_at'), /^gte\./);
  assert.equal(url.searchParams.get('limit'), '8');
  assert.equal(options.headers.apikey, 'test');
  assert.equal(list.children.length, 1);
  const [link] = list.children[0].children;
  const [title, byline] = link.children;
  assert.equal(link.href, row.link);
  assert.equal(link.lang, 'en');
  assert.equal(title.textContent, row.title);
  assert.equal(byline.children[0], row.source);
  assert.equal(byline.children[2].dateTime, row.published_at);
});

test('stays hidden when there are no stories or the API is unavailable', async () => {
  for (const response of [Response.json([]), new Response(null, { status: 503 })]) {
    const { mount, list } = await render(response);
    assert.equal(mount.hidden, true);
    assert.equal(list.children.length, 0);
  }
});
