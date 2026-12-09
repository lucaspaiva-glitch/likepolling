'use strict';

const monthIndex = (date) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const monthDate = (n) => new Date(Date.UTC(Math.floor(n / 12), n % 12, 1)).toISOString().slice(0, 10);
const average = (values) => values.reduce((a, b) => a + b, 0) / values.length;

function historyOf(rows) {
  const months = new Map();
  for (const row of rows || []) {
    const date = String(row.month || row.day || '');
    if (/^\d{4}-(0[1-9]|1[0-2])-01$/.test(date) && row.share != null && Number.isFinite(Number(row.share))) {
      const value = Number(row.share);
      if (value >= 0 && value <= 100) months.set(date, value);
    }
  }
  return [...months].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }));
}

function projection(history) {
  const byMonth = new Map(history.map(({ date, value }) => [monthIndex(date), value]));
  const last = history.at(-1);
  if (!last) return [];
  const end = monthIndex(last.date);
  const recent = Array.from({ length: 24 }, (_, i) => byMonth.get(end - i));
  if (!recent.every(Number.isFinite)) return [];
  // Seasonal baseline: average the last three observations for each calendar month.
  // The shaded range is the observed min/max for that month, not a confidence interval.
  return Array.from({ length: 12 }, (_, i) => {
    const month = end + i + 1;
    const values = [12, 24, 36].map((offset) => byMonth.get(month - offset)).filter(Number.isFinite);
    return { date: monthDate(month), value: average(values), low: Math.min(...values), high: Math.max(...values) };
  });
}

module.exports = { monthIndex, monthDate, average, historyOf, projection };
