import { countGumroadSale, emptyLikePollingSaleUnits, type LikePollingSaleUnits } from "./like-polling";
import type { Transaction } from "./types";

const LIKE_POLLING_CATEGORY = "Like Polling";
const LIKE_POLLING_REVENUE_CATEGORY = "Like Polling revenue";

export interface CategoryItem {
  date: string;
  payee: string;
  amount: number;
}

export interface CategoryPoint {
  name: string;
  value: number;
  count?: number;
  items?: CategoryItem[];
}

export interface CategoryComparisonPoint extends CategoryPoint {
  prevValue: number;
  diff: number | null;
  pct: number | null;
}

export interface PortfolioPoint {
  date: string;
  Value: number;
}

export interface FlowLike {
  income: number;
  burn: number;
}

export interface MonthDelta {
  previous: number | null;
  diff: number | null;
  pct: number | null;
}

export interface PortfolioMonthSlice {
  month: string;
  startValue: number | null;
  startDate: string | null;
  endValue: number | null;
  endDate: string | null;
  change: number | null;
  changePct: number | null;
  points: PortfolioPoint[];
}

export interface MonthlySummaryRow {
  month: string;
  frozen: boolean;
  spending: number;
  spendingDelta: MonthDelta;
  income: number;
  incomeDelta: MonthDelta;
  likePollingCosts: number;
  likePollingCostsDelta: MonthDelta;
  likePollingRevenue: number;
  likePollingProfit: number;
  likePollingProfitDelta: MonthDelta;
  reportsSold: number;
  adsSold: number;
  pocketBotsSold: LikePollingSaleUnits["pocketBots"];
  portfolioEnd: number | null;
  portfolioChangePct: number | null;
  visitors: number | null;
  visitorsDelta: MonthDelta;
  topCategories: Record<string, number>;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const round2 = (n: number) => Math.round(n * 100) / 100;

export function isValidMonth(m: string | null | undefined): m is string {
  return typeof m === "string" && MONTH_RE.test(m);
}

export function currentMonthKey(todayIso: string): string {
  return todayIso.slice(0, 7);
}

export function shiftMonth(ym: string, offset: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + offset, 1));
  return d.toISOString().slice(0, 7);
}

export const prevMonthKey = (ym: string) => shiftMonth(ym, -1);
export const nextMonthKey = (ym: string) => shiftMonth(ym, 1);

export function monthBounds(ym: string): { start: string; end: string; daysInMonth: number } {
  const [y, m] = ym.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    start: `${ym}-01`,
    end: `${ym}-${String(daysInMonth).padStart(2, "0")}`,
    daysInMonth,
  };
}

export function isMonthFrozen(ym: string, todayIso: string): boolean {
  return ym < currentMonthKey(todayIso);
}

export function monthFullLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function monthRangeLabel(ym: string, todayIso: string): string {
  const [y, m] = ym.split("-").map(Number);
  const shortMonth = new Date(Date.UTC(y, m - 1, 1)).toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  const { daysInMonth } = monthBounds(ym);
  const lastDay = isMonthFrozen(ym, todayIso) ? daysInMonth : Number(todayIso.slice(8, 10));
  return `${shortMonth} 1–${lastDay}, ${y}`;
}

export function listAvailableMonths(
  txDates: string[],
  snapshotDates: string[],
  todayIso: string,
  maxMonths = 12,
): string[] {
  const cur = currentMonthKey(todayIso);
  const set = new Set<string>([cur]);
  for (const d of txDates) {
    const m = d.slice(0, 7);
    if (isValidMonth(m) && m <= cur) set.add(m);
  }
  for (const d of snapshotDates) {
    const m = d.slice(0, 7);
    if (isValidMonth(m) && m <= cur) set.add(m);
  }
  return Array.from(set)
    .sort((a, b) => b.localeCompare(a))
    .slice(0, maxMonths);
}

export function resolveSelectedMonth(
  requested: string | null | undefined,
  availableMonths: string[],
  todayIso: string,
): string {
  const cur = currentMonthKey(todayIso);
  if (isValidMonth(requested) && requested <= cur) {
    if (availableMonths.includes(requested)) return requested;
  }
  return availableMonths[0] ?? cur;
}

export function computeDelta(current: number | null, previous: number | null): MonthDelta {
  if (current === null || previous === null) return { previous: null, diff: null, pct: null };
  const diff = round2(current - previous);
  const pct = previous !== 0 ? (current - previous) / Math.abs(previous) : null;
  return { previous: round2(previous), diff, pct };
}

export function categoryTotalsForMonth(
  txs: Transaction[],
  month: string,
  flows: Map<string, FlowLike>,
): CategoryPoint[] {
  const totals = new Map<string, { value: number; items: CategoryItem[] }>();
  for (const t of txs) {
    if (t.date.slice(0, 7) !== month) continue;
    const f = flows.get(t.id);
    if (!f || f.burn === 0 || t.category === LIKE_POLLING_CATEGORY) continue;
    const c = t.category || "Uncategorized";
    const e = totals.get(c) ?? { value: 0, items: [] };
    e.value += f.burn;
    e.items.push({ date: t.date, payee: t.payee ?? "", amount: f.burn });
    totals.set(c, e);
  }
  return Array.from(totals, ([name, e]) => ({
    name,
    value: round2(e.value),
    count: e.items.length,
    items: e.items.sort((a, b) => b.amount - a.amount).slice(0, 5),
  }))
    .filter((p) => p.value > 0)
    .sort((a, b) => b.value - a.value);
}

export function compareCategories(
  current: CategoryPoint[],
  previous: CategoryPoint[] | null,
): CategoryComparisonPoint[] {
  const prevMap = previous ? new Map(previous.map((p) => [p.name, p.value])) : null;
  return current.map((c) => {
    if (!prevMap) return { ...c, prevValue: 0, diff: null, pct: null };
    const prevValue = round2(prevMap.get(c.name) ?? 0);
    const diff = round2(c.value - prevValue);
    const pct = prevValue > 0 ? (c.value - prevValue) / prevValue : null;
    return { ...c, prevValue, diff, pct };
  });
}

export function portfolioForMonth(
  series: PortfolioPoint[],
  month: string,
): PortfolioMonthSlice {
  const { start, end } = monthBounds(month);
  let opening: PortfolioPoint | null = null;
  const inMonth: PortfolioPoint[] = [];
  for (const p of series) {
    if (p.date < start) opening = p;
    else if (p.date <= end) inMonth.push(p);
  }
  const points: PortfolioPoint[] = [];
  if (opening && (inMonth.length === 0 || inMonth[0].date > start)) {
    points.push({ date: start, Value: opening.Value });
  }
  points.push(...inMonth);

  const startPoint = opening ?? inMonth[0] ?? null;
  const endPoint = inMonth[inMonth.length - 1] ?? opening ?? null;
  const startValue = startPoint ? round2(startPoint.Value) : null;
  const endValue = endPoint ? round2(endPoint.Value) : null;
  const change = startValue !== null && endValue !== null ? round2(endValue - startValue) : null;
  const changePct =
    startValue !== null && endValue !== null && startValue > 0
      ? (endValue - startValue) / startValue
      : null;

  return {
    month,
    startValue,
    startDate: startPoint?.date ?? null,
    endValue,
    endDate: endPoint?.date ?? null,
    change,
    changePct,
    points,
  };
}

export function buildMonthlySummaries(params: {
  months: string[];
  todayIso: string;
  transactions: Transaction[];
  flows: Map<string, FlowLike>;
  portfolioSeries: PortfolioPoint[];
  visitorsByMonth?: Map<string, number>;
}): MonthlySummaryRow[] {
  const { months, todayIso, transactions, flows, portfolioSeries, visitorsByMonth } = params;
  const ordered = [...months].sort((a, b) => a.localeCompare(b)); // oldest first for MoM deltas

  const raw = new Map<
    string,
    {
      spending: number;
      income: number;
      lpCosts: number;
      lpRevenue: number;
      reportsSold: number;
      adsSold: number;
      pocketBotsSold: LikePollingSaleUnits["pocketBots"];
      categories: Map<string, number>;
    }
  >();
  const bucket = (m: string) => {
    let r = raw.get(m);
    if (!r) {
      r = { spending: 0, income: 0, lpCosts: 0, lpRevenue: 0, reportsSold: 0, adsSold: 0, pocketBotsSold: emptyLikePollingSaleUnits().pocketBots, categories: new Map() };
      raw.set(m, r);
    }
    return r;
  };

  for (const t of transactions) {
    const m = t.date.slice(0, 7);
    const b = bucket(m);
    if (t.category === LIKE_POLLING_CATEGORY) {
      b.lpCosts += -t.amount;
      continue;
    }
    if (t.category === LIKE_POLLING_REVENUE_CATEGORY) {
      b.lpRevenue += t.amount;
      if (t.amount > 0 && /^gumroad · /i.test(t.payee ?? "")) {
        const units = emptyLikePollingSaleUnits();
        countGumroadSale(units, t.payee, t.raw_data);
        b.reportsSold += units.reports;
        b.adsSold += units.ads;
        for (const edition of Object.keys(units.pocketBots) as Array<keyof LikePollingSaleUnits["pocketBots"]>) {
          b.pocketBotsSold[edition] += units.pocketBots[edition];
        }
      }
      continue;
    }
    const f = flows.get(t.id);
    if (!f) continue;
    if (f.burn !== 0) {
      b.spending += f.burn;
      const cat = t.category || "Uncategorized";
      b.categories.set(cat, (b.categories.get(cat) ?? 0) + f.burn);
    }
    if (f.income !== 0) b.income += f.income;
  }

  const rows: MonthlySummaryRow[] = [];
  let prevRow: MonthlySummaryRow | null = null;

  for (const month of ordered) {
    const b = raw.get(month);
    const income = round2(b?.income ?? 0);
    const likePollingCosts = round2(b?.lpCosts ?? 0);
    const likePollingRevenue = round2(b?.lpRevenue ?? 0);
    const likePollingProfit = round2(likePollingRevenue - likePollingCosts);
    const pSlice = portfolioForMonth(portfolioSeries, month);
    const visitors = visitorsByMonth && visitorsByMonth.has(month) ? visitorsByMonth.get(month)! : null;
    const topCategories: Record<string, number> = {};
    if (b) {
      for (const [k, v] of Array.from(b.categories)) {
        const rounded = round2(v);
        if (rounded > 0) topCategories[k] = rounded;
      }
    }
    const spending = round2(Object.values(topCategories).reduce((s, v) => s + v, 0));

    const adjacentPrev = prevRow && prevRow.month === prevMonthKey(month) ? prevRow : null;
    const row: MonthlySummaryRow = {
      month,
      frozen: isMonthFrozen(month, todayIso),
      spending,
      spendingDelta: computeDelta(spending, adjacentPrev ? adjacentPrev.spending : null),
      income,
      incomeDelta: computeDelta(income, adjacentPrev ? adjacentPrev.income : null),
      likePollingCosts,
      likePollingCostsDelta: computeDelta(likePollingCosts, adjacentPrev ? adjacentPrev.likePollingCosts : null),
      likePollingRevenue,
      likePollingProfit,
      likePollingProfitDelta: computeDelta(likePollingProfit, adjacentPrev ? adjacentPrev.likePollingProfit : null),
      reportsSold: b?.reportsSold ?? 0,
      adsSold: b?.adsSold ?? 0,
      pocketBotsSold: b?.pocketBotsSold ?? emptyLikePollingSaleUnits().pocketBots,
      portfolioEnd: pSlice.endValue,
      portfolioChangePct: pSlice.changePct,
      visitors,
      visitorsDelta: computeDelta(visitors, adjacentPrev ? adjacentPrev.visitors : null),
      topCategories,
    };
    rows.push(row);
    prevRow = row;
  }

  return rows.reverse(); // newest first
}
