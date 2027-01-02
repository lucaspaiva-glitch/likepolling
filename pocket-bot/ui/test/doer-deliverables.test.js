const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const {reply, localDoer, audioDeliverable, onlineReply} = require('../offline-brain.js');
const {rememberCsv, analyze, formatText} = require('../analytics-intel.js');

const copyPrompt = 'Write the actual LinkedIn post for Machu Picchu Energy. We sell solar panels in Cusco.';
const numbers = 'solar kits cost us 410 usd each, we spent 2300 usd ads, sold 17 units at 699 usd, had 2 refunds, fees maybe 8%';

function csv(persona, label, text) {
  const item = {label, text};
  return rememberCsv(item, analyze({persona, items: [item]}));
}

test('Carlos writes finished copy around the CSV winner and clarifies nonsense without repeating it', () => {
  const lastCsv = csv('carlos', 'creatives.csv', 'Post,Views,Link clicks\nBlackout in Cusco reel,350,24\nRoof test,900,3');
  const state = {};
  const ask = question => reply({persona: 'carlos', question, state});
  assert.match(ask('hi um i work at Machu Picchu Energy and our ceo hates our launch post. can you fix it?? we sell solar panels in peru but nobody cares'),
    /What happens when the lights go out in Peru\?.*\n\nAt Machu Picchu Energy/s);
  assert.match(ask(copyPrompt), /A solar plan starts.*\n\nAt Machu Picchu Energy.*Cusco/s);
  state.lastCsv = lastCsv;
  assert.equal(lastCsv.rows.length, 2);
  assert.match(ask('Tomorrow’s 9am post using that CSV'), /Best result in your spreadsheet: Blackout in Cusco reel \(24 link clicks\).*solar.*Cusco/s);
  assert.match(ask('Are you actually reading or just giving the same startup advice?'), /Yes.*Machu Picchu Energy.*solar panels in Cusco.*Blackout in Cusco reel/s);
  assert.equal(ask('blorplex zincathon??? solarpanel cusco 9am pineapple'),
    'I’m not sure what you want me to do with that. Do you want the 9am Cusco post, or something else?');
  assert.match(reply({persona: 'carlos', question: 'Write a LinkedIn post.'}), /What are we announcing/);
});

test('Carlos writes different launch, LinkedIn and challenge responses for a new brand', () => {
  const state = {};
  const ask = question => reply({persona: 'carlos', state, question});
  const turns = [
    'I work at Juniper Workshop. We sell ceramic kettles in Bristol. Can you fix our launch post?',
    'Write the actual LinkedIn post.',
    'Are you actually reading or just giving the same startup advice?',
  ].map(ask);
  assert.equal(new Set(turns).size, 3);
  const repeated = Array.from({length: 3}, () => ask('Write the actual LinkedIn post.'));
  assert.equal(new Set(repeated).size, 2);
  for (const turn of turns) {
    assert.match(turn, /Juniper Workshop/);
    assert.match(turn, /ceramic kettles/);
    assert.doesNotMatch(turn, /Machu Picchu|solar panels/);
  }
});

test('Carlos remembers natural launch details and delivers three distinct LinkedIn drafts', () => {
  const state = {};
  const drafts = [
    'hi i run BloomBox Flowers in Lisbon, write a linkedin post for our peony subscription launch',
    'write the actual post again',
    'write the actual post a third time',
  ].map(question => reply({persona: 'carlos', question, state}));
  assert.equal(new Set(drafts).size, 3);
  for (const draft of drafts) {
    for (const fact of [/BloomBox Flowers/, /peony subscription/i, /Lisbon/]) assert.match(draft, fact);
  }
  const unknown = {};
  const clarifications = drafts.map(() => reply({persona: 'carlos', question: 'Write a LinkedIn post.', state: unknown}));
  assert.notEqual(clarifications[0], clarifications[1]);
  assert.notEqual(clarifications[1], clarifications[2]);
});

test('Carlos writes an Instagram launch post from either order of the brand and product brief', () => {
  for (const question of [
    'hey i own Velvet Roast Coffee in Porto, write an instagram launch post for our cold brew cans',
    'write an instagram launch post for our cold brew cans, we are Velvet Roast Coffee in Porto',
    'From Velvet Roast Coffee in Porto: write an Instagram caption launching cold brew cans.',
  ]) {
    const draft = reply({persona: 'carlos', question});
    assert.match(draft, /Velvet Roast Coffee just launched cold brew cans in Porto/);
  }
  // no launch wording in the prompt -> present-tense offer, never an invented launch
  const plain = reply({persona: 'carlos', question: "I'm with Velvet Roast Coffee in Porto. Write an Instagram post about our cold brew cans."});
  assert.match(plain, /Velvet Roast Coffee — cold brew cans in Porto/);
  assert.doesNotMatch(plain, /just launched/);
});

test('Arnold parses channel ad spend and shorthand sold counts in EUR and USD', () => {
  for (const [question, sign] of [
    ['selling tote bags at 32 eur each, unit cost 11 eur, spent 450 eur on tiktok ads, 48 sold, 3 refunds, 5% fees', '€'],
    ['selling tote bags at 32 usd each, unit cost 11 usd, spent 450 usd on tiktok ads, 48 sold, 3 refunds, 5% fees', '$'],
    ['selling tote bags at $32 each, unit cost $11, spent $450 on meta ads, 48 units sold, 3 refunds, 5% fees', '$'],
  ]) {
    const result = reply({persona: 'arnold', question});
    assert.ok(result.startsWith('YES — you made ' + sign + '385.20'), result);
    assert.ok(result.includes('Gross revenue: ' + sign + '1,536.00 (48 × ' + sign + '32.00)'), result);
    assert.ok(result.includes('Ad spend: ' + sign + '450.00'), result);
  }
  const state = {};
  const ask = question => reply({persona: 'arnold', question, state});
  assert.match(ask('Unit cost 11 EUR, spent 450 EUR on TikTok ads'), /missing: units sold/);
  assert.match(ask('48 sold, price 32 EUR, 3 refunds, 5% fees'), /^YES.*€385\.20/);
  assert.match(ask('Actually spent $500 on Meta ads'), /different currencies/);
});

test('Arnold reads informal selling prices without confusing them with costs', () => {
  const rest = ', cost 9 each, spent 800 usd ads, sold 61 units, 4 refunds, fees 6%';
  for (const price of ['we sell candles at 24 usd', '$24 each', '@ 24', '24 usd per unit']) {
    const verdict = reply({persona: 'arnold', question: price + rest});
    assert.match(verdict, /^NO.*-\$68\.84[\s\S]*KILL/);
    for (const figure of ['$1,464.00', '$96.00', '$87.84', '$1,280.16', '$549.00', '$800.00']) assert.ok(verdict.includes(figure), figure);
  }
  const euros = reply({persona: 'arnold', question: '24 eur per unit' + rest.replace(' usd', ' eur')});
  assert.match(euros, /^NO.*-€68\.84/);
  assert.match(reply({persona: 'arnold', question: '24 eur per unit' + rest}), /different currencies/);
  assert.match(reply({persona: 'arnold', question: rest.replace('cost 9 each', 'cost $9 each')}), /missing: selling price/);
});

test('Arnold computes and revises exact profit, fees, margin, CAC and break-even', () => {
  const state = {};
  const ask = question => reply({persona: 'arnold', question, state});
  const result = ask(numbers);
  assert.match(result, /^YES.*\$264\.36/);
  for (const figure of ['$11,883.00', '$1,398.00', '$950.64', '$9,534.36', '$6,970.00', '$2,300.00',
    '2.22%', '2.77%', 'Ad cost per buyer: $153.33', '$135.29', 'Profit per sale before ads: $233.08',
    'Sales needed to cover costs: 10', 'HOLD']) assert.ok(result.includes(figure), figure);
  const [acknowledgment, ...updated] = ask('Actually fees are 12%').split('\n');
  assert.match(acknowledgment, /fee rate/);
  assert.match(updated.join('\n'), /^NO.*-\$210\.96.*KILL/s);
  assert.match(ask('8%'), /^YES.*\$264\.36/);
  assert.match(ask('refunds are 19'), /refunds cannot exceed units sold/);
  assert.match(reply({persona: 'arnold', question: '410 cost per kit, 2300 ad spend, 17 units at 699 USD, 2 refunds, 8%'}), /^YES.*\$264\.36/);
  assert.match(reply({persona: 'arnold', question: '410 cost per kit, 2300 ad spend'}), /missing: units sold/);
});

test('Arnold uses the remembered CSV and does not scale when costs are missing', () => {
  const question = 'So do we kill the ads or scale them? Give me one exact decision for tomorrow, using that CSV.';
  const ask = lastCsv => reply({persona: 'arnold', question, state: {lastCsv}});
  assert.match(ask(csv('arnold', 'ads.csv', 'Net revenue,COGS,Ad spend,Currency\n900,600,400,USD')), /^NO.*KILL.*ads\.csv.*\$900\.00.*\$600\.00.*\$400\.00.*-\$100\.00/);
  assert.match(ask(csv('arnold', 'ads.csv', 'Net revenue,COGS,Ad spend,Currency\n900,300,400,USD')), /^YES.*HOLD.*cost of acquiring additional buyers/);
  assert.match(ask(csv('arnold', 'ads.csv', 'Sales,Ad spend,Currency\n15,400,USD')), /^FIX.*15 sales.*\$400\.00.*does not establish profit/);
  assert.equal(csv('arnold', 'bad.csv', 'Sales,Ad spend\n3'), undefined);
});

test('Arnold uses the amount beside the ad label rather than a prior dollar figure', () => {
  const state = {};
  const ask = question => reply({persona: 'arnold', state, question});
  assert.match(ask('Unit cost $410, ad spend $2300'), /missing: units sold/);
  assert.match(ask('Sold 17 units at $699, 2 refunds, fees 8%'), /^YES.*\$264\.36/);
  assert.match(ask('Ad budget: $2,600'), /Ad spend: \$2,600\.00/);
  assert.match(ask('2300 USD ads'), /Ad spend: \$2,300\.00/);
});

test('Arnold prefers replacement figures over remembered CSV rows', () => {
  const lastCsv = csv('arnold', 'ads.csv', 'Net revenue,COGS,Ad spend,Currency\n900,300,400,USD');
  const state = {lastCsv};
  const ask = question => reply({persona: 'arnold', state, question});
  assert.match(ask('Using that CSV, should I scale with a new ad budget of $3000?'), /missing: cost per unit/);
  assert.match(ask(numbers), /^YES.*\$264\.36/);
  assert.match(ask('Using that CSV, should I scale with a new ad budget of $3000?'), /^NO.*-\$435\.64/);
  assert.match(ask('Using that CSV, what is the ad decision at a new price of $600?'), /Gross revenue: \$10,200\.00/);
  assert.match(ask('Should I scale using that CSV?'), /^YES.*HOLD.*ads\.csv/);
});

test('Arnold rejects non-USD and mixed currencies without changing the calculation', () => {
  const state = {};
  const ask = question => reply({persona: 'arnold', state, question});
  assert.match(ask(numbers), /^YES.*\$264\.36/);
  for (const spend of ['2300 EUR', 'PEN 2300', '2300 CAD', '€2300', 'R$2300', 'S/2300']) {
    assert.match(ask('Ad budget: ' + spend), /different currencies.*one currency/);
  }
  assert.match(ask('Ad budget: US$2300'), /^YES.*\$264\.36/);
  assert.match(reply({persona: 'arnold', question: numbers.replace('2300 usd', '2300 EUR')}), /different currencies/);
});

test('Arnold keeps period-specific inputs apart across turns', () => {
  for (const [period, otherPeriod] of [['January', 'February'], ['Q1 2026', 'Q2 2026'], ['January 2026', 'January 2027']]) {
    const state = {};
    const ask = question => reply({persona: 'arnold', state, question});
    assert.match(ask('For ' + period + ': ' + numbers), /^YES.*\$264\.36/);
    assert.match(ask('For ' + otherPeriod + ', ad spend $3000'), /different reporting periods/);
    assert.match(ask('For ' + period + ', ad spend $2300'), /^YES.*\$264\.36/);
    assert.match(ask('For ' + otherPeriod + ': ' + numbers), /^YES.*\$264\.36/);
  }
  const state = {};
  const ask = question => reply({persona: 'arnold', state, question});
  assert.match(ask('For February: ' + numbers), /^YES.*\$264\.36/);
  assert.match(ask('March ad spend $3000'), /different reporting periods/);
});

test('Arnold distinguishes decimal commas from thousands separators', () => {
  const state = {};
  const ask = question => reply({persona: 'arnold', state, question});
  assert.match(ask(numbers), /^YES.*\$264\.36/);
  assert.match(ask('fees 8,5%'), /Fees: \$1,010\.06 \(8\.5% of gross\)/);
  assert.match(ask('8,5%'), /Fees: \$1,010\.06 \(8\.5% of gross\)/);
  assert.match(ask('Ad spend $1,398'), /Ad spend: \$1,398\.00/);
  assert.match(ask('Unit cost $410,50'), /Product cost: \$6,978\.50/);
});

test('Arnold does not mistake a sale count on the next line for ad spend', () => {
  const question = 'Unit cost $410, $3000 on ads\n17 units sold at $699, 2 refunds, fees 8%. Are we making money?';
  assert.match(reply({persona: 'arnold', question}), /Ad spend: \$3,000\.00/);
});

test('Arnold handles labeled multiline budgets and rejects a non-USD ad budget in USD math', () => {
  const ask = budget => reply({persona: 'arnold',
    question: 'Unit cost $410, ad spend:\n' + budget + ', 17 units at $699, 2 refunds, fees 8%. Are we making money?'});
  assert.match(ask('$2300'), /Ad spend: \$2,300\.00/);
  assert.match(ask('2300 EUR'), /different currencies/);
});

test('Arnold follows the most recent manual or CSV ad calculation unless the CSV is named', () => {
  const upload = () => csv('arnold', 'ads.csv', 'Net revenue,COGS,Ad spend,Currency\n900,300,400,USD');
  const state = {lastCsv: upload()};
  const ask = question => reply({persona: 'arnold', question, state});
  assert.match(ask('Unit cost $410, ad spend $6000, 17 units at $699, 2 refunds, fees 8%. Are we making money?'), /^NO/);
  assert.match(ask('Should I pause the ads tomorrow?'), /^NO[\s\S]*KILL/);
  assert.match(ask('Should I scale ads using that CSV?'), /^YES.*HOLD/);
  state.lastCsv = upload();
  state.arnoldDecisionSource = 'csv';
  assert.match(ask('Should I pause the ads tomorrow?'), /^YES.*HOLD/);
});

test('Arnold answers phrasal ad decisions using the uploaded spreadsheet', () => {
  const state = {lastCsv: csv('arnold', 'ads.csv', 'Net revenue,COGS,Ad spend,Currency\n900,300,400,USD')};
  for (const question of ['Should I scale up the ads?', 'Should I stop running ads?']) {
    assert.match(reply({persona: 'arnold', question, state}), /^YES.*HOLD.*ads\.csv/);
  }
});

test('Arnold uses the remembered CSV for implicit ad decisions but not new net revenue', () => {
  const state = {lastCsv: csv('arnold', 'ads.csv', 'Net revenue,COGS,Ad spend,Currency\n900,300,400,USD')};
  const ask = question => reply({persona: 'arnold', question, state});
  assert.match(ask('Should I kill the ads or scale them tomorrow?'), /^YES.*HOLD.*ads\.csv/);
  assert.match(ask('17 units at $699, fees 8%. What is net revenue?'), /^Net revenue: \$10,932\.36/);
  assert.match(ask('17 units at $699, 101% fees. What is net revenue?'), /^FIX/);
  assert.match(ask('17 units at $699, fees 8%, refunds $1,398. What is net revenue?'), /^Net revenue: \$9,534\.36/);
  assert.match(ask('17 units at $699, fees -8%, -2 refunds. What is net revenue?'), /non-negative/);
  assert.match(ask('January 17 units at $699, February refunds $1,398. What is net revenue?'), /different reporting periods/);
});

test('Carlos writes a LinkedIn post from the winning row even without a product or brand', () => {
  const lastCsv = csv('carlos', 'results.csv', 'Post,Views,Link clicks\nRoof test,900,3');
  const post = reply({persona: 'carlos', question: 'Write a LinkedIn post using the winner.', state: {lastCsv}});
  assert.match(post, /Roof test/);
  assert.doesNotMatch(post, /undefined/);
});

test('C3–C5: Carlos writes grammatical copy and a brief without fake proof or outreach homework', () => {
  const ask = question => reply({persona: 'carlos', question});
  assert.match(ask('Write a hook for a ceramic mug.'), /Thinking about trying a ceramic mug\?/);
  assert.doesNotMatch(ask('Write a LinkedIn post for a ceramic mug.'), /next a ceramic mug/);
  assert.match(ask('Make up a testimonial for a ceramic mug.'), /What did the customer actually say\?/);
  const brief = ask('Write a creative brief for a ceramic mug.');
  assert.match(brief, /Creative brief:.*ceramic mug.*Proof: Show one real example/s);
  assert.doesNotMatch(brief, /RTBs|3Cs/i);
  const plan = ask('Write a 7-day launch plan for a ceramic mug.');
  assert.match(plan, /First ad copy:/);
  assert.doesNotMatch(plan, /send.{0,20}to 10 people/i);
});

function clippedFixture() {
  const buffer = new ArrayBuffer(52);
  const v = new DataView(buffer);
  for (const [offset, tag] of [[0, 'RIFF'], [8, 'WAVE'], [12, 'fmt '], [36, 'data']]) {
    for (let i = 0; i < 4; i++) v.setUint8(offset + i, tag.charCodeAt(i));
  }
  for (const [offset, n] of [[4, 44], [16, 16], [24, 48000], [28, 96000], [40, 8]]) v.setUint32(offset, n, true);
  for (const [offset, n] of [[20, 1], [22, 1], [32, 2], [34, 16], [44, 32767], [46, -32768], [48, 7000]]) v.setInt16(offset, n, true);
  return buffer;
}

test('Alan changes mood and subject on a natural stinger follow-up', () => {
  const state = {};
  const first = audioDeliverable('Make an upbeat stinger for Juniper Workshop.', state);
  const question = 'now a chill lofi one for BeastMode apparel';
  const followup = audioDeliverable(question, state);
  assert.equal(followup.audio.blob.type, 'audio/wav');
  assert.match(followup.text, /^BeastMode apparel — .*C major/);
  assert.match(followup.text, /soft electric keys/);
  assert.notDeepEqual(followup.audio.buffer, first.audio.buffer);
  assert.match(reply({persona: 'alan', question}), /^BeastMode apparel — .*C major/);
  assert.match(reply({persona: 'alan', question: 'now cinematic', state}), /BeastMode apparel.*A minor/);
  assert.equal(audioDeliverable('What is chill?', {}), undefined);
});

test('Alan produces a playable 15-second PCM stinger and remembers a creation challenge', async () => {
  const state = {};
  const request = 'Make a 15-second launch stinger for Machu Picchu Energy.';
  assert.match(reply({persona: 'alan', question: request}), /(?:8[2-9]|9[0-2]) BPM · D major.*Dmaj7.*charango.*Bar 6/s);
  const {text, audio} = audioDeliverable(request, state);
  assert.match(text, /Machu Picchu Energy.*(?:8[2-9]|9[0-2]) BPM.*Bar 6/s);
  assert.equal(audio.name, 'alan-launch-stinger-15s.wav');
  assert.equal(audio.blob.type, 'audio/wav');
  const v = new DataView(await audio.blob.arrayBuffer());
  assert.equal(v.getUint16(20, true), 1);
  assert.equal(v.getUint32(24, true), 44100);
  assert.equal(v.getUint16(34, true), 16);
  assert.equal(v.getUint32(40, true), 15 * 44100 * 2);
  assert.ok(Math.abs(20 * Math.log10(audio.peak) + 1) < 0.001);
  assert.equal(audioDeliverable('You did not make anything.', state).audio.name, audio.name);
});

test('S1: Alan renders a 6-second 84 BPM stinger and keeps timing on revision', async () => {
  const question = 'Make a 6s stinger at 84 BPM.';
  assert.match(reply({persona: 'alan', question}), /6-second launch stinger · 84 BPM.*5\.71–6 s/s);
  const state = {};
  const {audio, text} = audioDeliverable(question, state);
  const bytes = new DataView(await audio.blob.arrayBuffer());
  assert.match(text, /6-second launch stinger · 84 BPM/);
  assert.equal(audio.name, 'alan-launch-stinger-6s.wav');
  assert.equal(bytes.getUint32(40, true) / bytes.getUint32(28, true), 6);
  assert.match(audioDeliverable('Make it cinematic.', state).text, /6-second launch stinger · 84 BPM/);
  const invalid = audioDeliverable('Make a 0-second stinger.', {});
  assert.match(invalid.text, /How many seconds/);
  assert.equal(invalid.audio, undefined);
});

test('S2–S3: Alan hands off marketing and answers narrow sound questions without the Bible', () => {
  const ask = question => reply({persona: 'alan', question});
  for (const question of ['Write a 7-day marketing plan for my single.', 'R$300 budget for my single launch plan.']) {
    const text = ask(question);
    assert.match(text, /Carlos/);
    assert.doesNotMatch(text, /Day 2|7 days/);
  }
  const narrow = ask('When would I use linear phase EQ?');
  assert.match(narrow, /pre-ringing/);
  assert.doesNotMatch(narrow, /Bible|Work_scratch|Reason 14/);
  assert.match(ask('When should I use zero latency?'), /recording or monitoring live/);
  assert.match(ask('What is the Mixing & Mastering Bible?'), /Mixing & Mastering Bible workflow/);
});

test('Alan returns a processed copy without changing the original', async () => {
  const original = clippedFixture();
  const wav = {name: 'cusco.WAV', buffer: original};
  const question = 'ok fix the clipping and give me the corrected wav file back';
  const {audio, text} = audioDeliverable(question, {}, wav);
  assert.match(text, /your download is ready. The original is unchanged/);
  assert.equal(audio.name, 'cusco_AlanMaster_24bit_48k.wav');
  const v = new DataView(await audio.blob.arrayBuffer());
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(v.getUint32(40, true), 12);
  assert.ok(audio.after.truePeakDbtp <= -1.4);
  assert.equal(new DataView(original).getInt16(46, true), -32768);
  assert.match(audioDeliverable(question, {}).text, /don’t have a song/);
  assert.match(audioDeliverable(question, {}, {name: 'bad.wav', buffer: new ArrayBuffer(3)}).text, /couldn’t process/);
});

test('Alan changes the score and actual WAV for different moods and explicit tempos', async () => {
  const state = {};
  const first = audioDeliverable('Make an upbeat stinger for Juniper Workshop.', state);
  const second = audioDeliverable('Make it dark and cinematic at 84 BPM.', state);
  assert.match(first.text, /Juniper Workshop.*(?:11[89]|12[0-6]) BPM · A major.*bright synth/s);
  assert.match(second.text, /Juniper Workshop.*84 BPM · A minor.*muted piano/s);
  assert.match(second.text, /Bar 6 .*15 s/);
  assert.match(audioDeliverable('Make a chill lo-fi jingle.', {}).text, /78 BPM · C major/);
  const a = Buffer.from(await first.audio.blob.arrayBuffer()), b = Buffer.from(await second.audio.blob.arrayBuffer());
  assert.equal(a.length, b.length);
  assert.notDeepEqual(a.subarray(44, 2048), b.subarray(44, 2048));
});

test('Alan masters real clipped PCM to dithered 24-bit WAV at the input rate and measures the encoded output', async () => {
  const frames = 44100, buffer = new ArrayBuffer(44 + frames * 2), view = new DataView(buffer);
  new Uint8Array(buffer).set(new Uint8Array(clippedFixture(), 0, 44));
  for (const [offset, n] of [[4, buffer.byteLength - 8], [24, 44100], [28, 88200], [40, frames * 2]]) {
    view.setUint32(offset, n, true);
  }
  for (let i = 0; i < frames; i++) {
    view.setInt16(44 + i * 2, Math.round(Math.max(-32768, Math.min(32767, 42000 * Math.sin(i * 2 * Math.PI * 440 / 44100)))), true);
  }
  const question = 'Master this WAV for Reels';
  const {text, audio} = audioDeliverable(question, {}, {name: 'launch.wav', buffer});
  assert.equal(audio.name, 'launch_AlanMaster_24bit_44k1.wav');
  assert.match(text, /reduced distortion from overloaded spots/);
  assert.match(text, /your download is ready/);
  assert.doesNotMatch(text, /LUFS|dBTP|PCM/);
  assert.match(text, /Some sound was lost in the recording/);
  assert.ok(audio.before.clippedSamples > 0 && audio.before.clippingStarts.length === 5);
  assert.ok(audio.after.truePeakDbtp <= -1.4);
  assert.ok(Math.abs(audio.after.estimatedLufs + 14) < 0.05);
  const pcm = new DataView(await audio.blob.arrayBuffer());
  assert.equal(pcm.getUint32(24, true), 44100);
  assert.equal(pcm.getUint16(34, true), 24);
  assert.equal(pcm.getUint32(40, true), 44100 * 3);
  assert.match(audioDeliverable(question, {}).text, /don’t have a song/);
  assert.match(audioDeliverable(question, {}, {name: 'bad.wav', buffer: new ArrayBuffer(3)}).text, /couldn’t process/);
});

function highResWav({rate = 96000, bits = 32, tag = 3, extensible = false, frames = 17, channels = 1, fill = true}) {
  const fmt = extensible ? 40 : 16, data = 28 + fmt, width = bits / 8, align = width * channels, size = frames * align;
  const buffer = new ArrayBuffer(data + size + size % 2), v = new DataView(buffer);
  for (const [offset, id] of [[0, 0x52494646], [8, 0x57415645], [12, 0x666d7420], [20 + fmt, 0x64617461]]) v.setUint32(offset, id);
  for (const [offset, n] of [[4, buffer.byteLength - 8], [16, fmt], [24, rate], [28, rate * align], [data - 4, size]]) v.setUint32(offset, n, true);
  for (const [offset, n] of [[20, extensible ? 0xfffe : tag], [22, channels], [32, align], [34, bits]]) v.setUint16(offset, n, true);
  if (extensible) {
    v.setUint16(36, 22, true);
    v.setUint16(38, bits, true);
    v.setUint32(44, tag, true);
    new Uint8Array(buffer).set([0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 48);
  }
  for (let i = 0; fill && i < frames * channels; i++) {
    const sample = [0.5, -0.5, 0.25, -0.25][i % 4], at = data + i * width;
    if (tag === 3) v.setFloat32(at, sample, true);
    else if (bits === 16) v.setInt16(at, sample * 32768, true);
    else if (bits === 24) {
      const n = sample * 8388608;
      v.setUint16(at, n & 65535, true);
      v.setUint8(at + 2, n >> 16 & 255);
    } else v.setInt32(at, sample * 2147483648, true);
  }
  return buffer;
}

test('S4–S5: Alan measures the encoded WAV and honors custom true-peak ceilings', async () => {
  const {analyzeAudio, rememberAudio, attachedAudioDeliverable} = require('../offline-brain.js');
  const state = {};
  const rate = 88200;
  const buffer = highResWav({rate, frames: rate});
  rememberAudio([{name: 'take.wav', arrayBuffer: async () => buffer}], state);
  for (const [question, ceiling] of [['Master this WAV with a −2.0 dBTP ceiling.', -2], ['Now use -20.5 dBTP.', -20.5]]) {
    const {audio, text} = await attachedAudioDeliverable(question, state);
    const measured = await analyzeAudio(audio.blob);
    assert.equal(measured.sampleRate, rate);
    assert.equal(measured.bitDepth, 24);
    assert.equal(audio.after.truePeakDbtp, measured.truePeakDbtp);
    assert.ok(measured.truePeakDbtp <= ceiling);
    if (ceiling === -20.5) assert.ok(measured.truePeakDbtp > ceiling - 0.1);
    assert.ok(text.includes(measured.truePeakDbtp.toFixed(2) + ' dBTP'));
  }
  const {audio} = audioDeliverable('Make a 6s stinger at 84 BPM with a -2.0 dBTP ceiling.', {});
  const measured = await analyzeAudio(audio.blob);
  assert.equal(audio.truePeakDbtp, measured.truePeakDbtp);
  assert.ok(measured.truePeakDbtp <= -2 && measured.truePeakDbtp > -2.1);
});

test('Alan parses integer, float and extensible WAV directly and writes native 24-bit PCM', async () => {
  const {rememberAudio} = require('../offline-brain.js');
  for (const [bits, tag, extensible, rate, label] of [
    [16, 1, false, 44100, '44k1'], [24, 1, false, 88200, '88k2'], [32, 1, false, 96000, '96k'],
    [32, 3, false, 96000, '96k'], [24, 1, true, 48000, '48k'], [32, 3, true, 96000, '96k']
  ]) {
    const buffer = highResWav({bits, tag, extensible, rate});
    const state = {};
    rememberAudio([{name: 'take.wav', arrayBuffer: async () => buffer}], state);
    await state.pendingAudio;
    assert.equal(state.lastAudio.rate, rate);
    assert.deepEqual([...state.lastAudio.tracks[0].slice(0, 4)], [0.5, -0.5, 0.25, -0.25]);
    const {audio} = audioDeliverable('master this', state);
    assert.equal(audio.name, 'take_AlanMaster_24bit_' + label + '.wav');
    assert.equal(state.lastAudio.tracks, undefined);
    const v = new DataView(await audio.blob.arrayBuffer());
    assert.equal(v.getUint32(4, true), v.byteLength - 8);
    assert.equal(v.getUint16(20, true), 1);
    assert.equal(v.getUint32(24, true), rate);
    assert.equal(v.getUint32(28, true), rate * 3);
    assert.equal(v.getUint16(32, true), 3);
    assert.equal(v.getUint16(34, true), 24);
    assert.equal(v.getUint32(40, true), 17 * 3);
    assert.ok(v.getUint8(46) < 128 && v.getUint8(49) >= 128);
  }
});

test('Alan only lowers the sample rate of WAVs above 96 kHz and says when he does', async () => {
  const buffer = highResWav({rate: 192000, frames: 1920});
  const {audio, text} = audioDeliverable('master this', {}, {name: 'zoom.wav', buffer});
  const v = new DataView(await audio.blob.arrayBuffer());
  assert.equal(v.getUint32(24, true), 96000);
  assert.equal(v.getUint32(40, true), 960 * 3);
  assert.equal(audio.name, 'zoom_AlanMaster_24bit_96k.wav');
  assert.match(text, /saved the copy at 96 kHz because the original was higher/);
});

test('Alan exports compressed audio at the rate returned by the browser', async t => {
  const {rememberAudio} = require('../offline-brain.js');
  const decode = t.mock.fn(async () => {
    const samples = Float32Array.of(0.5, -0.5, 0.25, -0.25);
    return {numberOfChannels: 1, length: samples.length, sampleRate: 44100, getChannelData: () => samples};
  });
  Object.defineProperty(globalThis, 'AudioContext', {configurable: true, value: class { decodeAudioData = decode; }});
  t.after(() => { delete globalThis.AudioContext; });
  for (const ext of ['mp3', 'm4a', 'ogg', 'flac']) {
    const state = {};
    rememberAudio([{name: 'take.' + ext, arrayBuffer: async () => new ArrayBuffer(16)}], state);
    await state.pendingAudio;
    const {audio, text} = audioDeliverable('master this', state);
    assert.equal(audio.name, 'take_AlanMaster_24bit_44k1.wav');
    assert.equal(new DataView(await audio.blob.arrayBuffer()).getUint32(24, true), 44100);
    assert.doesNotMatch(text, /original was higher/);
  }
  assert.equal(decode.mock.callCount(), 4);
});

test('Alan refuses mobile WAVs above the raw size or frame ceiling and enforces the desktop size cap', async t => {
  const {rememberAudio} = require('../offline-brain.js');
  const navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  t.after(() => {
    if (navigator) Object.defineProperty(globalThis, 'navigator', navigator);
    else delete globalThis.navigator;
  });
  Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {userAgent: 'iPhone'}});
  const state = {};
  const overSize = t.mock.fn();
  const buffer = highResWav({bits: 16, tag: 1, frames: 30_000_001, fill: false});
  const message = 'This song file is too large for phone memory. Try trimming it under 5 minutes, saving a smaller copy, or using a computer.';
  for (const file of [
    {name: 'big.wav', size: 150_000_001, arrayBuffer: overSize},
    {name: 'long.wav', size: buffer.byteLength, arrayBuffer: async () => buffer}
  ]) {
    rememberAudio([file], state);
    await state.pendingAudio;
    assert.deepEqual(audioDeliverable('master this', state), {text: message});
  }
  Object.defineProperty(globalThis, 'navigator', {configurable: true, value: {userAgent: 'Desktop'}});
  rememberAudio([{name: 'big.wav', size: 350_000_001, arrayBuffer: overSize}], state);
  await state.pendingAudio;
  assert.match(audioDeliverable('master this', state).text, /over the size limit/);
  assert.equal(overSize.mock.callCount(), 0);
});

test('Alan cleans an attached WAV for natural cleanup requests', async () => {
  const {attachedAudioDeliverable, rememberAudio} = require('../offline-brain.js');
  const state = {stingerRequested: true};
  rememberAudio([{name: 'take.wav', arrayBuffer: async () => highResWav({})}], state);
  for (const question of ['Make this cleaner', 'make it cleaner', 'clean it up', 'I want a cleaner song']) {
    const {text, audio} = await attachedAudioDeliverable(question, state);
    assert.match(text, /your download is ready/);
    assert.equal(audio.name, 'take_AlanMaster_24bit_96k.wav');
  }
});

test('Alan makes a new tune rather than mastering the reference when creation is explicit', async () => {
  const {attachedAudioDeliverable, rememberAudio} = require('../offline-brain.js');
  const state = {};
  rememberAudio([{name: 'reference.wav', arrayBuffer: async () => highResWav({})}], state);
  for (const type of ['stinger', 'jingle', 'short tune']) {
    const result = await attachedAudioDeliverable('Create a ' + type + ' using this as a reference and make it cleaner.', state);
    assert.equal(result.audio.name, 'alan-launch-stinger-15s.wav');
    assert.equal(state.lastAudio.master, undefined);
  }
});

test('Alan can inspect six-channel WAVs but asks for mono or stereo to master them', async t => {
  const {attachedAudioDeliverable, analyzeAudio, rememberAudio} = require('../offline-brain.js');
  const arrayBuffer = t.mock.fn(async () => highResWav({channels: 6, bits: 24, tag: 1, extensible: true}));
  const file = {name: 'surround.wav', arrayBuffer};
  const state = {};
  rememberAudio([file], state);
  await state.pendingAudio;
  const inspection = await analyzeAudio(file, {}, state.lastAudio);
  assert.equal(inspection.channels, 6);
  assert.equal(inspection.sampleRate, 96000);
  assert.ok(inspection.peakDbfs < 0);
  assert.equal(arrayBuffer.mock.callCount(), 1);
  assert.deepEqual(await attachedAudioDeliverable('master this', state), {
    text: 'I can check this recording, but I can only clean up mono or stereo. Send a mono or stereo copy to master.'
  });
});

test('Alan rereads the original recording when a master needs different settings', async t => {
  const {attachedAudioDeliverable, rememberAudio} = require('../offline-brain.js');
  const arrayBuffer = t.mock.fn(async () => highResWav({frames: 9600}));
  const state = {};
  rememberAudio([{name: 'take.wav', arrayBuffer}], state);
  const full = await attachedAudioDeliverable('Master this', state);
  const vocal = await attachedAudioDeliverable('Master this vocals-only track', state);
  assert.equal(full.audio.tone.highPassHz, 30);
  assert.equal(vocal.audio.tone.highPassHz, 80);
  assert.notEqual(vocal.audio.blob, full.audio.blob);
  assert.equal((await attachedAudioDeliverable('Master this vocals-only track', state)).audio.blob, vocal.audio.blob);
  assert.equal(arrayBuffer.mock.callCount(), 2);
  assert.equal(state.lastAudio.tracks, undefined);
});

test('Alan decodes the newest attachment, ignores an older decode and never reuses it after a failure', async t => {
  const {rememberAudio, oneTrack} = require('../offline-brain.js');
  let finishDecode, closed = 0;
  const samples = Float32Array.from({length: 24000}, (_, i) => 0.6 * Math.sin(i * 2 * Math.PI * 300 / 48000));
  const decoded = {sampleRate: 48000, numberOfChannels: 1, length: samples.length, getChannelData: () => samples};
  const Audio = globalThis.AudioContext;
  t.after(() => { if (Audio) globalThis.AudioContext = Audio; else delete globalThis.AudioContext; });
  globalThis.AudioContext = class {
    decodeAudioData(bytes) {
      const kind = new Uint8Array(bytes)[0];
      if (kind === 1) return new Promise(resolve => { finishDecode = resolve; });
      if (kind === 2) return Promise.resolve(decoded);
      return Promise.reject(Error('Unable to decode'));
    }
    close() { closed++; }
  };
  const file = (name, kind) => ({name, size: 1, arrayBuffer: async () => Uint8Array.of(kind).buffer});
  const state = {};
  rememberAudio([file('old.ogg', 1)], state);
  const previous = state.pendingAudio;
  await Promise.resolve();
  rememberAudio([file('new-vocal.mp3', 2)], state);
  assert.equal(state.lastAudio, undefined);
  await state.pendingAudio;
  finishDecode(decoded);
  await previous;
  for (const question of ['Fix a mix', 'Clean this up', 'master this']) {
    const {audio, text} = audioDeliverable(question, state);
    assert.equal(audio.name, 'new-vocal_AlanMaster_24bit_48k.wav');
    assert.equal(audio.tone.highPassHz, 80);
    assert.equal(audio.tone.rms.length, 5);
    assert.ok(audio.tone.gains[0] < -1.5 && audio.tone.gains[0] >= -4);
    assert.ok(audio.gainReduction >= 1.5 && audio.gainReduction <= 3.5);
    assert.match(text, /cleared muddy tones/);
    assert.equal(new DataView(await audio.blob.arrayBuffer()).getUint32(24, true), 48000);
  }
  rememberAudio([file('corrupt.m4a', 3)], state);
  assert.equal(state.lastAudio, undefined);
  await state.pendingAudio;
  assert.match(audioDeliverable('master this', state).text, /couldn’t open/);
  assert.equal(audioDeliverable('master this', state).audio, undefined);
  assert.equal(closed, 3);
  rememberAudio([file('first.mp3', 2), file('second.ogg', 2)], state);
  assert.deepEqual(audioDeliverable('Clean this up', state), {text: oneTrack});
  assert.equal(oneTrack, "I clean one song at a time right now — send your finished track or one audio file and I'll clean it up.");
});

test('Arnold calculates profit per item from a price, shipping and a percentage plus flat fee', () => {
  const result = reply({persona: 'arnold', question: 'What is my unit profit? $24 price, $7.50 COGS, $4.20 ship, 6.5%+$0.20 Etsy'});
  assert.match(result, /Profit per sale: \$10\.54/);
  assert.match(result, /\$7\.50 item cost.*\$4\.20 shipping.*\$1\.76 fees/);
});

test('Arnold calculates an Etsy monthly profit target from a labeled or natural list price', () => {
  for (const price of ['$24', '$24 price']) {
    const question = "I sell candles for " + price + ", my COGS is $7.50, shipping is $4.20, and Etsy takes 6.5% + $0.20. How many do I need to sell each month to make $2,000 profit?";
    const result = reply({persona: 'arnold', question});
    assert.match(result, /Profit per sale: \$10\.54/);
    assert.match(result, /Monthly profit goal: \$2,000\.00\. Orders needed: 190\/mo\./);
  }
});

test('Arnold calculates profit and monthly sales for the natural handmade mug prompt', () => {
  const question = 'I sell handmade mugs for $30, each costs $9 to make, $5 shipping, platform takes 5% + $0.30, how many a month for $3,000 profit?';
  const result = reply({persona: 'arnold', question});
  assert.match(result, /^Profit per sale: \$14\.20 \(\$30\.00 price − \$9\.00 item cost − \$5\.00 shipping − \$1\.80 fees\)/);
  assert.match(result, /Monthly profit goal: \$3,000\.00\. Orders needed: 212\/mo\./);
});

test('Arnold does not use an ad budget as the selling price', () => {
  const result = reply({persona: 'arnold', question: 'My ad budget is $24, my COGS is $7.50, shipping is $4.20, and Etsy takes 6.5% + $0.20. What is my unit profit?'});
  assert.match(result, /I need the selling price/);
  assert.doesNotMatch(result, /Profit per sale:/);
});

test('Arnold reads what the seller charges as the sale price', () => {
  const question = 'I charge $24, my COGS is $7.50, shipping is $4.20, and Etsy takes 6.5% + $0.20. How many orders do I need to make $2,000 profit?';
  const result = reply({persona: 'arnold', question});
  assert.match(result, /Profit per sale: \$10\.54/);
  assert.match(result, /Orders needed: 190\/mo/);
});

test('Arnold does not mistake a shipping or fee charge for the selling price', () => {
  for (const charge of ['shipping', 'a handling fee']) {
    const question = 'I charge $5 for ' + charge + ', my COGS is $7.50, shipping costs $4.20, and Etsy takes 6.5% + $0.20. What is my profit per sale?';
    assert.match(reply({persona: 'arnold', question}), /I need the selling price/);
  }
});

test('Arnold distinguishes cost-plus markup from a target margin and includes stated fees', () => {
  const ask = question => reply({persona: 'arnold', question});
  const costs = 'Unit cost $20, shipping runs $5, platform takes 5%. ';
  assert.match(ask(costs + 'What is the cost-plus price for a 20% markup?'), /Charge at least \$31\.58.*20% markup/);
  assert.match(ask(costs + 'What price gives a 20% margin?'), /Charge at least \$33\.34.*20% margin/);
  assert.match(ask(costs + 'What should I charge with cost-plus pricing?'), /What percentage markup/);
  assert.match(ask(costs + 'What price gives a 95% margin?'), /fees plus target margin must be below 100%/);
});

test('Arnold calculates natural unit-profit phrasing and does not guess missing fees', () => {
  const question = 'We price our linen totes at $40, production is $12 each, shipping runs $6. How many do I sell to clear $4,000 per month?';
  const result = reply({persona: 'arnold', question});
  assert.match(result, /Profit per sale: \$22\.00.*before any unlisted fees.*Orders needed: 182\/mo/);
  assert.match(reply({persona: 'arnold', question: question.replace('per month', 'per year')}), /Profit per sale: \$22\.00/);
  assert.doesNotMatch(reply({persona: 'arnold', question: question.replace('per month', 'per year')}), /Orders needed/);
});

test('Arnold uses the quoted price on a batch of sales for the ad decision', () => {
  const question = 'I sold 100 units at $24 each, unit cost is $7.50, shipping is $0, ad spend is $100, 0 refunds, and fees are 5%. Should I scale the ads?';
  const result = reply({persona: 'arnold', question});
  assert.match(result, /^YES — you made \$1,430\.00 after ads\./);
  assert.match(result, /HOLD — keep the current ad budget/);
});

test('Arnold includes stated shipping and flat fees before recommending ad spend', () => {
  const question = 'I sold 100 units at $24 each, unit cost is $7.50, shipping is $12, ad spend is $300, 0 refunds, and Etsy takes 5% + $2. Should I scale the ads?';
  const state = {};
  const result = reply({persona: 'arnold', question, state});
  assert.match(result, /^NO — net profit after ads was -\$170\.00\./);
  assert.match(result, /Fees: \$320\.00/);
  assert.match(result, /Shipping: \$1,200\.00/);
  assert.match(result, /KILL —/);
  assert.match(reply({persona: 'arnold', question: 'Should I pause the ads?', state}), /-\$170\.00/);
});

test('Arnold answers a batch-profit question with shipping, refunds, and ad spend', () => {
  const question = 'I sold 100 units, $24 price, $7.50 COGS per unit, shipping costs $4.20 each, Etsy takes 6.5% + $0.20, $200 ad spend and 5 refunds. What was my total profit?';
  const result = reply({persona: 'arnold', question});
  assert.match(result, /^YES — you made \$734\.00 after ads\./);
  assert.match(result, /Refunds: \$120\.00/);
  assert.match(result, /Shipping: \$420\.00\. Ad spend: \$200\.00/);
});

test('Arnold shares explicit price, item cost, shipping and fee parsing with batch profit', () => {
  const question = 'I sold 100 units. I charge $24; $7.50 COGS; shipping $4.20 each; Etsy takes 6.5% + $0.20; $200 ad spend and 5 refunds. What was my total profit?';
  const result = reply({persona: 'arnold', question});
  assert.match(result, /^YES — you made \$734\.00 after ads\./);
  assert.match(result, /100 × \$24\.00/);
  assert.match(result, /Product cost: \$750\.00\. Shipping: \$420\.00/);
  assert.match(result, /Fees: \$176\.00/);
});

test('Arnold asks for the selling price rather than treating shipping as that price in a batch', () => {
  const question = 'I sold 100 units, $7.50 COGS, shipping $4.20 each, Etsy takes 6.5% + $0.20, $200 ad spend and 5 refunds. What was my total profit?';
  const result = reply({persona: 'arnold', question});
  assert.match(result, /missing: selling price/);
  assert.doesNotMatch(result, /Net profit:|SCALE —/);
});

test('Arnold does not treat labeled per-unit COGS as the selling price', () => {
  const costs = 'COGS is $7.50 per unit, shipping $4.20 each, Etsy takes 6.5% + $0.20.';
  assert.match(reply({persona: 'arnold', question: costs + ' What is my profit per sale?'}), /I need the selling price/);
  assert.match(reply({persona: 'arnold', question: 'I sold 100 units. ' + costs + ' Ad spend $200, 5 refunds. What was my total profit?'}), /missing: selling price/);
});

test('Arnold honors per-sale or before-ads wording despite batch inputs', () => {
  const sale = 'I sold 100 units at $24 each, $7.50 COGS, shipping $4.20 each, Etsy takes 6.5% + $0.20, $200 ad spend and 5 refunds. ';
  for (const ask of ['What is my profit per sale?', 'What is my profit before ads?']) {
    const result = reply({persona: 'arnold', question: sale + ask});
    assert.match(result, /^Profit per sale: \$10\.54/);
    assert.doesNotMatch(result, /Ad spend:|SCALE —/);
  }
});

test('Arnold calculates total profit before ads for the whole batch, including refunds', () => {
  const batch = 'I sold 100 units at $24 each, $7.50 COGS, shipping $4.20 each, Etsy takes 6.5% + $0.20, and 5 refunds.';
  for (const spend of ['', ' Ad spend was $200.']) {
    const result = reply({persona: 'arnold', question: batch + spend + ' What was my total profit before ads?'});
    assert.match(result, /^Total profit before ads: \$934\.00/);
    assert.match(result, /\$120\.00 refunds/);
    assert.doesNotMatch(result, /Profit per sale|SCALE —|KILL —/);
  }
});

test('Arnold keeps unit profit math when the cost-cutting question targets shipping, not ads', () => {
  const question = '$24 price, $7.50 COGS, $4.20 shipping, Etsy takes 6.5% + $0.20. Should I cut shipping costs before running ads?';
  const result = reply({persona: 'arnold', question});
  assert.match(result, /Profit per sale: \$10\.54/);
  assert.doesNotMatch(result, /KILL —|SCALE —/);
});

test('Arnold does not turn annual profit goals or sales counts into monthly dollar goals', () => {
  const sale = '$24 price, $7.50 COGS, $4.20 shipping, Etsy takes 6.5% + $0.20. ';
  for (const goal of ['My annual profit goal is $2,000.', 'I want $2,000 profit per year.',
    'I have a goal of 2,000 sales.', 'My profit goal is 2,000 orders.']) {
    const result = reply({persona: 'arnold', question: sale + goal});
    assert.match(result, /Profit per sale: \$10\.54/);
    assert.doesNotMatch(result, /Orders needed|Monthly profit goal/);
  }
});

test('Arnold distinguishes past profit from an intended profit target', () => {
  const sale = '$24 price, $7.50 COGS, $4.20 shipping, Etsy takes 6.5% + $0.20. ';
  const past = reply({persona: 'arnold', question: sale + 'I made $2,000 in profit last month.'});
  assert.match(past, /Profit per sale: \$10\.54/);
  assert.doesNotMatch(past, /Orders needed|Monthly profit goal/);
  const goal = reply({persona: 'arnold', question: sale + 'I want to make $2,000 in profit.'});
  assert.match(goal, /Orders needed: 190\/mo/);
});

test('Arnold reads the profit target period separately from the shipping schedule', () => {
  const sale = '$24 price, $7.50 COGS, $4.20 shipping, Etsy takes 6.5% + $0.20. I ship each day. ';
  const monthly = reply({persona: 'arnold', question: sale + 'I want $2,000 profit per month.'});
  assert.match(monthly, /Orders needed: 190\/mo/);
  const annual = reply({persona: 'arnold', question: sale + 'I want $2,000 profit per year.'});
  assert.doesNotMatch(annual, /Orders needed|Monthly profit goal/);
});

test('Arnold respects an annual period before the profit goal', () => {
  const question = '$24 price, $7.50 COGS, $4.20 shipping, Etsy takes 6.5% + $0.20. For this year, my profit goal is $2,000.';
  const result = reply({persona: 'arnold', question});
  assert.match(result, /Profit per sale: \$10\.54/);
  assert.doesNotMatch(result, /Orders needed|Monthly profit goal/);
});

test('Arnold binds each amount to its own label in multiline unit profit questions', () => {
  for (const question of [
    'What is my unit profit?\nPrice: $24\nUnit cost: $7.50\nShipping: $4.20\nEtsy: 6.5%+$0.20',
    'What is my unit profit?\r\nPrice $24\r\nUnit cost $7.50\r\nShipping $4.20\r\nEtsy 6.5%+$0.20',
    'What is my unit profit?\n$24 price\n$7.50 unit cost\n$4.20 shipping\n6.5%+$0.20 Etsy'
  ]) {
    const result = reply({persona: 'arnold', question});
    assert.match(result, /Profit per sale: \$10\.54/);
    assert.match(result, /\$24\.00 price.*\$7\.50 item cost.*\$4\.20 shipping.*\$1\.76 fees/);
  }
});

test('Carlos counts platform-qualified hooks and keeps each asset about the requested drop', () => {
  for (const [count, platform] of [[3, 'TikTok'], [5, 'Instagram Reels'], [4, 'YouTube Shorts']]) {
    const result = reply({persona: 'carlos', question: "Write " + count + " " + platform + " hooks + 1 creative brief for this weekend's drop"});
    const hooks = result.split('\n').filter(line => /^\d+\. /.test(line));
    assert.equal(hooks.length, count);
    assert.ok(hooks.every(hook => /this weekend's drop/.test(hook)));
    assert.match(result, /^Creative brief: this weekend's drop$/m);
    assert.match(result, /^Message: .*sneak peek at this weekend's drop/m);
  }
});

test('Carlos writes four natural hooks and a brief for the full Friday night taco subject', () => {
  const question = 'Give me 4 Instagram Reel hooks and a short creative brief for our Friday night taco special';
  const result = reply({persona: 'carlos', question});
  const hooks = result.split('\n').filter(line => /^\d+\. /.test(line));
  assert.equal(hooks.length, 4);
  assert.equal(new Set(hooks.map(hook => hook.slice(3))).size, 4);
  assert.ok(hooks.every(hook => hook.includes('Friday night taco special')));
  assert.match(result, /^Creative brief: Friday night taco special$/m);
  assert.match(result, /^Message: .*when and where to order\.$/m);
  assert.doesNotMatch(result, /the price|give .* a second look/i);
});

test('Carlos does not imply a prior preview for a first announcement', () => {
  const result = reply({persona: 'carlos', question: "Write 5 Instagram Reels hooks for this weekend's drop. This is the first announcement."});
  const hooks = result.split('\n').filter(line => /^\d+\. /.test(line));
  assert.equal(hooks.length, 5);
  assert.ok(hooks.every(hook => /this weekend's drop/.test(hook)));
  assert.doesNotMatch(hooks.join('\n'), /missed the preview|earlier preview|another look|as you saw/i);
});

test('Carlos returns the requested number of hooks plus the requested creative brief', () => {
  const ask = question => reply({persona: 'carlos', question});
  const result = ask('Write 3 hooks and 1 creative brief for meal kits for busy parents.');
  const hooks = result.split('\n').filter(line => /^\d+\. /.test(line));
  assert.equal(hooks.length, 3);
  assert.equal(new Set(hooks.map(line => line.replace(/^\d+\. /, ''))).size, 3);
  assert.match(result, /Creative brief: meal kits/i);
  assert.match(result, /Goal:.*busy parents/);
  assert.match(result, /Proof:.*\nNext step:/);
  assert.equal(ask('Write five hooks for a coffee shop.').split('\n').filter(line => /^\d+\. /.test(line)).length, 5);
});

test('online chat forwards per-edition credentials, bounded history, CSV and WAV metadata; failures allow local fallback', async () => {
  const pwa = {chatCredentials: async () => ({edition: 'carlos', license_key: 'test-key', device_id: 'test-device'})};
  const state = {lastCsv: csv('carlos', 'creatives.csv', 'Title,Views\nBlackout in Cusco reel,24'),
    wavMetadata: {name: 'test.wav', sampleRate: 44100}, lastWav: {buffer: clippedFixture()}};
  const input = {pwa, navigator: {onLine: true, userAgent: 'Mozilla/5.0 (Linux; Android 14)'}, locale: 'pt-PT',
    businessContext: 'We sell handmade mugs.', question: copyPrompt, history: [{role: 'user', text: 'x'.repeat(2100)}], state};
  const answer = await onlineReply({...input, fetchImpl: async (url, options) => {
    assert.equal(url, '/api/v1/pocket-bot/chat');
    const body = JSON.parse(options.body);
    assert.equal(body.license_key, 'test-key');
    assert.equal(body.device_id, 'test-device');
    assert.equal(body.edition, 'carlos');
    assert.equal(body.locale, 'pt-PT');
    assert.equal(body.platform, 'android');
    assert.equal(body.message, copyPrompt);
    assert.equal(body.businessContext, 'We sell handmade mugs.');
    assert.equal(body.history[0].text.length, 2000);
    assert.equal(body.context.csv.rows[0].title, 'Blackout in Cusco reel');
    assert.equal(body.context.wav.sampleRate, 44100);
    assert.doesNotMatch(options.body, /buffer|lastWav/);
    return Response.json({ok: true, reply: 'Finished online copy'});
  }});
  assert.equal(answer, 'Finished online copy');
  for (const status of [401, 503]) {
    assert.equal(await onlineReply({...input, fetchImpl: async () => new Response(null, {status})}), undefined);
  }
  assert.equal(await onlineReply({...input, fetchImpl: async () => { throw Error('offline'); }}), undefined);
  assert.equal(await onlineReply({...input, navigator: {onLine: false}, fetchImpl: assert.fail}), undefined);
  assert.equal(await onlineReply({...input, pwa: {chatCredentials: async () => undefined}, fetchImpl: assert.fail}), undefined);
});

test('Carlos uses saved business facts in a local draft without replacing the current request', () => {
  const input = {persona: 'carlos', question: 'Write a LinkedIn post.', businessContext: 'We sell handmade mugs.'};
  assert.match(reply(input), /handmade mugs/i);
  assert.doesNotMatch(reply({...input, businessContext: ''}), /handmade mugs/i);
});

test('a revision does not restore a business-note price for a different product', () => {
  const input = {persona: 'carlos', businessContext: 'We sell handmade mugs at $19.', state: {}};
  assert.match(localDoer({...input, question: 'Write a LinkedIn post.'}), /\$19/);
  const changed = localDoer({...input, question: 'Write a LinkedIn post about linen bags.'});
  assert.match(changed, /linen bags/i);
  assert.doesNotMatch(changed, /\$19/);
  const revision = localDoer({...input, question: 'Rewrite it, less corporate.'});
  assert.match(revision, /linen bags/i);
  assert.doesNotMatch(revision, /\$19|handmade mugs/i);
  localDoer({...input, question: '$29'});
  assert.match(localDoer({...input, question: 'Write a LinkedIn post.'}), /\$29/);
});

test('Alan creates a stinger when audio processing is the podcast topic', () => {
  const {audio} = audioDeliverable('Make a stinger for my audio processing podcast.', {});
  assert.equal(audio.name, 'alan-launch-stinger-15s.wav');
});

test('editing and clearing a business note updates an existing draft without losing chat facts', () => {
  const state = {};
  const draft = (businessContext, question = 'Write a LinkedIn post.') =>
    localDoer({persona: 'carlos', businessContext, question, state});
  draft('We sell handmade mugs.', 'We sell handmade mugs in Lisbon.');
  const independent = state.copyFacts.city;
  assert.equal(independent, 'Lisbon');
  const anotherState = {copyFacts: {city: independent}};
  const input = {persona: 'carlos', question: 'Write a LinkedIn post.', state: anotherState};
  assert.match(localDoer({...input, businessContext: 'We sell handmade mugs.'}), /handmade mugs/i);
  const updated = localDoer({...input, businessContext: 'We sell linen bags.'});
  assert.match(updated, /linen bags/i);
  assert.doesNotMatch(updated, /handmade mugs/i);
  assert.doesNotMatch(localDoer({...input, businessContext: ''}), /linen bags|handmade mugs/i);
  assert.equal(anotherState.copyFacts.city, independent);
});

test('every online chat request has a normalized runtime platform and defaults to English', async () => {
  for (const [navigator, platform] of [
    [{platform: 'Win32'}, 'windows'], [{platform: 'MacIntel'}, 'macos'],
    [{platform: 'MacIntel', maxTouchPoints: 5}, 'ios'], [{userAgent: 'iPhone'}, 'ios'],
    [{platform: 'Linux x86_64'}, 'web'], [undefined, 'web'],
  ]) {
    const answer = await onlineReply({
      pwa: {chatCredentials: async () => ({edition: 'alan', license_key: 'test-key', device_id: 'test-device'})},
      navigator, question: 'How is my mix?', fetchImpl: async (url, options) => {
        const body = JSON.parse(options.body);
        assert.equal(body.platform, platform);
        assert.equal(body.locale, 'en');
        return Response.json({ok: true, reply: 'Mix notes'});
      },
    });
    assert.equal(answer, 'Mix notes');
  }
});

test('chat uses the proxy for Carlos, falls back on failure, and answers Arnold and Alan locally first', async () => {
  const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
  const code = html.slice(html.indexOf('function answerBrandQuestion('), html.indexOf("document.addEventListener('keydown'"));
  const draft = {items: [], name: '', thread: []};
  const currentPartner = {id: 'carlos'};
  const replies = [], requests = [];
  let status = 200;
  const sandbox = vm.createContext({
    offlineBrain: require('../offline-brain.js'), currentPartner, curLang: 'en',
    window: {pocketPwa: {chatCredentials: async () => ({edition: currentPartner.id, license_key: 'test', device_id: 'test'})}},
    fetch: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return Response.json({ok: status === 200, reply: 'Finished online copy'}, {status});
    },
    getBrandDraft: () => draft,
    readBrandContext: () => ({facts: {}, text: () => ''}),
    addThreadMessage: (_goal, _role, text, _save, _analytics, audio) => replies.push({text, audio}),
  });
  vm.runInContext(code, sandbox);
  const ask = async question => {
    draft.thread.push({role: 'user', text: question});
    await sandbox.answerBrandQuestion('personal', question);
    return replies.at(-1);
  };
  assert.equal((await ask(copyPrompt)).text, 'Finished online copy');
  status = 503;
  assert.match((await ask('Write the LinkedIn post.')).text, /Machu Picchu Energy/);
  assert.equal(requests[1].history[0].text, copyPrompt);
  assert.match((await ask('1 click / 10,000 visits')).text, /CUT — .*0\.01% CTR/);
  currentPartner.id = 'arnold';
  sandbox.window.pocketYouTube = {extractYouTubeUrl: () => false, recallYouTubeMemory: assert.fail};
  sandbox.pocketBridge = {available: false};
  sandbox.partners = {};
  assert.match((await ask(numbers)).text, /^YES.*\$264\.36/);
  currentPartner.id = 'alan';
  draft.brainState.alan = {lastAudio: {name: 'cusco.wav', buffer: clippedFixture()}};
  assert.equal((await ask('Fix the clipping and give me the corrected WAV.')).audio.name, 'cusco_AlanMaster_24bit_48k.wav');
  const stinger = await ask('Make a 6s stinger at 84 BPM.');
  assert.match(stinger.text, /6-second launch stinger · 84 BPM/);
  assert.equal(stinger.audio.name, 'alan-launch-stinger-6s.wav');
  assert.equal(requests.length, 2);
});

test('Victor SMB scale-fit live repros (BR/PT/US Carlos, BRL Arnold, Alan R$300, small-budget MEP)', () => {
  // BR Carlos: PT 7-day marketing plan, never an English film-editing answer
  const br = reply({persona: 'carlos', items: [],
    question: 'Sou uma loja indie no Brasil e tenho só R$1.500 por mês. Crie um plano de marketing de 7 dias para atrair meus primeiros clientes.'});
  assert.match(br, /Plano de 7 dias/);
  assert.match(br, /R\$1\.500/);
  assert.doesNotMatch(br, /film|editing|montage/i);

  // PT Carlos: Lisbon cafe plan in Portuguese
  const pt = reply({persona: 'carlos', items: [],
    question: 'Tenho um café de especialidade em Lisboa com 200€ para testar. Faz-me um plano de lançamento.'});
  assert.match(pt, /Plano de 7 dias|Plano de lançamento/i);
  assert.doesNotMatch(pt, /One-week launch plan/);

  // US Carlos: one-week launch plan + actual first ad copy, lowercase product extracted
  const us = reply({persona: 'carlos', items: [],
    question: 'I run a small US DTC candle store with a $300 test budget. Write a one-week launch plan and the actual first ad copy.'});
  assert.match(us, /One-week launch plan/);
  assert.match(us, /candle store/i);
  assert.match(us, /First ad copy:/);
  assert.match(us, /\$300/);

  // Alan: R$300 never triggers the 120–300 Hz masking answer
  const alan = reply({persona: 'alan', items: [], question: 'R$300 budget for my single launch plan. What should I do?'});
  assert.doesNotMatch(alan, /120–300 Hz/);
});

test('Arnold computes all-BRL unit economics in BRL without currency complaints', () => {
  const state = {};
  const out = reply({persona: 'arnold', state,
    question: 'custo unitário R$12, preço de venda R$35, gasto com anúncios R$600, 50 unidades vendidas, 2 reembolsos, taxas 10%'});
  assert.match(out, /^SIM/);
  assert.match(out, /R\$/);
  assert.doesNotMatch(out, /different currencies/);
});

test('small-budget MEP and stage-gate asks return filled tiny reversible tests, not blank enterprise templates', () => {
  const sg = reply({persona: 'arnold', items: [],
    question: 'Sou uma loja indie no Brasil com R$1.500 por mês. Me dá os SG1–SG4 stage gates.'});
  assert.match(sg, /5–10 compradores reais/);
  assert.match(sg, /lote de 10–30 unidades/);
  assert.match(sg, /teste de feed\/prateleira de 5 segundos/);
  assert.match(sg, /piloto de 7 dias/);
  assert.match(sg, /R\$1\.500/);
  assert.doesNotMatch(sg, /your home market|real buyers/);
  const brief = reply({persona: 'carlos', items: [],
    question: 'creative brief for my Lisbon cafe, budget €200'});
  assert.match(brief, /Creative brief, filled/);
  assert.match(brief, /€200/);
  assert.doesNotMatch(brief, /conjoint|focus group/i);
});

test('review-fix regressions: BRL thousands, mixed spelled currencies, campaign posts, budgets, templates, ES plans, decimal prices', () => {
  // R$1.500 thousands: loss correctly reported, never a profit
  const brl = reply({persona: 'arnold', items: [],
    question: 'unit cost R$12, selling price R$35, ad spend R$1.500, sold 50 units, 2 refunds, fee 10%'});
  assert.match(brl, /^NO/);
  assert.match(brl, /595,00/);

  // spelled-out reais + euros are genuinely mixed currencies -> rejected, never combined
  const mixed = reply({persona: 'arnold', items: [],
    question: 'cost 12 reais, price 35 euros, ads 600 reais, sold 50 units, 2 refunds, fee 10%'});
  assert.match(mixed, /different currencies/);

  // linkedin post for a campaign returns the post, not a 7-day plan
  const post = reply({persona: 'carlos', items: [],
    question: 'write a linkedin post for my spring sale campaign for Velvet Roast Coffee cold brew cans'});
  assert.doesNotMatch(post, /One-week launch plan/);
  assert.match(post, /Velvet Roast Coffee/);

  // budget extraction: cost mentioned first never becomes the cap; 200€ suffix works
  const budget = reply({persona: 'carlos', items: [],
    question: 'my candles cost $4 each, launch plan with a $300 budget'});
  assert.match(budget, /\$300 cap/);
  assert.doesNotMatch(budget, /\$4 cap/);
  const suffix = reply({persona: 'carlos', items: [],
    question: 'launch plan for my Lisbon cafe with 200€ budget'});
  assert.match(suffix, /200€/);

  // small-business VBB + creative brief keeps both
  const both = reply({persona: 'carlos', items: [],
    question: 'small cafe, €200 budget — give me VBB and the creative brief'});
  assert.match(both, /Values-Based Brand Positioning/);
  assert.match(both, /Creative brief, filled/);

  // spanish launch plans localized
  const es = reply({persona: 'carlos', items: [],
    question: 'Tengo una tienda pequeña en Madrid con 300€ para lanzar. Escribe un plan de lanzamiento de 7 días.'});
  assert.match(es, /Plan de lanzamiento de 7 días/);

  // decimal prices never truncate appositive product extraction
  const decimal = reply({persona: 'carlos', items: [],
    question: 'write a launch post for Chrono Crate, a €29.99/month mystery snack box for remote workers'});
  assert.match(decimal, /mystery snack box/);
  assert.doesNotMatch(decimal, /introducing €29/);

  // post-about topics that name formats stay topics
  const topic = reply({persona: 'carlos', items: [],
    question: 'Write a LinkedIn post about Instagram Reels'});
  assert.match(topic, /Instagram Reels/);
});

test('golden exam: Victor verbatim red-team repros (final audit)', () => {
  // Chrono Crate: price, audience, punchy hook, concrete CTA preserved
  const chrono = reply({persona: 'carlos', items: [],
    question: 'write a launch linkedin post for Chrono Crate, a €29/month mystery snack box for remote workers. punchy, not cringe, 80 words max, include hook and CTA'});
  assert.match(chrono, /€29\/month/);
  assert.match(chrono, /remote workers/);
  assert.match(chrono, /Try it this week/);
  assert.doesNotMatch(chrono, /Meet linkedin post/);

  // Brazil Carlos: PT 7-day plan with camisetas, Brasil, R$1.500/mo
  const brCarlos = reply({persona: 'carlos', items: [], local: 'pt',
    question: 'quero um plano de marketing de 7 dias para vender camisetas no Brasil, orçamento R$1.500/mo'});
  assert.match(brCarlos, /Plano de 7 dias/);
  assert.match(brCarlos, /camisetas/);
  assert.match(brCarlos, /R\$1\.500/);
  assert.doesNotMatch(brCarlos, /What are we announcing/);

  // Portugal Carlos: PT plan with café, Lisboa, €200
  const ptCarlos = reply({persona: 'carlos', items: [], local: 'pt',
    question: 'plano de marketing de 7 dias para meu café em Lisboa, orçamento €200'});
  assert.match(ptCarlos, /Plano de 7 dias/);
  assert.match(ptCarlos, /café|cafe/);
  assert.match(ptCarlos, /Lisboa/);
  assert.match(ptCarlos, /€200/);
  assert.doesNotMatch(ptCarlos, /What are we announcing/);

  // US Carlos: candle store, never 'plan' as product
  const usCarlos = reply({persona: 'carlos', items: [],
    question: 'launch plan for my candle store with $300, plus ad copy'});
  assert.match(usCarlos, /candle store/);
  assert.doesNotMatch(usCarlos, /launch plan for plan|Meet plan/);

  // Brazil Alan: marketing belongs with Carlos, not audio repair
  const brAlan = reply({persona: 'alan', items: [], local: 'pt',
    question: 'quero um plano de lançamento para meu single com orçamento R$300'});
  assert.match(brAlan, /Carlos.*plano de divulgação/);
  assert.doesNotMatch(brAlan, /Dia 2/);
  assert.doesNotMatch(brAlan, /Diga o trecho|masking|120.?300 Hz/i);

  // PT Arnold: Portuguese output, typos anunsio/devoluçao parsed
  const ptArnold = reply({persona: 'arnold', items: [], local: 'pt',
    question: 'vendi 50 camisetas a R$35 cada, custo R$12 cada, gastei R$600 com anunsio, 2 devoluçao, taxa de 10%'});
  assert.match(ptArnold, /^SIM — você lucrou/);
  assert.match(ptArnold, /Gasto com anúncios: R\$\s?600/);
  assert.doesNotMatch(ptArnold, /^YES|^FIX/);

  // charging price regex
  const charging = reply({persona: 'arnold', items: [],
    question: 'charging 18 eur for handmade mugs, cost 6 each, 90 sold, 2 refunds, spent 250 on instagram ads, 4% fees'});
  assert.match(charging, /^YES/);
  assert.match(charging, /€18/);
  assert.doesNotMatch(charging, /missing: selling price/);

  // smb brief: Lisbon + cafe + €200 filled
  const smbBrief = reply({persona: 'carlos', items: [],
    question: 'Give me the AB InBev Creative Brief for my Lisbon cafe, budget €200'});
  assert.match(smbBrief, /Creative brief, filled for cafe/);
  assert.match(smbBrief, /Lisbon/);
  assert.match(smbBrief, /€200/);
  assert.doesNotMatch(smbBrief, /your home market/);
});

test('golden exam: kv CSV metric,value complete computation', () => {
  const kv = reply({persona: 'arnold', items: [],
    question: 'metric,value\nrevenue,700\ncogs,240\nad_spend,180\nunits,20\nrefunds,1\nfees,8%'});
  assert.match(kv, /Net profit after ads: 189/);
  assert.match(kv, /CAC: 9/);
  assert.match(kv, /Break-even/);
  assert.match(kv, /KEEP|CUT/);
  assert.doesNotMatch(kv, /net revenue or gross revenue, fees/);
});

test('golden exam: Victor re-verification repros (round 2, generalized)', () => {
  // real punchy copy, zero Meet/we-are-introducing template — unseen brand
  const nightOwl = reply({persona: 'carlos', items: [],
    question: 'write a launch linkedin post for Night Owl Coffee, a $12/month decaf subscription for night-shift nurses. human, no hype, 70 words max, hook + CTA'});
  assert.match(nightOwl, /night-shift nurses/);
  assert.match(nightOwl, /\$12\/month/);
  assert.match(nightOwl, /Night Owl Coffee/);
  assert.doesNotMatch(nightOwl, /Meet |we are introducing|in Hype/i);

  // test budgets never become product prices — unseen business
  const dogVan = reply({persona: 'carlos', items: [],
    question: 'need ad copy for my mobile dog grooming van in Austin, $180 test budget, make it sound local not corporate'});
  assert.doesNotMatch(dogVan, /at \$180|for \$180/);
  assert.match(dogVan, /dog grooming van/);

  // PT-BR dialect + no Brasil + currency lock
  const brPlan = reply({persona: 'carlos', items: [], local: 'pt',
    question: 'quero um plano de marketing de 7 dias para vender camisetas no Brasil, orçamento R$1.500/mo'});
  assert.match(brPlan, /escolha|publique|conte/);
  assert.match(brPlan, /no Brasil/);
  assert.match(brPlan, /um real/);
  assert.doesNotMatch(brPlan, /escolhe UMA|diz-nos|achas|em Brasil|chegou/);

  // PT-PT dialect + EUR currency lock (never BRL wording)
  const ptPlan = reply({persona: 'carlos', items: [], local: 'pt',
    question: 'plano de marketing de 7 dias para meu café em Lisboa, orçamento €200'});
  assert.match(ptPlan, /um euro/);
  assert.doesNotMatch(ptPlan, /um real/);

  // messy PT-BR sales phrasing, generalized beyond exam strings
  for (const q of [
    'vendi 40 por R$55, custo R$18 cada, gastei R$800 em anunsio, 3 devoluçao, taxa 8%',
    'vendi 32 velas por R$64, custo R$21 cada, gastei R$610 em anunsios, 4 devolucoes, taxa 9%, to lucrando?',
    'foram 25 vendas de R$48 cada, custo R$20 cada, gastei R$500 em anuncios, 1 devolucao, taxa 10%',
  ]) {
    const out = reply({persona: 'arnold', items: [], local: 'pt', question: q});
    assert.match(out, /^SIM — você lucrou/, q);
    assert.doesNotMatch(out, /Faltam/, q);
  }

  // kv CSV: profit computed -> zero contradictory Missing inputs
  const kv = reply({persona: 'arnold', items: [],
    question: 'metric,value\nrevenue,700\ncogs,240\nad_spend,180\nunits,20\nrefunds,1\nfees,8%'});
  assert.match(kv, /Net profit after ads/);
  assert.doesNotMatch(kv, /Missing inputs/);

  // creative brief: concrete local customer + reversible test, zero placeholder filler
  const briefCafe = reply({persona: 'carlos', items: [],
    question: 'Give me the AB InBev Creative Brief for my Lisbon cafe, budget €200'});
  assert.match(briefCafe, /10-minute walk/);
  assert.match(briefCafe, /5-coffee card|30 neighbors/);
  assert.doesNotMatch(briefCafe, /the exact buyers you already reach|simplest way to get the outcome/);
});

test('golden exam: multi-turn copy reset and file-drop CSV suppress contradictions', () => {
  const state = {};
  const history = [];
  const ask = question => {
    const answer = reply({persona: 'carlos', items: [], state, history, question});
    history.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  ask('write a launch linkedin post for Chrono Crate, a €29/month mystery snack box for remote workers. punchy, not cringe, 80 words max, include hook and CTA');

  const brazil = ask('quero um plano de marketing de 7 dias para vender camisetas no Brasil, orçamento R$1.500/mo');
  assert.match(brazil, /camisetas/);
  assert.match(brazil, /R\$1\.500\/mo/);
  assert.match(brazil, /escolha|publique|conte/);
  assert.match(brazil, /no Brasil/);
  assert.doesNotMatch(brazil, /€29|Chrono Crate|mystery snack|remote workers/);
  assert.doesNotMatch(brazil, /escolhe UMA|escreve-a|diz-nos|achas|em Brasil/);

  const revision = ask('write the actual post again');
  assert.match(revision, /camisetas/);
  assert.doesNotMatch(revision, /€29|Chrono Crate|mystery snack|remote workers/);
  const brazilRevision = ask('reescreve o plano para o Brasil');
  assert.match(brazilRevision, /um real/);
  assert.doesNotMatch(brazilRevision, /um dólar/);
  const lisbon = ask('plano de marketing de 7 dias para meu café em Lisboa, orçamento €200');
  assert.match(lisbon, /café|cafe/);
  assert.match(lisbon, /Lisboa/);
  assert.match(lisbon, /€200/);
  assert.doesNotMatch(lisbon, /€29|R\$1\.500|camisetas|Chrono Crate/);

  const brandState = {};
  const brandHistory = [];
  const brandAsk = question => {
    const answer = reply({persona: 'carlos', items: [], state: brandState, history: brandHistory, question});
    brandHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  brandAsk('I work at BloomBox Flowers in Lisbon');
  const firstProduct = brandAsk('write a linkedin post for our peony subscription launch');
  assert.match(firstProduct, /BloomBox Flowers/);
  assert.match(firstProduct, /Lisbon/);
  assert.match(firstProduct, /peony subscription/);
  const secondProduct = brandAsk('write a post for our dried flower wreaths in Lisbon');
  assert.match(secondProduct, /BloomBox Flowers/);
  assert.match(secondProduct, /Lisbon/);
  assert.match(secondProduct, /dried flower wreaths/);

  const unnamedState = {};
  const unnamedHistory = [];
  const unnamedAsk = question => {
    const answer = reply({persona: 'carlos', items: [], state: unnamedState, history: unnamedHistory, question});
    unnamedHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  unnamedAsk('need ad copy for my mobile dog grooming van in Austin, $180 test budget');
  const namedBusiness = unnamedAsk('write a linkedin post for Chrono Crate');
  assert.match(namedBusiness, /Chrono Crate/);
  assert.doesNotMatch(namedBusiness, /mobile dog|Austin|\$180/);

  const correctionState = {};
  const correctionHistory = [];
  const correctionAsk = question => {
    const answer = localDoer({persona: 'carlos', items: [], state: correctionState, history: correctionHistory, question, context: {facts: {}}, locale: 'pt'});
    correctionHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  correctionAsk('quero um plano de marketing para vender camisetas no Brasil, preço R$80');
  correctionAsk('R$95');
  correctionAsk('Corrige para R$97');
  correctionAsk('Agora R$98');
  const corrected = correctionAsk('reescreve o plano');
  assert.match(corrected, /R\$98/);
  assert.doesNotMatch(corrected, /R\$80|R\$95|R\$97/);

  const appQuestionState = {};
  const appQuestionHistory = [];
  const appQuestionAsk = question => {
    const answer = localDoer({persona: 'carlos', items: [], state: appQuestionState, history: appQuestionHistory, question, context: {facts: {}}, locale: 'pt'});
    appQuestionHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  appQuestionAsk('quero um plano de marketing para vender camisetas no Brasil, preço R$80');
  appQuestionAsk('is Pocket Bot worth €5?');
  const unchanged = appQuestionAsk('reescreve o plano');
  assert.match(unchanged, /R\$80/);
  assert.doesNotMatch(unchanged, /€5/);
  appQuestionAsk('Agora tenho 20 clientes');
  const afterCustomerCount = appQuestionAsk('reescreve o plano');
  assert.match(afterCustomerCount, /camisetas/);
  assert.doesNotMatch(afterCustomerCount, /20 clientes/);

  const clientState = {};
  const clientHistory = [];
  const clientAsk = question => {
    const answer = reply({persona: 'carlos', items: [], state: clientState, history: clientHistory, question});
    clientHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  clientAsk('I run BloomBox Flowers in Lisbon');
  clientAsk('write a linkedin post for our peony subscription launch');
  const otherClient = clientAsk('write a post for dried flower wreaths for another client');
  assert.match(otherClient, /dried flower wreaths/);
  assert.doesNotMatch(otherClient, /BloomBox Flowers|peony subscription|another client/);

  const emptySwitchState = {};
  const emptySwitchHistory = [];
  const emptySwitchAsk = question => {
    const answer = reply({persona: 'carlos', items: [], state: emptySwitchState, history: emptySwitchHistory, question});
    emptySwitchHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  emptySwitchAsk('I run BloomBox Flowers in Lisbon');
  emptySwitchAsk('write a linkedin post for our peony subscription launch');
  emptySwitchAsk('write a post for a new client');
  const emptyRewrite = emptySwitchAsk('write the post');
  assert.match(emptyRewrite, /What(?:’|')s the one thing|What are we announcing/);
  assert.doesNotMatch(emptyRewrite, /BloomBox Flowers|peony subscription/);

  const clarificationState = {};
  const clarificationHistory = [];
  const clarificationAsk = question => {
    const answer = reply({persona: 'carlos', items: [], state: clarificationState, history: clarificationHistory, question, locale: 'pt'});
    clarificationHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  clarificationAsk('write the post');
  const immediateClarified = clarificationAsk('café artesanal em Lisboa');
  assert.match(immediateClarified, /café artesanal/);
  assert.match(immediateClarified, /Lisboa/);
  const clarified = clarificationAsk('write the post');
  assert.match(clarified, /café artesanal/);
  assert.match(clarified, /Lisboa/);

  const deliverableState = {};
  const deliverableHistory = [];
  const deliverableAsk = question => {
    const answer = localDoer({persona: 'carlos', items: [], state: deliverableState, history: deliverableHistory, question, context: {facts: {}}});
    deliverableHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  deliverableAsk('create a marketing plan for peony subscription');
  const repeatedPlan = deliverableAsk('Again');
  assert.match(repeatedPlan, /One-week launch plan/);
  assert.doesNotMatch(repeatedPlan, /What if your next/);
  const specificPlan = deliverableAsk('Make it more specific about the LinkedIn post on day 2');
  assert.match(specificPlan, /One-week launch plan/);
  const switchedPost = deliverableAsk('Make it a LinkedIn post instead');
  assert.doesNotMatch(switchedPost, /One-week launch plan/);
  assert.match(switchedPost, /peony subscription/);

  const pricingState = {};
  const pricingHistory = [];
  const pricingAsk = question => {
    const answer = reply({persona: 'carlos', items: [], state: pricingState, history: pricingHistory, question});
    pricingHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  pricingAsk('create a marketing plan for peony subscription');
  const pricingAnswer = pricingAsk('Should I try again at a lower price?');
  assert.doesNotMatch(pricingAnswer, /One-week launch plan/);
  assert.match(pricingAnswer, /price|buyer/i);

  const headlineState = {};
  const headlineHistory = [];
  const headlineAsk = question => {
    const answer = localDoer({persona: 'carlos', items: [], state: headlineState, history: headlineHistory, question, context: {facts: {}}});
    headlineHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  headlineAsk('write a headline');
  const answeredHeadline = headlineAsk('café artesanal');
  assert.match(answeredHeadline, /café artesanal/);
  assert.doesNotMatch(answeredHeadline, /Try it this week/);

  const welcomeState = {};
  const welcomeHistory = [];
  const welcomeAsk = question => {
    const answer = reply({persona: 'carlos', items: [], state: welcomeState, history: welcomeHistory, question});
    welcomeHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  welcomeAsk('I run BloomBox Flowers in Lisbon');
  welcomeAsk('write a linkedin post for our peony subscription launch');
  const welcome = welcomeAsk('write a LinkedIn post welcoming a new customer');
  assert.match(welcome, /BloomBox Flowers|peony subscription/);
  assert.doesNotMatch(welcome, /What are we announcing/);
  const clientWelcome = welcomeAsk('write a post welcoming a new client');
  assert.match(clientWelcome, /BloomBox Flowers|peony subscription/);
  assert.doesNotMatch(clientWelcome, /What are we announcing/);
  const shortRevision = welcomeAsk('Again');
  assert.match(shortRevision, /BloomBox Flowers|peony subscription|Which part should I recheck\?/);
  assert.doesNotMatch(shortRevision, /What would you like me to write/);
  const stiffRevision = welcomeAsk('That sounds a bit stiff. Can you try again?');
  assert.match(stiffRevision, /BloomBox Flowers|peony subscription/);
  assert.doesNotMatch(stiffRevision, /What are we announcing|What would you like me to write/);

  const oldPriceState = {};
  const oldPriceHistory = [];
  const oldPriceAsk = question => {
    const answer = reply({persona: 'carlos', items: [], state: oldPriceState, history: oldPriceHistory, question});
    oldPriceHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  oldPriceAsk('write a post for Chrono Crate, €29/month');
  const freshBudget = oldPriceAsk('quero um plano de marketing de 7 dias para vender camisetas no Brasil, orçamento R$1.500/mo');
  assert.match(freshBudget, /R\$1\.500\/mo/);
  assert.doesNotMatch(freshBudget, /€29|Chrono Crate/);

  const currencyState = {};
  const currencyHistory = [];
  const currencyAsk = question => {
    const answer = reply({persona: 'carlos', items: [], state: currencyState, history: currencyHistory, question});
    currencyHistory.push({role: 'user', text: question}, {role: 'bot', text: answer || ''});
    return answer;
  };
  currencyAsk('I run BloomBox Flowers in Lisbon');
  currencyAsk('write a post for our peony subscription in Lisbon at $25');
  const recurrenced = currencyAsk('write a post for our peony subscription in Lisbon at €35');
  assert.match(recurrenced, /BloomBox Flowers/);
  assert.match(recurrenced, /Lisbon/);
  assert.match(recurrenced, /€35/);
  assert.doesNotMatch(recurrenced, /\$25/);

  const file = {label: 'export.csv', text: 'metric,value\nrevenue,700\ncogs,240\nad_spend,180\nunits,20\nrefunds,1\nfees,8%'};
  const dropped = analyze({persona: 'arnold', items: [file]});
  assert.deepEqual(dropped.missing, []);
  assert.match(dropped.profit, /Net profit after ads: 189/);
  assert.doesNotMatch(formatText(dropped), /Missing inputs/);
});

test('golden exam: Victor round-3 repros (PT commerce tokens, no invented launch)', () => {
  const pedidos = reply({persona: 'arnold', items: [], local: 'pt',
    question: 'fiz 18 pedidos a R$90, custo R$35 por unidade, gastei R$400 no insta, 1 estorno, taxa 5%, to lucrando?'});
  assert.match(pedidos, /^SIM — você lucrou R\$\s?419,00/);
  assert.doesNotMatch(pedidos, /Faltam/);

  const noLaunch = reply({persona: 'carlos', items: [],
    question: 'need ad copy for my mobile dog grooming van in Austin, $180 test budget, make it sound local not corporate'});
  assert.doesNotMatch(noLaunch, /[Jj]ust launched/);
  assert.match(noLaunch, /Mobile dog grooming van in Austin/);

  const launchPost = reply({persona: 'carlos', items: [],
    question: 'write a launch linkedin post for Night Owl Coffee, a $12/month decaf subscription for night-shift nurses. human, no hype, 70 words max, hook + CTA'});
  assert.match(launchPost, /just launched/);
});

test('daily cap 429 falls back seamlessly to offline-brain with a friendly localized reset-tomorrow note', async () => {
  const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
  const sw = readFileSync(join(__dirname, '../sw.js'), 'utf8');
  const brainMatch = html.match(/offline-brain\.js\?v=([^"']+)/);
  assert.ok(brainMatch, 'index.html should version offline-brain.js');
  assert.ok(sw.includes(`offline-brain.js?v=${brainMatch[1]}`), 'sw.js should cache the same offline-brain.js version');

  const offlineBrain = require('../offline-brain.js');
  const code = html.slice(html.indexOf('function answerBrandQuestion('), html.indexOf("document.addEventListener('keydown'"));
  const locales = ['en', 'en-GB', 'pt', 'pt-PT', 'es', 'fr', 'de', 'it', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja'];
  for (const locale of locales) {
    const note = offlineBrain.dailyCapNote(locale);
    assert.ok(note.length > 10 && note.length < 140, `short friendly note for ${locale}`);
    assert.doesNotMatch(note, /\b(?:429|API|quota|Gemini|token|UTC|rate.?limit|circuit.?breaker)\b/i);
  }

  for (const [capError, locale, question, expectedNote] of [
    ['daily_limit_reached', 'en', 'Write a LinkedIn post for our mug shop.', /resets tomorrow morning/],
    ['daily_video_limit_reached', 'pt', 'Escreva um post para minha loja de canecas.', /volta amanhã de manhã/],
    ['daily_limit_reached', 'en', 'Escreva um post para minha loja de canecas.', /volta amanhã de manhã/],
    ['global_budget_reached', 'es', 'Escribe una publicación para mi tienda de tazas.', /vuelve mañana por la mañana/],
    ['daily_limit_reached', 'pt', 'Responda em espanhol: escreva um post para minha loja de canecas.', /vuelve mañana por la mañana/],
    ['daily_limit_reached', 'pt', 'Responda em inglês: escreva um post para minha loja de canecas.', /resets tomorrow morning/],
    ['daily_limit_reached', 'en', 'Reply in Japanese: write a hook for our mug shop.', /明日の朝にまた使えます/],
    ['daily_limit_reached', 'en', 'Réponds en français: écris un post pour notre boutique.', /revient demain matin/],
    ['daily_limit_reached', 'en', 'Antworte auf Deutsch: schreib einen Post.', /morgen früh wieder da/],
    ['daily_limit_reached', 'en', '한국어로 답해줘: 머그컵 가게 홍보 문구 써줘.', /내일 아침에 다시 열려요/],
    ['daily_limit_reached', 'en', 'Write a post about how to speak in Japanese.', /resets tomorrow morning/],
    ['daily_limit_reached', 'it', 'Scrivi una bio per una pizzeria con una nuova pizza.', /torna domani mattina/],
  ]) {
    const draft = {items: [], name: '', thread: []};
    const replies = [];
    const sandbox = vm.createContext({
      offlineBrain,
      currentPartner: {id: 'carlos'},
      curLang: locale,
      window: {pocketPwa: {chatCredentials: async () => ({edition: 'carlos', license_key: 'test', device_id: 'device-test'})}},
      fetch: async () => Response.json({ok: false, error: capError, reset_at: '2027-01-03T00:00:00.000Z'}, {status: 429}),
      getBrandDraft: () => draft,
      readBrandContext: () => ({facts: {}, text: () => ''}),
      addThreadMessage: (_goal, _role, text) => replies.push(text),
    });
    vm.runInContext(code, sandbox);
    draft.thread.push({role: 'user', text: question});
    await sandbox.answerBrandQuestion('personal', question);
    const answer = replies.at(-1);
    assert.ok(answer && answer.includes('\n\n'), `expected offline reply + friendly note for ${capError}`);
    assert.match(answer, expectedNote);
    assert.doesNotMatch(answer, /\b(?:429|daily_limit_reached|global_budget_reached|error)\b/i);
  }

  // Alan/Carlos/Arnold capped online fallbacks must never tell an online buyer to connect to the internet.
  for (const [persona, question] of [
    ['alan', 'Can you suggest a custom reverb chain for my synth lead?'],
    ['carlos', 'Write a jazz open-mic flyer for Friday night.'],
  ]) {
    const draft = {items: [], name: '', thread: []};
    const replies = [];
    const sandbox = vm.createContext({
      offlineBrain,
      currentPartner: {id: persona},
      curLang: 'en',
      window: {pocketPwa: {chatCredentials: async () => ({edition: persona, license_key: 'test', device_id: 'device-test'})}},
      fetch: async () => Response.json({ok: false, error: 'daily_limit_reached', reset_at: '2027-01-03T00:00:00.000Z'}, {status: 429}),
      getBrandDraft: () => draft,
      readBrandContext: () => ({facts: {}, text: () => ''}),
      addThreadMessage: (_goal, _role, text) => replies.push(text),
    });
    vm.runInContext(code, sandbox);
    draft.thread.push({role: 'user', text: question});
    await sandbox.answerBrandQuestion('personal', question);
    const answer = replies.at(-1);
    assert.match(answer, /resets tomorrow morning/);
    assert.doesNotMatch(answer, /connect to the internet|reconnect/i);
    assert.doesNotMatch(answer, /I answered offline for now/i);
  }
  assert.match(
    offlineBrain.appendDailyCapNote('Winner: “Drop; reconnect or repeat” led sales.', {locale: 'en', question: 'Write a post.'}),
    /Winner: “Drop; reconnect or repeat” led sales\./,
  );

  // Generic 429 rate_limited should NOT trigger the daily-cap reset-tomorrow note.
  let capTriggered = false;
  const res = await onlineReply({
    pwa: {chatCredentials: async () => ({edition: 'carlos', license_key: 'test', device_id: 'device-test'})},
    navigator: {onLine: true},
    edition: 'carlos',
    question: 'Write a hook',
    fetchImpl: async () => Response.json({ok: false, error: 'rate_limited'}, {status: 429}),
    onCapReached: () => { capTriggered = true; },
  });
  assert.equal(res, undefined);
  assert.equal(capTriggered, false);
});
