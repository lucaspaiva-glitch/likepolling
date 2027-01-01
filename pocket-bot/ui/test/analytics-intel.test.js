const {test} = require('node:test');
const assert = require('node:assert/strict');
const {analyze, formatText, rememberCsv, adDecision} = require('../analytics-intel.js');
const {reply} = require('../offline-brain.js');

const ask = (persona, question, items) => analyze({persona, question, items});
const metric = (result, rank) => result.metrics.find(row => row.rank === rank)?.value;

test('C1: Carlos cuts a 0.01% click-through rate instead of rewarding one click', () => {
  for (const question of ['1 click / 10,000 visits', 'Instagram: link clicks 1, profile visits 10000']) {
    const result = ask('carlos', question);
    assert.equal(result.decision, 'CUT');
    assert.match(result.reason, /1 click from 10,000 visits \(0\.01% CTR\)/);
  }
  assert.equal(ask('carlos', '1 click / 0 visits').decision, 'HOLD');
});

test('C2: Carlos ranks comparable outcomes over clicks in the readout and CSV memory', () => {
  const item = {label: 'creatives.csv', text: 'Creative,Clicks,Sales\nClickbait,200,0\nProduct demo,35,8'};
  assert.deepEqual(rememberCsv(item).winner, {title: 'Product demo', count: 8, metric: 'sales'});
  assert.match(ask('carlos', '', [item]).reason, /Keep Product demo.*8 sales/);
  assert.match(ask('carlos', '200 clicks / 0 sales vs 35 clicks / 8 sales').reason, /Option 2.*8 sales/);
  const revenue = {label: 'creatives.csv', text: 'Creative,Clicks,Revenue\nClickbait,200,$0\nProduct demo,35,$80'};
  assert.equal(rememberCsv(revenue).winner.title, 'Product demo');
  const zero = {...item, text: item.text.replace(',35,8', ',35,0')};
  assert.equal(rememberCsv(zero).winner, undefined);
  assert.equal(ask('carlos', '', [zero]).decision, 'HOLD');
});

test('Arnold reports net profit for a ten-row spreadsheet with cost but no refunds column', () => {
  const header = 'revenue,cost,fees';
  const text = [header, ...Array.from({length: 10}, () => '24,7.50,1.76')].join('\n');
  const result = ask('arnold', 'Analyze this spreadsheet', [{label: 'sales.csv', text}]);
  assert.match(result.profit, /Net profit on the listed amounts: 147\.4/);
  assert.match(metric(result, 1), /Net: 222\.4/);
  assert.match(metric(result, 2), /Net after COGS: 61\.42%/);
  const incomplete = [header + ',refunds', ...Array.from({length: 10}, () => '24,7.50,1.76,')].join('\n');
  assert.equal(ask('arnold', incomplete).profit, undefined);
});

test('Arnold shows the computed spreadsheet profit without a generic fix-next footer', () => {
  const text = ['revenue,cost,fees', ...Array.from({length: 10}, () => '190,67.50,12.50')].join('\n');
  const result = reply({persona: 'arnold', question: 'Analyze this spreadsheet', items: [{label: 'sales.csv', text}]});
  assert.match(result, /Net profit on the listed amounts: 1,100\./);
  assert.doesNotMatch(result, /FIX NEXT|Missing inputs/);
});

test('Arnold does not recommend scaling ads based on profit across currencies', () => {
  for (const text of [
    'revenue,cost,fees,ad spend,sales\n$100,€40,$5,$20,10',
    'revenue,cost,fees,ad spend,sales\n$100,$40,$5,€20,10',
    'net revenue,cost,ad spend,sales\n€95,$40,$20,10'
  ]) {
    const result = ask('arnold', text);
    assert.equal(result.profit, undefined);
    assert.equal(result.decision, 'HOLD');
    assert.match(formatText(result), /Hold ad spend: the supplied currencies don’t match/);
  }
});

test('Arnold requires an actual refund amount rather than using a positive order refund rate as money', () => {
  const header = 'revenue,cost,fees,ad spend,sales,refund rate';
  const text = header + '\n$100,$40,$5,$20,10,50%';
  const decide = text => adDecision(rememberCsv({label: 'sales.csv', text}));
  for (const input of [text, text + '\n$50,$20,$5,$15,5,0%']) {
    const result = ask('arnold', input);
    assert.equal(result.profit, undefined);
    assert.equal(result.decision, 'HOLD');
    assert.match(result.reason, /What was the total amount refunded\?/);
    assert.match(decide(input), /lacks net revenue after fees and refunds/);
  }

  const incomplete = header + '\n$100,$40,$5,$20,10,';
  assert.equal(ask('arnold', incomplete).profit, undefined);
  assert.match(decide(incomplete), /lacks net revenue after fees and refunds/);

  const zero = header + '\n$100,$40,$5,$20,10,0%';
  assert.match(ask('arnold', zero).profit, /\$35\.00/);
  assert.match(decide(zero), /\$35\.00 profit after ads/);

  const recorded = header + ',refund amount\n$100,$40,$5,$20,10,50%,$50';
  assert.match(ask('arnold', recorded).profit, /-\$15\.00/);
  assert.match(decide(recorded), /-\$15\.00 profit after ads/);
});

test('Arnold converts percentage fees to money before calculating profit from a saved spreadsheet', () => {
  const text = 'revenue,cost,fees,ad spend,sales,refund rate,currency\n200,40,20%,20,10,0%,USD';
  for (const [input, profit] of [[text, /\$100\.00/], [text + '\n100,40,10%,20,10,0%,USD', /\$130\.00/]]) {
    assert.match(ask('arnold', input).profit, profit);
    assert.match(adDecision(rememberCsv({label: 'sales.csv', text: input})), new RegExp(profit.source + ' profit after ads'));
  }
});

test('Arnold uses reported refund rates to calculate cost per net sale', () => {
  const text = 'net revenue,cost,ad spend,sales,refund rate\n$100,$40,$20,10,50%';
  assert.match(ask('arnold', text).profit, /CAC: \$4\.00 per net sale/);
  assert.match(ask('arnold', text + '\n$40,$20,$20,5,0%').profit, /CAC: \$4\.00 per net sale/);
  for (const rate of ['', '100%']) {
    const result = ask('arnold', text.replace('50%', rate));
    assert.match(result.profit, /Net profit after ads: \$40\.00/);
    assert.doesNotMatch(result.profit, /per net sale/);
  }
});

test('Arnold only adjusts cost per sale for refunds reported in the same period', () => {
  const question = 'Checkout: February net revenue $80, February cost $40, February ad spend $20, February sales 10, ';
  for (const refund of ['refunds 5', 'refund rate 50%']) {
    const same = ask('arnold', question + 'February ' + refund);
    assert.match(same.profit, /CAC: \$4\.00 per net sale/);
    for (const period of ['', 'January ']) {
      const other = ask('arnold', question + period + refund);
      assert.match(other.profit, /Net profit after ads: \$20\.00/);
      assert.doesNotMatch(other.profit, /per net sale/);
      assert.match(metric(other, 3), /Spend per sale: \$2\.00/);
    }
  }
});

test('Arnold computes same-period profit even when unused figures are from another period', () => {
  const question = 'Checkout: January revenue $180, February net revenue $100, February cost $40, February ad spend $20';
  const withSales = ask('arnold', question + ', February sales 10');
  assert.match(withSales.profit, /^Net profit after ads: \$40\.00/);
  assert.doesNotMatch(withSales.profit, /of gross|each/);
  assert.equal(withSales.decision, 'KEEP');
  assert.equal(ask('arnold', question).profit, 'Net profit after ads: $40.00.');
  assert.equal(ask('arnold', question + ', January sales 10').profit, 'Net profit after ads: $40.00.');
  assert.equal(ask('arnold', question.replace('February ad spend', 'January ad spend')).profit, undefined);
});

test('Arnold bases spend advice on verified profit even when sales cannot be compared', () => {
  const question = 'Checkout: February net revenue $80, February revenue $100, February cost $40, February ad spend $50, sales 10, clicks 100';
  const loss = ask('arnold', question);
  assert.equal(loss.profit, 'Net profit after ads: -$10.00.');
  assert.equal(loss.decision, 'CUT');
  const incomplete = ask('arnold', question.replace('$50', 'unknown'));
  assert.equal(incomplete.profit, 'Net profit on the listed amounts: $40.00.');
  assert.equal(incomplete.decision, 'HOLD');
  const blankSpend = ask('arnold', 'net revenue,revenue,cost,ad spend,sales,clicks\n$80,$100,$40,,10,100');
  assert.equal(blankSpend.profit, undefined);
  assert.equal(blankSpend.decision, 'HOLD');
});

test('Arnold does not use a January refund rate to judge February ad spend', () => {
  const result = ask('arnold', 'Checkout: revenue $100, cost $40, fees $5, February ad spend $20, sales 10, January refund rate 0%');
  assert.equal(result.profit, undefined);
  assert.equal(result.decision, 'HOLD');
  assert.match(result.reason, /reporting periods don’t match, or some are missing/);
});

test('Arnold uses supplied net revenue without estimating refunds from unrelated figures', () => {
  const question = 'Checkout: January net revenue $80, January sales 10, refunds 1, revenue $100, January cost $40, January ad spend $20';
  const result = ask('arnold', question);
  assert.match(result.profit, /^Net profit after ads: \$20\.00/);
  assert.doesNotMatch(result.profit, /of gross|each/);
});

test('Arnold requires periods for all dated profit inputs and omits gross comparisons from other months', () => {
  const missingPeriods = ask('arnold', 'Checkout: revenue $100, refunds 1, fees $5, January sales 10, January cost $40, January ad spend $20');
  assert.equal(missingPeriods.profit, undefined);
  assert.match(missingPeriods.reason, /reporting periods don’t match, or some are missing/);
  const gross = ask('arnold', 'Checkout: January revenue $180, February sales 10, February net revenue $100, February cost $40, February ad spend $20');
  assert.match(gross.profit, /Net profit after ads: \$40\.00/);
  assert.doesNotMatch(gross.profit, /of gross|each/);
});

test('Arnold still recommends pausing if unit contribution cannot cover costs and refund amounts are unknown', () => {
  const question = 'Checkout: ad spend $20, refund rate 50%, unit margin ';
  const loss = ask('arnold', question + '$0');
  assert.equal(loss.profit, undefined);
  assert.equal(loss.decision, 'CUT');
  assert.match(loss.reason, /Pause spending.*unit contribution cannot cover its costs/);
  assert.equal(ask('arnold', question + '$4').decision, 'HOLD');
});

test('Carlos ranks Instagram outcome, hook, depth, intent and net growth from pasted numbers', () => {
  const result = ask('carlos', 'Instagram Reel: link clicks 42, profile visits 310, 3s hold 68%, avg % viewed 74%, avg watch 18s, saves 95, shares 60, reach 4200, followers gained 38, lost 5');
  assert.equal(result.source, 'Instagram Insights');
  assert.deepEqual(result.metrics.map(row => row.rank), [1, 2, 3, 4, 5]);
  assert.match(metric(result, 1), /13\.55%/);
  assert.match(metric(result, 2), /68%/);
  assert.match(metric(result, 3), /74%.*18 s/);
  assert.match(metric(result, 4), /3\.69%/);
  assert.match(metric(result, 5), /33/);
  assert.match(formatText(result), /money belong with Arnold/);
  assert.match(formatText(result), /^KEEP — /m);
});

test('Carlos detects TikTok, Shorts and long-form; ranks the latest CSV post against up to 10 prior posts', () => {
  for (const [platform, heading, hook, expected] of [
    ['TikTok', 'TikTok Studio', '3-second hold rate', '64%'],
    ['YouTube Shorts', 'YouTube Shorts', 'Viewed vs. swiped away (%)', '64%'],
    ['YouTube Long-form', 'YouTube Long-form', 'Impressions click-through rate (%)', '6%']
  ]) {
    const rows = Array.from({length: 12}, (_, i) => [
      '2026-12-' + String(i + 1).padStart(2, '0'), platform,
      '"Post, with ""quotes"""', expected, i === 0 || i === 11 ? 20 : 10, 2, '0:00:18'
    ].join(','));
    const csv = ['Date,Platform,Title,' + hook + ',Followers gained,Followers lost,Average view duration', ...rows].join('\r\n');
    for (const result of [ask('carlos', csv), ask('carlos', 'Analyze this CSV', [{label: 'posts.csv', text: csv}])]) {
      assert.equal(result.source, heading);
      assert.ok(metric(result, 2).endsWith(expected));
      assert.match(metric(result, 3), /18 s/);
      assert.match(metric(result, 5), /18.*#1 of 11/);
    }
  }
  assert.match(metric(ask('carlos', 'TikTok Studio: 3-second hold rate = 73%, completion rate 26%'), 2), /73%/);
  assert.match(metric(ask('carlos', 'YouTube Shorts: viewed vs. swiped away: 67%'), 2), /67%/);
  assert.match(metric(ask('carlos', 'YouTube Long-form: thumbnail CTR: 4%'), 2), /4%/);
});

test('Arnold ranks Gumroad conversion, revenue, margin, CAC, refunds and break-even', () => {
  const csv = 'Clicks,Sales,Gross Revenue,Fees,COGS,Ad spend,Refunds,Refund amount,Currency\n300,15,75,9,18,24,1,5,USD\n200,10,50,6,12,16,1,5,USD';
  const pasted = 'Gumroad: 500 clicks, 25 sales, $125 revenue, $15 fees, COGS $30, $40 ad spend, 2 refunds, refund amount $10, unit margin $4';
  for (const result of [ask('arnold', pasted), ask('arnold', '', [{label: 'gumroad.csv', text: csv}])]) {
    assert.match(metric(result, 1), /5%.*\$125\.00.*\$100\.00/);
    assert.match(metric(result, 2), /76%.*56%/);
    assert.match(metric(result, 3), /\$1\.60/);
    assert.match(metric(result, 4), /8%/);
    assert.equal(result.decision, 'KEEP');
  }
  assert.match(metric(ask('arnold', pasted), 5), /Units: 10/);
  assert.match(metric(ask('arnold', 'Checkout: 200 clicks, 10 signups'), 1), /Signup conversion: 5%/);
  assert.equal(ask('arnold', 'Gumroad: ad spend $40, unit margin $0').decision, 'CUT');
});

test('Alan only ranks measured listener signals, from pasted stats or CSV', () => {
  for (const result of [
    ask('alan', 'Spotify release: plays 2000, full-track completions 1260, skips 360, listeners 1500, saves 225'),
    ask('alan', 'plays,completions,skips,listeners,saves\n2000,1260,360,1500,225')
  ]) {
    assert.deepEqual(result.metrics.map(row => row.rank), [1, 2, 3]);
    assert.match(metric(result, 1), /63%/);
    assert.match(metric(result, 2), /18%/);
    assert.match(metric(result, 3), /15%/);
    assert.equal(result.decision, 'KEEP');
  }
  assert.equal(ask('alan', 'plays 20, skips 20, completions 0').decision, 'CUT');
});

test('Arnold preserves decimal commas in pasted and CSV checkout amounts', () => {
  const brl = ask('arnold', 'Gumroad: revenue R$ 1.500,00, fees R$ 12,50, refunds 0');
  assert.match(metric(brl, 1), /R\$1,500\.00.*R\$1,487\.50/);
  const euro = ask('arnold', 'Checkout: €12,50 revenue; €1,25 fees; refunds 0');
  assert.match(metric(euro, 1), /€12\.50.*€11\.25/);
  const csv = ask('arnold', 'revenue;fees;refunds;currency\n1.500,00;12,50;0;EUR');
  assert.match(metric(csv, 1), /€1,500\.00.*€1,487\.50/);
  assert.match(metric(ask('arnold', 'Checkout: revenue $1,500.25'), 1), /\$1,500\.25/);
});

test('Arnold treats currency-bearing sales as revenue and plain sales as order count', () => {
  for (const input of ['Checkout: 500 clicks, sales $250', 'Checkout: 500 clicks, 250 USD sales',
    'Clicks,Sales\n500,$250']) {
    const result = ask('arnold', input);
    assert.equal(metric(result, 1), 'Gross: $250.00');
    assert.match(formatText(result), /HOLD — Hold ad spend/);
  }
  const result = ask('arnold', 'Checkout: 500 clicks, sales $250, 25 orders, $40 ad spend');
  assert.match(metric(result, 1), /Conversion: 5%.*Gross: \$250\.00/);
  assert.match(metric(result, 3), /\$1\.60/);
  assert.match(metric(ask('arnold', 'Clicks,Sales,Revenue,Currency\n500,25,250,USD'), 1), /Conversion: 5%/);
});

test('Arnold refuses cross-period checkout calculations but keeps same-period results', () => {
  const mixed = ask('arnold', 'November clicks 500, December sales 25, Q4 2025 ad spend $40, 2 refunds in November, Q1 2026 unit margin $4, December revenue $125, November fees $15, December COGS $30');
  assert.equal(metric(mixed, 1), 'Gross: $125.00');
  assert.equal(metric(mixed, 2), 'Gross after COGS: 76%');
  for (const rank of [3, 4, 5]) assert.equal(metric(mixed, rank), undefined);
  assert.match(formatText(mixed), /Reporting period mismatch: .*dec.*nov.*q4 2025.*q1 2026/);
  assert.equal(mixed.decision, 'HOLD');

  const same = ask('arnold', 'Dec 2025 clicks 500, 25 sales in December 2025, Q4 ad spend $40, Q4 unit margin $4, December refunds 2');
  assert.match(metric(same, 1), /Conversion: 5%/);
  assert.equal(metric(same, 3), undefined);
  assert.match(metric(same, 4), /8%/);
  assert.match(metric(same, 5), /Units: 10/);
  const years = ask('arnold', '2025: clicks 500, 2026: sales 25');
  assert.equal(metric(years, 1), undefined);
  assert.match(formatText(years), /Reporting period mismatch: .*2026.*2025/);
});

test('Four-digit metric counts are not bare reporting years', () => {
  const audio = ask('alan', '2000 plays 100 skips, 1260 completions');
  assert.match(metric(audio, 1), /63%/);
  assert.match(metric(audio, 2), /5%/);
  const checkout = ask('arnold', '2025 views 25 sales');
  assert.match(metric(checkout, 1), /Conversion: 1\.23%/);
  assert.doesNotMatch(formatText(checkout), /Reporting period mismatch/);
});

test('Checkout captures punctuated period headers and dotted month abbreviations', () => {
  const headers = ask('arnold', 'November: clicks 500, ad spend $40; December: sales 25, 2 refunds');
  assert.equal(metric(headers, 1), undefined);
  assert.equal(metric(headers, 3), undefined);
  assert.match(metric(headers, 4), /8%/);
  assert.match(formatText(headers), /Reporting period mismatch: .*dec.*nov/);

  const dotted = ask('arnold', 'Sept. 2025 clicks 500, 25 sales in September 2026');
  assert.equal(metric(dotted, 1), undefined);
  assert.match(formatText(dotted), /Reporting period mismatch: .*sep 2026.*sep 2025/);
  const same = ask('arnold', 'Sept. 2025: clicks 500, 25 sales in September 2025');
  assert.match(metric(same, 1), /Conversion: 5%/);
  const explicitYears = ask('arnold', '500 clicks in 2025, in 2026 sales 25');
  assert.equal(metric(explicitYears, 1), undefined);
  assert.match(formatText(explicitYears), /Reporting period mismatch: .*2026.*2025/);
});

test('missing, vanity-only, malformed and unrelated inputs do not produce fabricated metrics', () => {
  const vanity = ask('carlos', 'Instagram: likes 300, impressions 10000, followers 900');
  assert.equal(vanity.metrics.length, 0);
  assert.match(formatText(vanity), /Vanity-only.*\nHOLD — Keep the current creative/);
  const finance = ask('arnold', 'Gumroad: 500 clicks, 25 sales, $125 revenue, $15 fees, $40 ad spend, 2 refunds');
  assert.doesNotMatch(formatText(finance), /refund amount/);
  assert.match(formatText(finance), /HOLD — Hold ad spend/);
  assert.match(formatText(ask('alan', 'plays 0, skips 0')), /HOLD — Keep the current edit/);
  assert.match(formatText(ask('alan', 'plays,skips\n"broken')), /couldn’t read the numbers in that spreadsheet/);
  assert.equal(ask('carlos', 'Hello'), null);
  assert.equal(ask('arnold', '', [{label: 'ledger.csv', text: 'type,amount\nrevenue,500'}]), null);
});

test('edition handoffs report no foreign metrics; plain-text brain replies use the same readout', () => {
  for (const [persona, text, target] of [
    ['carlos', 'Gumroad: 25 sales, $125 revenue', 'Arnold'],
    ['arnold', 'TikTok: 3s hold 80%, saves 12', 'Carlos'],
    ['arnold', 'music: plays 30, skips 17', 'Alan'],
    ['alan', 'Instagram: link clicks 22', 'Carlos'],
    ['alan', 'Gumroad: 15 sales', 'Arnold']
  ]) {
    const result = ask(persona, text);
    assert.deepEqual(result.metrics, []);
    assert.match(formatText(result), new RegExp('HANDOFF — Send these inputs to ' + target));
    assert.equal(reply({persona, question: text}), formatText(result));
  }
});

test('two-column key-value CSVs map rows into CFO metrics', () => {
  const text = 'metric,value\nrevenue,1200\ncogs,400\nad_spend,300\nunits,50\nrefunds,2';
  const result = ask('arnold', 'analyze this csv', [{label: 'export.csv', text}]);
  assert.ok(result, 'key-value CSV parses');
  const flat = formatText(result);
  assert.match(flat, /Gross: 1,200/);
  assert.match(flat, /66\.67%/);
  for (const header of ['field,value', 'kpi,value']) {
    const alt = ask('arnold', 'analyze this csv', [{label: 'export.csv', text: text.replace('metric,value', header)}]);
    assert.ok(alt, header + ' parses');
  }
});
