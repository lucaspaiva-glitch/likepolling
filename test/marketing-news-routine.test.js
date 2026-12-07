const test = require('node:test');
const assert = require('node:assert/strict');
const { run, selectStories } = require('../scripts/marketing-news-routine');

const now = Date.parse('2026-12-07T15:00:00Z');
const item = (link, date = 'Mon, 07 Dec 2026 12:00:00 GMT', title = 'Audience &amp; growth') =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate></item>`;

test('picks the newest two unique, fresh HTTPS articles from a publisher', () => {
  const xml = [
    item('https://example.test/third', 'Sat, 05 Dec 2026 12:00:00 GMT'),
    item('https://example.test/first#section'),
    item('https://example.test/first'),
    item('https://example.test/second', 'Sun, 06 Dec 2026 12:00:00 GMT'),
    item('https://example.test/old', 'Sun, 29 Nov 2026 12:00:00 GMT'),
    item('https://example.test/future', 'Tue, 08 Dec 2026 12:00:00 GMT'),
    item('http://example.test/insecure'),
    item('https://example.test/invalid', 'unknown'),
  ].join('');
  assert.deepEqual(selectStories(xml, 'Publisher', now), [
    { source: 'Publisher', title: 'Audience & growth', link: 'https://example.test/first', published_at: '2026-12-07T12:00:00.000Z' },
    { source: 'Publisher', title: 'Audience & growth', link: 'https://example.test/second', published_at: '2026-12-06T12:00:00.000Z' },
  ]);
});

const env = { SUPABASE_URL: 'https://db.example.test', SUPABASE_KEY: 'test-key' };

test('sponsored categories and publisher URL paths do not take editorial slots', () => {
  const older = 'Sun, 06 Dec 2026 12:00:00 GMT';
  const xml = [
    item('https://example.test/labeled').replace('</item>', '<category>Marketing</category><category><![CDATA[Sponsored]]></category></item>'),
    item('https://digiday.com/sponsored/vendor-story/'),
    item('https://www.socialmediatoday.com/spons/vendor-story/875951/'),
    item('https://example.test/sponsored-content/vendor-story/'),
    item('https://example.test/news/sponsorship-data/', older, 'How brands measure sponsorship ROI'),
    item('https://example.test/news/platform-update/', older, 'Platform update'),
  ].join('');
  assert.deepEqual(selectStories(xml, 'Publisher', now).map(({ title }) => title), [
    'How brands measure sponsorship ROI', 'Platform update',
  ]);
});

test('refreshes healthy publishers in one write without replacing empty or failed publishers', async () => {
  let writes = 0;
  const summary = await run(env, async (url, options) => {
    if (url.includes('/rpc/')) {
      writes++;
      assert.equal(url, 'https://db.example.test/rest/v1/rpc/replace_marketing_news');
      assert.equal(options.method, 'POST');
      assert.deepEqual(JSON.parse(options.body).stories.map((row) => row.source), ['Marketing Dive', 'Digiday']);
      return Response.json(2);
    }
    if (url.includes('niemanlab')) return new Response('<rss></rss>');
    if (url.includes('socialmediatoday')) return new Response('', { status: 503 });
    return new Response(item('https://example.test/article'));
  }, () => {}, now);
  assert.equal(writes, 1);
  assert.deepEqual(summary, { rows: 2, failed: [
    { source: 'Social Media Today', error: 'HTTP 503' },
    { source: 'Nieman Lab', error: 'No eligible recent articles' },
  ] });
});

test('does not write to Supabase if all publishers fail', async () => {
  await assert.rejects(run(env, async (_, options) => {
    assert.notEqual(options.method, 'POST');
    return new Response('', { status: 503 });
  }, () => {}, now), /No marketing news fetched/);
});
