const assert = require('node:assert/strict');
const test = require('node:test');
const {checkedReply, isCashQuestion, localDoer, onlineReply, reply, smellCheckReply} = require('../offline-brain');

test('unreadable or contradictory replies cannot reach the buyer; a real question can', () => {
  const input = {persona: 'arnold', question: 'How long can my business keep going?'};
  for (const answer of [null, '', '   ', '⚠️…', 'Total: NaN', 'Total: Infinity', 'Total: undefined',
    '[object Object]', 'TODO: fill in', 'I am OpenAI.', 'You have 2 months of runway. I cannot determine your runway.']) {
    assert.equal(smellCheckReply(answer, {edition: input.persona}), false);
    assert.notEqual(checkedReply(answer, input), answer);
    assert.equal(checkedReply(answer, input).split('?').length, 2);
  }
  const clarification = 'What cash is available today?';
  assert.equal(checkedReply(clarification, input), clarification);
  assert.equal(reply({...input, question: undefined}), checkedReply('', input));
});

test('the shared reply check rejects broken copy, changed currencies and incompatible runway claims', () => {
  for (const answer of ['Reserve [placeholder].', 'Buy from [insert shop] today.', 'Visit [your shop].',
    'Try it for $25 in Saturday.', 'Total = Infinity', 'NaN months', '£NaN']) {
    assert.equal(smellCheckReply(answer), false, answer);
  }
  for (const answer of ['You have zero months of runway. You have four months of runway.',
    'Runway: three months. You are out of cash.', 'You have two months of runway. I cannot calculate your runway.']) {
    assert.equal(smellCheckReply(answer, {edition: 'arnold'}), false, answer);
  }
  assert.equal(smellCheckReply('Charge $25.', {message: '¿Cuánto cobro en euros?'}), false);
  assert.equal(smellCheckReply('Charge $25.', {message: 'How much should I charge in BRL?'}), false);
  assert.equal(smellCheckReply('You should charge $25.', {message: '¿Cuánto cobro?'}), false);
  assert.equal(smellCheckReply('Cobra 25 €.', {message: '¿Cuánto cobro en euros?'}), true);
  assert.equal(smellCheckReply('Try it for $25 on Saturday.'), true);
  assert.equal(smellCheckReply('Infinity is the name of my song.'), true);
  assert.equal(smellCheckReply('Song title: Infinity.'), true);
  assert.equal(smellCheckReply('You have zero months of runway.', {edition: 'arnold'}), true);
});

test('only music sections are accepted inside brackets and currency and language are checked independently', () => {
  for (const answer of ['Buy from [brand name].', 'Meet [new client] at [their office].', 'Go to [] now.', '[[Bridge]]',
    'See [brand name](https://example.com).']) {
    assert.equal(smellCheckReply(answer), false, answer);
  }
  assert.equal(smellCheckReply('[Verse 1]\nSing it softly.\n[Chorus]\nBring it home.'), true);
  for (const currency of ['JPY 50', '¥50', '£50', 'R$50', 'CAD 50', 'CHF 50']) {
    assert.equal(smellCheckReply(currency, {message: 'Set the price in EUR.'}), false, currency);
  }
  assert.equal(smellCheckReply('Charge €25.', {message: '¿Cuánto cobro en euros?'}), false);
  assert.equal(smellCheckReply('Use the smaller version first.', {message: 'Você pode testar uma versão menor?'}), false);
  assert.equal(smellCheckReply('Cobra €25.', {message: '¿Cuánto cobro en euros?'}), true);
  assert.equal(smellCheckReply('¥50', {message: 'Set the price in JPY.'}), true);
});

test('checks the stated sales total, does not hide an additional cost, and checks the displayed price after rounded fees', () => {
  const batch = 'I sold a batch of 10 totes at $20 each with $5 total refunds, $6 fees, $50 total production cost and $12 total shipping. What was my batch profit?';
  const ask = question => reply({persona: 'arnold', question});
  assert.match(ask(batch + ' Gross sales: $200.'), /\$127\.00/);
  assert.doesNotMatch(ask(batch + ' Gross sales: $201.'), /\$127\.00/);
  assert.doesNotMatch(ask(batch + ' Packaging: $8.'), /\$127\.00/);
  assert.doesNotMatch(ask(batch.replace('$12 total shipping', '€12 total shipping')), /\$127\.00/);
  const answer = ask('Cost per unit is $0.10 and payment fees are 30%. What price floor gives me a 1% margin?');
  const price = Number(answer.match(/\$(\d+\.\d{2})/)?.[1]);
  assert.ok(price * 0.99 - Math.round(price * 30) / 100 >= 0.10);
  assert.match(answer, /a few sales.*switch back/i);
});

test('keep bank cash separate from unpaid profit and start a muddy mix with one reversible, volume-matched change', () => {
  const cash = reply({persona: 'arnold', question: 'Does paper profit from unpaid invoices count as cash on hand?'});
  assert.match(cash, /only cash already available/i);
  const mix = reply({persona: 'alan', question: 'My mix sounds muddy. Should I boost the EQ or compress the bass?'});
  const cut = mix.indexOf('one small cut');
  assert.ok(cut >= 0 && cut < mix.indexOf('boosting') && cut < mix.indexOf('compression'));
  assert.ok(mix.indexOf('Match the playback volume') < mix.indexOf('switch the cut on and off'));
  assert.match(mix, /undo it/i);
});

test('do not commit the full budget when a small reversible check is available', () => {
  for (const persona of ['arnold', 'carlos', 'alan']) {
    const answer = reply({persona, question: 'Should I spend my entire budget on this?'}).toLowerCase();
    assert.ok(answer.includes('spend money without a result'), persona);
    assert.ok(answer.includes('hold most of the budget'), persona);
    assert.ok(answer.includes('you can stop'), persona);
  }
});

test('each edition owns a concrete correction separately from the fixed answer and uses the new value again', () => {
  const cases = [
    ['arnold', 'My cost is $10.99 per unit and payment fees are 3%. What price floor gives me a 20% margin?',
      'Actually the cost is $12.99; what’s the new floor?', 'What is my price floor again?', '$16.88', '$14.28', 'item cost'],
    ['carlos', 'Write a one-sentence follow-up saying the bike shop launch is Friday.',
      'No, change Friday to Saturday.', 'Change Saturday to Sunday.', 'Saturday', 'Friday', 'day'],
    ['alan', 'How do I lift the chorus without making the whole track louder?',
      'Actually, use 0.5 dB for the verse bus.', 'How do I lift the chorus without making the whole track louder?',
      '0.5 dB', '1 dB', 'verse drop'],
  ];
  for (const [persona, original, correction, followup, newValue, oldValue, field] of cases) {
    const state = {};
    const history = [];
    const ask = question => {
      const text = reply({persona, question, history, state});
      history.push({role: 'user', text: question}, {role: 'bot', text});
      return text;
    };
    assert.ok(ask(original).includes(oldValue), persona);
    const [ownership, fixed] = ask(correction).split('\n');
    assert.ok(ownership.includes(field), persona);
    assert.ok(fixed.includes(newValue) && !fixed.includes(oldValue), persona);
    assert.equal(state.corrections.length, 1);
    assert.ok(correction.includes(state.corrections[0]));
    const next = ask(followup);
    assert.ok(!next.includes(oldValue), persona);
    assert.ok(next.includes(persona === 'carlos' ? 'Sunday' : newValue), persona);
  }
});

test('natural correction wording updates the previously active value in every edition', () => {
  const cases = [
    ['arnold', 'My cost is $8 per unit. What price floor gives me a 27% margin?',
      'Oops, it’s $10.10', 'What is my price floor again?', 'item cost', '$13.84', '$10.96'],
    ['arnold', 'My cost is $8 per unit. What price floor gives me a 27% margin?',
      'I meant the cost went up to $10.10.', 'What is my price floor again?', 'item cost', '$13.84', '$10.96'],
    ['carlos', 'Write a one-sentence follow-up saying the bike shop launch is Monday.',
      'I meant Tuesday, not Monday.', 'Change Tuesday to Sunday.', 'day', 'Tuesday', 'Monday'],
    ['carlos', 'Write a one-sentence follow-up saying the bike shop launch is Monday.',
      'Not Monday, Tuesday.', 'Change Tuesday to Sunday.', 'day', 'Tuesday', 'Monday'],
    ['alan', 'How do I lift the chorus without making the whole track louder?',
      'Correction: 0.5 dB.', 'How do I lift the chorus without making the whole track louder?', 'verse drop', '0.5 dB', '1 dB'],
  ];
  for (const [persona, initial, correction, followup, field, expected, stale] of cases) {
    const state = {};
    const previous = reply({persona, question: initial, state});
    assert.ok(previous.includes(stale), previous);
    const [ownership, fixed] = reply({persona, question: correction, state, history: [{role: 'bot', text: previous}]}).split('\n');
    assert.ok(ownership.includes(field), ownership);
    assert.ok(fixed?.includes(expected) && !fixed.includes(stale), fixed);
    assert.equal(state.corrections.length, 1);
    const next = reply({persona, question: followup, state});
    assert.ok(next.includes(persona === 'carlos' ? 'Sunday' : expected) && !next.includes(stale), next);
  }
});

test('unsupported offline corrections return one honest sentence without changing or saving state', () => {
  for (const [persona, initial, question] of [
    ['alan', 'How do I lift the chorus without making the whole track louder?', 'Correction: -1.5 dBTP'],
    ['carlos', 'Write a one-sentence follow-up saying the bike shop launch is Monday.', 'I meant Tuesday, not Friday.'],
    ['arnold', 'What should I sell?', 'Oops, it’s $10.10'],
  ]) {
    const state = {};
    const previous = reply({persona, question: initial, state});
    const before = structuredClone(state);
    const answer = reply({persona, question, state, history: [{role: 'bot', text: previous}]});
    assert.equal(answer, 'I couldn’t apply that correction offline; reconnect or repeat the full request with the updated detail.');
    assert.deepEqual(state, before);
  }
});

test('online chat carries buyer corrections forward after the original turn is no longer sent', async () => {
  const state = {};
  const requests = [];
  const input = {edition: 'alan', state, pwa: {chatCredentials: async () =>
    ({edition: 'alan', license_key: 'test-key', device_id: 'test-device'})},
  fetchImpl: async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return Response.json({ok: true, reply: 'Use the updated value.'});
  }};
  await onlineReply({...input, question: 'Actually, use the quiet mix.', history: [{role: 'bot', text: 'Use the loud mix.'}]});
  await onlineReply({...input, question: 'Sorry, I meant use the brass mix.', history: [{role: 'bot', text: 'Use the quiet mix.'}]});
  await onlineReply({...input, question: 'What should I use?'});
  assert.deepEqual(requests[2].history, []);
  assert.deepEqual(requests[2].corrections, ['use the quiet mix.', 'use the brass mix.']);
});

test('a cost increase changes the saved price floor, including on a later reminder', () => {
  const state = {};
  const ask = (question, history = []) => reply({persona: 'arnold', question, history, state});
  const initial = ask('My cost is $10.99 per unit and payment fees are 3%. What price floor gives me a 20% margin?');
  assert.match(initial, /\$14\.28/);
  const updated = ask('Actually cost went up to $12.99.', [{role: 'bot', text: initial}]);
  assert.match(updated, /\$16\.88/);
  assert.equal(state.salePricing.cost, 12.99);
  const reminder = ask('What is my price floor again?');
  assert.match(reminder, /\$16\.88/);
  assert.doesNotMatch(reminder, /\$14\.28/);
});

test('a runway question reaches cash math even when it also mentions unpaid invoices', () => {
  for (const ask of ['How much runway do I have?', 'How long can we keep operating?', 'How long will this cash last?']) {
    const question = 'Cash on hand is $12,000. Monthly deficit is $3,000. I have $10,000 in unpaid invoices. ' + ask;
    const input = {persona: 'arnold', question};
    assert.equal(localDoer(input), undefined, 'the chat dispatcher must not take a generic answer instead of the cash path');
    assert.equal(isCashQuestion(question), true);
    const answer = reply({...input, skipDoer: true});
    assert.match(answer, /\$12,000\.00.*\$3,000\.00.*4 months/);
    assert.doesNotMatch(answer, /\$10,000/);
  }
});

test('cash flow questions distinguish what counts as cash from requests to calculate it', () => {
  const question = 'For cash flow, should I count unpaid invoices as cash on hand?';
  assert.equal(isCashQuestion(question), false);
  const answer = localDoer({persona: 'arnold', question});
  assert.match(answer, /sales you haven’t been paid for.*only cash already available/i);
  assert.doesNotMatch(answer, /\?|cash receipts/i);

  const calculation = 'Cash receipts are $5,000 and cash outflows are $3,000. For cash flow, should I count unpaid invoices as cash on hand? What is my cash flow?';
  assert.equal(isCashQuestion(calculation), true);
  assert.equal(localDoer({persona: 'arnold', question: calculation}), undefined);
  assert.match(reply({persona: 'arnold', question: calculation, skipDoer: true}), /\$2,000\.00 surplus/);
});

test('Arnold asks for a missing runway input but ignores runway wording inside a cash definition question', () => {
  const calculation = 'How much runway do I have? I have $5,000 cash on hand and $10,000 in unpaid invoices.';
  assert.equal(isCashQuestion(calculation), true);
  assert.equal(localDoer({persona: 'arnold', question: calculation}), undefined);
  assert.match(reply({persona: 'arnold', question: calculation, skipDoer: true}), /need .*monthly operating deficit/);

  const cashFlow = 'Cash receipts are $5,000. What is my cash flow if I leave unpaid invoices out of cash on hand?';
  assert.equal(isCashQuestion(cashFlow), true);
  assert.equal(localDoer({persona: 'arnold', question: cashFlow}), undefined);
  assert.match(reply({persona: 'arnold', question: cashFlow, skipDoer: true}), /What are your cash outflows/);

  for (const question of [
    'Are unpaid invoices cash on hand?',
    'Should I count unpaid invoices as cash on hand when someone asks “How long will this cash last?”',
  ]) {
    assert.equal(isCashQuestion(question), false);
    assert.match(localDoer({persona: 'arnold', question}), /only cash already available/);
  }
});

test('Arnold asks what the buyer wants to know when cash and profit are unclear', () => {
  assert.equal(reply({persona: 'arnold', question: 'Can you make sense of my cash and profit?'}),
    'Tell me whether you want to know what cash is available or what you earned after costs.');
});

test('a profitable batch does not justify making stock if the next sale loses money or only covers costs', () => {
  const ask = fee => reply({persona: 'arnold', question:
    'I sold a batch of 100 totes at $40 each, with $200 total refunds, $120 fees, $1,200 total production cost and $600 total shipping. ' +
    'What was my batch profit, and what would I earn from the next tote at the same price with $33 production, $6 shipping and $' +
    fee + ' fee? Should I scale?'});
  for (const [fee, nextSale] of [['1.20', '-$0.20'], ['1.00', '$0.00']]) {
    const answer = ask(fee);
    assert.ok(answer.includes('Batch profit: $1,880.00'));
    assert.ok(answer.includes('next sale: ' + nextSale));
    assert.match(answer, /don’t make more stock/);
    assert.doesNotMatch(answer, /make just a few more/i);
  }
  assert.match(ask('0.80'), /make just a few more/i);
});
