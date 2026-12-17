const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');
const homepage = readFileSync(join(root, 'index.html'), 'utf8');
const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
const politics = readFileSync(join(root, 'assets/politics-widget.js'), 'utf8');

test('the /s Search anything page is gone', () => {
  for (const r of vercel.rewrites) assert.ok(!/^\/s(\/|$)/.test(r.source), `rewrite ${r.source} still serves /s`);
  assert.ok(!homepage.includes('lp-search'), 'homepage still references lp-search assets');
  assert.ok(!homepage.includes('id="lps"'), 'homepage still has the Search anything section');
  assert.ok(!homepage.includes('lps-page'), 'homepage still has the search results container');
  assert.ok(!/href="\/s[/?"]/.test(homepage), 'homepage still links to /s');
  assert.ok(!homepage.includes('lp-subj'), 'homepage still detects /s pages');
  assert.ok(!existsSync(join(root, 'assets/lp-search.js')), 'assets/lp-search.js still exists');
  assert.ok(!existsSync(join(root, 'assets/lp-search.css')), 'assets/lp-search.css still exists');
});

test('trending politicians are a plain ranking with no /s profile links', () => {
  assert.ok(!politics.includes('href'), 'politics widget still builds links');
  assert.ok(!/<a\s/.test(politics), 'politics widget still renders anchors');
});
