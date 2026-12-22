const assert = require("node:assert/strict");
const test = require("node:test");

const load = () => import("../lib/cfo-flags.ts");
const row = (id, date, spend, other = {}) => ({
  id, accountId: "main", date, spend, payee: id, reviewKey: `row:${id}`, ...other,
});
const input = (other = {}) => ({
  now: new Date("2026-12-21T12:00:00Z"),
  selectedMonth: "2026-12",
  transactions: [], historyStarts: new Map([["main", "2026-06-01"]]), canceled: {},
  cardsAvailable: true, reviews: { mine: new Set(), merchants: new Set() },
  geminiEur: 5, geminiOut: false, bofaSync: "2026-12-18T12:00:00Z",
  ...other,
});
const individual = (flags) => flags.flatMap((f) => f.charges);
const byReason = (flags, kind) => individual(flags).filter((f) => f.reasons.some((r) => r.kind === kind))
  .map((f) => f.charge.id).sort();

test("canceled Poke charges come back only after December 14, even pending", async () => {
  const { evaluateCfoFlags } = await load();
  const { CANCELED, likePollingVendor, likePollingPlan } = await import("../lib/like-polling.ts");
  const vendor = likePollingVendor("  POKE  ", null);
  assert.equal(vendor, "Poke");
  assert.equal(likePollingVendor("Poke Bowl", null), null);
  assert.equal(likePollingVendor(null, "POKE BY INTERACTION"), vendor);
  const { flags } = evaluateCfoFlags(input({ canceled: CANCELED, transactions: [
    row("before", "2026-12-14", 10, { vendor }),
    row("after", "2026-12-15", 10, { vendor, pending: true }),
    row("refund", "2026-12-16", -10, { vendor }),
    row("future", "2026-12-22", 10, { vendor }),
  ] }));
  assert.deepEqual(byReason(flags, "canceled"), ["after"]);
  assert.equal(individual(flags).find((f) => f.charge.id === "after").severity, "high");
  assert.ok(!likePollingPlan([{ id: "after", date: "2026-12-15", amount: -10 }], new Map([["after", vendor]]), "2026-12-21")
    .vendors.some((v) => v.name === vendor));
});

test("matches payee and cents within 48 hours, including across the month boundary and pending", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("a", "2026-11-30", 40, { payee: " The   Store ", at: "2026-11-30T10:00:00Z" }),
    row("b", "2026-12-02", 40, { payee: "the store", at: "2026-12-02T10:00:00Z" }),
    row("c", "2026-12-04", 40, { payee: "the store", at: "2026-12-04T10:00:01Z" }),
    row("d", "2026-12-04", 40.01, { payee: "the store" }),
    row("e", "2026-12-05", 40, { payee: "the store", pending: true }),
    row("f", "2026-12-05", 40, { payee: "a different store" }),
    row("g", "2026-12-06", 29, { payee: "date-only store" }),
    row("h", "2026-12-08", 29, { payee: "date-only store" }),
  ] }));
  assert.deepEqual(byReason(flags, "repeat"), ["b", "g", "h"]);
  assert.equal(individual(flags).find((f) => f.charge.id === "b").reasons.find((r) => r.kind === "repeat").count, 2);
});

test("a pending charge and its posted twin are one purchase, never a duplicate pair", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("glovo-baseline", "2026-11-15", 18, { payee: "GLOVO LINDLKM9C" }),
    row("pharmacy-baseline", "2026-11-15", 30, { payee: "Pharmacy" }),
    row("glovo-pending", "2026-12-10", 24.65, { payee: "GLOVO LIK4WEC1M", pending: true }),
    row("glovo-posted", "2026-12-11", 24.65, { payee: "GLOVO LIK4WEC1M LISBOA" }),
    row("pharmacy-pending", "2026-12-10", 30, { payee: "Pharmacy", pending: true }),
    row("pharmacy-posted", "2026-12-11", 30.45, { payee: "Pharmacy" }),
    row("duplicate-a", "2026-12-14", 30, { payee: "Pharmacy" }),
    row("duplicate-b", "2026-12-14", 30, { payee: "Pharmacy" }),
  ] }));
  assert.deepEqual(byReason(flags, "repeat"), ["duplicate-a", "duplicate-b"]);
  assert.deepEqual(individual(flags).map((f) => f.charge.id).sort(), ["duplicate-a", "duplicate-b"]);
});

test("pending charges without a posted twin still count toward rapid repeats", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("pending-a", "2026-12-05", 40, { payee: "the store", pending: true }),
    row("pending-b", "2026-12-06", 40, { payee: "the store", pending: true }),
  ] }));
  assert.deepEqual(byReason(flags, "repeat"), ["pending-a", "pending-b"]);
});

test("Devin and Cognition share the identical same-day pair exemption, not a triple, cross-day match or four charges", async () => {
  const { evaluateCfoFlags } = await load();
  const { likePollingVendor } = await import("../lib/like-polling.ts");
  const devin = (id, payee, date = "2026-12-05", descriptor = null, amount = 200) =>
    row(id, date, amount, { payee, descriptor, vendor: likePollingVendor(payee, descriptor) });
  const first = devin("a", "Devin");
  const second = devin("b", "Cognition");
  const third = devin("c", null, "2026-12-05", "Cognition top-up");
  const flags = (transactions) => evaluateCfoFlags(input({ transactions })).flags;
  assert.deepEqual(byReason(flags([first, second]), "repeat"), []);
  assert.deepEqual(byReason(flags([first, second, third]), "repeat"), ["a", "b", "c"]);
  assert.deepEqual(byReason(flags([first, devin("b", "Cognition", "2026-12-06")]), "repeat"), ["a", "b"]);
  assert.deepEqual(byReason(flags([first, second, third, devin("d", "Devin")]), "repeat"), ["a", "b", "c", "d"]);
  assert.deepEqual(byReason(flags([first, second, devin("c", "Devin", "2026-12-05", null, 75)]), "burst"), ["a", "b", "c"]);
});

test("three different amounts on the same day are a burst, but category totals are not flags", async () => {
  const { evaluateCfoFlags } = await load();
  const shop = { payee: "Store" };
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("baseline", "2026-09-01", 100, shop),
    row("a", "2026-12-02", 100, shop),
    row("b", "2026-12-02", 101, shop),
    row("c", "2026-12-02", 102, shop),
    row("d", "2026-12-03", 103, shop),
    row("e", "2026-12-04", 104, shop),
  ] }));
  assert.deepEqual(byReason(flags, "repeat"), []);
  assert.deepEqual(byReason(flags, "burst"), ["a", "b", "c"]);
  assert.deepEqual(individual(flags).flatMap((f) => f.reasons.map((r) => r.kind)), ["burst", "burst", "burst"]);
  assert.equal(flags.length, 1);
});

test("different raw payees in one vendor group do not share repeats or spending history", async () => {
  const { evaluateCfoFlags } = await load();
  const domain = (payee) => ({ payee, vendor: "Domain" });
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("namecheap-baseline", "2026-10-06", 20, domain("Namecheap")),
    row("namecheap-now", "2026-12-05", 75, domain("  NAMECHEAP  ")),
    row("cloudflare-now", "2026-12-05", 75, domain("Cloudflare")),
  ] }));
  assert.deepEqual(byReason(flags, "repeat"), []);
  assert.deepEqual(byReason(flags, "new"), ["cloudflare-now"]);
  assert.deepEqual(byReason(flags, "median"), ["namecheap-now"]);
});

test("flags over $300 and over 2.5× the posted merchant median, with strict thresholds", async () => {
  const { evaluateCfoFlags } = await load();
  const merchant = { payee: "well known" };
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("too-old", "2026-06-01", 500, merchant),
    row("median-a", "2026-06-02", 20, merchant), row("median-b", "2026-10-12", 40, merchant),
    row("pending", "2026-11-30", 80, { ...merchant, pending: true }),
    row("median-boundary", "2026-12-02", 75, merchant),
    row("median-above", "2026-12-02", 75.01, merchant),
    row("large-prior", "2026-11-12", 300, { payee: "insurer" }),
    row("large-boundary", "2026-12-10", 300, { payee: "insurer" }),
    row("large-above", "2026-12-11", 300.01, { payee: "insurer" }),
  ] }));
  assert.deepEqual(byReason(flags, "median"), ["median-above"]);
  assert.deepEqual(byReason(flags, "large"), ["large-above"]);
  assert.equal(individual(flags).find((f) => f.charge.id === "median-above").severity, "medium");
  assert.equal(individual(flags).find((f) => f.charge.id === "large-above").severity, "high");
});

test("flags unseen merchants at $30 and up, and $0.01–$5 probes, even with incomplete history", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("zero", "2026-12-05", 0),
    row("cent", "2026-12-05", 0.01, { pending: true }),
    row("five", "2026-12-05", 5),
    row("over-five", "2026-12-05", 5.01),
    row("under-floor", "2026-12-05", 29.99),
    row("at-floor", "2026-12-05", 30),
    row("new", "2026-12-05", 50, { accountId: "short-history" }),
  ] }));
  assert.deepEqual(byReason(flags, "new"), ["at-floor", "cent", "five", "new"]);
  assert.deepEqual(individual(flags).filter((f) => f.severity === "high").map((f) => f.charge.id).sort(), ["cent", "five"]);
  assert.deepEqual(individual(flags).find((f) => f.charge.id === "new").reasons, [{ kind: "new", probe: false, fullHistory: false }]);
});

test("random order suffixes, processor prefixes and Cognition aliases share merchant history", async () => {
  const { evaluateCfoFlags } = await load();
  const transactions = [
    row("delivery-baseline", "2026-11-18", 31, { payee: "GLOVO LINDLKM9C" }),
    row("delivery-a", "2026-12-06", 32, { payee: "Glovo Lijhh45uw" }),
    row("delivery-b", "2026-12-09", 33, { payee: "GLOVO LISQL5AW1 LISBOA" }),
    row("delivery-c", "2026-12-12", 34, { payee: "SQ * GLOVO LIK4WEC1M" }),
    row("devin-baseline", "2026-11-20", 200, { payee: "Cognition Labs Devin" }),
    row("devin", "2026-12-16", 200, { payee: "Cogn Cognition.ai Labs Cognition.ai" }),
    row("old-city", "2026-11-17", 51, { payee: "Market Porto" }),
    row("new-city", "2026-12-17", 52, { payee: "Market Cascais" }),
  ];
  assert.deepEqual(byReason(evaluateCfoFlags(input({ transactions })).flags, "new"), ["new-city"]);
});

test("a Devin-named shop is still an unknown merchant and card-test probes there flag in bursts", async () => {
  const { evaluateCfoFlags } = await load();
  const { likePollingVendor } = await import("../lib/like-polling.ts");
  const payee = "Devin's Fish & Chips";
  const vendor = likePollingVendor(payee, null);
  assert.equal(vendor, likePollingVendor("Cognition Labs Devin", null));
  const baseline = row("baseline", "2026-11-20", 200, { payee: "Cognition Labs Devin", vendor });
  const probe = (id, date) => row(id, date, 1, { payee, vendor, pending: true });
  const single = evaluateCfoFlags(input({ transactions: [baseline, probe("shop-probe", "2026-12-05")] }));
  assert.deepEqual(byReason(single.flags, "new"), []);
  const { flags } = evaluateCfoFlags(input({ transactions: [
    baseline, probe("shop-probe", "2026-12-05"), probe("shop-probe-2", "2026-12-06"),
  ] }));
  assert.deepEqual(byReason(flags, "new"), ["shop-probe", "shop-probe-2"]);
  assert.equal(flags[0].merchant, payee);
  assert.equal(flags[0].severity, "high");
  assert.equal(flags[0].charges[0].reasons[0].probe, true);
});

test("Devin AI and Cognition Devin share history and rapid-repeat checks with Devin", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("baseline", "2026-11-20", 40, { payee: "Devin" }),
    row("devin-ai", "2026-12-05", 40, { payee: "Devin AI" }),
    row("cognition-devin", "2026-12-06", 40, { payee: "Cognition Devin" }),
  ] }));
  assert.deepEqual(byReason(flags, "new"), []);
  assert.deepEqual(byReason(flags, "repeat"), ["cognition-devin", "devin-ai"]);
  assert.ok(flags.every((flag) => flag.merchant === "Devin (Cognition)"));
});

test("December sample leaves four alerts: a grouped Venice burst, canceled Poke, a probe and a large unknown", async () => {
  const { evaluateCfoFlags } = await load();
  const { CANCELED } = await import("../lib/like-polling.ts");
  const transactions = [
    row("glovo-baseline", "2026-11-15", 18, { payee: "GLOVO LINDLKM9C" }),
    row("glovo-a", "2026-12-03", 20, { payee: "Glovo Lijhh45uw" }),
    row("glovo-b", "2026-12-06", 22, { payee: "GLOVO LISQL5AW1 LISBOA" }),
    row("glovo-c", "2026-12-10", 24, { payee: "GLOVO LIK4WEC1M" }),
    row("devin-baseline", "2026-11-18", 200, { payee: "Cognition Labs Devin" }),
    row("devin", "2026-12-17", 200, { payee: "Cogn Cognition.ai Labs Cognition.ai" }),
    row("cafe-baseline", "2026-11-10", 8.35, { payee: "MA 25 ABRIL CASCAIS" }),
    row("cafe", "2026-12-11", 21.91, { payee: "MA 25 ABRIL CASCAIS" }),
    row("feito", "2026-12-12", 10, { payee: "FEITO" }),
    row("areas", "2026-12-12", 25.90, { payee: "Areas Portugal Sa" }),
    ...[12, 14, 16, 18, 20, 22].map((amount, i) => row(`venice-${i}`, "2026-12-13", amount, { payee: "Venice AI" })),
    row("poke", "2026-12-15", 10, { payee: "Poke", vendor: "Poke", pending: true }),
    row("probe", "2026-12-18", 1, { payee: "Quick Verify", pending: true }),
    row("probe-2", "2026-12-18", 2, { payee: "Quick Verify" }),
    row("unknown", "2026-12-20", 400, { payee: "Northstar Outlet" }),
  ];
  const options = { transactions, canceled: CANCELED };
  const report = evaluateCfoFlags(input(options));
  assert.deepEqual(report.flags.map(({ merchant }) => merchant), ["Northstar Outlet", "Quick Verify", "Poke", "Venice AI"]);
  const burst = report.flags[3];
  assert.equal(burst.severity, "high");
  assert.equal(burst.charges.length, 6);
  assert.equal(burst.charges.reduce((total, { charge }) => total + charge.spend, 0), 102);
  assert.deepEqual(byReason(report.flags, "canceled"), ["poke"]);
  assert.deepEqual(byReason(report.flags, "new"), ["probe", "probe-2", "unknown"]);
  assert.deepEqual(byReason(report.flags, "large"), ["unknown"]);
  assert.equal(report.flags[1].charges[0].reasons[0].probe, true);

  const baseline = ["row:venice-0"];
  const before = evaluateCfoFlags(input({ ...options, reviews: { mine: new Set(baseline), merchants: new Set() } }));
  const marked = individual(before.flags).map(({ charge }) => charge.reviewKey);
  const mine = new Set([...baseline, ...marked]);
  assert.deepEqual(evaluateCfoFlags(input({ ...options, reviews: { mine, merchants: new Set() } })).flags, []);
  marked.forEach((key) => mine.delete(key));
  assert.deepEqual(evaluateCfoFlags(input({ ...options, reviews: { mine, merchants: new Set() } })).flags, before.flags);
});

test("payees seen on another card in the prior six calendar months are not new", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({
    now: new Date("2026-12-31T12:00:00Z"),
    transactions: [
      row("other-account", "2026-06-30", 10, { accountId: "other", payee: "Known Merchant" }),
      row("same-payee", "2026-12-31", 75, { payee: "  known   merchant " }),
      row("out-of-window", "2026-06-29", 10, { accountId: "archive", payee: "Old Merchant" }),
      row("new-again", "2026-12-31", 75, { payee: "Old Merchant" }),
    ],
  }));
  assert.deepEqual(byReason(flags, "new"), ["new-again"]);
  assert.deepEqual(byReason(flags, "median"), []);
});

test("historical radar uses selected-month rows only and has no live health line", async () => {
  const { evaluateCfoFlags } = await load();
  const poke = { payee: "Poke", vendor: "Poke" };
  const common = {
    now: new Date("2027-01-21T12:00:00Z"), canceled: { Poke: "2026-12-14" }, geminiOut: true,
    transactions: [
      row("previous-month-repeat", "2026-11-30", 25, { payee: "Cafe" }),
      row("historical-repeat", "2026-12-02", 25, { payee: "Cafe" }),
      row("historical-poke", "2026-12-15", 15, poke),
      row("month-end", "2026-12-31", 40, { payee: "Bistro" }),
      row("current-poke", "2027-01-05", 15, poke),
      row("current-repeat", "2027-01-01", 40, { payee: "Bistro" }),
    ],
  };
  const past = evaluateCfoFlags(input(common));
  assert.deepEqual(byReason(past.flags, "canceled"), ["historical-poke"]);
  assert.deepEqual(byReason(past.flags, "repeat"), ["historical-repeat"]);
  assert.equal(past.health, null);
  const current = evaluateCfoFlags(input({ ...common, selectedMonth: "2027-01" }));
  assert.deepEqual(byReason(current.flags, "canceled"), ["current-poke"]);
  assert.deepEqual(byReason(current.flags, "repeat"), ["current-repeat"]);
  assert.equal(current.health.geminiOut, true);
});

test("Mine clears just one transaction; trust is exact, persists across months, and both are reversible", async () => {
  const { evaluateCfoFlags } = await load();
  const transactions = [
    row("owned", "2026-12-05", 400, { payee: "Gear Shop" }),
    row("not-reviewed", "2026-12-05", 400, { payee: "Gear Shop" }),
    row("venice", "2026-12-05", 310, { payee: "Venice AI" }),
    row("venice-alias", "2026-12-06", 310, { payee: "VENICE AI" }),
    row("venice-next-month", "2027-01-05", 900, { payee: "Venice AI" }),
  ];
  const reviews = { mine: new Set(["row:owned"]), merchants: new Set(["Venice AI"]) };
  const checked = evaluateCfoFlags(input({ transactions, reviews }));
  assert.deepEqual(byReason(checked.flags, "large"), ["not-reviewed", "venice-alias"]);
  assert.deepEqual(checked.cleared.mine.map((r) => r.id), ["owned"]);
  assert.deepEqual(checked.cleared.merchants, ["Venice AI"]);
  const nextMonth = { transactions, now: new Date("2027-01-10T00:00:00Z"), selectedMonth: "2027-01" };
  assert.deepEqual(evaluateCfoFlags(input({ ...nextMonth, reviews })).flags, []);
  assert.deepEqual(byReason(evaluateCfoFlags(input(nextMonth)).flags, "large"), ["venice-next-month"]);
  assert.deepEqual(byReason(evaluateCfoFlags(input({ transactions })).flags, "large"), ["not-reviewed", "owned", "venice", "venice-alias"]);
});

test("Mine follows a pending charge through Plaid's explicit posting link", async () => {
  const { evaluateCfoFlags, fraudReviewKey } = await load();
  const pending = fraudReviewKey({ id: "old", external_id: "pending123", pending_id: null });
  const posted = fraudReviewKey({ id: "new", external_id: "posted456", pending_id: "pending123" });
  assert.equal(pending, posted);
  const reviews = { mine: new Set([pending]), merchants: new Set() };
  const transactions = [
    row("new", "2026-12-05", 310, { reviewKey: posted }),
    row("other", "2026-12-05", 310, { reviewKey: fraudReviewKey({ id: "other", external_id: "posted789", pending_id: null }) }),
  ];
  const result = evaluateCfoFlags(input({ reviews, transactions }));
  assert.deepEqual(byReason(result.flags, "large"), ["other"]);
  assert.deepEqual(result.cleared.mine.map((r) => r.id), ["new"]);
});

test("radar health is separate from transaction flags; unavailable reviews are not an all-clear", async () => {
  const { evaluateCfoFlags } = await load();
  const report = evaluateCfoFlags(input({ bofaSync: "2026-12-18T11:59:59Z", geminiEur: 4.99 }));
  assert.deepEqual(report.flags, []);
  assert.ok(report.health.bofaDays > 3);
  assert.equal(report.health.geminiEur, 4.99);
  const boundary = evaluateCfoFlags(input());
  assert.equal(boundary.health.bofaDays, 3);
  assert.equal(boundary.health.geminiEur, 5);
  const missing = evaluateCfoFlags(input({ reviews: null, bofaSync: null, geminiEur: null, cardsAvailable: false }));
  assert.equal(missing.reviewsAvailable, false);
  assert.equal(missing.cardsAvailable, false);
  assert.equal(missing.health.bofaDays, null);
  assert.equal(missing.health.geminiEur, null);
});

test("Uber ride-plus-tip days, Glovo orders and small local food stay quiet", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("uber-a", "2026-12-05", 6.5, { payee: "UBER TRIP", category: "Transportation" }),
    row("uber-tip", "2026-12-05", 1.5, { payee: "UBER TIP", category: "Transportation" }),
    row("uber-b", "2026-12-05", 8.2, { payee: "UBER TRIP", category: "Transportation" }),
    row("glovo", "2026-12-06", 31.4, { payee: "GLOVO LIK4WEC1M LISBOA" }),
    row("banca", "2026-12-07", 2.12, { payee: "Banca", category: "Dining" }),
    row("breaktime", "2026-12-07", 1.19, { payee: "My Breaktime", category: "Dining" }),
    row("obrigado", "2026-12-08", 9.16, { payee: "Obrigado", category: "Dining" }),
    row("coffee-a", "2026-12-09", 1.19, { payee: "My Breaktime", category: "Dining" }),
    row("coffee-b", "2026-12-09", 1.19, { payee: "My Breaktime", category: "Dining" }),
    row("bolt", "2026-12-10", 45, { payee: "BOLT FOOD" }),
  ] }));
  assert.deepEqual(flags, []);
});

test("real card-testing probes at unknown non-food merchants still fire high", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("probe-a", "2026-12-05", 0.99, { payee: "ZZ DIGITAL SERVICES" }),
    row("probe-b", "2026-12-06", 1.99, { payee: "XN VERIFY LLC" }),
  ] }));
  assert.deepEqual(byReason(flags, "new"), ["probe-a", "probe-b"]);
  assert.ok(individual(flags).every((f) => f.severity === "high" && f.reasons[0].probe));
});

test("unknown merchants at $100 and up are high severity even below the $300 large line", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("mid-unknown", "2026-12-05", 100, { payee: "Mystery Shop" }),
    row("big-unknown", "2026-12-06", 250, { payee: "Other Mystery" }),
  ] }));
  assert.deepEqual(byReason(flags, "new"), ["big-unknown", "mid-unknown"]);
  assert.ok(individual(flags).every((f) => f.severity === "high"));
});

test("trusting a normalized merchant name clears Glovo, Uber, Cognition and Venice variants", async () => {
  const { evaluateCfoFlags, merchantTrustKey } = await load();
  assert.equal(merchantTrustKey("GLOVO LIK4WEC1M LISBOA"), "glovo");
  assert.equal(merchantTrustKey("Cogn Cognition.ai Labs Cognition.ai"), "Devin (Cognition)");
  assert.equal(merchantTrustKey("  VENICE AI "), "venice ai");
  const transactions = [
    row("glovo-a", "2026-12-05", 40, { payee: "GLOVO LIK4WEC1M LISBOA" }),
    row("glovo-b", "2026-12-06", 40, { payee: "Glovo Lijhh45uw" }),
    row("venice", "2026-12-07", 310, { payee: "VENICE AI" }),
  ];
  const reviews = { mine: new Set(), merchants: new Set(["glovo", "venice ai"]) };
  assert.deepEqual(evaluateCfoFlags(input({ transactions, reviews })).flags, []);
  assert.deepEqual(byReason(evaluateCfoFlags(input({ transactions })).flags, "large"), ["venice"]);
});

test("everyday suppression never applies at $50 and up or to non-food unknown merchants", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("big-dinner", "2026-12-05", 55, { payee: "New Bistro", category: "Dining" }),
    row("small-shop", "2026-12-06", 31, { payee: "Unseen Gadgets" }),
  ] }));
  assert.deepEqual(byReason(flags, "new"), ["big-dinner", "small-shop"]);
});

test("a posted charge hides only one pending twin on the same card", async () => {
  const { evaluateCfoFlags } = await load();
  const base = { payee: "Pharmacy" };
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("pharmacy-baseline", "2026-11-15", 30, base),
    row("pending-a", "2026-12-10", 30, { ...base, pending: true, accountId: "card-a" }),
    row("posted-a", "2026-12-11", 30, { ...base, accountId: "card-a" }),
    row("pending-b", "2026-12-10", 30, { ...base, pending: true, accountId: "card-b" }),
    row("pending-c", "2026-12-10", 30, { ...base, pending: true, accountId: "card-a", id: "pending-c" }),
  ] }));
  const repeat = byReason(flags, "repeat");
  assert.ok(repeat.includes("pending-b"), "pending on the other card must survive");
  assert.ok(repeat.includes("pending-c"), "second pending on the same card must survive");
  assert.ok(!repeat.includes("pending-a"), "the true twin is deduped");
});

test("repeated small probes at one merchant on consecutive days flag as card testing", async () => {
  const { evaluateCfoFlags } = await load();
  const probe = (id, date, spend) => row(id, date, spend, { payee: "ZZ VERIFY" });
  const { flags } = evaluateCfoFlags(input({ transactions: [
    probe("probe-1", "2026-12-05", 1), probe("probe-2", "2026-12-06", 2.5),
  ] }));
  assert.deepEqual(byReason(flags, "new"), ["probe-1", "probe-2"]);
  assert.ok(individual(flags).every((f) => f.severity === "high"));
});

test("a big-then-small first use of one merchant is not a card-testing burst", async () => {
  const { evaluateCfoFlags } = await load();
  const shop = { payee: "New Gadget Store" };
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("big-first", "2026-12-05", 40, shop),
    row("small-second", "2026-12-06", 2, shop),
  ] }));
  assert.deepEqual(byReason(flags, "new"), ["big-first"]);
});
