import "server-only";
import { getServerSupabase, isSupabaseConfigured } from "@/lib/db/server";
import { isLiability, MERRILL_SWEEP, refineCategory } from "@/lib/categorize";
import { internalTransferIds } from "@/lib/transfers";
import { vacationIds } from "@/lib/vacation";
import { CANCELED, LIKE_POLLING_CATEGORY, LIKE_POLLING_REVENUE_CATEGORY, emptyLikePollingSaleUnits, likePollingRevenueSource, likePollingSummary, likePollingVendor, type LikePollingSummary } from "@/lib/like-polling";
import { evaluateCfoFlags, fraudReviewKey, type CfoFlagReport, type FlagTransaction } from "@/lib/cfo-flags";
import { loadFraudReviews } from "@/lib/fraud-reviews";
import { BR_FOREIGN_INVESTMENT_RATE, TAX_ACCOUNT_EXTERNAL_ID, irpfFilingYear } from "@/lib/br-tax";
import { fmtUsd } from "@/lib/format";
import { GEMINI_READING_EXTERNAL_ID, emptyGeminiCredit, loadGeminiCredit, type GeminiCredit, type GeminiReading } from "@/lib/gemini-credit";
import { emptyInsights, loadCompanyInsights, type CompanyInsights } from "@/lib/company-insights";
import {
  buildMonthlySummaries,
  categoryTotalsForMonth,
  compareCategories,
  computeDelta,
  currentMonthKey,
  isMonthFrozen,
  listAvailableMonths,
  monthFullLabel,
  monthRangeLabel,
  portfolioForMonth,
  prevMonthKey,
  resolveSelectedMonth,
  type CategoryComparisonPoint,
  type CategoryItem,
  type CategoryPoint,
  type MonthDelta,
  type MonthlySummaryRow,
  type PortfolioMonthSlice,
  type PortfolioPoint,
} from "@/lib/monthly";
import type { Account, Transaction } from "@/lib/types";

export type {
  CategoryComparisonPoint,
  CategoryItem,
  CategoryPoint,
  MonthDelta,
  MonthlySummaryRow,
  PortfolioMonthSlice,
  PortfolioPoint,
};

export interface SelectedMonthMeta {
  selected: string;
  current: string;
  frozen: boolean;
  available: string[];
  prev: string | null;
  rangeLabel: string;
  fullLabel: string;
}

export interface DashboardData {
  configured: boolean;
  error: string | null;
  month: SelectedMonthMeta;
  accounts: Account[];
  transactions: Transaction[];
  kpis: {
    checking: number;
    cardOwed: number;
    cardPending: number;
    estimatedTaxes: number;
    moneyToSpend: number;
    cardSpentSincePayment: number;
    lastCardPayment: string | null;
    netWorth: number;
    portfolio: number;
    portfolioStart: number | null;
    portfolioStartDate: string | null;
    portfolioChangePct: number | null;
    portfolioChangeExWithdrawalsPct: number | null;
    monthSpending: number;
    monthSpendingDelta: MonthDelta;
    monthPortfolioEnd: number | null;
    monthPortfolioChange: number | null;
    monthPortfolioChangePct: number | null;
  };
  allocation: CategoryPoint[];
  portfolioSeries: PortfolioPoint[];
  portfolioMonth: PortfolioMonthSlice;
  snapshotsReady: boolean;
  categories: {
    current: CategoryComparisonPoint[];
    total: number;
    totalDelta: MonthDelta;
    prevMonth: string | null;
  };
  monthlyComparison: MonthlySummaryRow[];
  likePolling: LikePollingSummary;
  geminiCredit: GeminiCredit;
  cfoFlags: CfoFlagReport | null;
  insights: CompanyInsights;
  lastUpdated: string | null;
}

const PAGE = 1000; // PostgREST caps responses at 1,000 rows

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

const EMPTY_DELTA: MonthDelta = { previous: null, diff: null, pct: null };

function emptyData(configured: boolean, error: string | null): DashboardData {
  const todayIso = isoDay(new Date());
  const cur = currentMonthKey(todayIso);
  return {
    configured,
    error,
    month: {
      selected: cur,
      current: cur,
      frozen: false,
      available: [cur],
      prev: null,
      rangeLabel: monthRangeLabel(cur, todayIso),
      fullLabel: monthFullLabel(cur),
    },
    accounts: [],
    transactions: [],
    kpis: {
      checking: 0,
      cardOwed: 0,
      cardPending: 0,
      estimatedTaxes: 0,
      moneyToSpend: 0,
      cardSpentSincePayment: 0,
      lastCardPayment: null,
      netWorth: 0,
      portfolio: 0,
      portfolioStart: null,
      portfolioStartDate: null,
      portfolioChangePct: null,
      portfolioChangeExWithdrawalsPct: null,
      monthSpending: 0,
      monthSpendingDelta: EMPTY_DELTA,
      monthPortfolioEnd: null,
      monthPortfolioChange: null,
      monthPortfolioChangePct: null,
    },
    allocation: [],
    portfolioSeries: [],
    portfolioMonth: {
      month: cur,
      startValue: null,
      startDate: null,
      endValue: null,
      endDate: null,
      change: null,
      changePct: null,
      points: [],
    },
    snapshotsReady: false,
    categories: { current: [], total: 0, totalDelta: EMPTY_DELTA, prevMonth: null },
    monthlyComparison: [],
    likePolling: {
      total: 0,
      since: null,
      today: todayIso,
      vendors: [],
      thisMonth: [],
      daily: [],
      revenue: 0,
      months: [],
      plan: { basis: "", vendors: [], months: [] },
      units: emptyLikePollingSaleUnits(),
      cash: null,
      monthView: {
        month: cur,
        frozen: false,
        costs: 0,
        revenue: 0,
        profit: 0,
        prevMonth: null,
        prevCosts: null,
        prevRevenue: null,
        prevProfit: null,
        units: emptyLikePollingSaleUnits(),
        vendors: [],
        daily: [],
      },
    },
    geminiCredit: emptyGeminiCredit(),
    cfoFlags: null,
    insights: emptyInsights(false, null, cur),
    lastUpdated: null,
  };
}

type LoadedTransaction = Transaction & { external_id: string | null; gumroad_product: string | null; gumroad_variants: unknown; gumroad_variants_and_quantity: string | null; pending_id: string | null; channel: string | null; descriptor: string | null; locked: boolean | null; authorized_at: string | null; posted_at: string | null };

// Plaid sometimes posts a charge under a new pending id, leaving the old pending row behind.
// Drop a pending row when a posted one on the same account, same amount, 1 day before to 7 days after exists.
function dropStalePending<T extends Transaction>(txs: T[]): T[] {
  const posted = txs.filter((t) => !t.pending);
  const used = new Set<string>();
  const stale = new Set<string>();
  for (const p of txs.filter((t) => t.pending)) {
    const pd = Date.parse(p.date);
    const match = posted.find(
      (t) => !used.has(t.id) && t.account_id === p.account_id && t.amount === p.amount && Date.parse(t.date) - pd >= -864e5 && Date.parse(t.date) - pd <= 7 * 864e5,
    );
    if (match) {
      used.add(match.id);
      stale.add(p.id);
    }
  }
  return stale.size ? txs.filter((t) => !stale.has(t.id)) : txs;
}

async function loadTransactions(since: string): Promise<LoadedTransaction[]> {
  const db = getServerSupabase();
  const out: LoadedTransaction[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("transactions")
      .select(
        "id, account_id, date, payee, amount, category, type, external_id, gumroad_product:raw_data->>product, gumroad_variants:raw_data->variants, gumroad_variants_and_quantity:raw_data->>variants_and_quantity, pending:raw_data->pending, pending_id:raw_data->>pending_transaction_id, channel:raw_data->>payment_channel, descriptor:raw_data->>name, locked:raw_data->category_locked, authorized_at:raw_data->>authorized_datetime, posted_at:raw_data->>datetime",
      )
      .gte("date", since)
      .order("date", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as LoadedTransaction[]).map((t) => ({ ...t, amount: Number(t.amount), pending: t.pending === true })));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

type Flow = { income: number; burn: number };

const isCardPayment = (t: Transaction) =>
  t.amount > 0 && (t.category === "Transfer" || t.category === "Loan payments" || /\bpayment\b/i.test(t.payee ?? ""));

async function loadSnapshots(accountIds: string[]): Promise<{ rows: Array<{ account_id: string; date: string; balance: number }>; ok: boolean }> {
  if (accountIds.length === 0) return { rows: [], ok: true };
  const rows: Array<{ account_id: string; date: string; balance: number }> = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await getServerSupabase()
      .from("balance_snapshots")
      .select("account_id, date, balance")
      .in("account_id", accountIds)
      .order("date", { ascending: true })
      .order("account_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) return { rows: [], ok: false };
    rows.push(...(data ?? []).map((r) => ({ account_id: r.account_id as string, date: r.date as string, balance: Number(r.balance) })));
    if (!data || data.length < PAGE) return { rows, ok: true };
  }
}

// How a transaction moves income/spending. Transfers between your accounts and securities trades move
// neither; credit-card refunds reduce spending; negative investment income (e.g. accrued bond interest
// paid on purchase) reduces income.
function flowOf(t: Transaction, accountType: Map<string, string>, internal: Set<string>, investmentHistoryStart: string | null): Flow | null {
  // "Own accounts": money moved to one of your untracked accounts (e.g. a Portuguese bank) — neither spent nor earned.
  if (internal.has(t.id) || t.category === "Trades" || t.category === "Own accounts" || MERRILL_SWEEP.test(t.payee ?? "")) return null;
  const type = (t.account_id && accountType.get(t.account_id)) || "";
  if (t.amount >= 0) {
    if (isLiability(type)) {
      // Card payments whose other side isn't tracked are still transfers, not refunds.
      if (isCardPayment(t)) return null;
      return { income: 0, burn: -t.amount };
    }
    // Brokerage → bank transfers from before the brokerage history begins have no counterpart to pair with.
    if (type !== "investment" && t.category === "Investments" && investmentHistoryStart && t.date < investmentHistoryStart) return null;
    return { income: t.amount, burn: 0 };
  }
  if (t.category === "Income") return { income: t.amount, burn: 0 };
  return { income: 0, burn: -t.amount };
}

export interface AccountBalanceTotals {
  assets: number;
  liabilities: number;
  checking: number;
  cardOwed: number;
  estimatedTaxes: number;
  portfolio: number;
  buckets: Map<string, number>;
  businessCash: number;
  hasBusinessCash: boolean;
}

export function summarizeAccountBalances(accounts: Account[], businessIds: Set<string>): AccountBalanceTotals {
  const totals: AccountBalanceTotals = {
    assets: 0,
    liabilities: 0,
    checking: 0,
    cardOwed: 0,
    estimatedTaxes: 0,
    portfolio: 0,
    buckets: new Map<string, number>(),
    businessCash: 0,
    hasBusinessCash: false,
  };
  for (const a of accounts) {
    if (businessIds.has(a.id)) {
      if (/paypal/i.test(`${a.institution ?? ""} ${a.name}`)) {
        totals.businessCash += a.balance;
        totals.hasBusinessCash = true;
      }
      continue;
    }
    if (isLiability(a.type) || a.balance < 0) {
      totals.liabilities += Math.abs(a.balance);
      if (a.external_id === TAX_ACCOUNT_EXTERNAL_ID) totals.estimatedTaxes += Math.abs(a.balance);
      else if (a.type === "credit") totals.cardOwed += Math.abs(a.balance);
      continue;
    }
    totals.assets += a.balance;
    if (a.type === "cash") totals.checking += a.balance;
    if (a.type === "investment") totals.portfolio += a.balance;
    const bucket = a.type === "investment" ? "Investments" : a.type === "cash" ? "Cash" : "Other";
    totals.buckets.set(bucket, (totals.buckets.get(bucket) ?? 0) + a.balance);
  }
  return totals;
}

export async function getDashboardData(requestedMonth?: string | null): Promise<DashboardData> {
  if (!isSupabaseConfigured()) return emptyData(false, null);

  const today = new Date();
  const start12 = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));
  const since12 = isoDay(start12);
  const since18 = isoDay(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 17, 1)));

  let accounts: Account[];
  let transactions: Transaction[];
  let radarRows: LoadedTransaction[];
  let bofaSync: string | null = null;
  let statementIds = new Set<string>();
  const likePollingVendors = new Map<string, string>();
  let geminiReading: GeminiReading | null = null;
  // Like Polling's own accounts (Gumroad sales, PayPal): shown in its section, not in your totals.
  let businessIds = new Set<string>();
  try {
    const [accRes, loaded] = await Promise.all([
      getServerSupabase().from("accounts")
        .select("id, name, type, institution, balance, currency, updated_at, external_id, plaid_items(updated_at, cursor)")
        .order("balance", { ascending: false }),
      loadTransactions(since18),
    ]);
    if (accRes.error) throw new Error(accRes.error.message);
    const accountRows = (accRes.data ?? []) as unknown as Array<Account & {
      plaid_items: { updated_at: string; cursor: string | null } | null;
    }>;
    accounts = accountRows.map(({ plaid_items: item, ...a }) => {
      const institution = a.institution ?? "";
      const syncedAt = item?.cursor ? item.updated_at : null;
      if (/bank of america|\bbofa\b/i.test(institution) && syncedAt && (!bofaSync || Date.parse(syncedAt) < Date.parse(bofaSync))) {
        bofaSync = syncedAt;
      }
      return { ...a, balance: Number(a.balance) };
    });
    // Not money you hold: only feeds the Gemini credit box.
    const reading = accounts.find((a) => a.external_id === GEMINI_READING_EXTERNAL_ID);
    if (reading) geminiReading = { eur: reading.balance, at: reading.updated_at };
    accounts = accounts.filter((a) => a.external_id !== GEMINI_READING_EXTERNAL_ID);
    businessIds = new Set(accounts.filter((a) => /paypal|gumroad/i.test(`${a.institution ?? ""} ${a.name}`)).map((a) => a.id));
    radarRows = loaded;
    const txs = dropStalePending(loaded.filter((t) => t.date >= since12));
    // In-person purchases abroad become Vacation, unless you picked a category for that transaction yourself.
    const rawInternal = internalTransferIds(txs);
    const vacation = vacationIds(txs, rawInternal);
    // Totals copied from a brokerage statement for the period before the CSV history (external_id "stmt:...").
    statementIds = new Set(txs.filter((t) => t.external_id?.startsWith("stmt:")).map((t) => t.id));
    transactions = txs.map((lt) => {
      const t: Transaction = { id: lt.id, account_id: lt.account_id, date: lt.date, payee: lt.payee, amount: lt.amount, category: lt.category, type: lt.type, pending: lt.pending, gumroad: { product: lt.gumroad_product, variants: lt.gumroad_variants, variants_and_quantity: lt.gumroad_variants_and_quantity } };
      const vendor = likePollingVendor(lt.payee, lt.descriptor);
      if (vendor) likePollingVendors.set(t.id, vendor);
      if (lt.locked === true) return t;
      if (t.account_id && businessIds.has(t.account_id) && !rawInternal.has(t.id) && t.category !== "Transfer") {
        if (t.amount > 0) return { ...t, category: LIKE_POLLING_REVENUE_CATEGORY };
        likePollingVendors.set(t.id, vendor ?? t.payee ?? "PayPal");
        return { ...t, category: LIKE_POLLING_CATEGORY };
      }
      // Like Polling running costs (Devin, Google Cloud, ...) get their own category.
      if (vendor && t.amount < 0) return { ...t, category: LIKE_POLLING_CATEGORY };
      if (t.amount > 0 && likePollingRevenueSource(lt.payee, lt.descriptor)) return { ...t, category: LIKE_POLLING_REVENUE_CATEGORY };
      return vacation.has(t.id) ? { ...t, category: "Vacation" } : { ...t, category: refineCategory(lt.payee, lt.descriptor, t.category) };
    });
  } catch (err) {
    return emptyData(true, err instanceof Error ? err.message : String(err));
  }


  const todayIso = isoDay(today);
  const accountType = new Map(accounts.map((a) => [a.id, a.type]));
  const investmentIds = new Set(accounts.filter((a) => a.type === "investment").map((a) => a.id));
  const earliestInvestmentDate = (txs: Transaction[]) =>
    txs.reduce<string | null>((min, t) => (t.account_id && investmentIds.has(t.account_id) && (!min || t.date < min) ? t.date : min), null);
  // Statement totals have no individual transfers to pair with, so pairing starts with the CSV rows.
  const investmentHistoryStart = earliestInvestmentDate(transactions.filter((t) => !statementIds.has(t.id)));
  const snaps = await loadSnapshots(Array.from(investmentIds));
  // Income accrues from the day money arrived (first balance snapshot), even before the first payout.
  const incomeHistoryStart = [earliestInvestmentDate(transactions), snaps.rows[0]?.date ?? null]
    .filter((d): d is string => !!d)
    .sort()[0] ?? null;
  const internal = internalTransferIds(transactions);
  const flows = new Map<string, Flow>();
  for (const t of transactions) {
    const f = flowOf(t, accountType, internal, investmentHistoryStart);
    if (f) flows.set(t.id, f);
  }

  // Brazil taxes foreign investment income at 15% a year (Law 14.754/2023), declared the following May.
  // Estimate: investment income received so far in the tax year, projected to Dec 31 at the same daily pace.
  const taxYear = irpfFilingYear(today) - 1;
  const taxYearEnd = `${taxYear}-12-31`;
  const incomeFrom = [`${taxYear}-01-01`, incomeHistoryStart ?? todayIso].sort()[1];
  const yearIncome = transactions
    .filter((t) => t.account_id && investmentIds.has(t.account_id) && t.date.startsWith(`${taxYear}-`))
    .map((t) => flows.get(t.id)?.income ?? 0);
  // Negative income (accrued interest paid when buying bonds) is a one-off, so it is subtracted but not projected.
  const recurringIncome = yearIncome.filter((v) => v > 0).reduce((s, v) => s + v, 0);
  const oneOffIncome = yearIncome.filter((v) => v < 0).reduce((s, v) => s + v, 0);
  const investmentIncome = recurringIncome + oneOffIncome;
  const dayCount = (from: string, to: string) => Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1);
  const projectedIncome =
    todayIso >= taxYearEnd
      ? investmentIncome
      : (recurringIncome * dayCount(incomeFrom, taxYearEnd)) / dayCount(incomeFrom, todayIso) + oneOffIncome;
  const taxEstimate = Math.round(projectedIncome * BR_FOREIGN_INVESTMENT_RATE);
  accounts = accounts.map((a) =>
    a.external_id === TAX_ACCOUNT_EXTERNAL_ID
      ? {
          ...a,
          balance: -taxEstimate,
          institution: `15% of ${fmtUsd(projectedIncome)} ${taxYear} investment income (${fmtUsd(investmentIncome)} so far${todayIso >= taxYearEnd ? "" : ", rest projected"})`,
        }
      : a,
  );

  const balanceTotals = summarizeAccountBalances(accounts, businessIds);
  const { assets, checking, estimatedTaxes, portfolio, businessCash, hasBusinessCash } = balanceTotals;
  let { liabilities, cardOwed } = balanceTotals;
  const buckets = balanceTotals.buckets;
  const allocation = Array.from(buckets, ([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);

  // Card: amount owed comes from the bank; spending is everything charged since the last payment.
  const creditIds = new Set(accounts.filter((a) => a.type === "credit").map((a) => a.id));
  const cardTx = transactions.filter((t) => t.account_id && creditIds.has(t.account_id));
  // The bank's card balance only has posted charges; add pending ones so owed matches spending.
  const cardPending = Math.round(-cardTx.filter((t) => t.pending).reduce((s, t) => s + t.amount, 0) * 100) / 100;
  cardOwed += cardPending;
  liabilities += cardPending;
  const lastCardPayment = cardTx.filter(isCardPayment).reduce<string | null>((max, t) => (!max || t.date > max ? t.date : max), null);
  const cardSpentSincePayment = cardTx
    .filter((t) => !lastCardPayment || t.date > lastCardPayment)
    .reduce((sum, t) => sum + (flows.get(t.id)?.burn ?? 0), 0);

  // Portfolio history: carry each investment account's last known balance forward day by day.
  const lastKnown = new Map<string, number>();
  const portfolioSeries: PortfolioPoint[] = [];
  for (const r of snaps.rows) {
    lastKnown.set(r.account_id, r.balance);
    const value = Math.round(Array.from(lastKnown.values()).reduce((s, v) => s + v, 0) * 100) / 100;
    const last = portfolioSeries[portfolioSeries.length - 1];
    if (last?.date === r.date) last.Value = value;
    else portfolioSeries.push({ date: r.date, Value: value });
  }
  const current = Math.round(portfolio * 100) / 100;
  const tail = portfolioSeries[portfolioSeries.length - 1];
  if (investmentIds.size > 0 && (!tail || tail.Value !== current)) {
    if (tail?.date === todayIso) tail.Value = current;
    else portfolioSeries.push({ date: todayIso, Value: current });
  }
  const startPoint = portfolioSeries[0] ?? null;
  // Withdrawals to your own accounts lower the balance without being a loss; add them back for the return.
  const netTransfers = startPoint
    ? transactions
        .filter((t) => t.account_id && investmentIds.has(t.account_id) && t.category === "Transfer" && t.date > startPoint.date)
        .reduce((s, t) => s + t.amount, 0)
    : 0;
  const portfolioChangePct = startPoint && startPoint.Value > 0 ? (current - startPoint.Value) / startPoint.Value : null;
  const portfolioChangeExWithdrawalsPct =
    startPoint && startPoint.Value > 0 && netTransfers !== 0 ? (current - startPoint.Value - netTransfers) / startPoint.Value : null;

  const availableMonths = listAvailableMonths(
    transactions.map((t) => t.date),
    portfolioSeries.filter((p) => p.date >= since12).map((p) => p.date),
    todayIso,
    12,
  );
  const selectedMonth = resolveSelectedMonth(requestedMonth, availableMonths, todayIso);
  const prevMonthCandidate = prevMonthKey(selectedMonth);
  const prevMonth = availableMonths.includes(prevMonthCandidate) ? prevMonthCandidate : null;
  const frozen = isMonthFrozen(selectedMonth, todayIso);

  const curCategoriesRaw = categoryTotalsForMonth(transactions, selectedMonth, flows);
  const prevCategoriesRaw = prevMonth ? categoryTotalsForMonth(transactions, prevMonth, flows) : null;
  const curCategories = compareCategories(curCategoriesRaw, prevCategoriesRaw);
  const monthSpending = Math.round(curCategoriesRaw.reduce((s, c) => s + c.value, 0) * 100) / 100;
  const prevMonthSpending = prevCategoriesRaw
    ? Math.round(prevCategoriesRaw.reduce((s, c) => s + c.value, 0) * 100) / 100
    : null;
  const monthSpendingDelta = computeDelta(monthSpending, prevMonthSpending);
  const portfolioMonth = portfolioForMonth(portfolioSeries, selectedMonth);
  const monthTransactions = transactions.filter((t) => t.date.slice(0, 7) === selectedMonth);

  const lastUpdated = accounts.reduce<string | null>((max, a) => (!max || a.updated_at > max ? a.updated_at : max), null);

  const [geminiCredit, insights, reviews] = await Promise.all([
    loadGeminiCredit(
      transactions
        .filter((t) => t.amount < 0 && likePollingVendors.get(t.id)?.startsWith("Google Cloud"))
        .map((t) => ({ date: t.date, amount: -t.amount })),
      geminiReading,
    ),
    loadCompanyInsights(today, selectedMonth),
    loadFraudReviews(),
  ]);

  const visitorsByMonth = new Map<string, number>(
    Object.entries(insights.visitorsByMonth).map(([m, v]) => [m, v]),
  );
  const monthlyComparison = buildMonthlySummaries({
    months: availableMonths,
    todayIso,
    transactions,
    flows,
    portfolioSeries,
    visitorsByMonth,
  });

  const moneyToSpend = checking - cardOwed - estimatedTaxes;
  const historyStarts = new Map<string, string>();
  const accountNames = new Map(accounts.map((a) => [a.id, a.name]));
  const replacedPending = new Set(radarRows.filter((t) => !t.pending && t.pending_id).map((t) => t.pending_id));
  const radarTransactions: FlagTransaction[] = [];
  for (const t of radarRows) {
    if (!t.account_id || t.date > todayIso || t.external_id?.startsWith("stmt:")) continue;
    const credit = creditIds.has(t.account_id);
    const cardChannel = t.channel === "in store" || t.channel === "online";
    const debit = !businessIds.has(t.account_id) && accountType.get(t.account_id) === "cash" && cardChannel;
    if (!credit && !debit) continue;
    if (!t.pending) {
      const oldest = historyStarts.get(t.account_id);
      if (!oldest || t.date < oldest) historyStarts.set(t.account_id, t.date);
    }
    if (t.amount >= 0 || (t.pending && t.external_id && replacedPending.has(t.external_id)) ||
      t.category === "Transfer" || t.category === "Own accounts") continue;
    radarTransactions.push({
      id: t.id, accountId: t.account_id, accountName: accountNames.get(t.account_id), date: t.date,
      at: [t.authorized_at, t.posted_at].find((value) => value?.slice(0, 10) === t.date),
      payee: t.payee, descriptor: t.descriptor, vendor: likePollingVendor(t.payee, t.descriptor) ?? undefined,
      category: t.category, spend: -t.amount, pending: t.pending, reviewKey: fraudReviewKey(t),
    });
  }
  const cfoFlags = evaluateCfoFlags({
    now: today,
    selectedMonth,
    historyStarts,
    transactions: radarTransactions,
    canceled: CANCELED,
    cardsAvailable: creditIds.size > 0 || radarTransactions.length > 0,
    reviews,
    geminiEur: geminiCredit.leftEur,
    geminiOut: geminiCredit.outOfCredit,
    bofaSync,
  });

  return {
    configured: true,
    error: null,
    month: {
      selected: selectedMonth,
      current: currentMonthKey(todayIso),
      frozen,
      available: availableMonths,
      prev: prevMonth,
      rangeLabel: monthRangeLabel(selectedMonth, todayIso),
      fullLabel: monthFullLabel(selectedMonth),
    },
    accounts: accounts.filter((a) => a.external_id !== "gumroad:sales"),
    transactions: monthTransactions,
    kpis: {
      checking,
      cardOwed,
      cardPending,
      estimatedTaxes,
      moneyToSpend,
      cardSpentSincePayment,
      lastCardPayment,
      netWorth: assets - liabilities + estimatedTaxes,
      portfolio,
      portfolioStart: startPoint?.Value ?? null,
      portfolioStartDate: startPoint?.date ?? null,
      portfolioChangePct,
      portfolioChangeExWithdrawalsPct,
      monthSpending,
      monthSpendingDelta,
      monthPortfolioEnd: portfolioMonth.endValue,
      monthPortfolioChange: portfolioMonth.change,
      monthPortfolioChangePct: portfolioMonth.changePct,
    },
    allocation,
    portfolioSeries,
    portfolioMonth,
    snapshotsReady: snaps.ok,
    categories: {
      current: curCategories,
      total: monthSpending,
      totalDelta: monthSpendingDelta,
      prevMonth,
    },
    monthlyComparison,
    likePolling: {
      ...likePollingSummary(transactions, likePollingVendors, todayIso, selectedMonth),
      cash: hasBusinessCash ? businessCash : null,
    },
    geminiCredit,
    cfoFlags,
    insights,
    lastUpdated,
  };
}
