const test = require('node:test');
const assert = require('node:assert/strict');

test('Alan recalls the mix and mastering guide and provides distinct offline DAW workflows', () => {
  const {reply} = require('../offline-brain.js');
  const ask = (question, locale, state = {}) => reply({persona: 'alan', question, locale, state});
  const answer = ask('Give me the Luca Pretolesi Skrillex FUS Bible for all DAWs.', 'en-US');
  for (const word of ['Reason 14', 'Mix Channels', 'Ableton Live', 'Utility', 'Logic Pro', 'Stereo Out',
    'FL Studio', 'Split mixer tracks', 'Reaper', 'ReaEQ', 'Pro Tools', 'Delay Compensation']) {
    assert.ok(answer.includes(word), word);
  }
  assert.match(answer, /Linear Phase EQ low shelf before clipping or limiting.*Zero Latency only for real-time monitoring.*attack and decay by frequency.*1 dB of headroom.*−14 LUFS.*−1\.4 to −1\.0 dBTP.*below 120 Hz.*monitors, headphones, phone/s);
  for (const [locale, question, ending] of [
    ['pt-PT', 'Qual a cadeia de masterização de Luca Pretolesi no Reason 14?', /auscultadores, telemóvel/],
    ['pt-BR', 'Qual a cadeia de masterização de Luca Pretolesi no Reason 14?', /fones, celular/],
    ['es-ES', '¿Cuál es la cadena de masterización de Luca Pretolesi en Reason 14?', /auriculares, móvil/]
  ]) {
    const localized = ask(question, locale);
    assert.match(localized, ending);
    assert.match(localized, /−14 LUFS.*−1,4 a −1,0 dBTP/);
    assert.doesNotMatch(localized, /Save As|headroom|clipping or limiting/);
  }
  const state = {};
  assert.match(ask('How do I export stems in Ableton Live?', 'en-US', state), /Utility.*Selected Tracks Only/);
  assert.match(ask('My chorus vocal is missing from my stems in Ableton Live. How do I export it?', 'en-US'), /^Ableton Live:.*Selected Tracks Only/);
  const buried = ask('How do I fix a buried chorus vocal in Ableton Live?', 'en-US');
  assert.match(buried, /^Ableton Live:.*Arrangement View.*Track Volume.*Automate a small lift.*mask it/);
  assert.doesNotMatch(buried, /Selected Tracks Only|Reason 14/);
  assert.match(ask('La voz queda enterrada en el estribillo en Ableton Live. ¿Qué hago?', 'es-ES'),
    /^Ableton Live:.*modo de automatización.*Automatiza una pequeña subida/);
  assert.match(ask('My chorus vocal is too quiet in Reaper. How do I fix it?', 'en-US'), /^Reaper:.*Automate a small lift/);
  assert.match(ask('And how do I master it?', 'en-US', state), /Ableton Live:.*Luca Pretolesi/s);
  assert.doesNotMatch(ask('What is your role?', 'en-US'), /low shelf/);
  assert.match(ask('En español, ¿cómo exporto las pistas en Ableton Live?', 'en-US'), /Ableton Live:.*Exporta las pistas/);
});
const {sources, reply, analyzeAudio, inspectSamples, describeAudio} = require('../offline-brain.js');

const brief = {
  label: 'sample-brand-brief.txt',
  text: 'SolarPulse Energy Drink — Brand Brief\nTarget audience: night-shift nurses\nLaunch city: Recife\nRetail price: R$ 8,90\nFunctional benefit: a portable drink for break time\nProof: 80 mg caffeine per 250 mL can\nObjective: test paid trial in two shops'
};
const csv = {label: 'pilot-ledger.csv', text: 'type,amount,currency\nrevenue,1000,BRL\nrevenue,200,BRL\nCOGS,500,BRL\nburn,900,BRL'};
const audio = {label: 'recife-spot.wav', text: '', audio: {
  sampleRate: 48000, bitDepth: 24, channels: 2, duration: 19, peakDbfs: -1.5, fullScale: 0, estimatedLufs: -14
}};
const scenarios = {
  arnold: [
    ['What are the ledger totals?', /pilot-ledger\.csv.*1,200\.00.*500\.00.*900\.00/],
    ['What is gross profit?', /700\.00.*41\.67%.*58\.33%/],
    ['What is our operating deficit?', /200\.00 deficit/],
    ['Cash R$ 1000, what runway do we have?', /5 months/],
    ['Actually burn is R$ 950. Recalculate runway.', /250\.00 monthly deficit.*4 months/],
    ['What if cash was R$ 500?', /2 months/],
    ['Pivot to unit economics: unit cost R$ 3.40.', /8\.90.*3\.40.*5\.50 before fees/],
    ['And fees per unit R$ 0.50?', /5\.00 after listed fees/],
    ['What gaps should I check?', /Gap check: units/],
    ['Set the budget cap. Budget R$ 100.', /100\.00.*250\.00 deficit/]
  ],
  alan: [
    ['Inspect my launch spot file.', /recife-spot\.wav.*48,000 Hz.*24-bit.*2 ch.*-1\.5 dBFS.*LUFS/],
    ['The vocal and bass mask one another. What do I do?', /120–300 Hz.*dynamic dip/],
    ['But that made the bass thin.', /undo it.*vocal pocket.*mono/],
    ['How do I verify mono compatibility?', /Fold down to mono.*wideners/],
    ['What true peak ceiling should I check?', /oversampling.*−1 dBTP/],
    ['And which LUFS reading helps?', /integrated LUFS.*short-term LUFS/],
    ['No, I’m hearing fatigue even when I turn it down.', /fatigue stays at matched level.*sibilance/],
    ['How should I save this in Reason?', /Work_scratch.*original Reason session and exports untouched/],
    ['How do I make it warm without the harsh quality?', /song mood.*sibilance or upper mids/],
    ['Give me a final A/B before I send it.', /baseline.*one changed parameter.*Level-match/]
  ],
  carlos: [
    ['Who should the buyer angle be for?', /night-shift nurses in Recife.*named alternative/],
    ['Give me a headline.', / — Recife, what’s your go-to/],
    ['No, that sounds like a plain product ad.', /Recife, what’s your go-to.*\n\nSolarPulse Energy Drink — /s],
    ['How should we frame the price?', /R\$ 8,90.*night-shift nurses in Recife/],
    ['Actually price is R$ 9,90. What now?', /R\$ 9,90.*Recife/],
    ['The buyer says it is too expensive.', /Don’t open with a discount.*R\$ 9,90/],
    ['What proof goes next to it?', /proof kit.*80 mg caffeine per 250 mL/],
    ['Give me an outreach CTA.', /One job per touch.*See where to try it/],
    ['Write a one-page offer.', /Buyer: night-shift nurses in Recife\.\nPromise:.*\nOffer: Try SolarPulse Energy Drink at R\$ 9,90/],
    ['What is the city?', /lists city: Recife/]
  ]
};

const generic = /I.m using the Brand Book|Your Project|try asking about the audience|haven.t identified an audience|no generic/i;
const skeleton = text => text.replace(/^.*? — /, '').replace(/“[^”]*”/g, '').replace(/\s+/g, ' ');
for (const [persona, turns] of Object.entries(scenarios)) {
  test(persona + ' sustains ten grounded turns', t => {
    const state = {};
    const seen = new Set();
    let score = 0;
    for (const [question, expected] of turns) {
      const items = persona === 'arnold' ? [brief, csv] : persona === 'alan' ? [brief, audio] : [brief];
      const output = reply({persona, question, items, state});
      const body = skeleton(output);
      if (!output.startsWith('SolarPulse Energy Drink — ') || generic.test(output) || seen.has(body) || !expected.test(output)) {
        t.diagnostic('turn ' + (score + 1) + ': ' + question + '\n' + output);
        break;
      }
      seen.add(body);
      score++;
    }
    t.diagnostic(persona + ' turns until generic/repeated/off-character: ' + score + '/' + turns.length);
    assert.equal(score, 10);
    assert.equal(state.turns.length, 10);
  });
}

test('retired Lucas and Walt personas route to Carlos and Arnold without breaking old links', () => {
  assert.match(reply({persona: 'lucas', question: 'Give me a director’s cut for a trailer with a rough memo and montage.', items: [brief]}),
    /Keep the rough voice memo.*close-up.*Cut the glossy montage/);
  assert.match(reply({persona: 'walt', question: 'What comes first: a checkout bug or a prettier deck?', items: [brief]}),
    /Fix checkout first.*park the deck.*failed payments/);
});

test('extracts marked-up text, flat PDF labels, and quoted CSV fields without sample pollution', () => {
  assert.equal(sources([{label: 'launch.md', text: '# Clover Soap - Brand Brief\n**Audience:** barbers'}]).facts.name, 'Clover Soap');
  assert.deepEqual(sources([{label: 'p.pdf', text: '', pdf: {sourceText: 'Product name: Bay Radio Launch city: Porto Retail price: €12'}}]).facts,
    {name: 'Bay Radio', city: 'Porto', price: '€12'});
  assert.deepEqual(sources([{...brief, sample: true}, {label: 'launch.csv', text: 'product_name,target_audience,retail_price\nHorizon,"designers, editors","R$ 7,50"'}]).facts,
    {name: 'Horizon', audience: 'designers, editors', price: 'R$ 7,50'});
});

test('no audio or financial records is not treated as a measurement or verified zero', () => {
  assert.match(reply({persona: 'arnold', question: 'What runway?', items: []}), /need cash on hand/);
  assert.match(reply({persona: 'arnold', question: 'Ledger?', items: [{label: 'broken.csv', text: 'revenue,cogs\n"unfinished'}]}), /no usable numeric rows/);
  assert.match(reply({persona: 'arnold', question: 'Gross margin: revenue $100 and COGS €50', items: []}), /same currency/);
  assert.match(reply({persona: 'arnold', question: 'Gross margin: revenue R$ 1.500,00 and COGS R$ 500,00', items: []}), /1,000\.00.*66\.67%/);
  assert.match(reply({persona: 'alan', question: 'Inspect the file.', items: []}), /can’t tell if the loud parts are breaking up without the audio/);
});

test('Arnold repeats calculated financial results and calculates raw figures without launch advice', () => {
  const state = {};
  const ask = question => reply({persona: 'arnold', question, state});
  assert.match(ask('Gross profit: revenue $1000 and COGS $400'), /Gross profit: \$1,000\.00 revenue − \$400\.00 COGS = \$600\.00/);
  const repeated = ask('Gross profit: revenue $1000 and COGS $400');
  assert.match(repeated, /^Gross profit: \$1,000\.00 revenue − \$400\.00 COGS = \$600\.00/);
  assert.doesNotMatch(repeated, /inputs don’t change that result|Compare a revised amount|Protect the current decision|launch lead/);
  const rawState = {};
  const raw = reply({persona: 'arnold', question: 'Revenue $1000; COGS $400; operating expenses $300', state: rawState});
  assert.match(raw, /Gross profit:.*= \$600\.00.*operating burn \$300\.00 = \$300\.00 surplus/);
  assert.doesNotMatch(raw, /Prioritize proving|launch lead/);
  const same = reply({persona: 'arnold', question: 'Same figures.', state: rawState});
  assert.match(same, /Gross profit:.*operating burn \$300\.00 = \$300\.00 surplus/);
  assert.doesNotMatch(same, /Prioritize proving|launch lead/);

  const periodState = {};
  reply({persona: 'arnold', question: 'Operating expenses $300', state: periodState});
  const marched = reply({persona: 'arnold', question: 'March revenue $1000; March COGS $400', state: periodState});
  assert.match(marched, /Gross profit:.*= \$600\.00/);
  assert.match(marched, /Use operating burn excluding COGS in the same period/);
  assert.doesNotMatch(marched, /\$300\.00 surplus/);

  const sameMonth = reply({persona: 'arnold', question: 'Gross profit: March revenue $1000; COGS for the same month $400'});
  assert.match(sameMonth, /Gross profit: \$1,000\.00 revenue − \$400\.00 COGS = \$600\.00/);
  assert.doesNotMatch(sameMonth, /needs same-period/);
  const overwrittenMonth = reply({persona: 'arnold', question: 'Gross profit: March revenue $1000; COGS for the same month $400; April revenue $1200'});
  assert.match(overwrittenMonth, /needs same-period revenue and COGS/);
  assert.doesNotMatch(overwrittenMonth, /\$800\.00|gross margin is/);
  const modalMay = reply({persona: 'arnold', question: 'Gross profit: March revenue $1000; COGS for the same month $400. We may revise these figures.'});
  assert.match(modalMay, /Gross profit: \$1,000\.00 revenue − \$400\.00 COGS = \$600\.00/);
  const pastedSpacing = reply({persona: 'arnold', question: 'Gross profit: March\t2025 revenue $1000; COGS for the same month $400'});
  assert.match(pastedSpacing, /Gross profit: \$1,000\.00 revenue − \$400\.00 COGS = \$600\.00/);
  const pastedConflict = reply({persona: 'arnold', question: 'Gross profit: March\t2025 revenue $1000; COGS for the same month $400; April revenue $1200'});
  assert.match(pastedConflict, /needs same-period revenue and COGS/);
  assert.doesNotMatch(pastedConflict, /\$800\.00|gross margin is/);
});

test('Arnold keeps percentages separate from currency and applies the newest cost figure', () => {
  const state = {};
  const ask = question => reply({persona: 'arnold', question, state});
  assert.match(ask('Gross profit with COGS 40 %?'), /COGS is 40% of revenue.*need the revenue/);
  assert.match(ask('Gross profit: revenue $1,000 and COGS 40%'), /\$400\.00 COGS = \$600\.00.*60%/);
  assert.match(ask('Gross profit with COGS $300 instead?'), /\$300\.00 COGS = \$700\.00/);
  assert.match(ask('What is gross profit if revenue is $2,000 and COGS 12.5%?'), /\$250\.00 COGS = \$1,750\.00/);
  assert.match(reply({persona: 'arnold', question: 'Operating burn 40%; revenue $1000; COGS $400'}), /Use operating burn excluding COGS/);
});

test('Arnold computes runway from receipts and outflows without asking for a calculated deficit', () => {
  const state = {};
  const ask = question => reply({persona: 'arnold', question, state});
  const output = ask('I’m a solo maker. For product validation, cash on hand is $12,000, monthly receipts are $5,000 and monthly cash outflows are $7,000. What’s my runway?');
  assert.match(output, /\$2,000\.00 monthly deficit = 6 months/);
  assert.doesNotMatch(output, /SG[1-4]|scorecard|committee|I need/);
  assert.match(ask('monthly cash outflows run $6,000. How much runway now?'), /\$1,000\.00 monthly deficit = 12 months/);
  assert.match(ask('Show me the SG2 scorecard.'), /SG2/);
  assert.match(reply({persona: 'arnold', question: 'Runway: monthly receipts $1,000.'}), /What are your cash outflows for the same period\?/);
  assert.match(reply({persona: 'arnold', question: 'Monthly cash inflows $1,000, monthly cash outflows $1,300. Am I running a cash deficit?'}), /\$300\.00 deficit/);
});

test('Arnold quotes separate personal and business runway without pooling reserves', () => {
  const state = {};
  const ask = question => reply({persona: 'arnold', question, state});
  const output = ask('What are my business and personal runways? Business cash $12,000, monthly receipts $5,000, monthly outflows $7,000; personal savings $6,000 and personal monthly living expenses $1,500.');
  assert.match(output, /Runway: \$12,000\.00.*= 6 months/);
  assert.match(output, /Personal runway: \$6,000\.00.*= 4 months/);
  assert.match(ask('What is my personal runway?'), /Personal runway: \$6,000\.00.*= 4 months/);
  assert.match(reply({persona: 'arnold', question: 'What is my personal runway? Business cash $8,000, monthly personal expenses $2,000.'}), /how much personal cash or savings/);
});

test('Arnold refuses to divide cash by a mix of monthly and quarterly flows', () => {
  const ask = question => reply({persona: 'arnold', question});
  assert.match(ask('Runway: cash $12,000, monthly receipts $5,000, quarterly cash outflows $21,000.'), /Reporting periods don’t match/);
  assert.match(ask('Runway: cash $12,000, monthly receipts $5,000 per year, monthly cash outflows $7,000.'), /monthly vs\. annual/);
});

test('Arnold keeps reporting periods separate and normalizes annual deficit for runway', () => {
  const ask = question => reply({persona: 'arnold', question});
  assert.match(ask('Gross profit: January revenue $1000 and February COGS $400.'), /periods don’t match.*revenue \(january\).*cogs \(february\)/);
  assert.match(ask('Gross profit: revenue for January 2025 $1000 and January 2026 COGS $400.'), /periods don’t match.*january 2025.*january 2026/);
  assert.match(ask('Gross profit: revenue $1000 for January and COGS $400 for January.'), /\$600\.00/);
  assert.match(ask('Runway: annual revenue $12000, annual COGS $6000, annual burn $18000 and cash $6000.'), /\$1,000\.00 monthly deficit = 6 months.*annual deficit divided by 12/);
  assert.match(ask('Runway with cash $6000 and deficit $12000 per year.'), /\$1,000\.00 monthly deficit = 6 months.*divided by 12/);
  assert.match(ask('Runway: revenue $12000, COGS $6000, annual burn $18000 and cash $6000.'), /needs a common reporting period/);
  assert.match(ask('Runway: cash $1000 and deficit $200.'), /5 months, only if the untagged figures are monthly/);
});

test('Arnold flags missing ledger costs and withholds affected profit or runway', () => {
  const brokenCosts = {label: 'broken-costs.csv', text: 'revenue,cogs,burn\n1000,400,200\n500,manual,100\n100,,20'};
  const ask = (question, items = [brokenCosts]) => reply({persona: 'arnold', question, items});
  assert.match(ask('Ledger totals?'), /2 COGS rows have missing or unreadable costs/);
  assert.match(ask('Gross profit?'), /COGS is incomplete.*broken-costs\.csv/);
  assert.doesNotMatch(ask('Cash $100 and runway?'), /monthly deficit =/);
  const burnGap = {label: 'missing-burn.csv', text: 'type,amount\nrevenue,1000\ncogs,400\nburn,not closed'};
  assert.match(ask('Operating burn?', [burnGap]), /Operating burn is incomplete.*missing-burn\.csv/);
  assert.match(ask('Gross profit?', [{label: 'zero-cost.csv', text: 'revenue,cogs\n500,0'}]), /Gross profit: 500 revenue − 0 COGS = 500/);
});

test('Arnold combines ledger categories across files without summing different currencies', () => {
  const november = {label: 'nov.csv', text: 'type,amount,currency\nrevenue,1000,USD\ncogs,400,USD'};
  const december = {label: 'dec.csv', text: 'type,amount,currency\nrevenue,500,USD\ncogs,300,USD'};
  const ask = (question, items) => reply({persona: 'arnold', question, items});
  for (const items of [[november, december], [december, november]]) {
    assert.match(ask('Gross profit?', items), /\$1,500\.00 revenue − \$700\.00 COGS = \$800\.00/);
  }
  const euroDecember = {...december, text: december.text.replaceAll('USD', 'EUR')};
  assert.match(ask('Ledger totals?', [november, euroDecember]), /mixed or unspecified currencies and was not combined/);
  assert.doesNotMatch(ask('Gross profit?', [november, euroDecember]), /gross margin is/);
  const partialDecember = {...december, fileStatus: 'Text excerpt added'};
  assert.doesNotMatch(ask('Gross profit?', [november, partialDecember]), /gross margin is/);
});

test('Arnold treats cash in ledgers as a snapshot, never as a sum of flows', () => {
  const first = {label: 'first.csv', text: 'type,amount,currency\ncash,1000,USD'};
  const same = {label: 'same.csv', text: 'cash balance,currency\n1000,USD'};
  const other = {label: 'other.csv', text: 'type,amount,currency\ncash,500,USD'};
  const ask = (question, items) => reply({persona: 'arnold', question, items});
  assert.match(ask('Runway with monthly deficit $200?', [first]), /\$1,000\.00 cash.*5 months/);
  assert.match(ask('Runway with monthly deficit $200?', [first, same]), /\$1,000\.00 cash.*5 months/);
  assert.match(ask('Runway with monthly deficit $200?', [first, other]), /Cash snapshots conflict.*not added/);
  assert.match(ask('Runway with monthly deficit $200 and cash $500?', [first, other]), /\$500\.00 cash.*2\.5 months/);
  assert.match(ask('Runway with monthly deficit $200?', [first, {...other, text: 'type,amount,currency\ncash,unknown,USD'}]), /Cash snapshots are incomplete/);
});

test('Arnold reads ledger transactions alongside cash snapshots', () => {
  const header = 'type,amount,cash balance,currency\n';
  const ledger = {label: 'transactions.csv', text: header + 'revenue,1000,3000,USD\ncogs,400,3000,USD'};
  const ask = (question, item = ledger) => reply({persona: 'arnold', question, items: [item]});
  assert.match(ask('Gross profit?'), /\$1,000\.00 revenue − \$400\.00 COGS = \$600\.00/);
  assert.match(ask('Runway with monthly deficit $200?'), /\$3,000\.00 cash.*15 months/);
  assert.match(ask('Ledger totals?', {...ledger, text: header + 'cash,3000,3000,USD'}), /cash snapshot \$3,000\.00 \(1 parsed\)/);
  assert.match(ask('Gross profit?', {...ledger, text: header + 'revenue,1000,3000,USD\ncogs,,3000,USD'}), /COGS is incomplete/);
});

test('Arnold recalculates runway after operating inputs change, not after a cash-only update', () => {
  const state = {};
  const ask = question => reply({persona: 'arnold', question, state});
  assert.match(ask('Runway: monthly deficit $1000 and cash $6000.'), /6 months/);
  assert.match(ask('Runway: monthly revenue $1000, monthly COGS $500, monthly operating expenses $700.'), /\$200\.00 monthly deficit = 30 months/);
  assert.match(ask('Runway: cash $4000.'), /\$200\.00 monthly deficit = 20 months/);
  assert.match(ask('Runway: confirmed monthly deficit $500.'), /\$500\.00 monthly deficit = 8 months/);
  assert.match(ask('Runway: cash $5000.'), /\$500\.00 monthly deficit = 10 months/);
  assert.match(ask('Runway: annual burn $2000.'), /Reporting periods don’t match/);
});

test('Arnold never reuses net burn as operating expenses', () => {
  for (const metric of ['net burn', 'NET cash  burn']) {
    const state = {};
    const ask = question => reply({persona: 'arnold', question, state});
    assert.match(ask('Runway: monthly ' + metric + ' $1000 and cash $6000.'), /\$1,000\.00 monthly deficit = 6 months/);
    assert.match(ask('Operating burn?'), /Use operating burn excluding COGS/);
    assert.match(ask('Runway: monthly revenue $1000 and monthly COGS $500.'), /need cash on hand plus a monthly operating deficit/);
    assert.match(ask('Runway: monthly burn $700.'), /\$200\.00 monthly deficit = 30 months/);
    assert.match(ask('Operating burn with monthly ' + metric + ' $900?'), /less operating burn \$700\.00 = -\$200\.00 deficit/);
  }
});

test('Arnold does not borrow a period or amount from another ledger line or clause', () => {
  const ask = text => reply({persona: 'arnold', question: 'Gross profit?', items: [{label: 'brief.txt', text}]});
  for (const separator of ['\n', '\r\n', '; ']) {
    assert.match(ask('Revenue: $1000 annually' + separator + 'COGS: $400 monthly'), /periods don’t match.*revenue \(annual\).*cogs \(monthly\)/);
    assert.match(ask('Revenue: $1000 monthly' + separator + 'COGS: $400 monthly'), /\$600\.00/);
  }
  assert.match(ask('Revenue: $1000\nCOGS:\n400 people in the pilot'), /needs same-period revenue and COGS/);
});

test('measures full-scale samples, sample peak and gated loudness; failed decoding keeps metadata', async () => {
  const tone = Float32Array.from({length: 48000}, (_, i) => Math.sin(2 * Math.PI * i / 48));
  const audio = {numberOfChannels: 1, length: tone.length, sampleRate: 48000, getChannelData: () => tone};
  const info = inspectSamples(audio);
  assert.equal(info.peakDbfs, 0);
  assert.equal(info.fullScale, 2000);
  assert.ok(Math.abs(info.estimatedLufs + 3) < 0.2);
  assert.equal(inspectSamples({...audio, getChannelData: () => new Float32Array(tone.length)}).estimatedLufs, null);
  const failed = await analyzeAudio({arrayBuffer: async () => { throw Error('corrupt'); }}, {sampleRate: 44100});
  assert.match(describeAudio(failed), /44,100 Hz.*sample measurements unavailable/);
});
