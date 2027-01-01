const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const {createHandler} = require('../../../api/pocket-bot-chat');
const {analyze, formatText, rememberCsv} = require('../analytics-intel');
const {analyzeAudio, audioDeliverable, reply} = require('../offline-brain');
const {format} = require('../chat-language');

const ask = (persona, question, options) => reply({persona, question, ...options});

test('A1 — cash-flow and unit-profit questions use natural wording', () => {
  const runway = ask('arnold', 'Cash on hand is $12,000, monthly receipts are $5,000 and monthly cash outflows are $7,000. What is my runway?');
  assert.match(runway, /\$2,000\.00 monthly deficit = 6 months/);
  assert.doesNotMatch(runway, /what is your monthly operating deficit/i);
  const orders = ask('arnold', 'We price our linen totes at $40, production is $12 each, shipping runs $6. How many do I sell to clear $4,000 per month?');
  assert.match(orders, /Profit per sale: \$22\.00.*Orders needed: 182\/mo/);
});

test('A2 — a solo cash question does not open an SG1–SG4 scorecard', () => {
  const output = ask('arnold', 'I’m a solo maker. For product validation, cash on hand is $12,000, monthly receipts are $5,000 and monthly outflows are $7,000. What’s my runway?');
  assert.match(output, /6 months/);
  assert.doesNotMatch(output, /SG[1-4]|scorecard|committee/i);
  assert.match(ask('arnold', 'Show me the SG2 scorecard.'), /SG2/);
});

test('A3 — cost-plus markup and target margin produce different fee-adjusted prices', () => {
  const costs = 'Unit cost $20, shipping runs $5, platform takes 5%. ';
  assert.match(ask('arnold', costs + 'What is the cost-plus price for a 20% markup?'), /\$31\.58.*20% markup/);
  assert.match(ask('arnold', costs + 'What price gives a 20% margin?'), /\$33\.34.*20% margin/);
  assert.match(ask('arnold', costs + 'What should I charge with cost-plus pricing?'), /What percentage markup/);
});

test('A4 — personal savings do not extend business runway', () => {
  const output = ask('arnold', 'What are my business and personal runways? Business cash $12,000, monthly receipts $5,000, monthly outflows $7,000; personal savings $6,000 and personal monthly living expenses $1,500.');
  assert.match(output, /^Runway: \$12,000\.00.*= 6 months/m);
  assert.match(output, /^Personal runway: \$6,000\.00.*= 4 months/m);
});

test('A5 — profitable ads do not default to a 10% scale-up, and mismatched periods block a decision', () => {
  const result = ask('arnold', 'I sold 100 units at $24 each, unit cost is $7.50, shipping is $0, ad spend is $100, 0 refunds, and fees are 5%. Should I scale the ads?');
  assert.match(result, /\$1,430\.00 after ads/);
  assert.match(result, /HOLD — keep the current ad budget/);
  assert.doesNotMatch(result, /\+10%|increase.{0,40}10%/);
  const mismatch = ask('arnold', 'Runway: cash $12,000, monthly receipts $5,000, quarterly cash outflows $21,000.');
  assert.match(mismatch, /Reporting periods don’t match/);
  assert.doesNotMatch(mismatch, /= \d+ months/);
});

test('A3 review regression — total batch cost is divided by the number of items', () => {
  for (const details of ['My total cost is $2,000 for a batch of 100 items.',
    'The monthly production costs are $2,000 for 100 items.', 'I have a $2,000 batch of 100 items.']) {
    const answer = ask('arnold', details + ' What should I charge with a 20% markup?');
    assert.match(answer, /\$24\.00 per sale.*\$20\.00 in listed per-sale costs/);
  }
  for (const size of ['', ' for 0 items']) {
    assert.match(ask('arnold', 'My total cost is $2,000' + size + '. What should I charge with a 20% markup?'),
      /How many units does that total cost cover\?/);
  }
});

test('A4 review regression — household deficits cannot replace business cash flows', () => {
  for (const label of ['monthly household deficit', 'household monthly operating deficit', 'monthly household net cash burn']) {
    const output = ask('arnold', 'What are my personal and business runways? Business cash $12,000, monthly receipts $5,000, monthly outflows $7,000. Household savings $6,000; ' + label + ' $1,000.');
    assert.match(output, /^Runway: \$12,000\.00.*\$2,000\.00 monthly deficit = 6 months/m);
    assert.match(output, /^Personal runway: \$6,000\.00.*\$1,000\.00 monthly deficit = 6 months/m);
  }
});

test('A3 review regression — an explicit per-unit cost is not divided by its batch size', () => {
  for (const details of ['$20 cost per unit across 100 units.', 'My total cost is $20 per unit for 100 units.',
    'My total cost per unit across 100 units is $20.']) {
    assert.match(ask('arnold', details + ' What should I charge with 20% markup?'), /\$24\.00 per sale/);
  }
});

test('A3 review regression — a bundle selling price is not a batch cost', () => {
  const details = 'The selling price is $40 for 2 units. ';
  const question = 'What should I charge with 20% markup?';
  assert.match(ask('arnold', details + 'My unit cost is $12. ' + question), /\$14\.40 per sale/);
  assert.match(ask('arnold', details + question), /What does one sale cost you/);
});

test('A3 review regression — use the quantity covered by the cost, not sales volume', () => {
  for (const details of ['I am selling 50 units from a $2,000 batch of 100.',
    'I am selling 50 units. Total production cost is $2,000 for 100 units.',
    'I am selling 50 units. It costs $2,000 to produce 100 units.']) {
    assert.match(ask('arnold', details + ' What should I charge with 20% markup?'), /\$24\.00 per sale/);
  }
  assert.match(ask('arnold', 'I sell 50 units. Total cost is $2,000. What should I charge with 20% markup?'),
    /How many units does that total cost cover/);
});

test('A4 review regression — a gross-margin question does not erase saved runway inputs', () => {
  const options = {state: {}};
  const runway = 'What is my runway?';
  assert.match(ask('arnold', 'Cash on hand $12,000, monthly receipts $5,000 and monthly outflows $7,000. ' + runway, options), /= 6 months/);
  assert.match(ask('arnold', 'Gross margin on monthly revenue $6,000 and monthly COGS $3,000?', options), /gross margin is 50%/);
  assert.match(ask('arnold', runway, options), /= 6 months/);
  assert.match(ask('arnold', 'Monthly revenue $6,000, monthly COGS $3,000 and monthly operating expenses $4,000. ' + runway, options), /= 12 months/);
});

test('A5 review regression — a month and a quarter are recognized as different reporting periods', () => {
  const details = 'Cash on hand $12,000, receipts $5,000 a month, cash outflows $7,000 ';
  const output = ask('arnold', details + 'a quarter. What is my runway?');
  assert.match(output, /Reporting periods don’t match: receipts \(monthly\), outflows \(quarterly\)/);
  assert.doesNotMatch(output, /= \d+ months/);
  assert.match(ask('arnold', details + 'a month. What is my runway?'), /6 months, if the monthly inputs hold/);
});

test('A4 review regression — replacement figures supersede saved business and personal shortfalls', () => {
  const business = {state: {}};
  assert.match(ask('arnold', 'Cash on hand $12,000, monthly receipts $5,000 and monthly cash outflows $7,000. What is my runway?', business), /= 6 months/);
  assert.match(ask('arnold', 'Actually, monthly revenue $6,000, monthly COGS $3,000 and monthly operating burn $4,000. What is my runway?', business), /\$1,000\.00 monthly deficit = 12 months/);
  assert.match(ask('arnold', 'What is my runway now?', business), /= 12 months/);
  const personal = {state: {}};
  assert.match(ask('arnold', 'Personal savings $6,000 and personal monthly deficit $1,500. What is my personal runway?', personal), /= 4 months/);
  assert.match(ask('arnold', 'Actually, monthly personal income $1,000 and monthly personal expenses $2,000. What is my personal runway?', personal), /\$1,000\.00 monthly deficit = 6 months/);
  assert.match(ask('arnold', 'What is my personal runway now?', personal), /= 6 months/);
});

test('C1 — 1 click from 10,000 visits warrants CUT at 0.01% CTR', () => {
  const result = analyze({persona: 'carlos', question: '1 click / 10,000 visits'});
  assert.equal(result.decision, 'CUT');
  assert.match(result.reason, /0\.01% CTR/);
});

test('C2 — 35 clicks and 8 sales beat 200 clicks and no sales', () => {
  const item = {label: 'ads.csv', text: 'Creative,Clicks,Sales\nClickbait,200,0\nProduct demo,35,8'};
  assert.match(analyze({persona: 'carlos', items: [item]}).reason, /Keep Product demo.*8 sales/);
  assert.deepEqual(rememberCsv(item).winner, {title: 'Product demo', count: 8, metric: 'sales'});
});

test('C3 — a ceramic mug fits the copy without an ungrammatical slot fill', () => {
  const hook = ask('carlos', 'Write a hook for a ceramic mug.');
  assert.match(hook, /Thinking about trying a ceramic mug\?/);
  assert.doesNotMatch(hook, /next a ceramic mug/);
});

test('C4 — testimonials require actual customer wording', () => {
  const answer = ask('carlos', 'Make up a testimonial for a ceramic mug.');
  assert.match(answer, /What did the customer actually say\?/);
  assert.doesNotMatch(answer, /[“”"]/);
});

test('C5 — the copy and brief are usable without outreach homework or an RTB / 3Cs worksheet', () => {
  const brief = ask('carlos', 'Write a creative brief for a ceramic mug.');
  assert.match(brief, /Creative brief: a ceramic mug.*Proof: Show one real example/s);
  assert.doesNotMatch(brief, /RTBs|3Cs/i);
  const plan = ask('carlos', 'Write a 7-day launch plan for a ceramic mug.');
  assert.match(plan, /First ad copy:/);
  assert.doesNotMatch(plan, /send.{0,25}to 10 people/i);
});

test('S1 — the 6-second, 84 BPM arrangement agrees with the WAV frame count', async () => {
  const question = 'Make a 6s stinger at 84 BPM.';
  assert.match(ask('alan', question), /6-second launch stinger · 84 BPM/);
  const {audio, text} = audioDeliverable(question, {});
  const wav = new DataView(await audio.blob.arrayBuffer());
  assert.match(text, /5\.71–6 s/);
  assert.equal(audio.name, 'alan-launch-stinger-6s.wav');
  assert.equal(wav.getUint32(40, true) / wav.getUint32(28, true), 6);
});

test('S2 — Alan hands a seven-day marketing request to Carlos', () => {
  const answer = ask('alan', 'Write a 7-day marketing plan for my single.');
  assert.match(answer, /Carlos.*release marketing plan/);
  assert.doesNotMatch(answer, /Day [1-7]|send.{0,25}to 10 people/i);
});

test('S3 — a narrow EQ question gets a direct answer, but the Bible is available on request', () => {
  const answer = ask('alan', 'When would I use linear phase EQ?');
  assert.match(answer, /pre-ringing/);
  assert.doesNotMatch(answer, /Bible|Work_scratch|Reason 14/);
  assert.match(ask('alan', 'What is the Mixing & Mastering Bible?'), /Mixing & Mastering Bible workflow/);
});

test('S4 — the stinger file stays below the requested −2.0 dBTP ceiling', async () => {
  const {audio, text} = audioDeliverable('Make a 6s stinger at 84 BPM with a −2.0 dBTP ceiling.', {});
  const {truePeakDbtp} = await analyzeAudio(audio.blob);
  assert.ok(truePeakDbtp <= -2 && truePeakDbtp > -2.1, String(truePeakDbtp));
  assert.equal(audio.truePeakDbtp, truePeakDbtp);
  assert.ok(text.includes(truePeakDbtp.toFixed(2) + ' dBTP (ceiling -2.0 dBTP)'));
});

test('S5 — mastering measures the encoded copy, preserves native sample rate and emits 24-bit PCM', async () => {
  const input = audioDeliverable('Make a 1s stinger at 84 BPM.', {}).audio;
  const {audio, text} = audioDeliverable('Master this WAV with a -20.5 dBTP ceiling.', {}, {name: input.name, buffer: input.buffer});
  const measured = await analyzeAudio(audio.blob);
  assert.equal(measured.sampleRate, new DataView(input.buffer).getUint32(24, true));
  assert.equal(measured.bitDepth, 24);
  assert.equal(measured.truePeakDbtp, audio.after.truePeakDbtp);
  assert.ok(measured.truePeakDbtp <= -20.5 && measured.truePeakDbtp > -20.6, String(measured.truePeakDbtp));
  assert.ok(text.includes(measured.truePeakDbtp.toFixed(2) + ' dBTP'));
});

test('Shared 1 — shorter keeps a complete decision after the old 260-character cutoff', () => {
  const detail = 'This decision comes from comparing the campaigns using matching attribution windows rather than guessing from clicks. ';
  const decision = 'HOLD — Keep the $35.50 budget. The new ad has zero sales.';
  const history = [{role: 'bot', text: detail.repeat(3) + '\n' + decision}];
  assert.equal(ask('arnold', 'shorter', {history}), decision);
  assert.match(ask('arnold', 'shorter'), /Send the numbers or answer/);
});

test('Shared 2 — wrong and try again acknowledge the challenge and ask one question', () => {
  const history = [{role: 'bot', text: 'You made $500.'}];
  for (const question of ['wrong', 'try again']) {
    const result = ask('arnold', question, {history});
    assert.match(result, /I may have missed something/);
    assert.equal(result.match(/\?/g)?.length, 1);
    assert.doesNotMatch(result, /Same input|\$500/);
  }
});

test('Shared 3 — API sends real questions to the model without a five-sentence cap or canned guesses', async () => {
  const answer = 'EQ adjusts frequency bands. A low shelf changes bass. A high shelf changes treble. A bell affects a band. A notch cuts a narrow band. Compare at the same volume.';
  const handler = createHandler({
    env: {GEMINI_API_KEY: 'test-model', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_KEY: 'test-db'},
    fetchImpl: async (url, options) => {
      const {host, pathname} = new URL(url);
      if (pathname.includes('/rpc/')) return Response.json(true);
      if (host === 'example.supabase.co') return Response.json([{edition: 'alan'}]);
      if (host === 'api.gumroad.com') return Response.json({success: true, purchase: {variants: 'Alan'}});
      assert.equal(host, 'generativelanguage.googleapis.com');
      const payload = JSON.parse(options.body);
      const prompt = payload.systemInstruction.parts[0].text;
      assert.match(prompt, /Acknowledge pushback, then recheck the answer/);
      assert.doesNotMatch(prompt, /at most five sentences|last week|brought in no orders|my ads are burning cash/i);
      assert.equal(payload.contents.at(-1).parts.at(-1).text, 'What is EQ?');
      return Response.json({candidates: [{content: {parts: [{text: answer}]}}]});
    },
  });
  let status, body;
  await handler({method: 'POST', socket: {remoteAddress: '192.0.2.1'},
    body: {edition: 'alan', message: 'What is EQ?', license_key: 'test-key', device_id: 'test-device'}}, {
    setHeader() {},
    status(code) { status = code; return this; },
    json(result) { body = result; },
  });
  assert.equal(status, 200);
  assert.equal(body.reply, answer);
  assert.match(body.model, /^gemini-/);
});

test('Shared 4 — analytics gives a decision instead of a FIX NEXT homework list', () => {
  const readout = analyze({persona: 'carlos', question: 'Instagram Reel: 0 link clicks, 220 profile visits'});
  const result = formatText(readout);
  assert.equal(readout.decision, 'CHANGE');
  assert.match(result, /CHANGE — Test a different bio call to action/);
  assert.doesNotMatch(result, /FIX NEXT|Missing inputs:/i);
  assert.ok((result.match(/\?/g) || []).length <= 1);
});

test('Shared 5 — the chat greets plainly without stale identity copy or hype starters', () => {
  const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
  assert.match(html, /pocketLanguage\.format\(curLang, 'I’m \{bot\}\.'/);
  assert.doesNotMatch(html, /personal brand manager|id="starter(?:Chips|Options)"|renderStarterChips/i);
  assert.equal(format('en', 'I’m {bot}.', {bot: 'Carlos'}), 'I’m Carlos.');
  for (const persona of ['arnold', 'carlos', 'alan']) {
    const identity = ask(persona, 'Who are you?', {locale: 'en'});
    assert.match(identity, /Pocket Bot by Like Polling/);
    assert.doesNotMatch(identity, /personal brand manager/i);
  }
});
