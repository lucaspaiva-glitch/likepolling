'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const loadMonthly = () => import('../finance-dashboard/lib/monthly.ts');
const loadLp = () => import('../finance-dashboard/lib/like-polling.ts');

test('month boundaries, frozen status, and selection resolution handle edge cases', async () => {
  const m = await loadMonthly();
  assert.deepEqual(m.monthBounds('2026-02'), { start: '2026-02-01', end: '2026-02-28', daysInMonth: 28 });
  assert.deepEqual(m.monthBounds('2024-02'), { start: '2024-02-01', end: '2024-02-29', daysInMonth: 29 });
  assert.deepEqual(m.monthBounds('2026-12'), { start: '2026-12-01', end: '2026-12-31', daysInMonth: 31 });

  assert.equal(m.prevMonthKey('2026-01'), '2025-12');
  assert.equal(m.nextMonthKey('2026-12'), '2027-01');

  assert.equal(m.isMonthFrozen('2026-11', '2026-12-15'), true);
  assert.equal(m.isMonthFrozen('2026-12', '2026-12-15'), false);

  assert.equal(m.monthRangeLabel('2026-11', '2026-12-15'), 'Nov 1–30, 2026');
  assert.equal(m.monthRangeLabel('2026-12', '2026-12-15'), 'Dec 1–15, 2026');

  const available = m.listAvailableMonths(['2026-10-05', '2026-11-20', '2027-01-01'], ['2026-09-30'], '2026-12-15');
  assert.deepEqual(available, ['2026-12', '2026-11', '2026-10', '2026-09']);
  assert.equal(m.resolveSelectedMonth('2026-11', available, '2026-12-15'), '2026-11');
  assert.equal(m.resolveSelectedMonth('2027-01', available, '2026-12-15'), '2026-12');
  assert.equal(m.resolveSelectedMonth('invalid', available, '2026-12-15'), '2026-12');
});

test('category totals reset each month and compare cleanly against the previous month', async () => {
  const m = await loadMonthly();
  const txs = [
    { id: '1', account_id: 'a1', date: '2026-11-05', payee: 'Bistro', amount: -200, category: 'Dining', type: 'expense' },
    { id: '2', account_id: 'a1', date: '2026-11-18', payee: 'Store', amount: -100, category: 'Shopping', type: 'expense' },
    { id: '3', account_id: 'a1', date: '2026-12-02', payee: 'Cafe', amount: -150, category: 'Dining', type: 'expense' },
    { id: '4', account_id: 'a1', date: '2026-12-04', payee: 'Gym', amount: -50, category: 'Health', type: 'expense' },
    { id: '5', account_id: 'a1', date: '2026-12-06', payee: 'Devin', amount: -200, category: 'Like Polling', type: 'expense' },
  ];
  const flows = new Map(txs.map((t) => [t.id, { income: 0, burn: -t.amount }]));

  const nov = m.categoryTotalsForMonth(txs, '2026-11', flows);
  const dec = m.categoryTotalsForMonth(txs, '2026-12', flows);

  // December starts fresh: Like Polling excluded, November transactions excluded
  assert.deepEqual(dec.map((c) => [c.name, c.value]), [['Dining', 150], ['Health', 50]]);
  assert.deepEqual(nov.map((c) => [c.name, c.value]), [['Dining', 200], ['Shopping', 100]]);

  const compared = m.compareCategories(dec, nov);
  assert.equal(compared[0].name, 'Dining');
  assert.equal(compared[0].prevValue, 200);
  assert.equal(compared[0].diff, -50);
  assert.equal(compared[0].pct, -0.25);

  assert.equal(compared[1].name, 'Health');
  assert.equal(compared[1].prevValue, 0);
  assert.equal(compared[1].diff, 50);
  assert.equal(compared[1].pct, null);
});

test('frozen past month totals do not change when later-month transactions are added', async () => {
  const m = await loadMonthly();
  const baseTxs = [
    { id: '1', account_id: 'a1', date: '2026-10-10', payee: 'Cafe', amount: -80, category: 'Dining', type: 'expense' },
    { id: '2', account_id: 'a1', date: '2026-11-12', payee: 'Cafe', amount: -120, category: 'Dining', type: 'expense' },
    { id: '3', account_id: 'a1', date: '2026-11-15', payee: 'Devin', amount: -200, category: 'Like Polling', type: 'expense' },
    { id: '4', account_id: 'a1', date: '2026-11-20', payee: 'Gumroad · Report', amount: 49, category: 'Like Polling revenue', type: 'income' },
  ];
  const withDec = [
    ...baseTxs,
    { id: '5', account_id: 'a1', date: '2026-12-03', payee: 'Cafe', amount: -999, category: 'Dining', type: 'expense' },
    { id: '6', account_id: 'a1', date: '2026-12-05', payee: 'Devin', amount: -500, category: 'Like Polling', type: 'expense' },
  ];

  const makeFlows = (list) => new Map(list.map((t) => [t.id, t.amount >= 0 ? { income: t.amount, burn: 0 } : { income: 0, burn: -t.amount }]));
  const snaps = [
    { date: '2026-10-31', Value: 1300000 },
    { date: '2026-11-30', Value: 1326000 },
    { date: '2026-12-10', Value: 1310000 },
  ];

  const before = m.buildMonthlySummaries({
    months: ['2026-11', '2026-10'],
    todayIso: '2026-12-15',
    transactions: baseTxs,
    flows: makeFlows(baseTxs),
    portfolioSeries: snaps.slice(0, 2),
  });
  const after = m.buildMonthlySummaries({
    months: ['2026-12', '2026-11', '2026-10'],
    todayIso: '2026-12-15',
    transactions: withDec,
    flows: makeFlows(withDec),
    portfolioSeries: snaps,
  });

  const novBefore = before.find((r) => r.month === '2026-11');
  const novAfter = after.find((r) => r.month === '2026-11');
  assert.deepEqual(novAfter, novBefore);
  assert.equal(novAfter.frozen, true);
  assert.equal(novAfter.spending, 120);
  assert.equal(novAfter.spendingDelta.diff, 40);
  assert.equal(novAfter.spendingDelta.pct, 0.5);
  assert.equal(novAfter.likePollingCosts, 200);
  assert.equal(novAfter.likePollingRevenue, 49);
  assert.equal(novAfter.likePollingProfit, -151);
  assert.equal(novAfter.reportsSold, 1);
  assert.equal(novAfter.portfolioEnd, 1326000);
  assert.equal(novAfter.portfolioChangePct, 0.02);
});

test('Like Polling monthView isolates selected month and compares to previous month', async () => {
  const lp = await loadLp();
  const txs = [
    { id: '1', account_id: 'a1', date: '2026-11-05', payee: 'Cognition Devin', amount: -200, category: 'Like Polling', type: 'expense' },
    { id: '2', account_id: 'a1', date: '2026-11-10', payee: 'Vercel', amount: -20, category: 'Like Polling', type: 'expense' },
    { id: '3', account_id: 'a1', date: '2026-12-04', payee: 'Cognition Devin', amount: -200, category: 'Like Polling', type: 'expense' },
    { id: '4', account_id: 'a1', date: '2026-12-08', payee: 'Gumroad · Brazil Report', amount: 29, category: 'Like Polling revenue', type: 'income' },
  ];
  const vendors = new Map([['1', 'Devin (Cognition)'], ['2', 'Vercel'], ['3', 'Devin (Cognition)']]);

  const decSummary = lp.likePollingSummary(txs, vendors, '2026-12-15', '2026-12');
  assert.equal(decSummary.monthView.month, '2026-12');
  assert.equal(decSummary.monthView.frozen, false);
  assert.equal(decSummary.monthView.costs, 200);
  assert.equal(decSummary.monthView.prevCosts, 220);
  assert.equal(decSummary.monthView.revenue, 29);
  assert.equal(decSummary.monthView.profit, -171);
  assert.deepEqual(decSummary.monthView.units, { reports: 1, ads: 0 });
  assert.deepEqual(decSummary.monthView.daily, [{ date: '2026-12-04', spent: 200 }]);

  const novSummary = lp.likePollingSummary(txs, vendors, '2026-12-15', '2026-11');
  assert.equal(novSummary.monthView.month, '2026-11');
  assert.equal(novSummary.monthView.frozen, true);
  assert.equal(novSummary.monthView.costs, 220);
  assert.equal(novSummary.monthView.prevMonth, null);
  assert.deepEqual(novSummary.monthView.units, { reports: 0, ads: 0 });
});

test('buildMonthlySummaries matches categoryTotalsForMonth on refunds and skips MoM deltas across gaps', async () => {
  const m = await loadMonthly();
  const txs = [
    { id: '1', account_id: 'a1', date: '2026-08-10', payee: 'Cafe', amount: -100, category: 'Dining', type: 'debit', pending: false },
    { id: '2', account_id: 'a1', date: '2026-10-05', payee: 'Cafe', amount: -100, category: 'Dining', type: 'debit', pending: false },
    { id: '3', account_id: 'a1', date: '2026-10-08', payee: 'Store Refund', amount: 40, category: 'Shopping', type: 'credit', pending: false },
  ];
  const flows = new Map([
    ['1', { income: 0, burn: 100 }],
    ['2', { income: 0, burn: 100 }],
    ['3', { income: 0, burn: -40 }],
  ]);
  const rows = m.buildMonthlySummaries({
    months: ['2026-10', '2026-08'],
    todayIso: '2026-12-15',
    transactions: txs,
    flows,
    portfolioSeries: [],
  });
  const oct = rows.find((r) => r.month === '2026-10');
  const octCats = m.categoryTotalsForMonth(txs, '2026-10', flows);
  const octCatTotal = octCats.reduce((s, c) => s + c.value, 0);
  assert.equal(oct.spending, octCatTotal);
  assert.equal(oct.spending, 100);
  // 2026-09 is missing, so 2026-10 must not compute a MoM delta against 2026-08
  assert.equal(oct.spendingDelta.previous, null);
  assert.equal(oct.spendingDelta.diff, null);
});
