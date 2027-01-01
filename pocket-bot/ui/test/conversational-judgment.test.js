const assert = require('node:assert/strict');
const test = require('node:test');
const {reply} = require('../offline-brain.js');

const ask = (persona, question, state = {turns: []}, options = {}) =>
  reply({persona, question, state, items: [], ...options});
const cleanConversation = output => {
  assert.doesNotMatch(output, /The inputs don’t change that result|Compare a revised amount|To revise the result from|pin down what changed/);
  return output;
};

test('personas answer smalltalk and gratitude like people in English, Portuguese and Spanish', () => {
  for (const persona of ['carlos', 'arnold', 'alan']) {
    cleanConversation(ask(persona, 'hey'));
    cleanConversation(ask(persona, 'ok thanks'));
  }
  assert.match(cleanConversation(ask('carlos', 'valeu!')), /Tam junto/);
  assert.match(cleanConversation(ask('arnold', 'hola')), /número, coste o decisión/);
  assert.match(cleanConversation(ask('alan', 'olá', {turns: []}, {locale: 'pt-PT'})), /misturar, corrigir ou criar/);
});

test('pushback tightens the prior answer without scare-quote parroting or a lecture', () => {
  const state = {turns: []};
  const first = ask('carlos', 'Write a LinkedIn post.', state);
  assert.match(first, /What are we announcing/);
  const shorter = cleanConversation(ask('carlos', 'no, shorter', state));
  assert.ok(shorter.length <= first.length);
  assert.doesNotMatch(shorter, /“.*”/);

  const retryState = {turns: [{intent: 'start', inputs: {}, changes: {}, topic: 'draft', body: first}]};
  const retry = cleanConversation(ask('alan', 'that sucks, try again', retryState));
  assert.match(retry, /^I may have missed something\. Which part should I recheck\?$/);
  assert.doesNotMatch(retry, /corporate|sorry|apolog/i);
});

test('shorter summarizes the displayed answer without chopping a long sentence or losing the decision', () => {
  const explanation = 'Measurement from the same reporting window supports that choice, rather than the other campaign whose attribution could not be verified. ';
  const history = [{role: 'bot', text: explanation.repeat(3) + '\nHOLD — Keep the $35.50 budget. The new ad has zero sales.'}];
  assert.equal(ask('arnold', 'shorter', {}, {history}), 'HOLD — Keep the $35.50 budget. The new ad has zero sales.');
  assert.match(ask('arnold', 'shorter'), /Send the numbers or answer/);
});

test('wrong and try again acknowledge the disagreement instead of echoing the previous result', () => {
  for (const prompt of ['wrong', 'try again']) {
    const history = [{role: 'bot', text: 'You made $500.'}];
    const answer = ask('arnold', prompt, {}, {history});
    assert.match(answer, /I may have missed something\. Which part should I recheck\?$/);
    assert.doesNotMatch(answer, /Same input|\$500/);
  }
});

test('venting gets a concrete human response in each lane without unfilled placeholders', () => {
  assert.match(cleanConversation(ask('carlos', 'my ads are burning cash')), /Which product and buyer/);
  assert.match(cleanConversation(ask('arnold', 'my ads are burning cash')), /What did you spend, and how many paid orders/);
  assert.match(cleanConversation(ask('alan', 'my ads are burning cash')), /Arnold is the right brain/);
  assert.match(cleanConversation(ask('carlos', 'meus anúncios estão queimando dinheiro')), /Qual produto/);
  assert.match(cleanConversation(ask('arnold', 'mis anuncios están quemando dinero')), /Cuánto gastaste/);
});

test('Alan answers ordinary audio vocabulary questions instead of using the broken fallback', () => {
  const output = cleanConversation(ask('alan', 'what is eq?'));
  assert.match(output, /equalization/);
  assert.match(output, /Try turning the lows down a little/);
  assert.doesNotMatch(output, /Compare the disputed passage/);
});

test('Arnold recomputes a natural burn-cut follow-up from the prior calculation', () => {
  const state = {turns: []};
  const initial = ask('arnold', 'Monthly revenue $1000; monthly COGS $400; monthly operating burn $500', state);
  assert.match(initial, /\$100\.00 surplus/);
  const followup = cleanConversation(ask('arnold', 'and if I cut burn in half?', state));
  assert.match(followup, /operating burn \$250\.00 = \$350\.00 surplus/);
  assert.doesNotMatch(followup, /^Same inputs, same result/);
});

test('shortening a structured offer keeps the offer content after its heading', () => {
  const state = {turns: []};
  ask('carlos', 'write a one-page offer for a pocket bot for solo creators', state);
  const shorter = cleanConversation(ask('carlos', 'no, shorter', state));
  assert.match(shorter, /Buyer:/);
  assert.match(shorter, /Promise:/);
  assert.doesNotMatch(shorter, /^One-page offer$/);
});

test('why after ad-burn advice explains that advice instead of the greeting answer', () => {
  const state = {turns: []};
  ask('arnold', 'my ads are burning cash', state);
  const output = cleanConversation(ask('arnold', 'why?', state));
  assert.match(output, /ad spend is a cost until paid orders prove payback/);
  assert.doesNotMatch(output, /blank greeting/);
});

test('localized ad explanations survive inverted punctuation and short follow-ups', () => {
  const state = {turns: []};
  ask('arnold', 'mis anuncios están quemando dinero', state);
  const output = cleanConversation(ask('arnold', '¿por qué?', state));
  assert.match(output, /gasto en anuncios es coste/);
  assert.doesNotMatch(output, /ad spend is a cost/);
});

test('ad follow-ups keep the complaint language even in an English interface', () => {
  const state = {turns: []};
  ask('arnold', 'meus anúncios estão queimando dinheiro', state);
  const output = cleanConversation(ask('arnold', 'por que?', state));
  assert.match(output, /gasto com anúncio é custo/);
  assert.doesNotMatch(output, /ad spend is a cost/);
});

test('shortening ad advice preserves its context for a why follow-up', () => {
  const state = {turns: []};
  ask('arnold', 'my ads are burning cash', state);
  const shorter = cleanConversation(ask('arnold', 'no, shorter', state));
  assert.match(shorter, /cost test/);
  const output = cleanConversation(ask('arnold', 'why?', state));
  assert.match(output, /ad spend is a cost until paid orders prove payback/);
});

test('an explicitly Spanish why follow-up overrides the prior advice language', () => {
  const state = {turns: []};
  ask('arnold', 'my ads are burning cash', state);
  const output = cleanConversation(ask('arnold', 'por qué?', state));
  assert.match(output, /gasto en anuncios es coste/);
  assert.doesNotMatch(output, /ad spend is a cost/);
});

test('why after a missing-prior clarification explains the missing answer instead of a greeting', () => {
  const state = {turns: []};
  ask('carlos', 'no, shorter', state);
  const output = cleanConversation(ask('carlos', 'why?', state));
  assert.match(output, /no earlier draft or result to revise/);
  assert.doesNotMatch(output, /blank greeting/);
});

test('inverted accented Spanish why follow-ups use Spanish', () => {
  const state = {turns: []};
  ask('arnold', 'my ads are burning cash', state);
  const output = cleanConversation(ask('arnold', '¿por qué?', state));
  assert.match(output, /gasto en anuncios es coste/);
});

test('unaccented por que follows the prior reply language instead of forcing Portuguese', () => {
  const state = {turns: []};
  ask('arnold', 'mis anuncios están quemando dinero', state);
  const output = cleanConversation(ask('arnold', 'por que?', state));
  assert.match(output, /gasto en anuncios es coste/);
});

test('Portuguese clarification follow-ups are recognized and answered', () => {
  const state = {turns: []};
  ask('carlos', 'no, shorter', state);
  const output = cleanConversation(ask('carlos', 'por quê?', state));
  assert.match(output, /ainda não existe texto ou resultado anterior/);
});

test('a hypothetical burn cut does not overwrite the actual burn for later runway', () => {
  const state = {turns: []};
  ask('arnold', 'Runway: monthly revenue $1000, monthly COGS $400, monthly operating burn $700, cash $1200.', state);
  const scenario = cleanConversation(ask('arnold', 'and if I cut burn in half?', state));
  assert.match(scenario, /operating burn \$350\.00/);
  const current = cleanConversation(ask('arnold', 'what is my current runway?', state));
  assert.match(current, /monthly deficit = 12 months/);
  assert.doesNotMatch(current, /24 months/);
});

test('follow-ups after small talk still answer instead of inheriting a missing social action', () => {
  const state = {turns: []};
  ask('arnold', 'hey', state);
  const output = cleanConversation(ask('arnold', 'why?', state));
  assert.match(output, /blank greeting gives me no number or decision/);
});

test('repeated unmatched fallback never emits the retired robotic finance error', () => {
  const state = {turns: []};
  for (const persona of ['carlos', 'arnold', 'alan']) {
    const first = ask(persona, 'unmatched conversational phrase', {turns: []});
    const second = cleanConversation(ask(persona, 'unmatched conversational phrase', state));
    assert.notEqual(second, '');
    assert.doesNotMatch(second, /Compare a revised amount, currency or period/);
    assert.ok(first);
  }
});
