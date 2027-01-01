const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const {headers} = require('../../../vercel.json');
const {reply, analyzeAudio, hasReferenceIntent} = require('../offline-brain.js');
const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
const app = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const appRange = (start, end) => app.slice(app.indexOf(start), app.indexOf(end));

const exam = [
  ['Carlos · the seven VBB parts', 'carlos', 'What is VBB / Value-Based Branding? Give me the seven parts of Values-Based Brand Positioning.', [
    /Values-Based Brand Positioning \(VBB\)/, /^1\. Demand Segment.*\n2\. Values.*\n3\. Functional Benefit.*\n4\. Reasons to Believe \/ RTBs.*\n5\. Emotional Benefit.*\n6\. Personality.*\n7\. Brand Ideal/m,
  ]],
  ['Carlos · the 1-Page Creative Brief', 'carlos', 'Give me the AB InBev 1-Page Creative Brief with Think/Feel/Do.', [
    /1-Page Creative Brief/, /^1\. Why new creativity.*\n2\. Who.*\n3\. Brand Ideal & Core Creative Idea.*\n4\. Consumer Insight.*\n5\. Think \/ Feel \/ Do.*\n6\. Reasons to Believe \/ Why believe.*\n7\. Executional considerations \/ Timing & Budget \/ Who Decides/m,
  ]],
  ['Carlos · Big Idea, 3Cs and SMP', 'carlos', 'How do the 3Cs and the Single-Minded Proposition lead to the Big Idea?', [
    /3Cs \(Consumer, Category\/Competition, and Culture\/Company\) → Single-Minded Proposition.*→ Big Idea/,
  ]],
  ['Carlos · the Strong Creative Idea filter', 'carlos', 'What is the two-step Strong Creative Idea filter?', [
    /Step 1: Relevant vs Unexpected; Different vs Compelling/, /Step 2: Easy to understand, Appealing, Fits brand and brief, Buzz worthy/,
  ]],
  ['Carlos · the Innovation Concept Card', 'carlos', 'What goes on an Innovation Concept Card, and how do I run Innovation Testing / Concept-Product-Mix?', [
    /Innovation Concept Card/, /^1\. Insight.*\n2\. Product \/ RTB.*\n3\. Benefits.*\n4\. End Line/m,
    /Concept → Product → Pack → Mix:.*SG1.*SG2.*SG3.*SG4/,
  ]],
  ['Arnold · SG1 Innoscreen', 'arnold', 'What ITP qualifies for SG1 Innoscreen GO, and what else should I check?', [
    /SG1 Innoscreen/, /ITP > 100 → Go \(GO\)/, /Incrementality:.*\nSource of Volume:.*\nAcceptors vs Rejecters/,
  ]],
  ['Arnold · SG2 liquid parity', 'arnold', 'Show the SG2 Liquid validation scorecard. Which measures must reach parity?', [
    /SG2 Product Validation \(Liquid\)/, /Overall Liking: At least parity with benchmark\nFit to Concept: At least parity with benchmark\nRepeat \/ Keep Drinking: At least parity with benchmark/,
    /All three measures at least at parity → Go \(GO\)/,
  ]],
  ['Arnold · SG3 pack GO and elasticity', 'arnold', 'When is SG3 Pack a 3/3 GO and where does Conjoint Price Elasticity fit?', [
    /Stand-Out:.*\nFindability \(accuracy and time\):.*\nBrand Image Attributes:.*\nConjoint Price Elasticity \/ Volume Index/,
    /3 of 3 pass → Go \(GO\).*\n2 of 3 pass → Optimize \(OPTIMIZE\).*\n1 or fewer pass → Redesign \(REDESIGN\)/,
  ]],
  ['Arnold · SG4 mix trial × repeat', 'arnold', 'What is the SG4 Mix CLPT/STM Trial x Repeat decision matrix and volume hurdle?', [
    /SG4 Mix Validation \(CLPT \/ STM\) — Trial × Repeat/, /Y1 \/ Y2 volume forecast: At least 80%/,
    /High trial, high repeat → Launch As Is \(GO\).*\nHigh trial, low repeat → Optimize Product \(OPTIMIZE\).*\nLow trial, high repeat → Optimize Comms \(OPTIMIZE\).*\nLow trial, low repeat → Revisit Plan \(REDESIGN\)/,
  ]],
];

for (const [index, [name, persona, question, patterns]] of exam.entries()) {
  test('Machu Picchu Exam ' + (index + 1) + '/10 — ' + name, () => {
    const result = reply({persona, question});
    for (const expected of patterns) assert.match(result, expected);
  });
}

test('Machu Picchu Exam 10/10 — Arnold margin and break-even CSV; Alan inspects a WAV', async t => {
  const text = 'Clicks,Sales,Gross Revenue,Fees,COGS,Ad spend,Refunds,Refund amount,Unit margin,Currency\n500,25,125,15,30,40,2,10,4,USD';
  const result = reply({persona: 'arnold', question: 'Analyze this margin and break-even CSV.', items: [{label: 'gumroad.csv', text}]});
  assert.match(result, /#2 Margin: Gross after COGS: 76%.*Net after COGS: 56%/);
  assert.match(result, /#5 Break-even: Units: 10/);

  const wav = readFileSync(join(__dirname, 'fixtures/jfk.wav'));
  const decode = t.mock.fn(async bytes => {
    const buffer = Buffer.from(bytes);
    const chunk = buffer.indexOf('data');
    const samples = Float32Array.from({length: buffer.readUInt32LE(chunk + 4) / 2},
      (_, i) => buffer.readInt16LE(chunk + 8 + i * 2) / 32768);
    return {numberOfChannels: 1, length: samples.length, sampleRate: 16000,
      duration: samples.length / 16000, getChannelData: () => samples};
  });
  Object.defineProperty(globalThis, 'OfflineAudioContext', {configurable: true, value: class {
    decodeAudioData = decode;
  }});
  t.after(() => { delete globalThis.OfflineAudioContext; });

  const audio = await analyzeAudio(new Blob([wav]));
  assert.equal(decode.mock.callCount(), 1);
  const readout = reply({persona: 'alan', question: 'Inspect this WAV for sample rate, bit depth and clipping.', items: [{label: 'jfk.wav', audio}]});
  assert.match(readout, /jfk\.wav: 16,000 Hz · 16-bit · 1 ch · .*s · .*dBFS sample peak/);
  assert.match(readout, /Sample peak is not dBTP/);
});

test('MEP lane fences hand off without leaking the other edition’s workflow', () => {
  const ask = (persona, question) => reply({persona, question});
  for (const phrasing of ['Value-Based Branding', 'Values-Based Brand Positioning', 'VBB', 'Values‑Based Branding']) {
    assert.match(ask('carlos', 'What is ' + phrasing + ' and what values should I use?'), /^Values-Based Brand Positioning \(VBB\)/);
  }
  assert.match(ask('carlos', 'How do I handle a pricing objection?'), /Don’t open with a discount/);
  for (const question of ['Give me the VBB template.', 'Give me the AB InBev Creative Brief template with Big Idea, 3Cs and Single-Minded Proposition.']) {
    assert.match(ask('arnold', question), /^Ask Carlos /);
    assert.match(ask('alan', question), /^I handle sound and music\. Ask Carlos /);
  }
  for (const question of ['Show me the MEP scorecard and template.', 'Show me SG1–SG4.']) {
    const arnold = ask('arnold', question);
    assert.match(arnold, /SG1 Innoscreen[\s\S]*SG2 Product Validation[\s\S]*SG3 Pack Validation[\s\S]*SG4 Mix Validation/);
    assert.doesNotMatch(arnold, /1\. Demand Segment/);
    assert.match(ask('carlos', question), /Ask Arnold how many sales it takes to cover your costs and what’s left after each sale/);
    const alan = ask('alan', question);
    assert.match(alan, /Ask Arnold how many sales it takes to cover your costs/);
    assert.doesNotMatch(alan, /ITP > 100|audible problem/);
  }
  assert.match(ask('alan', 'What is MEP?'), /Ask Carlos.*Ask Arnold/);
  assert.match(ask('carlos', 'How do I run Innovation Testing / Concept-Product-Mix?'), /Concept → Product → Pack → Mix/);
  const brief = ask('carlos', 'Give me the AB InBev Creative Brief template with Big Idea, 3Cs and Single-Minded Proposition.');
  assert.match(brief, /1-Page Creative Brief/);
  assert.match(brief, /3Cs.*Single-Minded Proposition.*Big Idea/);
});

test('empty or malformed exam inputs do not fabricate measurements', async () => {
  assert.match(reply({persona: 'alan', question: 'Inspect my WAV.'}), /Share a copy of the song/);
  const audio = await analyzeAudio({arrayBuffer: async () => { throw Error('Unreadable WAV'); }});
  assert.match(reply({persona: 'alan', question: 'Inspect my WAV.', items: [{label: 'broken.wav', audio}]}),
    /broken\.wav: sample measurements unavailable/);
  assert.match(reply({persona: 'arnold', question: 'Analyze this margin and break-even CSV.',
    items: [{label: 'empty.csv', text: 'Gross Revenue,COGS,Ad spend,Unit margin\nnope,,,n/a'}]}), /couldn’t read the numbers in that spreadsheet/);
});

test('critical JS has no-store on public and direct URLs and bypasses the old cache key', () => {
  for (const name of ['offline-brain', 'analytics-intel', 'license']) {
    assert.match(html, new RegExp('src="' + name + '\\.js\\?v=[^"]+"'));
    for (const path of ['/pocket-bot/' + name + '.js', '/pocket-bot/ui/' + name + '.js']) {
      const matching = headers.filter(rule => new RegExp('^' + rule.source
        .replace(/:\w+\(/g, '(?:').replace(/\.js$/, '\\.js') + '$').test(path));
      assert.equal(matching.flatMap(rule => rule.headers)
        .find(header => header.key === 'Cache-Control')?.value, 'no-cache, no-store, must-revalidate', path);
    }
  }
});

test('Carlos retrieves Egon positioning and the creator playbook without assuming a market', () => {
  const ask = question => reply({persona: 'carlos', question});
  assert.match(ask('What is the positioning loop from youtube.com/@egonmarzullo?'),
    /proof kit.*target lists.*one channel at a time.*Shorts or TikTok.*Sales log objections.*Marketing.*Product.*fixes/);
  const playbook = ask('How should I use the Machu Picchu Energy & Early Celsius creator playbook?');
  assert.match(playbook, /100k followers.*dream creator.*lookalikes.*Vibe, alcance e onde está o público.*target market.*venues.*90 days/);
  assert.doesNotMatch(playbook, /Machu Picchu Energy|Early Celsius|Rio and São Paulo/);
  assert.match(reply({persona: 'arnold', question: 'Explain the Machu Picchu Energy creator playbook.'}), /^Ask Carlos/);
});

test('Carlos screens pasted public evidence for authenticity without overstating the result', () => {
  const ask = evidence => reply({persona: 'carlos', question: 'Audience authenticity for the past 90 days; ' + evidence});
  assert.match(ask(''), /^Review.*No sign-in or payment needed/);
  assert.match(ask('Posts sampled: 12; Follower spikes: yes'), /^Review.*Follower spikes/);
  assert.match(ask('Posts sampled: 12; Follower spikes: yes; Repetitive comments: yes'), /^High Risk.*not proof of fake followers/);
  assert.match(ask('Posts sampled: 12; Follower spikes: no; Repetitive comments: no; Audience mismatch: no; Engagement anomalies: no'), /^Clean/);
  assert.match(reply({persona: 'alan', question: 'Can you check fake followers?'}), /^Ask Carlos/);
});

test('Alan retrieves the mixing workflow by name or tracked video URL without taking brand work', () => {
  for (const question of ['What is the Mixing & Mastering Bible?', 'https://youtu.be/VHBzmkeJMGg']) {
    assert.equal(hasReferenceIntent(question), true);
    assert.match(reply({persona: 'alan', question}), /Work_scratch.*Gain-stage.*masking.*EQ.*mono.*phase.*true peak.*−1 dBTP.*−14 LUFS.*reference A\/B.*uncompressed audio/);
    assert.match(reply({persona: 'carlos', question}), /^Ask Alan/);
  }
});

test('web Brand Manager entry is Carlos-only while native behavior is unchanged', () => {
  const sandbox = vm.createContext({window: {pocketPwa: {}}, currentPartner: {id: 'carlos'}, activeBook: 'personal',
    clearBookCards() {}, setChatOpen() {}, openBrandBuilder: () => 'opened'});
  vm.runInContext(appRange('function canUseBrandManager(', 'const lockedAssetTemplate'), sandbox);
  assert.match(html, /getElementById\('goalsBtn'\)\.hidden = !canUseBrandManager\(\)/);
  for (const [id, allowed] of [['carlos', true], ['arnold', false], ['alan', false]]) {
    sandbox.currentPartner.id = id;
    assert.equal(vm.runInContext('canUseBrandManager()', sandbox), allowed);
    let opened = false;
    sandbox.openBrandBuilder = () => { opened = true; };
    vm.runInContext('showHome()', sandbox);
    assert.equal(opened, allowed);
  }
  sandbox.window = {};
  assert.equal(vm.runInContext('canUseBrandManager()', sandbox), true);
});

test('Arnold upload keeps transaction ledgers available for follow-up as well as checkout CSVs', async () => {
  const draft = {items: []}, messages = [], saved = [];
  const sandbox = vm.createContext({
    currentPartner: {id: 'arnold'}, offlineBrain: require('../offline-brain.js'), nextContextId: 0,
    getBrandDraft: () => draft, pdfSignature: file => file.name, ui: label => label,
    window: {pocketPwa: {saveFiles: async files => saved.push(...files.map(file => file.name))}},
    addThreadMessage: (_goal, role, answer, _save, analytics) => messages.push({role, answer, analytics}),
    files: [
      {name: 'ledger.csv', size: 100, text: async () => 'type,amount,currency\nrevenue,500,USD\ncogs,200,USD'},
      {name: 'checkout.csv', size: 100, text: async () => 'clicks,sales,gross revenue,currency\n100,5,25,USD'},
      {name: 'unrelated.csv', size: 100, text: async () => 'color,name\nred,example'},
    ],
  });
  vm.runInContext(appRange('async function receiveEditionFiles(', 'const dropChatCard'), sandbox);
  await vm.runInContext("receiveEditionFiles(files, 'personal')", sandbox);
  assert.deepEqual(draft.items.map(item => item.label), ['ledger.csv']);
  assert.match(messages[1].answer, /ledger\.csv: revenue \$500\.00; cogs \$200\.00/);
  assert.ok(messages[3].analytics);
  assert.match(messages[4].answer, /couldn’t read the numbers in unrelated\.csv/);
  assert.deepEqual(saved, ['ledger.csv', 'checkout.csv']);
  assert.match(reply({persona: 'arnold', question: 'What is the gross margin?', items: draft.items}), /60%/);

  draft.items.length = 0;
  sandbox.files = [{name: 'wide-ledger.csv', size: 100, text: async () => 'revenue,cogs,currency\n1000,300,USD'}];
  await vm.runInContext("receiveEditionFiles(files, 'personal')", sandbox);
  assert.equal(draft.items[0]?.label, 'wide-ledger.csv');
  assert.ok(messages.at(-1).analytics);
  assert.match(reply({persona: 'arnold', question: 'What is the gross margin?', items: draft.items}), /70%/);
});

test('active Brand Manager chat saves decision answers and opens named actions before retrieving MEP', () => {
  const events = [];
  const workspace = {dataset: {goal: 'personal', decision: 'creative'}, hasAttribute: name => name === 'data-book'};
  const sandbox = vm.createContext({
    offlineBrain: require('../offline-brain.js'), activeBook: 'personal', pocketBridge: {available: false},
    decisionGoals: {creative: 'Make a brief'}, enterpriseGoals: {creative: '1-Page Creative Brief'},
    document: {getElementById: () => ({dataset: {view: 'workspace'}}), querySelector: () => workspace},
    isPartnerRecallQuestion: () => false, addThreadMessage() {},
    submitDecisionInput: (_workspace, text) => { events.push(['saved', text]); return true; },
    openDecisionGoal: (goal, mode) => events.push(['opened', goal, mode]),
    answerBrandQuestion: (_goal, _low, text) => events.push(['retrieved', text]),
  });
  vm.runInContext(appRange('function dispatchChatInput(', 'function renderAnalyticsCard('), sandbox);
  vm.runInContext("dispatchChatInput('Our big idea is the local trail break.'); dispatchChatInput('1-Page Creative Brief');", sandbox);
  assert.deepEqual(events, [['saved', 'Our big idea is the local trail break.'], ['opened', 'personal', 'creative']]);
  delete workspace.dataset.decision;
  vm.runInContext("dispatchChatInput('Explain the Big Idea framework.');", sandbox);
  assert.deepEqual(events.at(-1), ['retrieved', 'Explain the Big Idea framework.']);
});

test('AB InBev news and data requests reach Like Polling search without a MEP handoff', () => {
  const requests = [];
  const sandbox = vm.createContext({
    offlineBrain: require('../offline-brain.js'), activeBook: 'personal', pocketBridge: {available: true},
    document: {getElementById: () => ({dataset: {view: 'chat'}})},
    isPartnerRecallQuestion: () => false, addThreadMessage() {}, answerBrandQuestion: assert.fail,
  });
  vm.runInContext(readFileSync(join(__dirname, '../native.js'), 'utf8')
    + appRange('function dispatchChatInput(', 'function renderAnalyticsCard('), sandbox);
  sandbox.showNativeBrainChat = request => requests.push(request.query);
  for (const question of ['AB InBev', 'Search Like Polling news for AB InBev', 'Like Polling: AB InBev data']) {
    assert.equal(hasReferenceIntent(question), false, question);
    if (question !== 'AB InBev') vm.runInContext('dispatchChatInput(' + JSON.stringify(question) + ')', sandbox);
  }
  assert.equal(requests.length, 2);
  assert.ok(requests.every(query => /AB InBev/i.test(query)));
  assert.equal(hasReferenceIntent('AB InBev stage-gate scorecards'), true);
});

test('Branded Content and Creator Brief prompts retrieve the distinct MEP template', () => {
  for (const question of ['Show me the MEP Branded Content / Creator Brief.', 'What goes in a Creator Brief?', 'Give me the Branded Content Brief.']) {
    assert.equal(hasReferenceIntent(question), true);
    const answer = reply({persona: 'carlos', question});
    assert.match(answer, /^Branded Content \/ Creator Brief/);
    assert.match(answer, /^1\. Brand Ideal.*\n2\. Core Creative Idea.*\n3\. Integrated Campaign Idea.*\n4\. Branded Content Execution.*\n5\. Strong Idea Filter/m);
    assert.match(reply({persona: 'arnold', question}), /^Ask Carlos/);
  }
});

test('AB InBev template requests recognize possessives and source phrasing', () => {
  for (const question of ["Show me AB InBev's templates.", 'Show me AB InBev’s templates.', 'Give me the templates from AB InBev.']) {
    assert.equal(hasReferenceIntent(question), true, question);
    const answer = reply({persona: 'carlos', question});
    assert.match(answer, /^Values-Based Brand Positioning \(VBB\)/);
    assert.match(answer, /^1-Page Creative Brief$/m);
    assert.match(answer, /^Branded Content \/ Creator Brief$/m);
    assert.match(answer, /^Innovation Concept Card$/m);
  }
});

test('web chat requests Like Polling data for US GDP and ranks public content in-app', async () => {
  const requests = [];
  const sandbox = vm.createContext({navigator: {onLine: true}, curLang: 'en', AbortSignal,
    fetch: async url => {
      requests.push(url);
      return {ok: true, json: async () => url.startsWith('/api/v1/about')
        ? {key_stats: {kind: 'country', tiles: [{label: 'Economy size (GDP)', value: 30769700000000, year: 2025}]}}
        : {items: [{title: 'Clip', channel_title: 'Maker'}]}};
    }});
  vm.runInContext(readFileSync(join(__dirname, '../native.js'), 'utf8'), sandbox);
  const ask = question => vm.runInContext('webPublicDataReply(' + JSON.stringify(question) + ', webPublicDataQuery(' + JSON.stringify(question) + '))', sandbox);
  assert.match(await ask('US GDP'), /\$30\.77T in 2025\. Source: World Bank/);
  assert.match(await ask('top YouTube videos in Brazil'), /1\. Clip · Maker/);
  assert.deepEqual(requests, ['/api/v1/about?q=United%20States', '/api/v1/trending?country=BR']);
});

test('all three editions keep their ranked analytics and PT-BR / Spanish chat and UI support', () => {
  for (const [persona, question, first] of [
    ['carlos', 'Instagram Reel: link clicks 42, profile visits 310, 3s hold 68%, saves 95, shares 60, reach 4200', /#1.*13\.55%/],
    ['arnold', 'Checkout: 500 clicks, 25 sales, $125 revenue, $15 fees, COGS $30, $40 ad spend, 2 refunds, refund amount $10, unit margin $4', /#1.*Conversion: 5%/],
    ['alan', 'Spotify release: plays 2000, full-track completions 1260, skips 360, listeners 1500, saves 225', /#1.*63%/],
  ]) {
    assert.match(reply({persona, question}), first);
  }
  assert.match(reply({persona: 'carlos', locale: 'pt-BR', question: 'O que você pode fazer?'}), /Sou o Carlos/);
  assert.match(reply({persona: 'arnold', locale: 'es-ES', question: 'En español: ¿qué priorizas, un fallo de cobro o una campaña?'}), /Corrige el fallo.*mide los pagos fallidos/);
  assert.match(html, /<option value="pt">Português \(Brasil\)<\/option>\s*<option value="pt-PT">[^<]+<\/option>\s*<option value="es">ES · Español<\/option>/);
});
