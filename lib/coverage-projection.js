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

function seasonalValues(byMonth, month) {
  return [12, 24, 36].map((offset) => byMonth.get(month - offset)).filter(Number.isFinite);
}

function projection(history, { max = 100 } = {}) {
  const byMonth = new Map(history.map(({ date, value }) => [monthIndex(date), value]));
  const last = history.at(-1);
  if (!last) return [];
  const end = monthIndex(last.date);
  const recent = Array.from({ length: 24 }, (_, i) => byMonth.get(end - i));
  if (!recent.every(Number.isFinite)) return [];
  // Use only earlier observations for each backcast. With short histories, use
  // one prior season until there is a full year of errors from two or more.
  const errors = [], singleSeasonErrors = [];
  for (let month = end - 59; month <= end; month++) {
    const actual = byMonth.get(month);
    if (!Number.isFinite(actual)) continue;
    const values = seasonalValues(byMonth, month);
    if (values.length > 1) errors.push(Math.abs(actual - average(values)));
    else if (values.length === 1) singleSeasonErrors.push(Math.abs(actual - values[0]));
  }
  const calibration = (errors.length >= 12 ? errors : errors.concat(singleSeasonErrors)).sort((a, b) => a - b);
  const radius = calibration[Math.min(calibration.length, Math.ceil((calibration.length + 1) * 0.8)) - 1];
  return Array.from({ length: 12 }, (_, i) => {
    const month = end + i + 1;
    const value = average(seasonalValues(byMonth, month));
    return { date: monthDate(month), value, low: Math.max(0, value - radius), high: Math.min(max, value + radius) };
  });
}

module.exports = { monthIndex, monthDate, average, historyOf, projection };
