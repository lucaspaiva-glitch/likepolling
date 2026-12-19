const assert = require("node:assert/strict");
const test = require("node:test");

const load = () => import("../lib/cfo-flags.ts");
const row = (id, date, spend, other = {}) => ({
  id, accountId: "main", date, spend, payee: id, scope: "personal", bucket: "Shopping", ...other,
});
const input = (other = {}) => ({
  now: new Date("2026-12-21T12:00:00Z"),
  selectedMonth: "2026-12",
  transactions: [], historyStarts: new Map([["main", "2026-08-01"]]), canceled: {},
  moneyToSpend: 5000, cardOwed: 4000, geminiEur: 5, geminiOut: false,
  bofaSync: "2026-12-18T12:00:00Z", merrillUpdate: "2026-11-16T12:00:00Z",
  ...other,
});

test("canceled Poke charges come back only after December 14", async () => {
  const { evaluateCfoFlags } = await load();
  const { CANCELED, likePollingVendor, likePollingPlan } = await import("../lib/like-polling.ts");
  const vendor = likePollingVendor("  POKE  ", null);
  assert.equal(vendor, "Poke");
  assert.equal(likePollingVendor("Poke Bowl", null), null);
  assert.equal(likePollingVendor(null, "POKE BY INTERACTION"), vendor);
  const { flags } = evaluateCfoFlags(input({ canceled: CANCELED, transactions: [
    row("before", "2026-12-14", 10, { vendor }),
    row("after", "2026-12-15", 10, { vendor }),
    row("refund", "2026-12-16", -10, { vendor }),
    row("future", "2026-12-22", 10, { vendor }),
  ] }));
  assert.deepEqual(flags.filter((f) => f.kind === "canceled").map((f) => f.charge.id), ["after"]);
  assert.ok(!likePollingPlan([{ id: "after", date: "2026-12-15", amount: -10 }], new Map([["after", vendor]]), "2026-12-21")
    .vendors.some((v) => v.name === vendor));
});

test("matches payee and cents across 48 hours, including across the month boundary", async () => {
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
  assert.deepEqual(flags.filter((f) => f.kind === "repeat").map((f) => f.charges.map((t) => t.id)), [["a", "b"], ["g", "h"]]);
});

test("permits the normal identical same-day Devin pair, not a triple, two-day match or four charges", async () => {
  const { evaluateCfoFlags } = await load();
  const devin = (id, date = "2026-12-05") => row(id, date, 200, { payee: "Devin", vendor: "Devin (Cognition)" });
  const repeatCounts = (transactions) => evaluateCfoFlags(input({ transactions })).flags
    .filter((f) => f.kind === "repeat").map((f) => f.charges.length);
  assert.deepEqual(repeatCounts([devin("a"), devin("b")]), []);
  assert.deepEqual(repeatCounts([devin("a"), devin("b"), devin("c")]), [3]);
  assert.deepEqual(repeatCounts([devin("a"), devin("b", "2026-12-06")]), [2]);
  assert.deepEqual(repeatCounts([devin("a"), devin("b"), devin("c"), devin("d")]), [4]);
});

test("Devin and Cognition aliases share the repeat group and same-day pair exemption", async () => {
  const { evaluateCfoFlags } = await load();
  const { likePollingVendor } = await import("../lib/like-polling.ts");
  const devin = (id, payee, date = "2026-12-05", descriptor = null) =>
    row(id, date, 200, { payee, vendor: likePollingVendor(payee, descriptor) });
  const first = devin("a", "Devin");
  const second = devin("b", "Cognition");
  const third = devin("c", null, "2026-12-05", "Cognition top-up");
  const repeats = (transactions) => evaluateCfoFlags(input({ transactions })).flags
    .filter((f) => f.kind === "repeat").map((f) => f.charges.map((t) => t.id));
  assert.deepEqual(repeats([first, second]), []);
  assert.deepEqual(repeats([first, second, third]), [["a", "b", "c"]]);
  assert.deepEqual(repeats([first, devin("b", "Cognition", "2026-12-06")]), [["a", "b"]]);
});

test("different payees in one vendor group do not share repeats or spending history", async () => {
  const { evaluateCfoFlags } = await load();
  const domain = (payee) => ({ payee, vendor: "Domain", scope: "business", bucket: "Domain" });
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("namecheap-baseline", "2026-10-06", 20, domain("Namecheap")),
    row("namecheap-now", "2026-12-05", 75, domain("  NAMECHEAP  ")),
    row("cloudflare-now", "2026-12-05", 75, domain("Cloudflare")),
  ] }));
  assert.deepEqual(flags.filter((f) => f.kind === "repeat"), []);
  assert.deepEqual(flags.filter((f) => f.kind === "unusual").map((f) => [f.charge.id, f.newPayee, f.median]), [
    ["cloudflare-now", true, null], ["namecheap-now", false, 20],
  ]);
  assert.deepEqual(flags.filter((f) => f.kind === "spike").map((f) => [f.bucket, f.total]), [["Domain", 150]]);
});

test("uses three previous calendar months, including zero months and refunds, for both spending scopes", async () => {
  const { evaluateCfoFlags } = await load();
  const vendor = { scope: "business", bucket: "Vercel" };
  const transactions = [
    row("p1", "2026-09-01", 150), row("p2", "2026-10-05", 150),
    row("p3", "2026-12-02", 135.01),
    row("v1", "2026-09-12", 400, vendor), row("r", "2026-11-03", -100, vendor),
    row("v2", "2026-12-02", 135, vendor),
  ];
  const spikes = (other) => evaluateCfoFlags(input({ transactions, ...other })).flags.filter((f) => f.kind === "spike");
  assert.deepEqual(spikes(), [{ kind: "spike", scope: "personal", bucket: "Shopping", total: 135.01, average: 100 }]);
  transactions.push(row("v3", "2026-12-03", 0.01, vendor));
  assert.deepEqual(spikes().map((f) => f.scope), ["personal", "business"]);
  assert.deepEqual(spikes({ historyStarts: new Map([["main", "2026-09-02"]]) }), []);
});

test("flags charges above $300, new payees above $50, or over 2.5× the payee median", async () => {
  const { evaluateCfoFlags } = await load();
  const merchant = { payee: "well known" };
  const { flags } = evaluateCfoFlags(input({ transactions: [
    row("too-old", "2026-09-01", 500, merchant),
    row("median-a", "2026-09-02", 20, merchant), row("median-b", "2026-10-12", 40, merchant),
    row("median-boundary", "2026-12-02", 75, merchant),
    row("median-above", "2026-12-02", 75.01, merchant),
    row("new-boundary", "2026-12-02", 50),
    row("new-above", "2026-12-02", 50.01),
    row("large-prior", "2026-11-12", 300, { payee: "insurer" }),
    row("large-boundary", "2026-12-10", 300, { payee: "insurer" }),
    row("large-above", "2026-12-11", 300.01, { payee: "insurer" }),
  ] }));
  assert.deepEqual(flags.filter((f) => f.kind === "unusual").map((f) => [f.charge.id, f.large, f.newPayee, f.median]), [
    ["median-above", false, false, 30], ["new-above", false, true, null], ["large-above", true, false, null],
  ]);
  const partial = evaluateCfoFlags(input({ historyStarts: new Map([["main", "2026-10-01"]]), transactions: [row("new", "2026-12-02", 50.01)] }));
  assert.deepEqual(partial.flags, []);
  assert.deepEqual(partial.unknown, ["spending history"]);
});

test("payees seen on another account in the prior three months are not new", async () => {
  const { evaluateCfoFlags } = await load();
  const { flags, unknown } = evaluateCfoFlags(input({
    historyStarts: new Map([["main", "2026-08-01"], ["other", "2026-10-08"], ["archive", "2026-09-04"]]),
    transactions: [
      row("other-account", "2026-10-08", 10, { accountId: "other", payee: "Known Merchant" }),
      row("same-payee", "2026-12-05", 75, { payee: "  known   merchant " }),
      row("out-of-window", "2026-09-04", 10, { accountId: "archive", payee: "Old Merchant" }),
      row("new-again", "2026-12-05", 75, { payee: "Old Merchant" }),
      row("short-history", "2026-12-05", 75, { accountId: "other" }),
    ],
  }));
  assert.deepEqual(flags.filter((f) => f.kind === "unusual").map((f) => [f.charge.id, f.newPayee, f.median]), [
    ["new-again", true, null],
  ]);
  assert.deepEqual(unknown, ["spending history"]);
});

test("cash, card, Gemini, BofA and Merrill thresholds are strict; missing data is not a breach", async () => {
  const { evaluateCfoFlags } = await load();
  assert.deepEqual(evaluateCfoFlags(input()), { flags: [], unknown: [] });
  const { flags } = evaluateCfoFlags(input({
    moneyToSpend: 4999.99, cardOwed: 4000.01, geminiEur: 4.99,
    bofaSync: "2026-12-18T11:59:59Z", merrillUpdate: "2026-11-16T11:59:59Z",
  }));
  assert.deepEqual(flags.map((f) => [f.kind, f.check]), [
    ["runway", "cash"], ["runway", "card"], ["runway", "gemini"], ["stale", "bofa"], ["stale", "merrill"],
  ]);
  assert.deepEqual(evaluateCfoFlags(input({
    moneyToSpend: null, cardOwed: null, geminiEur: null, bofaSync: null, merrillUpdate: null, historyStarts: new Map(),
  })), { flags: [], unknown: ["transactions", "spending history", "cash", "card", "gemini", "bofa", "merrill"] });
  assert.deepEqual(evaluateCfoFlags(input({ geminiEur: null, geminiOut: true })).flags, [{ kind: "gemini-out" }]);
});

test("a new Merrill activity import keeps the update fresh without changing the balance", async () => {
  const { evaluateCfoFlags, latestMerrillUpdate } = await load();
  const oldBalance = "2026-11-01T12:00:00Z";
  const importTime = "2026-12-18T08:00:00-05:00";
  const stale = (merrillUpdate) => evaluateCfoFlags(input({ merrillUpdate })).flags
    .some((f) => f.kind === "stale" && f.check === "merrill");
  assert.ok(stale(latestMerrillUpdate(oldBalance)));
  assert.equal(latestMerrillUpdate(oldBalance, importTime, "2026-12-18T12:00:00Z"), importTime);
  assert.ok(!stale(latestMerrillUpdate(oldBalance, importTime)));
  assert.equal(latestMerrillUpdate("2026-12-20T12:00:00Z", importTime), "2026-12-20T12:00:00Z");
  assert.equal(latestMerrillUpdate(null, undefined, "unknown"), null);
});

test("a recent CSV account cannot borrow another account's spending baseline", async () => {
  const { evaluateCfoFlags } = await load();
  const recent = { accountId: "recent-csv", payee: "Merchant" };
  const transactions = [
    row("historical-shopping", "2026-09-01", 150),
    row("historical-travel", "2026-10-01", 150, { bucket: "Travel" }),
    row("legacy-shopping", "2026-12-05", 10),
    row("legacy-travel", "2026-12-05", 89, { bucket: "Travel" }),
    row("first-csv", "2026-12-06", 10, recent),
    row("higher-csv", "2026-12-08", 32, recent),
    row("new-csv", "2026-12-09", 70, { accountId: "recent-csv" }),
  ];
  const { flags, unknown } = evaluateCfoFlags(input({
    historyStarts: new Map([["main", "2026-08-01"], ["recent-csv", "2026-12-06"]]),
    transactions,
  }));
  assert.deepEqual(flags.filter((f) => f.kind === "spike").map((f) => f.bucket), ["Travel"]);
  assert.deepEqual(flags.filter((f) => f.kind === "unusual").map((f) => f.charge.id), ["legacy-travel"]);
  assert.deepEqual(unknown, ["spending history"]);
});

test("historical flags use the selected month's transactions and preceding baseline, without live checks", async () => {
  const { evaluateCfoFlags } = await load();
  const poke = { payee: "Poke", vendor: "Poke", scope: "business", bucket: "Poke" };
  const common = {
    now: new Date("2027-01-21T12:00:00Z"), canceled: { Poke: "2026-12-14" },
    moneyToSpend: 4000, cardOwed: 4500, geminiOut: true,
    transactions: [
      ...["09", "10", "11"].map((m) => row(`baseline-${m}`, `2026-${m}-01`, 100, { payee: "Store" })),
      row("baseline-dining", "2026-10-09", 65, { payee: "Restaurant", bucket: "Dining" }),
      row("previous-month-repeat", "2026-11-30", 25, { payee: "Cafe", bucket: "Dining" }),
      row("historical-repeat", "2026-12-02", 25, { payee: "Cafe", bucket: "Dining" }),
      row("historical-poke", "2026-12-15", 15, poke),
      row("historical-unusual", "2026-12-20", 310, { payee: "Store" }),
      row("month-end", "2026-12-31", 40, { payee: "Bistro", bucket: "Travel" }),
      row("current-poke", "2027-01-05", 15, poke),
      row("current-unusual", "2027-01-01", 600),
      row("current-repeat", "2027-01-01", 40, { payee: "Bistro", bucket: "Travel" }),
    ],
  };
  const past = evaluateCfoFlags(input(common));
  assert.deepEqual(past.unknown, []);
  assert.deepEqual(past.flags.map((f) => f.kind).sort(), ["canceled", "repeat", "spike", "unusual"]);
  assert.equal(past.flags.find((f) => f.kind === "canceled").charge.id, "historical-poke");
  assert.deepEqual(past.flags.find((f) => f.kind === "repeat").charges.map((t) => t.id), ["previous-month-repeat", "historical-repeat"]);
  assert.deepEqual(past.flags.find((f) => f.kind === "spike"), {
    kind: "spike", scope: "personal", bucket: "Shopping", total: 310, average: 100,
  });
  assert.equal(past.flags.find((f) => f.kind === "unusual").charge.id, "historical-unusual");
  assert.equal(past.flags.find((f) => f.kind === "unusual").median, 100);
  const current = evaluateCfoFlags(input({ ...common, selectedMonth: "2027-01" }));
  assert.deepEqual(current.flags.filter((f) => f.kind === "canceled").map((f) => f.charge.id), ["current-poke"]);
  assert.deepEqual(current.flags.find((f) => f.kind === "repeat").charges.map((t) => t.id), ["month-end", "current-repeat"]);
  assert.ok(current.flags.some((f) => f.kind === "gemini-out"));
});
