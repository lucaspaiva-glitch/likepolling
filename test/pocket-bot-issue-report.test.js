const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createHandler } = require('../api/v1');
const { parseReport } = require('../lib/pocket-bot-issue-report');
const { catalog, mount, sendReport, strings } = require('../pocket-bot/ui/issue-report');
const { rewrites } = require('../vercel.json');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const report = {
  bot_edition: 'carlos', app_version: '0.1.0-web.18', platform: 'ios_pwa',
  locale: 'pt-PT', category: 'wrong_language', note: '',
};

test('validates the six-field payload and strips common email and IP strings from the note', () => {
  assert.deepEqual(parseReport(JSON.stringify({...report, note: ' Tried foo@example.com\nat:192.0.2.1 and [2001:db8::1]. '})),
    {...report, note: 'Tried […] at:[…] and [[…]].'});
  assert.deepEqual(parseReport({...report, note: undefined}), report);
  assert.ok(parseReport({...report, note: '🟢'.repeat(500)}));
  for (const patch of [
    {ip: '192.0.2.1'}, {email: 'foo@example.com'}, {files: []}, {chat: 'a chat'},
    {locale: 'pt'}, {platform: 'iPhone 15'}, {bot_edition: 'unknown'}, {category: ['other']},
    {app_version: '0.1.0\n'}, {app_version: 'user@example.com'}, {note: 'a'.repeat(501)}, {note: {}},
    {note: '\ud800'},
  ]) assert.equal(parseReport({...report, ...patch}), null, JSON.stringify(patch));
  for (const body of ['{', '[]', null, ' '.repeat(4097)]) assert.equal(parseReport(body), null);
});

test('redacts IP addresses immediately after a label, including compressed IPv6 and IPv4', () => {
  const note = 'IP:2001:db8::1, ip:::1, IP:fe80::1%eth0, IP:192.0.2.1';
  assert.equal(parseReport({...report, note}).note, 'IP:[…], ip:[…], IP:[…], IP:[…]');
});

test('the versioned POST route forwards only validated fields to the private rate-limited RPC', async () => {
  const rewrite = rewrites.find(route => route.source === '/api/v1/pocket-bot/issue-report');
  const route = new URL(rewrite.destination, 'https://www.likepolling.com').searchParams.get('route');
  let accepted = true;
  const calls = [];
  const handler = createHandler({
    env: {SUPABASE_URL: 'https://db.example.test/', SUPABASE_KEY: 'fake-key'},
    fetch: async (url, params) => {
      calls.push({url, params});
      if (accepted === null) throw Error('Do not return this detail');
      return {ok: true, json: async () => accepted};
    },
  });
  const send = async (method, body, type = 'application/json; charset=utf-8') => {
    const res = {headers: {}, setHeader(key, value) { this.headers[key] = value; },
      status(code) { this.code = code; return this; }, json(value) { this.body = value; }};
    await handler({method, query: {route}, body, headers: {'content-type': type,
      cookie: 'private', 'x-forwarded-for': '192.0.2.1'}}, res);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    return res;
  };
  assert.equal((await send('GET', report)).code, 405);
  assert.equal((await send('POST', report, 'multipart/form-data')).code, 415);
  assert.equal((await send('POST', {...report, files: []})).code, 400);
  assert.equal(calls.length, 0);
  assert.equal((await send('POST', {...report, note: 'Test foo@example.com'})).code, 201);
  const {url, params} = calls[0];
  assert.equal(url, 'https://db.example.test/rest/v1/rpc/submit_pocket_bot_issue_report');
  assert.equal(params.method, 'POST');
  assert.deepEqual(JSON.parse(params.body), {
    p_bot_edition: 'carlos', p_app_version: '0.1.0-web.18', p_platform: 'ios_pwa',
    p_locale: 'pt-PT', p_category: 'wrong_language', p_note: 'Test […]',
  });
  assert.equal((await send('POST', {...report, locale: 'it'})).code, 201);
  assert.equal(JSON.parse(calls.at(-1).params.body).p_locale, 'it');
  accepted = false;
  const limit = await send('POST', report);
  assert.equal(limit.code, 429);
  assert.equal(limit.headers['Retry-After'], '60');
  accepted = null;
  const unavailable = await send('POST', report);
  assert.equal(unavailable.code, 502);
  assert.deepEqual(unavailable.body, {ok: false, error: 'unavailable'});
});

test('every UI report locale is accepted by the API and database allowlists', () => {
  const migration = read('supabase/migrations/20270101000000_pocket_bot_issue_reports_italian.sql');
  const mapped = {en: 'en-US', pt: 'pt-BR', es: 'es-ES'};
  for (const code of Object.keys(strings)) {
    const locale = mapped[code] ?? code;
    assert.ok(parseReport({...report, locale}), locale);
    assert.ok(migration.includes(`'${locale}'`), locale);
  }
});

test('all Pocket Bot locales provide complete issue-report copy; the shell caches the form script', () => {
  const html = read('pocket-bot/ui/index.html');
  const select = html.match(/<select id="langSelect".*?<\/select>/s)[0];
  const locales = [...select.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(Object.keys(strings).sort(), locales.sort());
  for (const locale of locales) {
    const copy = Object.values(catalog(locale));
    assert.equal(copy.length, 16);
    assert.ok(copy.every(Boolean), locale);
    if (!locale.startsWith('en')) {
      const english = Object.values(catalog('en'));
      assert.ok(copy.every((value, index) => value !== english[index]), locale);
    }
  }
  assert.match(html, /<div class="settings-panel">[\s\S]+<form id="issueReportForm"[^>]+ hidden>/);
  assert.match(read('pocket-bot/ui/sw.js'), /'issue-report\.js'/);
});

test('web and native issue reports use explicit submission and coarse metadata only', async () => {
  const payload = {locale: 'pt-PT', category: 'wrong_language', note: 'Test'};
  let calls = 0;
  const win = {
    navigator: {onLine: false, userAgent: 'iPhone'},
    location: {pathname: '/pocket-bot/ios'},
    document: {documentElement: {dataset: {edition: 'carlos'}}},
    AbortSignal,
    fetch: async (url, options) => {
      calls++;
      assert.equal(url, '/api/v1/pocket-bot/issue-report');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.referrerPolicy, 'no-referrer');
      assert.deepEqual(JSON.parse(options.body), {...report, ...payload});
      return {status: 201};
    },
  };
  assert.equal(await sendReport(win, payload), 'offline');
  assert.equal(calls, 0);
  win.navigator.onLine = true;
  assert.equal(await sendReport(win, payload), 'sent');
  assert.equal(calls, 1);
  win.fetch = async () => { throw Error('No connection'); };
  assert.equal(await sendReport(win, payload), 'offline');
  win.pocketBridge = {available: true, submit_issue_report: async body => {
    assert.deepEqual(body, payload);
    return 'limited';
  }};
  assert.equal(await sendReport(win, payload), 'limited');
});

test('Settings mounts the form without traffic; offline retains the note and only a manual retry sends it', async () => {
  const node = (state = {}) => Object.assign({
    events: {}, addEventListener(name, cb) { this.events[name] = cb; }, focus() {},
  }, state);
  const open = node(), options = node(), title = node(), cancel = node(), status = node(), send = node();
  const note = node({value: ''});
  const form = node({hidden: true});
  const categories = node();
  let chosen;
  form.reset = () => { note.value = ''; chosen = undefined; };
  form.querySelectorAll = () => [];
  form.querySelector = selector => selector.includes('submit') ? send : chosen;
  const elements = {settingsOptions: options, issueReportOpen: open, issueReportForm: form, issueReportTitle: title,
    issueReportCategories: categories, issueReportNote: note, issueReportCancel: cancel, issueReportStatus: status};
  const settings = {open: true, querySelector: selector => elements[selector.slice(1)]};
  let sent = 0;
  const win = {navigator: {onLine: false}, pocketBridge: {available: true, submit_issue_report: async payload => {
    assert.deepEqual(payload, {locale: 'pt-BR', category: 'other', note: 'Um teste'});
    sent++;
    return 'sent';
  }}};
  const ui = mount(win, settings);
  ui.localize('pt');
  assert.equal(form.hidden, true);
  open.events.click();
  assert.equal(options.hidden, true);
  assert.equal(sent, 0);
  chosen = {value: 'other'};
  note.value = 'Um teste';
  form.events.change();
  assert.equal(send.disabled, false);
  const submit = () => form.events.submit({preventDefault() {}});
  await submit();
  assert.equal(status.textContent, catalog('pt').offline);
  assert.equal(note.value, 'Um teste');
  win.navigator.onLine = true;
  assert.equal(sent, 0);
  await submit();
  assert.equal(sent, 1);
  assert.equal(note.value, '');
  assert.equal(form.hidden, true);
  assert.equal(options.hidden, false);
  assert.equal(status.textContent, catalog('pt').sent);
  open.events.click();
  cancel.events.click();
  assert.equal(form.hidden, true);
});
