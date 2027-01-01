const assert = require('node:assert/strict');
const test = require('node:test');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const start = script.indexOf('function renderAnalyticsCard(');
const end = script.indexOf('function addThreadMessage(', start);

test('analytics card renders the computed profit and break-even line', () => {
  const sandbox = vm.createContext({escapeHtml: value => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;')});
  vm.runInContext(script.slice(start, end), sandbox);
  const output = sandbox.renderAnalyticsCard({
    title: 'Conversion & money', source: 'Sales & checkout',
    metrics: [{rank: 5, label: 'Break-even', value: 'Units: 10'}],
    notes: [], missing: [], decision: 'KEEP', reason: 'Margin holds.',
    profit: 'Net profit after ads: 189. CAC: 9 per net sale. Break-even: 10 net units at 35 each.',
  });
  assert.match(output, /class="analytics-profit"/);
  assert.match(output, /Net profit after ads: 189/);
  assert.match(output, /Break-even: 10 net units at 35 each/);
  assert.ok(output.indexOf('Net profit after ads') < output.indexOf('analytics-decision'));
});

test('analytics card leaves out the decision footer when the profit summary needs no decision', () => {
  const sandbox = vm.createContext({escapeHtml: String});
  vm.runInContext(script.slice(start, end), sandbox);
  const {analyze} = require('../analytics-intel.js');
  const question = ['revenue,cost,fees', ...Array.from({length: 10}, () => '190,67.50,12.50')].join('\n');
  const output = sandbox.renderAnalyticsCard(analyze({persona: 'arnold', question}));
  assert.match(output, /Net profit on the listed amounts: 1,100\./);
  assert.doesNotMatch(output, /analytics-decision|FIX NEXT|Missing inputs/);
});
