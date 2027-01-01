const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const pocketLanguage = require('../chat-language');
const {reply, quickReply, supportReply} = require('../offline-brain');

const read = file => readFileSync(path.join(__dirname, '..', file), 'utf8');
const script = read('index.html').match(/<script>([\s\S]*?)<\/script>/)[1];
const range = (from, to) => script.slice(script.indexOf(from), script.indexOf(to));

test('English Alan and Like Polling copy does not promise stem mixing or live feed lookups', () => {
  assert.deepEqual(pocketLanguage.prompts.alan, ['Clean up my song', 'Check my beat', 'Give me mix advice']);
  assert.match(reply({persona: 'alan', question: 'Hey', locale: 'en'}), /clean up one song, make a short tune, or get mix advice/);
  assert.match(read('offline-brain.js'), /I clean up one song at a time, make short tunes, and give mix advice/);
  assert.doesNotMatch(read('offline-brain.js'), /What are we mixing, fixing, or making\?/);
  assert.match(read('index.html'), /Chat with your notes and saved YouTube links/);
  assert.match(read('index.html'), /Paste an observation from Like Polling here/);
  assert.doesNotMatch(read('index.html'), /Brain: live Like Polling|check live Like Polling data online/);
});

function setup({storage = new Map(), edition = 'arnold', locale = 'en-US'} = {}) {
  const element = textContent => ({
    textContent, dataset: {}, attributes: {},
    setAttribute(key, value) { this.attributes[key] = value; },
    append(child) { (this.children ??= []).push(child); },
    replaceChildren(...children) { this.children = children; },
    showModal() { this.open = true; },
    close() { this.open = false; },
    focus() { this.focused = true; },
    classList: {toggle() {}},
  });
  const install = {data: 'In Safari, tap Share, then Add to Home Screen.', parentElement: {closest() { return false; }}};
  const pill = element();
  const code = element();
  pill.querySelector = () => code;
  const welcome = {...element(), dataset: {welcome: edition}};
  const stream = element();
  stream.querySelector = selector => selector === '.welcome-msg' ? welcome : stream.turn;
  const elements = new Map(Object.entries({
    chatStream: stream, pwaInstallGuide: {nodes: [install]}, chatCard: {...element(), dataset: {view: 'chat'}},
    pwaEditionRole: {...element(), dataset: {edition}},
  }));
  const node = key => {
    if (!elements.has(key)) elements.set(key, element());
    return elements.get(key);
  };
  node('chatInput').value = '';
  const noop = () => {};
  const sandbox = vm.createContext({
    pocketLanguage, NodeFilter: {SHOW_TEXT: 4}, navigator: {}, currentPartner: {id: edition, display_name: edition[0].toUpperCase() + edition.slice(1)},
    window: {localStorage: {getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value)}},
    document: {
      documentElement: {dataset: {}}, createElement: () => element(), getElementById: node,
      createTreeWalker(root) { const list = [...root.nodes || []]; return {nextNode: () => list.shift()}; },
      querySelector(selector) {
        if (selector === '#chatStream .thread-text.user') return stream.turn;
        return selector === '#chatCard' ? node('chatCard') : selector.startsWith('.') ? node(selector) : null;
      },
      querySelectorAll(selector) {
        if (selector === '#languageOptions button') return node('languageOptions').children || [];
        return selector === '.live-pill' ? [node(selector)] : selector === '.language-pill' ? [pill] : [];
      },
    },
    browserLocale: locale, offlineBrain: {editionRole: () => 'Pocket CFO & business ops'},
    endVoice: noop, clearVoiceReview: noop, renderBrandManagerCue: noop, issueReport: null, playCue: noop,
    renderVoiceState: noop, updateRoomToneControl: noop, muted: false, cueVolume: 100,
  });
  const run = source => vm.runInContext(source, sandbox);
  run(read('license.js') + range('const I18N =', 'function canUseBrandManager(') +
    range('function updateSoundControls(', '// --- rrweb') +
    range('function updateChatPlaceholder(', 'function dispatchChatInput(') +
    'const sent = []; function dispatchChatInput(text) { sent.push(text); }\n' +
    range('let savedLanguage;', 'if (window.pocketPwa) {\n  window.pocketPwa.start'));
  return {node, run, sandbox, install, welcome, stream, code, storage};
}

test('language picker appears with no saved selection and selection re-renders chat, activation and install chrome', () => {
  const app = setup();
  assert.equal(app.node('languagePicker').open, true);
  app.node('languageOptions').children.find(button => button.lang === 'pt').onclick();
  assert.equal(app.node('languagePicker').open, false);
  assert.equal(app.code.textContent, 'Português (Brasil)');
  assert.equal(app.sandbox.document.documentElement.lang, 'pt');
  assert.equal(app.node('chatInput').placeholder, 'Pergunte ao Arnold…');
  assert.equal(app.node('.send-btn').textContent, 'Enviar');
  assert.equal(app.node('.live-pill').textContent, 'Online');
  assert.equal(app.node('pwaSoundButton').textContent, 'Som ligado');
  app.run('muted = true; updateSoundControls()');
  assert.equal(app.node('pwaSoundButton').textContent, 'Som desligado');
  assert.equal(app.run('ui("Settings")'), 'Configurações');
  assert.equal(app.node('licenseSubmit').textContent, 'Desbloquear');
  assert.equal(app.node('licenseLabel').textContent, 'Seu código de acesso');
  assert.equal(app.node('pwaLicenseNote').textContent, 'Está no e-mail do recibo');
  assert.equal(app.node('pwaEditionRole').textContent, 'Finanças e negócios');
  assert.equal(app.install.data, 'No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.');
  assert.match(app.welcome.textContent, /^Oi, eu sou o Arnold/);
  const reload = setup({storage: app.storage, locale: 'ja'});
  assert.equal(reload.sandbox.document.documentElement.lang, 'pt');
  assert.equal(reload.node('languagePicker').open, undefined);
  app.stream.turn = true;
  app.run('setLang("ja")');
  assert.match(app.welcome.textContent, /^Oi, eu sou o Arnold/);
});

test('the unlock screen and all localized welcomes use everyday words', () => {
  const banned = /\b(?:CSV|WAV|MP3|API|PWA|VAULT|CHECK|FILES)\b|unit economics|scale or kill|Gumroad licen[cs]e key|Add key|Cue volume|planilha de viabilidade/;
  const html = read('index.html');
  const strings = html.replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, '')
    .replace(/<!--(?:.|\n)*?-->/g, '').replace(/<[^>]*>/g, '');
  assert.doesNotMatch(strings, banned);
  for (const edition of Object.keys(pocketLanguage.prompts)) {
    const app = setup({edition});
    for (const locale of Object.keys(pocketLanguage.names)) {
      app.run(`setLang(${JSON.stringify(locale)})`);
      for (const value of [app.welcome.textContent, app.node('pwaKeyButton').textContent,
        app.node('licenseLabel').textContent, app.node('pwaLicenseNote').textContent]) assert.doesNotMatch(value, banned);
    }
    app.run('setLang("en")');
    if (edition === 'arnold') assert.match(app.welcome.textContent, /^Hey, I’m Arnold\. How are you doing\?$/);
  }
});

test('business notes open in a dialog with one field and localized plain-language copy', () => {
  const markup = read('index.html').match(/<dialog id="partnerMemory"[\s\S]*?<\/dialog>/)[0];
  assert.match(markup, />About my business<.*?>×</s);
  assert.match(markup, />Saved on this device</);
  assert.equal((markup.match(/<textarea\b/g) || []).length, 1);
  assert.doesNotMatch(markup, /<select|Category|unencrypted/i);
  for (const locale of Object.keys(pocketLanguage.names)) {
    assert.ok(pocketLanguage.translate(locale, 'About my business'), locale);
    assert.ok(pocketLanguage.translate(locale, 'Saved on this device'), locale);
  }
});

test('all nine starter chips get distinct, concise instant answers in English, Portuguese and Spanish', () => {
  const anchors = {
    en: [/\$6/, /last week/, /savings/, /tiny thing/, /bio/, /three posts/, /busiest/, /clapping/, /vocals/],
    pt: [/R\$ 6/, /última semana/, /economias/, /coisinha/, /bio/, /três posts/, /parte mais cheia/, /palmas/, /voz/],
    es: [/cuesta 6/, /última semana/, /ahorros/, /cosita/, /bio/, /tres publicaciones/, /parte más cargada/, /palmas/, /voz/],
  };
  for (const [locale, expected] of Object.entries(anchors)) {
    const answers = Object.entries(pocketLanguage.prompts).flatMap(([persona, prompts]) =>
      prompts.map(prompt => reply({persona, question: pocketLanguage.translate(locale, prompt), locale, skipDoer: true})));
    assert.equal(answers.length, 9);
    assert.equal(new Set(answers).size, 9);
    answers.forEach((answer, i) => {
      assert.match(answer, expected[i]);
      assert.ok(answer.length < 240, answer);
    });
  }
});

test('offline download help knows its edition, language and device even when the UI is English', () => {
  for (const [platform, expected] of [
    ['windows', /Arnold-Setup\.exe.*Downloads.*More info -> Run anyway/],
    ['macos', /Safari.*Adicionar ao Dock/],
    ['android', /Chrome.*Instalar app/],
    ['ios', /Safari.*Compartilhar.*Adicionar à Tela de Início/],
    [undefined, /aqui mesmo no navegador/],
  ]) {
    const answer = reply({persona: 'arnold', question: 'por que o app não está em Downloads?', locale: 'en', platform});
    assert.match(answer, /^Sou o Arnold, um Pocket Bot da Like Polling\./);
    assert.match(answer, expected);
    assert.doesNotMatch(answer, /ChatGPT|OpenAI|Claude/);
  }
  assert.match(reply({persona: 'alan', question: 'Are you ChatGPT?', platform: 'ios'}), /Alan, a Pocket Bot by Like Polling/);
});

test('starter chips in other languages fall through instead of receiving the English script', () => {
  for (const locale of ['fr', 'de', 'it', 'ru', 'uk', 'zh', 'hi', 'ko', 'ja']) {
    for (const [persona, prompts] of Object.entries(pocketLanguage.prompts)) {
      for (const prompt of prompts) {
        assert.equal(quickReply({persona, question: pocketLanguage.format(locale, prompt), locale}), null, locale);
      }
      assert.equal(quickReply({persona, question: prompts[0], locale}), undefined, locale);
    }
  }
});

test('file and export questions do not get app-install support', () => {
  for (const question of ['How do I download my spreadsheet?', 'Where can I download the report from Pocket Bot?',
    'Como baixo minha planilha?', '¿Cómo descargar mi archivo?', 'Where can I download the export?',
    'How do I download my document from the app?']) {
    assert.equal(supportReply({persona: 'arnold', question, platform: 'windows'}), undefined, question);
  }
  assert.match(supportReply({persona: 'arnold', question: 'How do I download Pocket Bot?', platform: 'windows'}), /Downloads/);
});

test('buyer setup questions get steps for the supplied device', () => {
  for (const [question, platform, steps, locale = 'pt'] of [
    ['por que voce nao esta nos meus downloads?', 'windows', /Downloads/],
    ['cadê o programa no meu pc', 'windows', /Arnold-Setup\.exe/],
    ['como instalo no iphone', 'ios', /Safari.*Tela de Início/],
    ['do I need to download something on mac', 'macos', /Safari.*Add to Dock/, 'en'],
    ['¿Cómo lo instalo en mi Android?', 'android', /Chrome.*Instalar aplicación/],
  ]) {
    assert.match(supportReply({persona: 'arnold', question, platform, locale}), steps, question);
  }
});

test('buyers on Windows get steps for a named device or their current device if unnamed', () => {
  for (const persona of ['arnold', 'carlos', 'alan']) {
    for (const [question, locale, steps] of [
      ['como instalo no iphone', 'pt', /Safari.*Tela de Início/],
      ['do I need to download something on mac', 'en', /Safari.*Add to Dock/],
      ['how do i get this on my laptop', 'en', /-Setup\.exe.*Downloads/],
      ['where did it download to', 'en', /-Setup\.exe.*Downloads/],
    ]) {
      assert.match(supportReply({persona, question, platform: 'windows', locale}), steps, question);
    }
  }
  assert.equal(supportReply({question: '', platform: 'windows'}), undefined);
  assert.equal(supportReply({question: 'Where did it download my spreadsheet on my laptop?', platform: 'windows'}), undefined);
});

test('a generic laptop question uses the current platform instead of assuming Windows', () => {
  for (const persona of ['arnold', 'carlos', 'alan']) {
    const question = 'how do i get this on my laptop';
    const mac = supportReply({persona, question, platform: 'macos', locale: 'en'});
    assert.match(mac, /Safari.*Add to Dock/);
    assert.doesNotMatch(mac, /\.exe/);
    assert.match(supportReply({persona, question, platform: 'linux', locale: 'en'}), /right here in your browser/);
    assert.match(supportReply({persona, question: 'How do I install Pocket Bot on Win?', platform: 'macos', locale: 'en'}), /-Setup\.exe/);
  }
});

test('language detection avoids ambiguous input and offers a one-tap switch or dismissal', () => {
  const app = setup();
  for (const text of ['', 'https://example.com/ありがとう', '123', 'CSV']) assert.equal(pocketLanguage.detect(text), undefined);
  assert.equal(pocketLanguage.detect('Você pode me ajudar com meu dinheiro?'), 'pt');
  assert.equal(pocketLanguage.detect('¿Puedes ayudarme con mi dinero?'), 'es');
  assert.equal(pocketLanguage.detect('こんにちは'), 'ja');
  assert.equal(app.node('languageSync').hidden, true);
  app.run('suggestedLanguage = pocketLanguage.detect("Você pode me ajudar com meu dinheiro?"); renderLanguageSync()');
  assert.equal(app.node('languageSyncAccept').textContent, 'Switch to Português?');
  app.node('languageSyncDismiss').onclick();
  assert.equal(app.node('languageSync').hidden, true);
  app.run('suggestedLanguage = "es"; renderLanguageSync()');
  app.node('languageSyncAccept').onclick();
  assert.equal(app.sandbox.document.documentElement.lang, 'es');
  assert.equal(app.node('languageSync').hidden, true);
});

test('starter suggestion chips are gone so the chat opens like a calm friend', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /id="starterChips"|id="starterOptions"|renderStarterChips/);
  assert.doesNotMatch(read('native.css'), /starter-chips|starterOptions/);
  const app = setup();
  assert.match(app.welcome.textContent, /^Hey, I’m Arnold\. How are you doing\?$/);
});

test('the first greeting is a simple friendly hello in all 14 languages for every edition', () => {
  for (const [edition, bot] of [['carlos', 'Carlos'], ['arnold', 'Arnold'], ['alan', 'Alan']]) {
    const app = setup({edition});
    for (const locale of Object.keys(pocketLanguage.names)) {
      app.run(`setLang(${JSON.stringify(locale)})`);
      const expected = pocketLanguage.format(locale, 'Hey, I’m {bot}. How are you doing?', {bot});
      assert.equal(app.welcome.textContent, expected, `${edition}/${locale}`);
      assert.notEqual(expected, 'Hey, I’m {bot}. How are you doing?', locale);
    }
  }
  const blocked = {get() { throw Error('disabled'); }, set() { throw Error('disabled'); }};
  const app = setup({storage: blocked});
  assert.doesNotThrow(() => app.run('setLang("pt")'));
  assert.equal(app.sandbox.document.documentElement.lang, 'pt');
});
