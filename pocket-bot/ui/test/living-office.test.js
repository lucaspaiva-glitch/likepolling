const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => readFileSync(join(__dirname, '..', file));
const editions = ['lucas', 'walt', 'arnold', 'alan', 'carlos'];

test('the active gallery reserves a controls row and a gap above the mascot', () => {
  const css = read('native.css').toString();
  assert.match(css, /--gallery-controls: 44px;\s*--gallery-clearance: 12px;/);
  assert.match(css, /--figure-height: max\(28px, calc\(var\(--gallery-height, 22dvh\) - var\(--gallery-controls, 44px\) - var\(--gallery-clearance, 12px\) - 40px\)\);/);
  assert.match(css, /inset: auto 0 calc\(100% \+ var\(--gallery-height\) - var\(--gallery-controls\)\);/);
  assert.doesNotMatch(css, /\.chat-card\[data-view=intake\][^\n]*\.room-figure \{ --figure-height:/);
});

test('Alan desktop chat retains the full bottom wall inset and scroll padding', () => {
  const css = read('living-office.css').toString();
  assert.match(css, /@media \(min-width: 900px\) \{\s*html\[data-edition=alan\] \.chat-card\[data-view=chat\] \.chat-stream \{\s*--stream-padding-end: 28px;\s*inset-block-end: calc\(100cqw \* var\(--lower-band\) \+ var\(--stream-clearance\)\);/);
  assert.match(css, /scroll-padding-block: var\(--stream-padding\) var\(--stream-padding-end\);/);
});

function mount() {
  const card = {
    dataset: {},
    removeAttribute(name) {
      delete this.dataset[name.replace(/^data-/, '').replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())];
    },
    toggleAttribute(name, force) { this[name] = force; },
    style: {setProperty() {}}
  };
  const counters = ['files', 'vault', 'checks', 'files'].map(officeCount => ({
    dataset: {officeCount},
    style: {setProperty(name, value) { this[name] = value; }}
  }));
  const properties = {};
  const scene = {parentElement: {style: {setProperty: (name, value) => { properties[name] = value; }}}};
  const callbacks = new Set();
  const stamps = {licenseEditionStamp: {}, roomEditionStamp: {}};
  const window = {};
  const context = vm.createContext({
    window, document: {getElementById: id => stamps[id] ?? (id === 'officeScene' ? scene : card), querySelectorAll: () => counters},
    setTimeout: cb => { callbacks.add(cb); return cb; },
    clearTimeout: cb => callbacks.delete(cb)
  });
  vm.runInContext(read('room-packs.js').toString(), context);
  vm.runInContext(read('living-office.js').toString(), context);
  return {office: window.pocketOffice, card, counters, callbacks, scene, properties, stamps};
}

test('all collectible plaques show the set badge and only unlocked numbered copies add a serial', () => {
  const {office, stamps} = mount();
  editions.forEach((edition, i) => {
    const badge = `${edition.toUpperCase()} · 0${i + 1}/05`;
    office.mount(edition);
    assert.equal(stamps.licenseEditionStamp.textContent, badge);
    assert.equal(stamps.roomEditionStamp.textContent, badge);
    office.renderEditionStamp(edition, 1);
    assert.equal(stamps.roomEditionStamp.textContent, badge + ' · #0001');
    assert.equal(stamps.licenseEditionStamp.textContent, badge);
    for (const legacyOrInvalid of [undefined, null, 0, '1']) {
      office.renderEditionStamp(edition, legacyOrInvalid);
      assert.equal(stamps.roomEditionStamp.textContent, badge);
    }
  });
});

test('the plate and animated hardware share one recessed scene behind the conversation', () => {
  const html = read('index.html').toString();
  assert.match(html, /id="chatCard"[\s\S]*class="office-room">\s*<div id="officeScene" class="office-scene" aria-hidden="true"><\/div>\s*<div id="chatStream"[\s\S]*class="chat-composer"/);
  const css = read('living-office.css').toString();
  assert.match(css, /prefers-reduced-motion: reduce/);
  const {office, scene, properties} = mount();
  for (const edition of editions) {
    office.mount(edition);
    const bands = [...scene.innerHTML.matchAll(/class="office-band office-(\w+)-band" viewBox="(\d+) (\d+) (\d+) (\d+)" preserveAspectRatio="([^"]+)"/g)];
    assert.deepEqual(bands.map(band => [band[1], band[6]]),
      [['upper', 'xMidYMin slice'], ['wall', 'none'], ['lower', 'xMidYMax slice']]);
    for (const [band, next] of [[bands[0], bands[1]], [bands[1], bands[2]]]) {
      assert.equal(band[2], next[2]);
      assert.equal(band[4], next[4]);
      assert.equal(+band[3] + +band[5], +next[3]);
    }
    assert.equal(properties['--upper-band'], bands[0][5] / bands[0][4]);
    assert.equal(properties['--lower-band'], bands[2][5] / bands[2][4]);
    for (const suffix of ['room-plate', 'hardware']) {
      const file = `rooms/${edition}-${suffix}.webp`;
      assert(scene.innerHTML.includes(`href="${file}"`), edition);
      assert.equal(read(file).toString('ascii', 8, 12), 'WEBP');
    }
  }
  const before = scene.innerHTML;
  office.mount('');
  office.mount('../missing');
  office.mount('constructor');
  assert.equal(scene.innerHTML, before);
});

test('the conversation wall clears the instruments that border it', () => {
  const {office, properties} = mount();
  const border = (edition, name, frameStart, width) => {
    office.mount(edition);
    const band = {top: '--upper-band', bottom: '--lower-band'}[name];
    const inset = band ? properties[band] - properties[`--wall-${name}`] : properties[`--wall-${name}`];
    return frameStart + Math.round(inset * width);
  };
  assert(border('lucas', 'top', 158, 970) >= 303);
  assert(border('walt', 'top', 147, 978) >= 402);
  assert(749 - (border('arnold', 'bottom', 0, 1026)) <= 515);
  assert(border('alan', 'top', 114, 1001) >= 359);
  assert(756 - (border('alan', 'bottom', 0, 1001)) < 661);
  assert(1495 - (border('carlos', 'right', 0, 1038)) <= 1225);
});

test('both chat roles let each room show through while keeping at least 7:1 text contrast', () => {
  const css = read('living-office.css').toString();
  const glass = css.match(/\.office-room \.msg\.thread-text\s*\{([^}]+)\}/)[1];
  assert.match(glass, /background:\s*rgb\(var\(--message-tint\) \/ var\(--message-alpha\)\);/);
  assert.match(glass, /-webkit-backdrop-filter:\s*blur\([1-9]\d*px\);/);
  assert.match(glass, /\n\s*backdrop-filter:\s*blur\([1-9]\d*px\);/);
  const opacity = rule => Number(rule.match(/--message-alpha:\s*([.\d]+);/)[1]);
  const user = css.match(/\.office-room \.msg\.user\.thread-text\s*\{([^}]+)\}/)[1];
  const alphas = [opacity(glass), opacity(user)];
  const luminance = rgb => rgb.map(channel => {
    const s = channel / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
  const ink = glass.match(/\n\s*color:\s*#([\da-f]{6});/)[1].match(/../g).map(channel => parseInt(channel, 16));
  assert.deepEqual(ink, [20, 18, 16]);
  for (const edition of editions) {
    const tint = css.match(new RegExp(`\\[data-edition=${edition}\\] \\.office-room\\s*\\{\\s*--message-tint:\\s*([\\d ]+);`))[1]
      .split(' ').map(Number);
    for (const alpha of alphas) {
      assert(alpha > 0 && alpha < 1);
      assert(alpha >= .66 && alpha <= .72);
      const darkestGlass = luminance(tint.map(channel => channel * alpha));
      const contrast = (darkestGlass + 0.05) / (luminance(ink) + 0.05);
      assert(contrast >= 7, `${edition} at alpha ${alpha}: ${contrast.toFixed(2)}:1 over black`);
    }
  }
});

function chatHarness(reduced = false) {
  const elements = [];
  const scheduled = [];
  const card = {dataset: {}, toggleAttribute(name, value) { this[name] = value; }};
  const stream = {
    insertBefore(bubble, before) { elements.splice(before ? elements.indexOf(before) : elements.length, 0, bubble); },
    querySelector() { return elements.find(bubble => 'chatTyping' in bubble.dataset); },
    scrollTo() {}
  };
  const document = {
    getElementById: id => id === 'chatCard' ? card : stream,
    createElement: () => ({
      dataset: {}, style: {setProperty(name, value) { this[name] = value; }},
      setAttribute(name, value) { this[name] = value; },
      append(...children) {
        for (const child of children) child.remove?.();
        (this.children ??= []).push(...children);
      },
      remove() { if (this.isConnected) elements.splice(elements.indexOf(this), 1); },
      get isConnected() { return elements.includes(this); }
    })
  };
  const window = {};
  let now = 0;
  const context = vm.createContext({
    document, window, performance: {now: () => now}, matchMedia: query => {
      assert.equal(query, '(prefers-reduced-motion: reduce)');
      return {matches: reduced};
    },
    setTimeout: (resolve, delay) => scheduled.push({resolve, delay}) - 1,
    clearTimeout: id => { scheduled[id].cancelled = true; }
  });
  vm.runInContext(read('living-office.js').toString(), context);
  return {chat: window.pocketChat, card, elements, scheduled, stream, context, advance: ms => { now += ms; }};
}

test('composer focus, filled Ask button, spring entrance and the staggered typing wave share the motion override', () => {
  const css = read('living-office.css').toString();
  assert.match(css, /\.composer-well:is\(:focus-within, :has\(#chatInput:not\(:placeholder-shown\)\)\)[\s\S]*?var\(--composer-glow\)/);
  const motion = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'), css.indexOf('@keyframes chat-breathe'));
  assert.match(motion, /\.composer-well:focus-within[^\n]+\{\s*animation: chat-breathe/);
  assert.match(motion, /#chatInput:not\(:placeholder-shown\)\) > \.send-btn\s*\{\s*animation: chat-wake/);
  assert.match(motion, /\.msg\[data-chat-arriving\] \{\s*animation: chat-spring/);
  assert.match(motion, /\[data-chat-typing\] > span:nth-child\(2\) \{ animation-delay: 110ms/);
  assert.match(motion, /\[data-chat-typing\] > span:nth-child\(3\) \{ animation-delay: 220ms/);
  assert.match(motion, /\.chat-reveal \{ animation: chat-ink [^;]+ both;/);
});

test('the thinking bubble follows a pending reply and text reveals in brisk, lossless chunks', async () => {
  const {chat, card, elements, scheduled, advance} = chatHarness();
  const shown = [];
  let complete;
  const pending = chat.reply(() => new Promise(resolve => { complete = resolve; }), text => shown.push(text));
  assert.equal(card['data-office-thinking'], true);
  assert.equal(elements[0]['aria-hidden'], 'true');
  assert.equal(elements[0].children.length, 3);
  advance(560);
  complete('A quick answer. Then a second line.');
  await pending;
  assert.equal(elements.length, 0);
  assert.equal(card['data-office-thinking'], false);
  assert.equal(scheduled.length, 0, 'do not delay an already slow response');
  const message = {replaceChildren(...chunks) { this.chunks = chunks; }};
  const text = ' A quick answer.\nThen a second line. ' + 'More words. '.repeat(35);
  chat.reveal(message, text);
  assert.equal(message.chunks.map(chunk => chunk.textContent).join(''), text);
  assert(message.chunks.length > 1 && message.chunks.length <= 12);
  const delays = message.chunks.map(chunk => parseInt(chunk.style['--chat-reveal-delay'], 10));
  assert.equal(delays[0], 0);
  assert(delays[1] > 0 && delays.at(-1) < 1200);
  chat.reveal({replaceChildren: assert.fail}, '');
  assert.equal(shown[0], 'A quick answer. Then a second line.');
});

test('fast replies briefly show dots; reduced motion renders all text immediately', async () => {
  const regular = chatHarness();
  const shown = [];
  const pending = regular.chat.reply(() => 'Full answer', text => shown.push(text));
  assert.equal(regular.elements.length, 1);
  assert.deepEqual(shown, []);
  assert.equal(regular.scheduled[0].delay, 420);
  regular.scheduled[0].resolve();
  await pending;
  assert.deepEqual(shown, ['Full answer']);
  assert.equal(regular.elements.length, 0);
  const reduced = chatHarness(true);
  reduced.chat.reply(() => 'Full reduced-motion answer', text => shown.push(text));
  assert.equal(shown.at(-1), 'Full reduced-motion answer');
  assert.equal(reduced.elements.length, 0);
  assert.equal(reduced.scheduled.length, 0);
  reduced.chat.reveal({replaceChildren: assert.fail}, 'Full reduced-motion answer');
});

test('failed or cleared replies do not leave dots behind or render stale text', async () => {
  const {chat, card, elements, scheduled} = chatHarness();
  await assert.rejects(chat.reply(() => Promise.reject(new Error('Unavailable')), assert.fail), /Unavailable/);
  assert.equal(elements.length, 0);
  assert.equal(card['data-office-thinking'], false);
  const pending = chat.reply(() => 'Previous book', assert.fail);
  elements[0].remove();
  scheduled[0].resolve();
  await pending;
  assert.equal(card['data-office-thinking'], false);
});

test('queued follow-ups wait for unresolved replies, in submission order', async () => {
  const {chat, elements, advance} = chatHarness(true);
  const turns = [];
  let complete, fail;
  const ask = (question, produce) => chat.afterPending(() => {
    turns.push(question);
    return chat.reply(produce, answer => turns.push(answer));
  });
  const first = ask('First question', () => new Promise(resolve => { complete = resolve; }));
  const second = ask('Second question', () => 'Second answer');
  const third = ask('Third question', () => 'Third answer');
  assert.deepEqual(turns, ['First question']);
  complete('First answer');
  await Promise.all([first, second, third]);
  assert.deepEqual(turns, ['First question', 'First answer', 'Second question', 'Second answer', 'Third question', 'Third answer']);

  const failed = chat.reply(() => new Promise((_, reject) => { fail = reject; }), assert.fail);
  const afterFailure = ask('After failure', () => 'Kept');
  fail(new Error('Unavailable'));
  await assert.rejects(failed, /Unavailable/);
  await afterFailure;
  assert.deepEqual(turns.slice(-2), ['After failure', 'Kept']);

  const cleared = chat.reply(() => new Promise(resolve => { complete = resolve; }), assert.fail);
  const afterClear = chat.afterPending(assert.fail);
  elements[0].remove();
  advance(560);
  complete('Previous book');
  await Promise.all([cleared, afterClear]);
});

test('a follow-up during the typing pause keeps the live and reopened Brand Book turns paired', async () => {
  const {elements, scheduled, stream, context} = chatHarness();
  const draft = {built: true};
  let saved;
  const byData = name => elements.find(node => name in node.dataset);
  stream.append = node => elements.push(node);
  stream.replaceChildren = () => { elements.length = 0; };
  stream.querySelector = selector => byData(selector.slice(6, -1).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()));
  Object.assign(context, {
    brandDrafts: {personal: draft},
    getBrandDraft: goal => context.brandDrafts[goal],
    persistPersonal: () => { saved = JSON.stringify(context.brandDrafts.personal); },
    roomSound: null,
    escapeHtml: text => text,
    playOfficeCue() {},
    speakPartnerReply() {},
    showHome() {},
    addMsg(role, text) {
      const node = context.document.createElement('div');
      node.classList = new Set([role]);
      node.classList.contains = node.classList.has;
      node.replaceChildren = () => {};
      node.textContent = text;
      stream.append(node);
      return node;
    }
  });
  const html = read('index.html').toString();
  vm.runInContext(html.slice(html.indexOf('function personalBook('), html.indexOf('function inferBrandKind(')) +
    html.slice(html.indexOf('function addThreadMessage('), html.indexOf('function answerBrandQuestion(')), context);
  const ask = (question, answer) => vm.runInContext(`
    addThreadMessage('personal', 'user', ${JSON.stringify(question)});
    window.pocketChat.reply(() => ${JSON.stringify(answer)}, text => addThreadMessage('personal', 'bot', text));
  `, context);
  const first = ask('First question', 'First answer');
  assert.equal(byData('latestMessage').textContent, 'First question');
  assert(byData('chatTyping'));
  const followUp = ask('Follow-up question', 'Follow-up answer');
  assert.equal(scheduled[0].cancelled, true);
  assert.deepEqual(JSON.parse(saved).thread.map(({text}) => text), ['First question', 'First answer', 'Follow-up question']);
  scheduled[0].resolve();
  scheduled[1].resolve();
  await Promise.all([first, followUp]);
  const checkTurns = () => {
    assert.deepEqual(byData('history').children.map(node => node.textContent), ['First question', 'First answer']);
    assert.equal(byData('currentQuestion').textContent, 'Follow-up question');
    assert.equal(byData('latestMessage').textContent, 'Follow-up answer');
    assert.equal(byData('currentQuestion').dir, 'auto');
    assert.equal(byData('latestMessage').dir, 'auto');
  };
  checkTurns();
  assert.deepEqual(JSON.parse(saved).thread.map(({text}) => text),
    ['First question', 'First answer', 'Follow-up question', 'Follow-up answer']);
  context.brandDrafts.personal = JSON.parse(saved);
  vm.runInContext("switchBook('personal')", context);
  checkTurns();
});

test('the composer and chat bubbles use content-based direction and logical text alignment', () => {
  assert.match(read('index.html').toString(), /<input id="chatInput"[^>]+dir="auto"/);
  assert.match(read('living-office.css').toString(), /\.chat-stream \.thread-text, #chatInput \{ text-align: start; \}/);
});

test('the split-flap boards use SVG text and keep their edition-specific labels and counters', () => {
  const {office, scene} = mount();
  office.mount('arnold');
  assert.doesNotMatch(scene.innerHTML, /foreignObject/i);
  assert.deepEqual([...scene.innerHTML.matchAll(/<text [^>]+>([^<]+)<\/text>/g)].map(match => match[1]),
    ['FILES', '0', 'VAULT', '0', 'CHECK', '0']);
  assert.deepEqual([...scene.innerHTML.matchAll(/<text [^>]+data-office-count="([^"]+)"/g)].map(match => match[1]),
    ['files', 'vault', 'checks']);
  office.mount('carlos');
  assert.doesNotMatch(scene.innerHTML, /foreignObject|data-office-count/i);
  assert.deepEqual([...scene.innerHTML.matchAll(/<text [^>]+>([^<]+)<\/text>/g)].map(match => match[1]),
    ['HOOK', 'ANGLE', 'SHIP', '·', '·']);
  office.mount('alan');
  assert.doesNotMatch(scene.innerHTML, /office-flap/);
});

test('Arnold displays real active-book sources and replies and counts built local books', () => {
  const {office, counters} = mount();
  const isPersonal = key => ['personal', 'book1'].includes(key);
  const values = () => counters.map(cell => cell.textContent);
  office.updateCounts({}, 'personal', isPersonal);
  assert.deepEqual(values(), ['0', '0', '0', '0']);
  assert.equal(counters[2].style['--count-length'], 1);
  office.updateCounts({
    personal: {built: true, items: [
      {kind: 'file', signature: 'disk'}, {kind: 'file'}, {kind: 'file', sample: true}, {kind: 'note'}
    ], thread: [{role: 'bot'}, {role: 'user'}, {role: 'bot'}]},
    book1: {built: false, items: []},
    storybook: {built: true, items: []}
  }, 'personal', isPersonal);
  assert.deepEqual(values(), ['1', '1', '2', '1']);
  office.updateCounts({
    personal: {items: [], thread: Array.from({length: 120}, () => ({role: 'bot'}))}
  }, 'personal', isPersonal);
  assert.equal(counters[2].textContent, '120');
  assert.equal(counters[2].style['--count-length'], 3);
});

test('new pulses replace pending pulses, do not animate closed chat, and do not infer verdicts from prose', () => {
  const {office, card, callbacks} = mount();
  card.hidden = true;
  office.pulse('entry');
  assert.equal(callbacks.size, 0);
  card.hidden = false;
  office.pulse('drop');
  office.pulse('reply', 'Verdict: TWEAK HOOK.');
  assert.deepEqual(card.dataset, {officeFocus: 'reply', officeCue: 'reply', officeVerdict: 'tweak'});
  assert.equal(callbacks.size, 1);
  office.pulse('reply', 'I would not ship it.');
  assert.equal(card.dataset.officeVerdict, undefined);
  [...callbacks][0]();
  assert.equal(card.dataset.officeCue, undefined);
  office.reset();
  assert.deepEqual(card.dataset, {});
  office.setThinking('native', true);
  office.setThinking('simulation', true);
  office.setThinking('native', false);
  assert.equal(card['data-office-thinking'], true);
  office.setThinking('simulation', false);
  assert.equal(card['data-office-thinking'], false);
});

test('every card and the history pill in the room share the bubble glass, never a white board', () => {
  const css = read('living-office.css').toString();
  const [, selectors, glass] = css.match(/((?:^html\[data-edition\][^\n{]+,\n)+html\[data-edition\][^\n{]+)\{([^}]*--message-alpha: \.68;[^}]*)\}/m);
  assert.match(selectors, /\.office-room \.chat-stream \.msg,/);
  assert.match(selectors, /\.office-room \.chat-stream \[data-history\] > summary,/);
  assert.match(glass, /\n\s*color:\s*#141210;/);
  assert.doesNotMatch(css.match(/\n\.chat-stream \[data-history\] > summary \{([^}]+)\}/)[1], /background|color/);
  const room = css.match(/\.office-room \.chat-stream \{\s*scrollbar-width: none;([^}]+)\}/)[1];
  assert.match(room, /-ms-overflow-style: none;/);
  assert.match(css, /\.chat-stream::-webkit-scrollbar,\n[^\n{]+::-webkit-scrollbar-button \{ display: none; \}/);
  assert.match(css, /padding: var\(--stream-padding\) 4px var\(--stream-padding-end\);/);
  for (const token of ['--surface', '--studio']) {
    assert.match(room, new RegExp(`${token}: #ffffff[0-6][\\da-f];`));
  }
  assert.match(room, /--key-face: linear-gradient\(#ffffff[0-6][\da-f], #ffffff[0-6][\da-f]\);/);
});

test('whatever runs past the chat scroll edges fades out instead of being sliced', () => {
  const window = {};
  const context = vm.createContext({window});
  vm.runInContext(read('living-office.js').toString(), context);
  const item = (top, height) => ({style: {}, getBoundingClientRect: () => ({top, height})});
  const [gone, leading, inside, trailing, tall] = [item(20, 40), item(90, 60), item(200, 60), item(380, 90), item(60, 600)];
  const stream = {
    scrollTop: 50, scrollHeight: 900, clientHeight: 300,
    getBoundingClientRect: () => ({top: 100, bottom: 400}),
    querySelectorAll: () => [gone, leading, inside, trailing, tall]
  };
  window.pocketStreamEdges.update(stream);
  assert.equal(inside.style.maskImage, '');
  assert.equal(leading.style.maskImage, 'linear-gradient(to bottom, transparent 12px, #000 50px)');
  assert.equal(trailing.style.maskImage, 'linear-gradient(to bottom, #000 2px, transparent 20px)');
  assert.equal(tall.style.maskImage, 'linear-gradient(to bottom, transparent 42px, #000 80px, #000 322px, transparent 340px)');
  for (const element of [gone, leading, trailing, tall]) {
    assert.equal(element.style.webkitMaskImage, element.style.maskImage);
  }
  Object.assign(stream, {scrollTop: 0, scrollHeight: 300});
  window.pocketStreamEdges.update(stream);
  for (const element of [gone, leading, inside, trailing, tall]) assert.equal(element.style.maskImage, '');
});

test('the top-bar sound button never paints a highlight box', () => {
  const css = read('native.css').toString();
  const rule = css.match(/\.chat-controls > #chatMuteBtn:is\(:hover, :focus, :active, \[aria-pressed\]\) \{([^}]+)\}/)[1];
  assert.match(rule, /background: transparent;/);
  assert.match(rule, /box-shadow: none;/);
  assert.match(css, /#chatMuteBtn \{ -webkit-tap-highlight-color: transparent; \}/);
});

test('the window close button stays a 32px circle', () => {
  const css = read('native.css').toString();
  const rule = css.match(/\.sim-bar \.native-window button \{([^}]+)\}/)[1];
  for (const line of ['width: 32px;', 'height: 32px;', 'min-height: 32px;', 'aspect-ratio: 1 / 1;', 'flex-shrink: 0;', 'border-radius: 999px;']) {
    assert(rule.includes(line), line);
  }
});
