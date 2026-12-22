export interface FlagTransaction {
  id: string;
  accountId: string | null;
  accountName?: string;
  date: string;
  at?: string | null;
  payee: string | null;
  descriptor?: string | null;
  vendor?: string;
  category?: string | null;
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

interface FlaggedCharge {
  charge: FlagTransaction;
  severity: "high" | "medium";
  reasons: Reason[];
}

export interface CfoFlag {
  merchant: string;
  charges: FlaggedCharge[];
  severity: FlaggedCharge["severity"];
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
const EVERYDAY_FLOOR = 3_000;
const DEVIN_VENDOR = "Devin (Cognition)";
const cents = (value: number) => Math.round(value * 100);
const processorPrefix = /^(?:sq|square|tst|toast|paypal|sumup)\s*\*\s*/i;
const trailingCity = /\s+(?:lisboa|lisbon|cascais|porto)$/i;
const orderSuffix = /\s+#?(?=[a-z0-9]{7,}$)(?=[a-z0-9]*[a-z])(?=[a-z0-9]*\d[a-z0-9]*[a-z])[a-z0-9]+$/i;
const cognitionAlias = /^(?:devin(?: ai| \(cognition\))?|(?:cogn )?cognition(?:\.ai)?(?: labs)?(?: devin(?: ai)?| cognition\.ai| top-up)?)$/i;

function merchantIdentity(t: FlagTransaction) {
  return merchantIdentityFor(t.payee, t.descriptor, t.vendor);
}

function merchantIdentityFor(payeeRaw: string | null | undefined, descriptorRaw?: string | null, vendor?: string) {
  const payee = (payeeRaw ?? "").trim().replace(/\s+/g, " ").replace(processorPrefix, "");
  const withoutCity = payee.replace(trailingCity, "");
  const withoutOrder = withoutCity.replace(orderSuffix, "");
  const name = withoutOrder !== withoutCity ? withoutOrder : payee;
  const key = name.toLowerCase();
  if (cognitionAlias.test(name || (descriptorRaw ?? "").trim().replace(/\s+/g, " "))) {
    return { key: DEVIN_VENDOR, name: DEVIN_VENDOR };
  }
  return { key, name: name || vendor || "Unknown merchant" };
}

export function merchantTrustKey(payee: string | null | undefined, descriptor?: string | null) {
  return merchantIdentityFor(payee, descriptor).key;
}

const EVERYDAY_LIMIT = 5_000;
const EVERYDAY_CATEGORIES = new Set(["Dining", "Groceries", "Transportation"]);
const EVERYDAY_MERCHANT = /glovo|\buber\b|uber\s*eats|\bbolt\b|my\s*break|breaktime|vending/i;

function isEveryday(t: FlagTransaction, key: string, cost: number) {
  if (cost >= EVERYDAY_LIMIT) return false;
  if (t.category && EVERYDAY_CATEGORIES.has(t.category)) return true;
  return EVERYDAY_MERCHANT.test(key);
}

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
  const sorted = input.transactions
    .filter((t) => cents(t.spend) > 0 && t.date <= today && t.date.slice(0, 7) <= month)
    .sort((a, b) => a.date.localeCompare(b.date)
      || (chargeTime(a) ?? 0) - (chargeTime(b) ?? 0) || a.id.localeCompare(b.id));
  const identities = new Map(sorted.map((t) => [t.id, merchantIdentity(t)]));
  // A pending charge and its posted twin are one purchase: drop the pending copy when a
  // posted charge for the same merchant and amount (within $0.50) sits within 48 hours.
  const postedRows = sorted.filter((t) => !t.pending);
  const droppedPending = new Set<string>();
  const claimedPosted = new Set<string>();
  for (const pending of sorted.filter((t) => t.pending)) {
    const key = identities.get(pending.id)!.key;
    const cost = cents(pending.spend);
    const twin = postedRows.find((posted) => posted.id !== pending.id
      && !claimedPosted.has(posted.id)
      && posted.accountId === pending.accountId
      && identities.get(posted.id)!.key === key
      && Math.abs(cents(posted.spend) - cost) <= 50
      && gap(pending, posted) <= 2 * DAY);
    if (twin) {
      droppedPending.add(pending.id);
      claimedPosted.add(twin.id);
    }
  }
  const rows = sorted.filter((t) => !droppedPending.has(t.id));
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
  const smallUnknown: FlagTransaction[] = [];

  for (const t of rows) {
    const cost = cents(t.spend);
    const payee = identities.get(t.id)!.key;
    if (payee && t.date >= repeatStart) {
      const key = JSON.stringify([payee, cost]);
      const group = repeats.get(key) ?? [];
      group.push(t);
      repeats.set(key, group);
      const dailyKey = JSON.stringify([payee, t.date]);
      const daily = sameDay.get(dailyKey) ?? [];
      daily.push(t);
      sameDay.set(dailyKey, daily);
    }
    const prior = history.get(payee) ?? [];
    if (inMonth(t)) {
      const since = t.vendor ? input.canceled[t.vendor] : undefined;
      if (t.vendor && since && t.date > since) add(t, { kind: "canceled", vendor: t.vendor, since });
      const cutoff = sixMonthsBefore(t.date);
      const recent = prior.filter((p) => p.date >= cutoff && p.date < t.date);
      const everyday = isEveryday(t, payee, cost);
      // Card testers probe the same merchant repeatedly within days: a sub-$5 in-month
      // posting does not make the merchant known, or the second probe would go unflagged.
      const known = recent.some((p) => p.date < `${month}-01` || cents(p.spend) > 500);
      if (!known && cost <= 500 && !everyday) smallUnknown.push(t);
      if (!recent.length && cost >= EVERYDAY_FLOOR && !everyday) {
        const start = t.accountId ? input.historyStarts.get(t.accountId) : undefined;
        add(t, { kind: "new", probe: false, fullHistory: !!payee && !!start && start <= cutoff });
      }
      const amounts = recent.filter((p) => p.accountId === t.accountId)
        .map((p) => cents(p.spend)).sort((a, b) => a - b);
      const n = amounts.length;
      if (n) {
        const median = (amounts[Math.floor((n - 1) / 2)] + amounts[Math.floor(n / 2)]) / 2;
        if (cost >= EVERYDAY_FLOOR && cost > median * 2.5) add(t, { kind: "median", amount: median / 100 });
      }
      if (cost > 30_000) add(t, { kind: "large" });
    }
    if (payee && !t.pending) {
      prior.push(t);
      history.set(payee, prior);
    }
  }

  // Card testing: a single small unknown charge is everyday noise; probes matter in bursts.
  if (smallUnknown.length) {
    const byDay = new Map<string, number>();
    smallUnknown.forEach((t) => byDay.set(t.date, (byDay.get(t.date) ?? 0) + 1));
    const testing = smallUnknown.length >= 2 || Array.from(byDay.values()).some((count) => count >= 3);
    if (testing) smallUnknown.forEach((t) => {
      const start = t.accountId ? input.historyStarts.get(t.accountId) : undefined;
      const cutoff = sixMonthsBefore(t.date);
      add(t, { kind: "new", probe: true, fullHistory: !!t.accountId && !!start && start <= cutoff });
    });
  }

  repeats.forEach((group) => {
    let cluster: FlagTransaction[] = [];
    const emit = () => {
      if (cluster.length < 2) return;
      if (cluster.length === 2 && cluster.every((t) => identities.get(t.id)!.key === DEVIN_VENDOR && t.date === cluster[0].date)) return;
      if (cluster.every((t) => isEveryday(t, identities.get(t.id)!.key, cents(t.spend)))) return;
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
    if (group.length < 3) return;
    if (group.every((t) => isEveryday(t, identities.get(t.id)!.key, cents(t.spend)))) return;
    group.forEach((t) => add(t, { kind: "burst", count: group.length }));
  });

  const groups = new Map<string, CfoFlag>();
  const mine: FlagTransaction[] = [];
  for (const charge of rows.filter(inMonth).reverse()) {
    if (input.reviews?.mine.has(charge.reviewKey)) {
      mine.push(charge);
      continue;
    }
    const identity = identities.get(charge.id)!;
    if (input.reviews?.merchants && charge.payee) {
      const trusted = input.reviews.merchants;
      if (trusted.has(charge.payee) || trusted.has(identity.key) || trusted.has(identity.name) ||
        trusted.has(identity.name.toLowerCase())) continue;
    }
    const matches = reasons.get(charge.id);
    if (!matches) continue;
    const cost = cents(charge.spend);
    const high = matches.some((r) => r.kind === "canceled" || r.kind === "repeat" ||
      r.kind === "burst" || r.kind === "large" || (r.kind === "new" && r.probe) ||
      (r.kind === "new" && cost >= 10_000));
    const { key, name } = identities.get(charge.id)!;
    const dailyKey = JSON.stringify([key || null, key ? charge.date : charge.id]);
    const severity = high ? "high" : "medium";
    const group = groups.get(dailyKey) ?? { merchant: name, charges: [], severity };
    group.charges.push({ charge, reasons: matches, severity });
    if (high) group.severity = "high";
    groups.set(dailyKey, group);
  }
  const flags = Array.from(groups.values());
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
