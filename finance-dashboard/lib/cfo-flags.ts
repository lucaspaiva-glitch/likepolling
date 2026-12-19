export interface FlagTransaction {
  id: string;
  accountId: string | null;
  accountName?: string;
  date: string;
  at?: string | null;
  payee: string | null;
  vendor?: string;
  spend: number;
  pending?: boolean;
  reviewKey: string;
}

type Reason =
  | { kind: "canceled"; vendor: string; since: string }
  | { kind: "repeat"; count: number }
  | { kind: "burst"; count: number }
  | { kind: "new"; probe: boolean; fullHistory: boolean }
  | { kind: "large" }
  | { kind: "median"; amount: number };

export interface CfoFlag {
  charge: FlagTransaction;
  severity: "high" | "medium";
  reasons: Reason[];
}

export interface FraudReviews {
  mine: ReadonlySet<string>;
  merchants: ReadonlySet<string>;
}

export interface CfoFlagReport {
  flags: CfoFlag[];
  cleared: { mine: FlagTransaction[]; merchants: string[] };
  reviewsAvailable: boolean;
  cardsAvailable: boolean;
  health: { bofaDays: number | null; geminiEur: number | null; geminiOut: boolean } | null;
}

interface Input {
  now: Date;
  selectedMonth: string;
  transactions: FlagTransaction[];
  historyStarts: ReadonlyMap<string, string>;
  canceled: Readonly<Record<string, string>>;
  geminiEur: number | null;
  geminiOut: boolean;
  bofaSync: string | null;
  cardsAvailable: boolean;
  reviews: FraudReviews | null;
}

const DAY = 86_400_000;
const DEVIN_VENDOR = "Devin (Cognition)";
const cents = (value: number) => Math.round(value * 100);
const payeeKey = (payee: string | null) => (payee ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export function fraudReviewKey(row: { id: string; external_id: string | null; pending_id: string | null }) {
  const sourceId = row.pending_id || row.external_id;
  return sourceId ? `external:${sourceId}` : `row:${row.id}`;
}

function sixMonthsBefore(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m - 6, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 7, Math.min(d, lastDay))).toISOString().slice(0, 10);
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

export function evaluateCfoFlags(input: Input): CfoFlagReport {
  const today = input.now.toISOString().slice(0, 10);
  const month = input.selectedMonth;
  const repeatStart = new Date(Date.parse(`${month}-01`) - 2 * DAY).toISOString().slice(0, 10);
  const inMonth = (t: FlagTransaction) => t.date.startsWith(month);
  const rows = input.transactions
    .filter((t) => cents(t.spend) > 0 && t.date <= today && t.date.slice(0, 7) <= month)
    .sort((a, b) => a.date.localeCompare(b.date)
      || (chargeTime(a) ?? 0) - (chargeTime(b) ?? 0) || a.id.localeCompare(b.id));
  const reasons = new Map<string, Reason[]>();
  const add = (t: FlagTransaction, reason: Reason) => {
    if (!inMonth(t)) return;
    const list = reasons.get(t.id) ?? [];
    list.push(reason);
    reasons.set(t.id, list);
  };
  const repeats = new Map<string, FlagTransaction[]>();
  const sameDay = new Map<string, FlagTransaction[]>();
  const history = new Map<string, FlagTransaction[]>();

  for (const t of rows) {
    const cost = cents(t.spend);
    const repeatPayee = t.vendor === DEVIN_VENDOR ? DEVIN_VENDOR : payeeKey(t.payee);
    if (repeatPayee && t.date >= repeatStart) {
      const key = JSON.stringify([repeatPayee, cost]);
      const group = repeats.get(key) ?? [];
      group.push(t);
      repeats.set(key, group);
      const dailyKey = JSON.stringify([repeatPayee, t.date]);
      const daily = sameDay.get(dailyKey) ?? [];
      daily.push(t);
      sameDay.set(dailyKey, daily);
    }
    const payee = payeeKey(t.payee);
    const prior = history.get(payee) ?? [];
    if (inMonth(t)) {
      const since = t.vendor ? input.canceled[t.vendor] : undefined;
      if (t.vendor && since && t.date > since) add(t, { kind: "canceled", vendor: t.vendor, since });
      const cutoff = sixMonthsBefore(t.date);
      const recent = prior.filter((p) => p.date >= cutoff && p.date < t.date);
      if (!recent.length) {
        const start = t.accountId ? input.historyStarts.get(t.accountId) : undefined;
        add(t, { kind: "new", probe: cost <= 500, fullHistory: !!payee && !!start && start <= cutoff });
      }
      const amounts = recent.filter((p) => p.accountId === t.accountId)
        .map((p) => cents(p.spend)).sort((a, b) => a - b);
      const n = amounts.length;
      if (n) {
        const median = (amounts[Math.floor((n - 1) / 2)] + amounts[Math.floor(n / 2)]) / 2;
        if (cost > median * 2.5) add(t, { kind: "median", amount: median / 100 });
      }
      if (cost > 30_000) add(t, { kind: "large" });
    }
    if (payee && !t.pending) {
      prior.push(t);
      history.set(payee, prior);
    }
  }

  repeats.forEach((group) => {
    let cluster: FlagTransaction[] = [];
    const emit = () => {
      if (cluster.length < 2) return;
      if (cluster.length === 2 && cluster.every((t) => t.vendor === DEVIN_VENDOR && t.date === cluster[0].date)) return;
      cluster.forEach((t) => add(t, { kind: "repeat", count: cluster.length }));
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
  sameDay.forEach((group) => {
    if (group.length >= 3) group.forEach((t) => add(t, { kind: "burst", count: group.length }));
  });

  const flags: CfoFlag[] = [];
  const mine: FlagTransaction[] = [];
  for (const charge of rows.filter(inMonth).reverse()) {
    if (input.reviews?.mine.has(charge.reviewKey)) {
      mine.push(charge);
      continue;
    }
    if (charge.payee && input.reviews?.merchants.has(charge.payee)) continue;
    const matches = reasons.get(charge.id);
    if (!matches) continue;
    const high = matches.some((r) => r.kind === "canceled" || r.kind === "repeat" ||
      r.kind === "burst" || r.kind === "large" || (r.kind === "new" && r.probe));
    flags.push({ charge, reasons: matches, severity: high ? "high" : "medium" });
  }
  flags.sort((a, b) => Number(b.severity === "high") - Number(a.severity === "high"));

  const bofaDays = (input.now.getTime() - Date.parse(input.bofaSync ?? "")) / DAY;
  return {
    flags,
    cleared: { mine, merchants: Array.from(input.reviews?.merchants ?? []).sort() },
    reviewsAvailable: input.reviews !== null,
    cardsAvailable: input.cardsAvailable,
    health: month === today.slice(0, 7) ? {
      bofaDays: Number.isFinite(bofaDays) && bofaDays >= 0 ? bofaDays : null,
      geminiEur: input.geminiEur,
      geminiOut: input.geminiOut,
    } : null,
  };
}
