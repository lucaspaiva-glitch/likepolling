const test = require('node:test');
const assert = require('node:assert/strict');
const CP = require('../extension/lib/core.js');
require('../extension/lib/dashboard.js');

test('pageKind recognises channel, video and Shorts pages only on YouTube', () => {
  assert.deepEqual(CP.pageKind('https://www.youtube.com/@MrBeast/videos'), { type: 'channel', ref: { handle: 'MrBeast' } });
  assert.deepEqual(CP.pageKind('https://www.youtube.com/channel/UCX6OQ3DkcsbYNE6H8uQQuVA'), { type: 'channel', ref: { id: 'UCX6OQ3DkcsbYNE6H8uQQuVA' } });
  assert.deepEqual(CP.pageKind('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3'), { type: 'watch', videoId: 'dQw4w9WgXcQ' });
  assert.equal(CP.pageKind('https://www.youtube.com/shorts/abcdefghijk').type, 'shorts');
  assert.equal(CP.pageKind('https://www.youtube.com/feed/trending').type, 'other');
  assert.equal(CP.pageKind('https://example.com/@MrBeast').type, 'other');
});

test('owner links become channel refs and query strings', () => {
  assert.deepEqual(CP.channelRefFromHref('/@felipeneto'), { handle: 'felipeneto' });
  assert.equal(CP.refQuery({ handle: 'MrBeast' }), 'handle=%40MrBeast');
  assert.equal(CP.channelRefFromHref('/watch?v=x'), null);
});

test('language comes from the browser, with every string translated', () => {
  assert.equal(CP.detectLang(['pt-PT', 'en']), 'pt-PT');
  assert.equal(CP.detectLang(['fr-FR', 'de-DE']), 'de');
  assert.equal(CP.detectLang(['fr-FR']), 'en');
  for (const lang of CP.LANGS) {
    const t = CP.translator(lang);
    for (const key of ['creators', 'views30', 'in_countries', 'w_title', 'speed_h', 'education', 'edu_subjects', 'n_videos', 's_exams_admissions', 'no_edu']) assert.ok(t(key) && t(key) !== key, `${lang}:${key}`);
  }
});

test('the YouTube launcher and collapse control have distinct labels in every language', () => {
  for (const lang of CP.LANGS) {
    const t = CP.translator(lang);
    assert.match(t('open_panel'), /Creators \+/);
    assert.match(t('collapse_panel'), /Creators \+/);
    assert.notEqual(t('open_panel'), t('collapse_panel'));
  }
});

test('the YouTube header has only the collapse control and dispatches its action', () => {
  const listeners = {};
  const actions = [];
  const container = {
    addEventListener: (event, handler) => { listeners[event] = handler; },
    querySelector: () => null,
    getRootNode: () => ({ activeElement: null }),
    contains: () => true,
  };
  const dashboard = globalThis.CP.Dashboard(container, { mode: 'hud', lang: 'en', onAction: (...action) => actions.push(action) });
  dashboard.activate();
  const [header] = container.innerHTML.match(/<header[^]*?<\/header>/);
  assert.equal((header.match(/<button/g) || []).length, 1);
  assert.match(header, /data-act="collapse".*aria-expanded="true".*aria-label="Collapse Creators \+"/);
  const button = { dataset: { act: 'collapse' }, getBoundingClientRect: () => ({ left: 100, top: 200, width: 28, height: 28 }) };
  const target = { closest: () => button };
  listeners.click({ target, detail: 1, clientX: 106, clientY: 222 });
  listeners.click({ target, detail: 0 });
  assert.deepEqual(actions, [['collapse', { x: 106, y: 222 }], ['collapse', { x: 114, y: 214 }]]);
});

test('channel stats are requested only while opening or switching an active dashboard', async () => {
  const requests = [];
  const container = {
    addEventListener: () => {},
    querySelector: () => null,
    getRootNode: () => ({ activeElement: null }),
  };
  const dashboard = globalThis.CP.Dashboard(container, {
    mode: 'popup',
    lang: 'en',
    async request(path) {
      requests.push(path);
      return { ok: true, body: { channel: { name: 'Example Channel' } } };
    },
  });
  dashboard.activate();
  assert.match(container.innerHTML, /Open a YouTube channel/);
  assert.doesNotMatch(container.innerHTML, /role="tab"|Trending|Music/);
  dashboard.activate(false);
  dashboard.setChannel({ handle: 'example' });
  assert.deepEqual(requests, []);

  dashboard.activate();
  await new Promise(setImmediate);
  assert.deepEqual(requests, ['channel?handle=%40example']);
  assert.match(container.innerHTML, /Example Channel/);
  assert.match(container.innerHTML, /Subscribers/);
  dashboard.activate(false);
  dashboard.activate();
  assert.equal(requests.length, 1);

  dashboard.setChannel({ handle: 'other' });
  assert.deepEqual(requests, ['channel?handle=%40example', 'channel?handle=%40other']);
});
