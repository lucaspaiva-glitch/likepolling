const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const window = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../assets/news-story-card.js'), 'utf8'), { window });
const { render, toggleMotion, resetCaption } = window.LP_NEWS_STORY;
const tr = (label) => `localized: ${label}`;
const story = {
  title: 'A translated headline',
  original: 'Original "headline"',
  summary: 'Summary with <tags> & quotes.',
  source: 'News & Co.',
  age: '3h ago',
  link: 'https://publisher.example/story?a=1&b=2',
  image: 'https://publisher.example/story.jpg',
};

test('lead and follow-up cards share the photo, caption, source and story controls', () => {
  const lead = render(story, tr, { badge: 'Top story' });
  const followup = render(story, tr, { index: 1, note: 'Medicine' });
  for (const html of [lead, followup]) {
    assert.match(html, /class="nw-card nw-story/);
    assert.match(html, /class="nw-cap" aria-hidden="true" data-cap="Summary with &lt;tags&gt; &amp; quotes."/);
    assert.match(html, /class="nw-sr">Summary with &lt;tags&gt; &amp; quotes./);
    assert.match(html, /class="nw-src">News &amp; Co./);
    assert.match(html, /title="Original &quot;headline&quot;">A translated headline/);
    assert.match(html, /class="nw-photo-link" href="https:\/\/publisher.example\/story\?a=1&amp;b=2"/);
    assert.match(html, /class="nw-read" href="https:\/\/publisher.example\/story\?a=1&amp;b=2"[^>]+>localized: Read story/);
    assert.match(html, /class="nw-act nw-pp" aria-pressed="false" aria-label="localized: Pause motion"/);
    assert.match(html, /class="nw-act" href="https:\/\/publisher.example\/story\?a=1&amp;b=2"[^>]+aria-label="localized: Open original article" title="localized: Open original article"/);
  }
  assert.match(lead, /nw-short/);
  assert.match(lead, /loading="eager"/);
  assert.match(followup, /nw-row/);
  assert.match(followup, /loading="lazy"/);
  assert.match(followup, /class="nw-badge nw-badge-alt">Medicine/);
});

test('a story without a summary or valid photo uses the headline and fallback artwork', () => {
  const html = render({ ...story, summary: '', image: 'data:image/not-safe', link: 'javascript:alert(1)' }, tr, { index: 2 });
  assert.match(html, /nw-noimg/);
  assert.match(html, /class="nw-art"/);
  assert.match(html, /data-cap="A translated headline"/);
  assert.match(html, /class="nw-hl" href="#"/);
  assert.doesNotMatch(html, /<img|class="nw-sr"|class="nw-photo-link"/);
});

test('story summaries are larger than headlines at every defined card size', () => {
  const css = fs.readFileSync(path.join(__dirname, '../assets/news-wire-widget.css'), 'utf8');
  const home = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
  const headline = css.match(/\.nw-card\.nw-story \.nw-hl\s*\{[^}]*font-size:\s*var\(--nw-headline-size,\s*(\d+)px\)/);
  const summary = css.match(/\.nw-cap\s*\{[^}]*font-size:\s*var\(--nw-summary-size,\s*(\d+)px\)/);
  assert.ok(headline && summary, 'story styles should use the responsive sizes');
  assert.ok(Number(summary[1]) > Number(headline[1]), 'the default summary should be larger');
  assert.equal(Number(summary[1]), 18);
  const sizes = [];
  for (const rule of (css + home).matchAll(/([^{}]+)\{([^{}]*--nw-headline-size:[^{}]+)\}/g)) {
    const titleSize = rule[2].match(/--nw-headline-size:\s*(\d+)px/);
    const summarySize = rule[2].match(/--nw-summary-size:\s*(\d+)px/);
    assert.ok(titleSize && summarySize && Number(summarySize[1]) > Number(titleSize[1]), rule[1].trim());
    sizes.push([Number(titleSize[1]), Number(summarySize[1])]);
  }
  assert.deepEqual(sizes, [[14, 16], [14, 16], [13, 15], [12, 14], [16, 19]]);
});

test('the shared summary loop gives short and long chunks time to read', () => {
  const script = fs.readFileSync(path.join(__dirname, '../assets/news-wire-widget.js'), 'utf8');
  const step = script.match(/const CAP_STEP = \d+;/)?.[0];
  const loop = script.match(/const capLoop = [^\n]+/)?.[0];
  assert.ok(step && loop);
  const delays = [];
  const capOn = { nwAt: -1, nwChunks: ['Short summary', 'A'.repeat(60)] };
  vm.runInNewContext(`${step}\n${loop}\ncapLoop(); capLoop(); capLoop();`, {
    capOn, capT: 0, capTick: () => { capOn.nwAt += 1; },
    clearTimeout() {}, setTimeout: (_, delay) => delays.push(delay),
  });
  assert.deepEqual(delays, [3000, 4800, 3000]);
});

test('pause and resume update the card and accessible control together', () => {
  const classes = new Set();
  const attrs = new Map();
  const button = { setAttribute: (key, value) => attrs.set(key, value) };
  const card = {
    classList: { toggle: (name) => classes.delete(name) ? false : !!classes.add(name) },
    querySelector(selector) { assert.equal(selector, '.nw-pp'); return button; },
  };
  toggleMotion(card, tr);
  assert.equal(classes.has('nw-paused'), true);
  assert.equal(attrs.get('aria-pressed'), 'true');
  assert.equal(attrs.get('aria-label'), 'localized: Play motion');
  toggleMotion(card, tr);
  assert.equal(classes.has('nw-paused'), false);
  assert.equal(attrs.get('aria-pressed'), 'false');
  assert.equal(attrs.get('aria-label'), 'localized: Pause motion');
});

test('switching captions leaves the paused card on the visible line', () => {
  const classes = new Set(['nw-paused']);
  const card = { classList: { contains: (name) => classes.has(name) } };
  const cap = {
    nwAt: 1,
    nwDone: false,
    firstElementChild: { textContent: 'The visible caption line.' },
    closest(selector) { assert.equal(selector, '.nw-card'); return card; },
    classList: { remove: (name) => assert.equal(name, 'nw-cap-gap') },
  };
  resetCaption(cap);
  assert.equal(cap.firstElementChild.textContent, 'The visible caption line.');
  assert.equal(cap.nwAt, 1);
  classes.delete('nw-paused');
  resetCaption(cap);
  assert.equal(cap.firstElementChild.textContent, '');
  assert.equal(cap.nwAt, -1);
});
