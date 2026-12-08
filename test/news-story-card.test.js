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
