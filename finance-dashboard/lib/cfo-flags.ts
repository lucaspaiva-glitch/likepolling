export interface FlagTransaction {
  id: string;
  accountId: string | null;
  date: string;
  at?: string | null;
  payee: string | null;
  vendor?: string;
  scope: "personal" | "business";
  bucket: string;
  spend: number;
  pending?: boolean;
}

export type CfoFlag =
  | { kind: "canceled"; charge: FlagTransaction; vendor: string; since: string }
  | { kind: "repeat"; charges: FlagTransaction[] }
  | { kind: "spike"; scope: FlagTransaction["scope"]; bucket: string; total: number; average: number }
  | { kind: "unusual"; charge: FlagTransaction; large: boolean; newPayee: boolean; median: number | null }
  | { kind: "runway"; check: "cash" | "card" | "gemini"; value: number }
  | { kind: "gemini-out" }
  | { kind: "stale"; check: "bofa" | "merrill"; updatedAt: string; days: number };

export type FlagInput = "transactions" | "spending history" | "cash" | "card" | "gemini" | "bofa" | "merrill";

export interface CfoFlagReport {
  flags: CfoFlag[];
  unknown: FlagInput[];
}

interface Input {
  now: Date;
  selectedMonth: string;
  transactions: FlagTransaction[];
  historyStarts: ReadonlyMap<string, string>;
  canceled: Readonly<Record<string, string>>;
  moneyToSpend: number | null;
  cardOwed: number | null;
  geminiEur: number | null;
  geminiOut: boolean;
  bofaSync: string | null;
  merrillUpdate: string | null;
}

const DAY = 86_400_000;
const DEVIN_VENDOR = "Devin (Cognition)";
const cents = (value: number) => Math.round(value * 100);
const payeeKey = (payee: string | null) => (payee ?? "").trim().toLowerCase().replace(/\s+/g, " ");

function threeMonthsBefore(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m - 3, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 4, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

function chargeTime(charge: FlagTransaction) {
  const time = Date.parse(charge.at ?? "");
  return Number.isFinite(time) ? time : null;
}

function gap(a: FlagTransaction, b: FlagTransaction) {
  const left = chargeTime(a);
  const right = chargeTime(b);
  return left !== null && right !== null
    ? Math.abs(right - left)
    : Math.abs(Date.parse(b.date) - Date.parse(a.date));
}

export function latestMerrillUpdate(
  ...timestamps: Array<string | null | undefined>
): string | null {
  let latest: string | null = null;
  let latestTime = -Infinity;
  for (const timestamp of timestamps) {
    if (!timestamp) continue;
    const time = Date.parse(timestamp);
    if (Number.isFinite(time) && time > latestTime) {
      latest = timestamp;
      latestTime = time;
    }
  }
  return latest;
}

export function evaluateCfoFlags(input: Input): CfoFlagReport {
  const today = input.now.toISOString().slice(0, 10);
  const month = input.selectedMonth;
  const isCurrent = month === today.slice(0, 7);
  const baselineStart = threeMonthsBefore(`${month}-01`);
  const repeatStart = new Date(Date.parse(`${month}-01`) - 2 * DAY).toISOString().slice(0, 10);
  const flags: CfoFlag[] = [];
  const unknown: FlagInput[] = [];
  const starts = Array.from(input.historyStarts.values());
  if (!starts.some((start) => start.slice(0, 7) <= month)) unknown.push("transactions");
  let missingHistory = !starts.some((start) => start <= baselineStart);

  const rows = input.transactions.filter((t) => !t.pending && t.date <= today && t.date.slice(0, 7) <= month)
    .sort((a, b) => a.date.localeCompare(b.date)
      || (chargeTime(a) ?? 0) - (chargeTime(b) ?? 0) || a.id.localeCompare(b.id));
  const repeats = new Map<string, FlagTransaction[]>();
  const totals = new Map<string, { scope: FlagTransaction["scope"]; bucket: string; recent: number; prior: number; incomplete: boolean }>();
  const history = new Map<string, FlagTransaction[]>();
  for (const t of rows) {
    const inMonth = t.date.startsWith(month);
    const cost = cents(t.spend);
    const historyStart = t.accountId ? input.historyStarts.get(t.accountId) : undefined;
    if (t.date >= baselineStart) {
      const key = JSON.stringify([t.scope, t.bucket]);
      const total = totals.get(key) ?? { scope: t.scope, bucket: t.bucket, recent: 0, prior: 0, incomplete: false };
      if (!historyStart || historyStart > baselineStart) total.incomplete = true;
      if (inMonth) total.recent += cost;
      else total.prior += cost;
      totals.set(key, total);
    }
    if (cost <= 0) continue;

    const payee = payeeKey(t.payee);
    const since = t.vendor ? input.canceled[t.vendor] : undefined;
    if (inMonth && t.vendor && since && t.date > since) flags.push({ kind: "canceled", charge: t, vendor: t.vendor, since });
    const repeatPayee = t.vendor === DEVIN_VENDOR ? DEVIN_VENDOR : payee;
    if (repeatPayee && t.date >= repeatStart) {
      const key = JSON.stringify([repeatPayee, cost]);
      const group = repeats.get(key) ?? [];
      group.push(t);
      repeats.set(key, group);
    }

    const prior = history.get(payee) ?? [];
    if (inMonth) {
      const cutoff = threeMonthsBefore(t.date);
      const historyReady = historyStart !== undefined && historyStart <= cutoff;
      if (!historyReady) missingHistory = true;
      const recent = prior.filter((p) => p.date >= cutoff && p.date < t.date);
      const amounts = recent.filter((p) => p.accountId === t.accountId && p.scope === t.scope)
        .map((p) => cents(p.spend)).sort((a, b) => a - b);
      const n = amounts.length;
      const usual = n ? (amounts[Math.floor((n - 1) / 2)] + amounts[Math.floor(n / 2)]) / 2 : null;
      const large = cost > 30_000;
      const newPayee = !!payee && cost > 5_000 && recent.length === 0 && historyReady;
      const median = historyReady && usual !== null && cost > usual * 2.5 ? usual / 100 : null;
      if (large || newPayee || median !== null) flags.push({ kind: "unusual", charge: t, large, newPayee, median });
    }
    if (payee && t.date >= baselineStart) {
      prior.push(t);
      history.set(payee, prior);
    }
  }

  repeats.forEach((group) => {
    let cluster: FlagTransaction[] = [];
    const emit = () => {
      if (cluster.length < 2 || !cluster.some((t) => t.date.startsWith(month))) return;
      if (cluster.length === 2 && cluster.every((t) => t.vendor === DEVIN_VENDOR && t.date === cluster[0].date)) return;
      flags.push({ kind: "repeat", charges: cluster });
    };
    for (const charge of group) {
      if (cluster.length && !cluster.some((t) => gap(t, charge) <= 2 * DAY)) {
        emit();
        cluster = [];
      }
      cluster.push(charge);
    }
    emit();
  });

  totals.forEach(({ scope, bucket, recent, prior, incomplete }) => {
    if (incomplete && recent > 0) missingHistory = true;
    if (!incomplete && prior > 0 && recent * 300 > prior * 135) {
      flags.push({ kind: "spike", scope, bucket, total: recent / 100, average: prior / 300 });
    }
  });
  if (missingHistory) unknown.push("spending history");

  if (!isCurrent) return { flags, unknown };

  const runway = (check: "cash" | "card" | "gemini", value: number | null, breached: (value: number) => boolean) => {
    if (value === null || !Number.isFinite(value)) unknown.push(check);
    else if (breached(value)) flags.push({ kind: "runway", check, value });
  };
  runway("cash", input.moneyToSpend, (value) => cents(value) < 500_000);
  runway("card", input.cardOwed, (value) => cents(value) > 400_000);
  if (input.geminiOut) flags.push({ kind: "gemini-out" });
  else runway("gemini", input.geminiEur, (value) => value < 5);

  const freshness = (check: "bofa" | "merrill", updatedAt: string | null, limit: number) => {
    const days = (input.now.getTime() - Date.parse(updatedAt ?? "")) / DAY;
    if (!updatedAt || !Number.isFinite(days) || days < 0) unknown.push(check);
    else if (days > limit) flags.push({ kind: "stale", check, updatedAt, days });
  };
  freshness("bofa", input.bofaSync, 3);
  freshness("merrill", input.merrillUpdate, 35);
  return { flags, unknown };
}
