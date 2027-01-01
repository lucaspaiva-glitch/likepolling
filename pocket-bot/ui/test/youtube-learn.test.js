const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const {extractYouTubeUrl, formatYouTubeReply, learnFromYouTube, recallYouTubeMemory} = require('../youtube-learn');

const url = 'https://youtu.be/dQw4w9WgXcQ';
const video = {ok: true, kind: 'video', id: 'dQw4w9WgXcQ', title: 'A pond for dragonflies', channelName: 'The Garden Lab',
  description: 'Build a small wildlife pond. Use gravel on the shallow shelf.', durationSeconds: 123,
  viewCount: 4567, publishedAt: '2025-01-02', transcriptExcerpt: 'Gravel keeps the liner from slipping.',
  takeaways: ['Video description: Build a small wildlife pond.', 'Runtime: 2 min 3 sec.']};
const channel = {ok: true, kind: 'channel', id: 'UCHnyfMqiRRG1u-2MsSQLbXA', name: 'The Garden Lab', handle: '@gardenlab',
  description: 'Practical garden builds.', summary: 'Practical garden builds. Recent uploads cover compost and soil.',
  subscriberText: '45K subscribers', recentVideos: Array.from({length: 7}, (_, i) => ({title: 'Compost project ' + (i + 1)}))};
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const ui = read('index.html');
const appRange = (start, end) => ui.slice(ui.indexOf(start), ui.indexOf(end));

test('finds YouTube links in ordinary chat and ignores lookalike domains and other links', () => {
  assert.equal(extractYouTubeUrl(`How long is this? (${url}?si=example).`), url + '?si=example');
  assert.equal(extractYouTubeUrl('See www.youtube.com/@gardenlab/videos!'), 'https://www.youtube.com/@gardenlab/videos');
  assert.equal(extractYouTubeUrl('Look up https://m.youtube.com/shorts/dQw4w9WgXcQ'), 'https://m.youtube.com/shorts/dQw4w9WgXcQ');
  for (const text of ['chat without a link', 'https://example.org/@gardenlab', 'https://youtube.com.evil.test/@foo',
    'ftp://youtube.com/@gardenlab', 'https://evil.test/youtu.be/dQw4w9WgXcQ', 'person@youtube.com/@foo']) {
    assert.equal(extractYouTubeUrl(text), null, text);
  }
});

test('formats scannable replies, directly answers supported questions and is honest about missing evidence', () => {
  const reply = formatYouTubeReply(video, 'How many views did it get?');
  assert.match(reply, /^A pond for dragonflies\n\nYouTube reports 4,567 views/);
  assert.match(reply, /Channel: The Garden Lab[\s\S]+Key takeaways:[\s\S]+Build a small wildlife pond/);
  assert.match(formatYouTubeReply(video, 'Why use gravel?'), /Closest match \(available captions\): “Gravel keeps the liner from slipping\.”/);
  assert.match(formatYouTubeReply(video, 'What is the creator’s dog called?'), /couldn’t answer that/);
  assert.doesNotMatch(formatYouTubeReply(video), /Saved to Memory/);
  const channelReply = formatYouTubeReply(channel, 'What is their latest upload?');
  assert.match(channelReply, /latest public upload I found was “Compost project 1\.”/);
  assert.match(channelReply, /cover compost and soil\.[\s\S]+Recent uploads:[\s\S]+Compost project 5/);
  assert.doesNotMatch(channelReply, /Compost project 6/);
  assert.doesNotMatch(formatYouTubeReply({...channel, recentVideos: []}), /Recent uploads:/);
});

test('only sends the URL, saves a concise entry, refreshes Memory and recalls matching entries', async () => {
  const entries = [];
  const partners = {save: item => entries.push(item), list: () => entries};
  let refreshed = 0;
  const fetchImpl = async (path, init) => {
    assert.equal(path, '/api/v1/pocket-bot/youtube');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), {url});
    return Response.json(video);
  };
  const reply = await learnFromYouTube(`How long is this? ${url}`, {partners, fetchImpl, refreshMemory() { refreshed++; }});
  assert.match(reply, /Runtime: 2 min 3 sec/);
  assert.match(reply, /Saved to Memory on this device\.$/);
  assert.equal(refreshed, 1);
  const [saved] = entries;
  assert.equal(saved.id, 'yt-video-' + video.id);
  assert.equal(saved.category, 'context');
  assert.equal(saved.confidence, 0.9);
  assert.ok(Math.abs(saved.updated_at - Date.now() / 1000) < 5);
  assert.match(saved.content, /YouTube video: A pond for dragonflies[\s\S]+wildlife pond/);
  assert.match(await recallYouTubeMemory('What did you learn about a pond for dragonflies?', partners), /wildlife pond/);
  assert.match(await recallYouTubeMemory('How many views did the pond for dragonflies video get?', partners), /Views at lookup: 4,567/);
  assert.equal(await recallYouTubeMemory('What is my deadline?', partners), null);
  assert.equal(await recallYouTubeMemory('Tell me about a similar video', {list: async () => []}), null);
  assert.equal(await recallYouTubeMemory('What about dragonflies?', {list: async () => { throw Error('blocked'); }}), null);
});

test('YouTube recall ignores generic statistics and a single incidental content word', async () => {
  const entries = [
    {id: 'yt-video-' + video.id, content: 'YouTube video: A pond for dragonflies\nChannel: The Garden Lab\nViews at lookup: 4,567'},
    {id: 'yt-channel-' + channel.id, content: 'YouTube channel: The Garden Lab\n@gardenlab · 45K subscribers\nBased on the latest uploads, recurring topics include compost, soil.'},
  ];
  const partners = {list: async () => entries};
  assert.equal(await recallYouTubeMemory('How many views did the bread recipe video get?', partners), null);
  assert.equal(await recallYouTubeMemory('How many views did the garden furniture video get?', partners), null);
  assert.equal(await recallYouTubeMemory('What did you learn about making compost tea?', partners), null);
  assert.equal(await recallYouTubeMemory('What is the summary of this YouTube link?', partners), null);
  assert.match(await recallYouTubeMemory('How many views did ' + video.id + ' get?', partners), /4,567/);
  assert.match(await recallYouTubeMemory('Do you remember what @gardenlab does?', partners), /YouTube channel: The Garden Lab/);
  assert.match(await recallYouTubeMemory('What did you learn about soil and compost?', partners), /YouTube channel: The Garden Lab/);
});

test('two specific words from saved captions or descriptions can identify a video without its title', async () => {
  const notes = [];
  const partners = {list: () => notes, save: entry => notes.push(entry)};
  const data = {...video, takeaways: ['Video description: Use a perforated liner.'],
    transcriptExcerpt: 'Gravel keeps the membrane from slipping.'};
  await learnFromYouTube(url, {partners, fetchImpl: async () => Response.json(data)});
  assert.match(await recallYouTubeMemory('Why would gravel hold down a membrane?', partners), /Caption excerpt: Gravel keeps the membrane/);
  assert.match(await recallYouTubeMemory('What about the perforated liner?', partners), /Video description: Use a perforated liner/);
  assert.equal(await recallYouTubeMemory('What caption mentioned gravel, gravel, gravel?', partners), null);
});

test('exact one-word channel and creator names recall their saved information', async () => {
  const partners = {list: () => [
    {id: 'yt-video-00000000000', content: 'YouTube video: Science experiments\nChannel: Veritasium'},
    {id: 'yt-channel-' + channel.id, content: 'YouTube channel: Veritasium\n@veritasium · 21.5 million subscribers'},
    {id: 'yt-video-' + video.id, content: 'YouTube video: Bench test\nChannel: SmarterEveryDay\nViews at lookup: 500'},
    {id: 'yt-channel-UCtest', content: 'YouTube channel: Views\n99 subscribers'},
    {id: 'yt-channel-UCshort', content: 'YouTube channel: Ted\n12 subscribers'},
  ]};
  assert.match(await recallYouTubeMemory('How many subscribers does VERITASIUM have?', partners), /21\.5 million subscribers/);
  assert.match(await recallYouTubeMemory('How many subscribers does @veritasium have?', partners), /21\.5 million subscribers/);
  assert.match(await recallYouTubeMemory('How many views does SmarterEveryDay have?', partners), /Views at lookup: 500/);
  assert.equal(await recallYouTubeMemory('How many subscribers does NotVeritasium have?', partners), null);
  assert.equal(await recallYouTubeMemory('How many views does the video have?', partners), null);
  assert.equal(await recallYouTubeMemory('How many subscribers does Ted have?', partners), null);
});

test('shows useful failure messages and never claims to have saved on a failed lookup or storage write', async () => {
  const partners = {save: assert.fail};
  assert.equal(await learnFromYouTube('What is my deadline?', {partners, fetchImpl: assert.fail}), null);
  assert.match(await learnFromYouTube(url, {partners, fetchImpl: async () => new Response('', {status: 400})}), /doesn’t look like/);
  for (const fetchImpl of [async () => { throw new Error('offline'); }, async () => new Response('', {status: 502}),
    async () => Response.json({ok: true})]) {
    assert.match(await learnFromYouTube(url, {partners, fetchImpl}), /Nothing was saved/);
  }
  const reply = await learnFromYouTube(url, {partners: {list: () => [], save: async () => { throw new Error('storage full'); }},
    fetchImpl: async () => Response.json(video), refreshMemory: assert.fail});
  assert.match(reply, /A pond for dragonflies[\s\S]+couldn’t save this to Memory/);
  assert.doesNotMatch(reply, /Saved to Memory on this device/);
});

test('revisiting a learned video or channel leaves any edited content and category untouched', async () => {
  for (const [link, data] of [[url, video], ['https://www.youtube.com/@gardenlab', channel]]) {
    const entry = {id: 'yt-' + data.kind + '-' + data.id, category: 'rule', content: 'My edited note.', updated_at: 10};
    const entries = [entry];
    let saves = 0;
    const reply = await learnFromYouTube(link, {partners: {list: () => entries, save: () => { saves++; }},
      fetchImpl: async () => Response.json(data)});
    assert.equal(saves, 0);
    assert.deepEqual(entries, [{...entry}]);
    assert.match(reply, /Already in Memory on this device\.$/);
    assert.doesNotMatch(reply, /Saved to Memory on this device/);
  }
});

test('Brand Book intake, copy and decision tasks keep YouTube links while regular chat learns them', async () => {
  const trace = [];
  const form = {};
  let workspace;
  const context = vm.createContext({
    window: {pocketYouTube: {extractYouTubeUrl, learnFromYouTube: async text => { trace.push(['learn', text]); return 'Learned.'; }}},
    document: {getElementById: () => ({dataset: {view: workspace ? 'workspace' : 'chat'}}), querySelector: () => workspace},
    activeBook: 'personal', partners: {}, renderPartnerMemory() {}, pocketBridge: {available: false},
    offlineBrain: {isIdentityQuestion: () => false}, isPartnerRecallQuestion: () => false,
    addThreadMessage() {}, decisionGoals: {}, enterpriseGoals: {}, webPublicDataQuery: () => null,
    reviewSuppliedCopy: (source, text) => { assert.equal(source, form); trace.push(['copy', text]); },
    submitDecisionInput: (space, text) => { trace.push(['decision', text]); return space.dataset.decision === 'creative'; },
    finishBorn: (_space, _files, links) => trace.push(['intake', ...links]),
    answerBrandQuestion: (_goal, _low, text) => trace.push(['fallback', text]),
    input: url,
  });
  vm.runInContext(appRange('function dispatchChatInput(', 'function addThreadMessage('), context);
  for (const [kind, dataset] of [['book', {task: 'copy'}], ['book', {decision: 'creative'}],
    ['book', {decision: 'innovation'}], ['book', {task: 'deck'}], ['born', {}]]) {
    workspace = {dataset, hasAttribute: name => name === 'data-' + kind, querySelector: () => form};
    await vm.runInContext('dispatchChatInput(input)', context);
  }
  workspace = undefined;
  await vm.runInContext('dispatchChatInput(input)', context);
  assert.deepEqual(trace, [
    ['copy', url], ['decision', url], ['decision', url], ['fallback', url],
    ['fallback', url], ['intake', url], ['learn', url],
  ]);
});

test('channel aliases refresh the same saved channel and recall the latest upload', async () => {
  let entry;
  const partners = {list: async () => entry ? [entry] : [], save: async next => { entry = next; }};
  const aliases = ['/@gardenlab', '/channel/' + channel.id, '/c/GardenLab'];
  for (const [index, alias] of aliases.entries()) {
    const url = 'https://www.youtube.com' + alias;
    const title = 'Garden project ' + (index + 1);
    const reply = await learnFromYouTube(url, {partners, fetchImpl: async (_path, options) => {
      assert.equal(JSON.parse(options.body).url, url);
      return Response.json({...channel, recentVideos: [{title}]});
    }});
    assert.match(reply, /Saved to Memory/);
    assert.equal(entry.id, 'yt-channel-' + channel.id);
    assert.match(await recallYouTubeMemory('What are the latest uploads from The Garden Lab?', partners), new RegExp(title));
  }
});

test('an active beta tester can learn and reload without changing their existing receipt, workspace or memories', async () => {
  assert.match(ui, /<script src="youtube-learn\.js"><\/script>/);
  const card = {id: 'carlos', display_name: 'Carlos', edition: {window_title: 'Carlos'}};
  const memoryKey = 'pocket-bot-pwa-memory-carlos';
  const originalMemory = {id: 'existing', category: 'context', content: 'Keep my private notes.', confidence: 1, updated_at: 1};
  const receipt = {edition: 'carlos', copy_number: 7};
  const workspace = {personal: {name: 'Existing brand book'}};
  const settings = new Map([['unlock:carlos', receipt], ['last-edition', 'carlos'], ['workspace:carlos', workspace]]);
  const values = new Map([['pocket-bot-pwa:unlock:carlos', JSON.stringify(receipt)],
    ['pocket-bot-pwa:last-edition', '"carlos"'], ['pocket-bot-pwa-device', '1a2b3c4d-1234-4abc-8def-0123456789ab'],
    [memoryKey, JSON.stringify([originalMemory])], ['unrelated-setting', 'keep']]);
  const existing = [...values].filter(([key]) => key !== memoryKey);
  const localStorage = {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value)};
  const indexedDB = {open() {
    const request = {result: {transaction(_name, mode) {
      assert.equal(mode, 'readonly');
      const transaction = {objectStore: () => ({get(key) {
        const read = {result: settings.get(key)};
        queueMicrotask(() => { read.onsuccess(); transaction.oncomplete(); });
        return read;
      }})};
      return transaction;
    }}};
    queueMicrotask(() => request.onsuccess());
    return request;
  }};
  const fetches = [];
  const fetchImpl = async path => {
    fetches.push(path);
    assert.equal(path, '/api/v1/pocket-bot/youtube');
    return Response.json(channel);
  };
  async function open() {
    const elements = new Map();
    const classes = new Set();
    classes.remove = name => classes.delete(name);
    const document = {
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, {replaceChildren() {}, parentElement: {}, dataset: {view: 'chat'}});
        return elements.get(id);
      },
      head: {querySelector: () => ({})},
      documentElement: {style: {setProperty() {}}, classList: classes},
    };
    const window = {document, localStorage, indexedDB, navigator: {}, previewEdition: card,
      location: new URL('https://www.likepolling.com/pocket-bot/go?bot=carlos'),
      pocketOffice: {renderEditionStamp() {}}, fetch: fetchImpl};
    const messages = [];
    const context = vm.createContext({window, document, URL, AbortSignal, setTimeout, clearTimeout,
      fetch: fetchImpl, previewEditions: [card], Option: class {}, licenseError: '', localizeLicenseGate() {},
      activeBook: 'personal', curLang: 'en-US', pocketBridge: {available: false,
        partner_memory_list: async (_, fallback) => fallback(), partner_memory_upsert: async (_, fallback) => fallback()},
      addThreadMessage: (_goal, role, text) => messages.push({role, text}),
      webPublicDataQuery: () => null, getBrandDraft: () => ({name: ''}), readBrandContext: () => ({text: () => ''}),
      offlineBrain: {reply: () => 'Ordinary offline reply.'},
    });
    for (const file of ['pwa.js', 'partners.js', 'youtube-learn.js']) vm.runInContext(read(file), context);
    vm.runInContext(appRange('function dispatchChatInput(', 'function addThreadMessage(')
      + appRange('function answerBrandQuestion(', "document.addEventListener('keydown'"), context);
    const ready = [];
    await window.pocketPwa.start((...args) => {
      ready.push(args);
      vm.runInContext('partners = partnerClient(pocketBridge)', context);
    });
    assert.deepEqual(ready, [[card, workspace, 7]]);
    assert.equal(elements.get('licenseGate').hidden, true);
    assert.equal(classes.has('pocket-locked'), false);
    return {
      async ask(input) {
        context.input = input;
        await vm.runInContext('dispatchChatInput(input)', context);
        return messages.at(-1).text;
      },
    };
  }
  const before = await open();
  assert.match(await before.ask('https://www.youtube.com/@gardenlab'), /Saved to Memory/);
  const saved = JSON.parse(values.get(memoryKey));
  assert.equal(saved.length, 2);
  assert.deepEqual(saved.find(entry => entry.id === originalMemory.id), originalMemory);
  assert.match(saved.find(entry => entry.id === 'yt-channel-' + channel.id).content, /The Garden Lab[\s\S]+Compost project 1/);
  const reloaded = await open();
  assert.match(await reloaded.ask('What did you learn about Garden Lab?'), /From your YouTube memory:[\s\S]+compost and soil/);
  assert.equal(await reloaded.ask('What is my deadline?'), 'Ordinary offline reply.');
  assert.deepEqual([...values].filter(([key]) => key !== memoryKey), existing);
  assert.deepEqual(fetches, ['/api/v1/pocket-bot/youtube']);
});

test('extracts bare @handles and playlist URLs but never emails', () => {
  assert.equal(extractYouTubeUrl('check out @MrBeast please'), 'https://www.youtube.com/@MrBeast');
  assert.equal(extractYouTubeUrl('@gardenlab'), 'https://www.youtube.com/@gardenlab');
  assert.equal(extractYouTubeUrl('email me@example.com now'), null);
  assert.equal(extractYouTubeUrl('https://youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf'),
    'https://youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
});

test('bare handles strip trailing sentence punctuation', () => {
  assert.equal(extractYouTubeUrl('what do you think of @MrBeast.'), 'https://www.youtube.com/@MrBeast');
  assert.equal(extractYouTubeUrl('check @gardenlab, please'), 'https://www.youtube.com/@gardenlab');
});

test('recall matches saved playlist entries and playlist order is never called recency', async () => {
  const playlist = {kind: 'playlist', name: 'Mix', id: 'PLabc123', recentVideos: [{title: 'Ordered first'}]};
  const reply = formatYouTubeReply(playlist, 'what is the latest video?');
  assert.match(reply, /not sorted by date/);
  const partners = {list: async () => [{id: 'yt-playlist-PLabc123',
    content: 'YouTube playlist: Mix\n@someone · 1M subscribers\nsummary\nRecent uploads: Ordered first'}]};
  assert.match(await recallYouTubeMemory('tell me about the Mix playlist you learned', partners), /From your YouTube memory/);
});

test('native lookups go through the pocket bridge transport', async () => {
  let endpoint = null;
  globalThis.window = {pocketBridge: {available: true, net_fetch_v1: async args => {
    endpoint = args.endpoint;
    return {ok: true, kind: 'channel', id: 'UCxyz', name: 'The Bridge Channel', recentVideos: []};
  }}};
  try {
    const saved = [];
    const partners = {list: async () => [], save: async entry => saved.push(entry)};
    const reply = await learnFromYouTube('https://www.youtube.com/@bridge', {partners, fetchImpl: () => { throw new Error('browser fetch must not be used in native'); }});
    assert.ok(endpoint?.startsWith('/api/v1/pocket-bot/youtube?url='), endpoint);
    assert.match(reply, /The Bridge Channel/);
    assert.equal(saved.length, 1);
  } finally { delete globalThis.window; }
});
