import type { Transaction } from "@/lib/types";

export const LIKE_POLLING_CATEGORY = "Like Polling";
export const LIKE_POLLING_REVENUE_CATEGORY = "Like Polling revenue";

// Payouts from the stores that sell Like Polling reports and ad spots.
const REVENUE: Array<[RegExp, string]> = [
  [/gumroad/i, "Gumroad"],
  [/lemon\s*squeezy/i, "Lemon Squeezy"],
];

export function likePollingRevenueSource(payee: string | null, descriptor: string | null): string | null {
  const text = `${payee ?? ""} ${descriptor ?? ""}`;
  return REVENUE.find(([re]) => re.test(text))?.[1] ?? null;
}

// Vendors that bill for running likepolling.com, matched on the payee or the bank descriptor.
const VENDORS: Array<[RegExp, string]> = [
  [/cognition|devin/i, "Devin (Cognition)"],
  [/google\s*cloud|\bcloud\b.*google\.com|google.*\bcloud\b/i, "Google Cloud (Gemini + YouTube API keys)"],
  [/chrome support|chrome web store/i, "Chrome Web Store"],
  [/poke by interaction|poke\.com/i, "Poke"],
  [/vercel/i, "Vercel"],
  [/supabase/i, "Supabase"],
  [/github/i, "GitHub"],
  [/namecheap|godaddy|porkbun|cloudflare|squarespace domains/i, "Domain"],
];

export function likePollingVendor(payee: string | null, descriptor: string | null): string | null {
  if (payee?.trim().toLowerCase() === "poke") return "Poke";
  const text = `${payee ?? ""} ${descriptor ?? ""}`;
  return VENDORS.find(([re]) => re.test(text))?.[1] ?? null;
}

// Plans that bill every month even before their first charge shows up at the bank.
const FIXED_PLANS: Record<string, number> = { Supabase: 25 };
// Flat subscriptions the user confirmed; past top-ups shouldn't raise the plan.
const SUBSCRIPTIONS: Record<string, number> = { "Devin (Cognition)": 200 };
export const ONE_OFF = new Set(["Chrome Web Store", "Domain"]);
// Subscriptions Lucas canceled (vendor -> last day before the tripwire applies).
export const CANCELED: Record<string, string> = { Poke: "2026-12-14" };

export interface LikePollingPlan {
  basis: string; // the last full month the amounts come from (YYYY-MM)
  vendors: Array<{ name: string; monthly: number }>;
  months: Array<{ month: string; total: number }>; // the next 3 months, oldest first
}

const addMonths = (ym: string, n: number) => {
  const d = new Date(`${ym}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};

// Next 3 months: each vendor's bills from last month, or this month if higher (new plans), plus fixed plans not billed yet.
export function likePollingPlan(rows: Transaction[], vendorOf: Map<string, string>, today: string): LikePollingPlan {
  const basis = addMonths(today.slice(0, 7), -1);
  const now = today.slice(0, 7);
  const spent = new Map<string, Record<string, number>>();
  for (const t of rows) {
    const m = t.date.slice(0, 7);
    const name = vendorOf.get(t.id) ?? t.payee ?? "Other";
    if ((m !== basis && m !== now) || ONE_OFF.has(name) || name in CANCELED) continue;
    const v = spent.get(name) ?? spent.set(name, {}).get(name)!;
    v[m] = (v[m] ?? 0) - t.amount;
  }
  const last = new Map(Array.from(spent, ([name, v]) => [name, Math.max(v[basis] ?? 0, v[now] ?? 0)]));
  for (const [name, amount] of Object.entries(FIXED_PLANS)) last.set(name, Math.max(last.get(name) ?? 0, amount));
  for (const [name, amount] of Object.entries(SUBSCRIPTIONS)) last.set(name, amount);
  const vendors = Array.from(last, ([name, monthly]) => ({ name, monthly: Math.round(monthly * 100) / 100 }))
    .filter((v) => v.monthly > 0).sort((a, b) => b.monthly - a.monthly);
  const total = vendors.reduce((s, v) => s + v.monthly, 0);
  return { basis, vendors, months: [1, 2, 3].map((n) => ({ month: addMonths(today.slice(0, 7), n), total })) };
}

export interface PocketBotSaleUnits {
  carlos: number;
  arnold: number;
  alan: number;
  unknown: number;
}

export interface LikePollingSaleUnits {
  reports: number;
  ads: number;
  pocketBots: PocketBotSaleUnits;
  other: number;
}

export const emptyLikePollingSaleUnits = (): LikePollingSaleUnits => ({
  reports: 0,
  ads: 0,
  pocketBots: { carlos: 0, arnold: 0, alan: 0, unknown: 0 },
  other: 0,
});

function gumroadSaleText(payee: string | null, rawData?: unknown): { product: string; variants: string } {
  const raw = rawData && typeof rawData === "object" ? rawData as Record<string, unknown> : {};
  const rawVariants = raw.variants && typeof raw.variants === "object" && !Array.isArray(raw.variants)
    ? Object.values(raw.variants as Record<string, unknown>).filter((v): v is string => typeof v === "string").join(" ")
    : "";
  const variants = [rawVariants, typeof raw.variants_and_quantity === "string" ? raw.variants_and_quantity : ""]
    .filter(Boolean)
    .join(" ");
  const rawProduct = typeof raw.product === "string" ? raw.product : null;
  const product = (rawProduct ?? payee ?? "").replace(/^gumroad\s*·\s*/i, "");
  return { product, variants };
}

export function countGumroadSale(units: LikePollingSaleUnits, payee: string | null, rawData?: unknown): void {
  const { product, variants } = gumroadSaleText(payee, rawData);
  if (/ad spot/i.test(product)) {
    units.ads += 1;
    return;
  }
  if (/pocket bot/i.test(product)) {
    const editionText = `${variants} ${product}`;
    const edition = /\bcarlos\b/i.test(editionText) ? "carlos" : /\barnold\b/i.test(editionText) ? "arnold" : /\balan\b/i.test(editionText) ? "alan" : "unknown";
    units.pocketBots[edition] += 1;
    return;
  }
  if (/\breports?\b/i.test(product)) units.reports += 1;
  else units.other += 1;
}

export interface LikePollingMonthView {
  month: string;
  frozen: boolean;
  costs: number;
  revenue: number;
  profit: number;
  prevMonth: string | null;
  prevCosts: number | null;
  prevRevenue: number | null;
  prevProfit: number | null;
  units: LikePollingSaleUnits;
  vendors: Array<{ name: string; total: number; prevTotal: number | null }>;
  daily: Array<{ date: string; spent: number }>;
}

export interface LikePollingSummary {
  total: number;
  since: string | null;
  today: string;
  vendors: Array<{ name: string; total: number }>;
  thisMonth: Array<{ name: string; total: number }>; // costs by vendor in today's month
  daily: Array<{ date: string; spent: number }>;
  revenue: number;
  months: Array<{ month: string; costs: number; revenue: number }>; // newest first
  plan: LikePollingPlan;
  units: LikePollingSaleUnits; // Gumroad sales still standing (refunds are removed at sync)
  cash?: number | null; // Like Polling's PayPal balance, when connected
  monthView: LikePollingMonthView;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function likePollingMonthView(
  txs: Transaction[],
  vendorOf: Map<string, string>,
  month: string,
  today: string,
): LikePollingMonthView {
  const prev = addMonths(month, -1);
  const costRows = txs.filter((t) => t.category === LIKE_POLLING_CATEGORY);
  const revRows = txs.filter((t) => t.category === LIKE_POLLING_REVENUE_CATEGORY);

  const curVendors = new Map<string, number>();
  const prevVendors = new Map<string, number>();
  const daily = new Map<string, number>();
  let costs = 0;
  let prevCosts = 0;
  let hasPrev = false;

  for (const t of costRows) {
    const m = t.date.slice(0, 7);
    const spent = -t.amount;
    const name = vendorOf.get(t.id) ?? t.payee ?? "Other";
    if (m === month) {
      costs += spent;
      curVendors.set(name, (curVendors.get(name) ?? 0) + spent);
      daily.set(t.date, (daily.get(t.date) ?? 0) + spent);
    } else if (m === prev) {
      hasPrev = true;
      prevCosts += spent;
      prevVendors.set(name, (prevVendors.get(name) ?? 0) + spent);
    }
  }

  let revenue = 0;
  let prevRevenue = 0;
  const units = emptyLikePollingSaleUnits();
  for (const t of revRows) {
    const m = t.date.slice(0, 7);
    if (m === month) {
      revenue += t.amount;
      if (t.amount > 0 && /^gumroad · /i.test(t.payee ?? "")) countGumroadSale(units, t.payee, t.raw_data);
    } else if (m === prev) {
      hasPrev = true;
      prevRevenue += t.amount;
    }
  }

  const vendors = Array.from(curVendors, ([name, total]) => ({
    name,
    total: r2(total),
    prevTotal: hasPrev ? r2(prevVendors.get(name) ?? 0) : null,
  }))
    .filter((v) => v.total !== 0)
    .sort((a, b) => b.total - a.total);

  return {
    month,
    frozen: month < today.slice(0, 7),
    costs: r2(costs),
    revenue: r2(revenue),
    profit: r2(revenue - costs),
    prevMonth: hasPrev ? prev : null,
    prevCosts: hasPrev ? r2(prevCosts) : null,
    prevRevenue: hasPrev ? r2(prevRevenue) : null,
    prevProfit: hasPrev ? r2(prevRevenue - prevCosts) : null,
    units,
    vendors,
    daily: Array.from(daily, ([date, spent]) => ({ date, spent: r2(spent) })).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export function likePollingSummary(
  txs: Transaction[],
  vendorOf: Map<string, string>,
  today: string,
  selectedMonth?: string,
): LikePollingSummary {
  const rows = txs.filter((t) => t.category === LIKE_POLLING_CATEGORY).sort((a, b) => a.date.localeCompare(b.date));
  const vendors = new Map<string, number>();
  const thisMonth = new Map<string, number>();
  const daily = new Map<string, number>();
  for (const t of rows) {
    const spent = -t.amount; // refunds (positive amounts) reduce the total
    const name = vendorOf.get(t.id) ?? t.payee ?? "Other";
    vendors.set(name, (vendors.get(name) ?? 0) + spent);
    if (t.date.startsWith(today.slice(0, 7))) thisMonth.set(name, (thisMonth.get(name) ?? 0) + spent);
    daily.set(t.date, (daily.get(t.date) ?? 0) + spent);
  }
  const months = new Map<string, { costs: number; revenue: number }>();
  const monthOf = (k: string) => months.get(k) ?? months.set(k, { costs: 0, revenue: 0 }).get(k)!;
  for (const t of rows) monthOf(t.date.slice(0, 7)).costs += -t.amount;
  let revenue = 0;
  const units = emptyLikePollingSaleUnits();
  for (const t of txs.filter((t) => t.category === LIKE_POLLING_REVENUE_CATEGORY)) {
    revenue += t.amount;
    if (t.amount > 0 && /^gumroad · /i.test(t.payee ?? "")) countGumroadSale(units, t.payee, t.raw_data);
    monthOf(t.date.slice(0, 7)).revenue += t.amount;
  }
  const list = Array.from(vendors, ([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);
  const activeMonth = selectedMonth ?? today.slice(0, 7);
  return {
    total: list.reduce((s, v) => s + v.total, 0),
    since: rows[0]?.date ?? null,
    today,
    vendors: list,
    thisMonth: Array.from(thisMonth, ([name, total]) => ({ name, total: Math.round(total * 100) / 100 })),
    daily: Array.from(daily, ([date, spent]) => ({ date, spent: Math.round(spent * 100) / 100 })),
    revenue,
    months: Array.from(months, ([month, m]) => ({ month, ...m })).sort((a, b) => b.month.localeCompare(a.month)),
    plan: likePollingPlan(rows, vendorOf, today),
    units,
    monthView: likePollingMonthView(txs, vendorOf, activeMonth, today),
  };
}
