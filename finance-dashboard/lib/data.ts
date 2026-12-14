import "server-only";
import { getServerSupabase, isSupabaseConfigured } from "@/lib/db/server";
import { isLiability, MERRILL_SWEEP, refineCategory } from "@/lib/categorize";
import { internalTransferIds } from "@/lib/transfers";
import { vacationIds } from "@/lib/vacation";
import { LIKE_POLLING_CATEGORY, LIKE_POLLING_REVENUE_CATEGORY, likePollingRevenueSource, likePollingSummary, likePollingVendor, type LikePollingSummary } from "@/lib/like-polling";
import { BR_FOREIGN_INVESTMENT_RATE, TAX_ACCOUNT_EXTERNAL_ID, irpfFilingYear } from "@/lib/br-tax";
import { fmtUsd } from "@/lib/format";
import { GEMINI_READING_EXTERNAL_ID, emptyGeminiCredit, loadGeminiCredit, type GeminiCredit, type GeminiReading } from "@/lib/gemini-credit";
import { emptyInsights, loadCompanyInsights, type CompanyInsights } from "@/lib/company-insights";
import type { Account, Transaction } from "@/lib/types";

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

export interface PortfolioPoint {
  date: string;
  Value: number;
}

export interface DashboardData {
  configured: boolean;
  error: string | null;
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
  };
  allocation: CategoryPoint[];
  portfolioSeries: PortfolioPoint[];
  snapshotsReady: boolean;
  categories: { d30: CategoryPoint[]; d90: CategoryPoint[]; m12: CategoryPoint[] };
  likePolling: LikePollingSummary;
  geminiCredit: GeminiCredit;
  insights: CompanyInsights;
  lastUpdated: string | null;
}

const PAGE = 1000; // PostgREST caps responses at 1,000 rows

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}


function emptyData(configured: boolean, error: string | null): DashboardData {
  return {
    configured,
    error,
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
    },
    allocation: [],
    portfolioSeries: [],
    snapshotsReady: false,
    categories: { d30: [], d90: [], m12: [] },
    likePolling: { total: 0, since: null, today: isoDay(new Date()), vendors: [], thisMonth: [], daily: [], revenue: 0, months: [], plan: { basis: "", vendors: [], months: [] }, units: { reports: 0, ads: 0 }, cash: null },
    geminiCredit: emptyGeminiCredit(),
    insights: emptyInsights(),
    lastUpdated: null,
  };
}

type LoadedTransaction = Transaction & { external_id: string | null; channel: string | null; descriptor: string | null; locked: boolean | null };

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
        "id, account_id, date, payee, amount, category, type, external_id, pending:raw_data->pending, channel:raw_data->>payment_channel, descriptor:raw_data->>name, locked:raw_data->category_locked",
      )
      .gte("date", since)
      .order("date", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as LoadedTransaction[]).map((t) => ({ ...t, amount: Number(t.amount), pending: t.pending === true })));
    if (!data || data.length < PAGE) break;
  }
  return dropStalePending(out);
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

function categoryTotals(txs: Transaction[], since: string, flows: Map<string, Flow>): CategoryPoint[] {
  const totals = new Map<string, { value: number; items: CategoryItem[] }>();
  for (const t of txs) {
    const f = flows.get(t.id);
    // Like Polling costs are the business's, shown in its own section rather than your spending.
    if (!f || f.burn === 0 || t.date < since || t.category === LIKE_POLLING_CATEGORY) continue;
    const c = t.category || "Uncategorized";
    const e = totals.get(c) ?? { value: 0, items: [] };
    e.value += f.burn;
    e.items.push({ date: t.date, payee: t.payee ?? "", amount: f.burn });
    totals.set(c, e);
  }
  return Array.from(totals, ([name, e]) => ({
    name,
    value: Math.round(e.value * 100) / 100,
    count: e.items.length,
    items: e.items.sort((a, b) => b.amount - a.amount).slice(0, 5),
  }))
    .filter((p) => p.value > 0)
    .sort((a, b) => b.value - a.value);
}

export async function getDashboardData(): Promise<DashboardData> {
  if (!isSupabaseConfigured()) return emptyData(false, null);

  const today = new Date();
  const start12 = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 11, 1));
  const since12 = isoDay(start12);

  let accounts: Account[];
  let transactions: Transaction[];
  let statementIds = new Set<string>();
  const likePollingVendors = new Map<string, string>();
  let geminiReading: GeminiReading | null = null;
  // Like Polling's own accounts (Gumroad sales, PayPal): shown in its section, not in your totals.
  let businessIds = new Set<string>();
  try {
    const [accRes, txs] = await Promise.all([
      getServerSupabase().from("accounts").select("id, name, type, institution, balance, currency, updated_at, external_id").order("balance", { ascending: false }),
      loadTransactions(since12),
    ]);
    if (accRes.error) throw new Error(accRes.error.message);
    accounts = ((accRes.data ?? []) as Account[]).map((a) => ({ ...a, balance: Number(a.balance) }));
    // Not money you hold: only feeds the Gemini credit box.
    const reading = accounts.find((a) => a.external_id === GEMINI_READING_EXTERNAL_ID);
    if (reading) geminiReading = { eur: reading.balance, at: reading.updated_at };
    accounts = accounts.filter((a) => a.external_id !== GEMINI_READING_EXTERNAL_ID);
    businessIds = new Set(accounts.filter((a) => /paypal|gumroad/i.test(`${a.institution ?? ""} ${a.name}`)).map((a) => a.id));
    // In-person purchases abroad become Vacation, unless you picked a category for that transaction yourself.
    const rawInternal = internalTransferIds(txs);
    const vacation = vacationIds(txs, rawInternal);
    // Totals copied from a brokerage statement for the period before the CSV history (external_id "stmt:...").
    statementIds = new Set(txs.filter((t) => t.external_id?.startsWith("stmt:")).map((t) => t.id));
    transactions = txs.map((lt) => {
      const t: Transaction = { id: lt.id, account_id: lt.account_id, date: lt.date, payee: lt.payee, amount: lt.amount, category: lt.category, type: lt.type, pending: lt.pending };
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

  let assets = 0;
  let liabilities = 0;
  let checking = 0;
  let cardOwed = 0;
  let estimatedTaxes = 0;
  let portfolio = 0;
  const buckets = new Map<string, number>();
  let businessCash = 0;
  let hasBusinessCash = false;
  for (const a of accounts) {
    if (businessIds.has(a.id)) {
      if (/paypal/i.test(`${a.institution ?? ""} ${a.name}`)) {
        businessCash += a.balance;
        hasBusinessCash = true;
      }
      continue;
    }
    if (isLiability(a.type) || a.balance < 0) {
      liabilities += Math.abs(a.balance);
      if (a.type === "credit") cardOwed += Math.abs(a.balance);
      else estimatedTaxes += Math.abs(a.balance);
      continue;
    }
    assets += a.balance;
    if (a.type === "cash") checking += a.balance;
    if (a.type === "investment") portfolio += a.balance;
    const bucket = a.type === "investment" ? "Investments" : a.type === "cash" ? "Cash" : "Other";
    buckets.set(bucket, (buckets.get(bucket) ?? 0) + a.balance);
  }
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

  const since30 = isoDay(new Date(today.getTime() - 30 * 864e5));
  const since90 = isoDay(new Date(today.getTime() - 90 * 864e5));
  const lastUpdated = accounts.reduce<string | null>((max, a) => (!max || a.updated_at > max ? a.updated_at : max), null);

  const [geminiCredit, insights] = await Promise.all([
    loadGeminiCredit(
      transactions
        .filter((t) => t.amount < 0 && likePollingVendors.get(t.id)?.startsWith("Google Cloud"))
        .map((t) => ({ date: t.date, amount: -t.amount })),
      geminiReading,
    ),
    loadCompanyInsights(today),
  ]);
  return {
    configured: true,
    error: null,
    accounts: accounts.filter((a) => a.external_id !== "gumroad:sales"),
    transactions,
    kpis: {
      checking,
      cardOwed,
      cardPending,
      estimatedTaxes,
      moneyToSpend: checking - cardOwed - estimatedTaxes,
      cardSpentSincePayment,
      lastCardPayment,
      netWorth: assets - liabilities + estimatedTaxes,
      portfolio,
      portfolioStart: startPoint?.Value ?? null,
      portfolioStartDate: startPoint?.date ?? null,
      portfolioChangePct,
      portfolioChangeExWithdrawalsPct,
    },
    allocation,
    portfolioSeries,
    snapshotsReady: snaps.ok,
    categories: {
      d30: categoryTotals(transactions, since30, flows),
      d90: categoryTotals(transactions, since90, flows),
      m12: categoryTotals(transactions, since12, flows),
    },
    likePolling: { ...likePollingSummary(transactions, likePollingVendors, todayIso), cash: hasBusinessCash ? businessCash : null },
    geminiCredit,
    insights,
    lastUpdated,
  };
}
