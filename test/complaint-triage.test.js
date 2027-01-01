const test = require('node:test');
const assert = require('node:assert/strict');
const { createHandler } = require('../api/complaint');
const { triageComplaint } = require('../lib/complaint-triage');

const cases = [
  {
    name: 'YouTuber — iPhone video bug',
    category: 'Website bug', locale: 'en', viewport: '390x844',
    message: 'I run a YouTube Shorts channel. On my iPhone your video player freezes when I swipe to the next video.',
    icp: 'youtuber', language: 'en', escalate: false,
    reply: /reloading the page.*video link/,
  }, {
    name: 'Phone buyer — Windows installer',
    category: 'Pocket Bot', locale: 'pt-BR', viewport: '412x915',
    message: 'Comprei o Pocket Bot pelo celular. Cadê o instalador pro meu PC com Windows? O que eu toco?',
    icp: 'youtuber', language: 'pt-BR', escalate: false,
    reply: /Gumroad.*\/pocket-bot\/go.*Abra seu bot na hora.*guia de instalação/s,
  }, {
    name: 'Artist — SmartScreen and local stems',
    category: 'Pocket Bot', locale: 'en',
    message: 'I release music independently. Windows SmartScreen flagged Pocket Bot. Are my local audio stems safe when I organise them?',
    icp: 'artist', language: 'en', escalate: false,
    reply: /don’t bypass it.*likepolling\.com\/pocket-bot\/go.*stems stay on your device.*Undo last moves.*Recycle Bin/s,
  }, {
    name: 'Brand owner — offline PDFs and VAT receipt',
    category: 'Billing', locale: 'en',
    message: 'I own a medium-size brand. Are our confidential PDFs processed offline, and does Gumroad automatically send a VAT receipt?',
    icp: 'brand_owner', language: 'en', escalate: false,
    reply: /device, offline.*aren’t uploaded.*Gumroad automatically emails.*VAT/s,
  }, {
    name: 'Pocket Bot — offline brain',
    category: 'Pocket Bot', locale: 'en',
    message: 'Does the Pocket Bot offline brain still work when my laptop has no internet?',
    icp: 'brand_owner', language: 'en', escalate: false,
    reply: /built-in database on your device.*don’t need an internet connection/,
  }, {
    name: 'Gumroad — duplicate charge and refund',
    category: 'Billing', locale: 'en',
    message: 'Gumroad charged me twice for the same order. Can you refund the duplicate charge?',
    icp: 'brand_owner', language: 'en', escalate: true,
    reply: /Lucas needs to review.*order number.*don’t send card details/,
  },
];

for (const fixture of cases) {
  test(`support dry run: ${fixture.name}`, async (t) => {
    const webhook = 'https://arnold.test/support';
    const db = 'https://supabase.test/rest/v1/';
    const writes = [];
    const events = [];
    const pending = [];
    const handler = createHandler({
      env: {
        SUPABASE_URL: 'https://supabase.test', SUPABASE_KEY: 'dry-run-only',
        ARNOLD_COMPLAINT_WEBHOOK_URL: webhook,
      },
      defer: promise => pending.push(promise),
      fetchImpl: async (url, { method, body }) => {
        assert.equal(method, 'POST');
        const json = JSON.parse(body);
        if (url === db + 'rpc/take_complaint_slot') return { ok: true, json: async () => true };
        if (url === db + 'user_complaints') writes.push(json);
        else if (url === webhook) {
          assert.equal(writes.length, 1, 'Arnold is only notified after the insert');
          events.push(json);
        } else assert.fail(`Unexpected outbound request: ${url}`);
        return { ok: true };
      },
    });
    const { category, message, locale, viewport } = fixture;
    const res = {
      setHeader() {},
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; },
    };
    await handler({
      method: 'POST',
      headers: { 'user-agent': 'Dry run' },
      socket: { remoteAddress: '192.0.2.1' },
      body: JSON.stringify({ category, message, locale, viewport, reply_email: 'fixture@example.test' }),
    }, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { ok: true });
    assert.equal(pending.length, 1);
    await pending[0];
    assert.equal(writes.length, 1);
    assert.equal(writes[0].message, message);
    assert.equal(events.length, 1);
    const { triage, ...event } = events[0];
    assert.deepEqual(event, { event: 'complaint.created', id: writes[0].id, category });
    assert.equal(triage.icp, fixture.icp);
    assert.equal(triage.language, fixture.language);
    assert.equal(triage.escalate_to_lucas, fixture.escalate);
    assert.equal(triage.route, fixture.escalate ? 'escalate_lucas' : 'auto_reply');
    assert.match(triage.draft_reply, fixture.reply);
    assert.equal(JSON.stringify(events[0]).includes(message), false);
    assert.equal(JSON.stringify(events[0]).includes('fixture@example.test'), false);
    t.diagnostic(`${triage.icp} | ${triage.language} | ${triage.route} | escalate_to_lucas=${triage.escalate_to_lucas} | ${triage.draft_reply.replaceAll('\n', ' / ')}`);
  });
}

test('escalation overrides routine topics across categories and languages', () => {
  for (const message of [
    'I want my money back.',
    'They charged me twice.',
    'I did not authorize this payment.',
    'I need to dispute the VAT invoice.',
    'Our lawyer is considering legal action on the PDF issue.',
    'Can you deploy the video fix?',
    'Please merge the pull request.',
    'Me cobraram em dobro.',
    'Quero contestar esta cobrança.',
    'Pode publicar a correção em produção?',
  ]) {
    const result = triageComplaint({ category: 'Website bug', message, locale: null, viewport: null });
    assert.equal(result.escalate_to_lucas, true, message);
    assert.equal(result.route, 'escalate_lucas', message);
  }
});

test('normalizes Portuguese locale, falls back to message hints, and handles sparse context', () => {
  assert.equal(triageComplaint({ locale: 'pt' }).language, 'pt-BR');
  assert.equal(triageComplaint({ locale: 'pt-PT' }).language, 'pt-BR');
  assert.equal(triageComplaint({ locale: 'es', message: 'Olá, onde está o instalador?' }).language, 'pt-BR');
  assert.equal(triageComplaint({ locale: 'en-GB', message: 'Hi!' }).language, 'en');
  assert.deepEqual(triageComplaint(), {
    icp: 'youtuber', route: 'auto_reply', escalate_to_lucas: false, language: 'en',
    draft_reply: 'Got it, thanks!\nIf it keeps happening, send the link and we’ll check.',
  });
});

test('escalates duplicate payments even when the request sounds like a routine receipt question', () => {
  for (const message of [
    'The same payment went through twice, and I need a receipt.',
    'I paid twice. Can I get an invoice?',
    'The payment appeared in my banking app twice.',
    'O pagamento apareceu duas vezes no extrato; preciso do recibo.',
    'Fui cobrado duas vezes. Preciso de uma fatura.',
  ]) {
    const result = triageComplaint({ category: 'Billing', message });
    assert.equal(result.route, 'escalate_lucas', message);
    assert.equal(result.escalate_to_lucas, true, message);
  }
  assert.equal(triageComplaint({ category: 'Billing', message: 'I paid. I checked my inbox twice for the receipt.' }).route, 'auto_reply');
});

test('website PDF and download bugs get website guidance unless Pocket Bot is named', () => {
  for (const message of ["A sample report PDF won't download.", "The free CSV won't download."]) {
    const result = triageComplaint({ category: 'Website bug', message });
    assert.equal(result.route, 'auto_reply');
    assert.match(result.draft_reply, /reloading the page.*page link/);
    assert.doesNotMatch(result.draft_reply, /Pocket Bot|Gumroad/);
  }
  assert.match(triageComplaint({ category: 'Website bug', message: "The Pocket Bot installer won't download." }).draft_reply, /likepolling\.com\/pocket-bot\/go/);
});

test('installer and SmartScreen replies open the real hub without links to unpublished installers', () => {
  for (const [locale, message] of [
    ['en', 'Where is the Arnold installer? I have the Gumroad receipt.'],
    ['pt-BR', 'Onde baixo Carlos? Apareceu o SmartScreen.'],
    ['en', 'Where can I download Alan for Windows?'],
  ]) {
    const { draft_reply } = triageComplaint({ category: 'Pocket Bot', locale, message });
    assert.ok(draft_reply.includes('https://www.likepolling.com/pocket-bot/go'));
    assert.doesNotMatch(draft_reply, /\/releases\/|\.exe\b/);
    assert.doesNotMatch(draft_reply, /View content|Ver conteúdo/i);
  }
  for (const message of ['Where is the installer?', 'Where do I download Arnold and Carlos?', 'How do I download Alan on Android?']) {
    const { draft_reply } = triageComplaint({ category: 'Pocket Bot', locale: 'en', message });
    assert.ok(draft_reply.includes('https://www.likepolling.com/pocket-bot/go'));
    assert.doesNotMatch(draft_reply, /-Setup\.exe/);
  }
});

test('Linux installer questions point to the browser in English and Portuguese', () => {
  for (const [locale, message, browser] of [
    ['en', 'How do I download Arnold on Linux?', /in your browser/],
    ['pt-BR', 'Onde baixo o instalador do Arnold no Linux?', /no navegador/],
  ]) {
    const { draft_reply } = triageComplaint({ category: 'Pocket Bot', locale, message });
    assert.match(draft_reply, browser);
    assert.match(draft_reply, /\/pocket-bot\/go/);
    assert.doesNotMatch(draft_reply, /\/releases\/|\.exe\b/);
  }
});

test('local file rollback gets undo help while a code or production rollback escalates', () => {
  const undo = triageComplaint({ category: 'Pocket Bot', message: 'How do I roll back the last batch of audio moves?' });
  assert.equal(undo.icp, 'artist');
  assert.equal(undo.route, 'auto_reply');
  assert.equal(undo.escalate_to_lucas, false);
  assert.match(undo.draft_reply, /Undo last moves/);

  for (const message of ['Can you roll back the last production release?', 'The PR needs a rollback.', 'Please roll back the deploy.']) {
    const result = triageComplaint({ category: 'Website bug', message });
    assert.equal(result.route, 'escalate_lucas', message);
    assert.equal(result.escalate_to_lucas, true, message);
  }
});
