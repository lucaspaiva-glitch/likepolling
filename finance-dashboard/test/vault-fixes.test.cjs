const assert = require("node:assert/strict");
const { registerHooks } = require("node:module");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const dashboard = pathToFileURL(`${__dirname}/../`);

test("Vault fixes keep real loans in net worth, classify sales, omit missing visitor deltas, and describe the live org", async (t) => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.ts`, dashboard).href, context);
      if (specifier.startsWith("./") && context.parentURL?.includes("/finance-dashboard/lib/")) return next(new URL(`${specifier}.ts`, context.parentURL).href, context);
      if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());

  const { summarizeAccountBalances } = await import(new URL("lib/data.ts", dashboard));
  const account = (id, type, balance, external_id = null) => ({
    id, name: id, type, institution: null, balance, currency: "USD", updated_at: "2026-12-31T00:00:00Z", external_id,
  });
  const totals = summarizeAccountBalances([
    account("cash", "cash", 1000),
    account("brokerage", "investment", 500),
    account("card", "credit", -100),
    account("mortgage", "loan", -200),
    account("tax", "loan", -150, "csv:manual:estimated taxes"),
  ], new Set());
  assert.equal(totals.assets, 1500);
  assert.equal(totals.liabilities, 450);
  assert.equal(totals.cardOwed, 100);
  assert.equal(totals.estimatedTaxes, 150);
  assert.equal(totals.assets - totals.liabilities + totals.estimatedTaxes, 1200);

  const { likePollingSummary } = await import(new URL("lib/like-polling.ts", dashboard));
  const sale = (id, payee, gumroad) => ({
    id, account_id: "gumroad", date: "2026-12-20", payee, amount: 5,
    category: "Like Polling revenue", type: "income", gumroad,
  });
  const summary = likePollingSummary([
    sale("report", "Gumroad · Extended Artist Report", { product: "Extended Artist Report" }),
    sale("ad", "Gumroad · Homepage ad spot", { product: "Homepage ad spot" }),
    sale("arnold", "Gumroad · Pocket Bot", { product: "Pocket Bot", variants: { Version: "Arnold — Pocket CFO" } }),
    sale("alan", "Gumroad · Pocket Bot · Alan", { product: "Pocket Bot · Alan" }),
    sale("generic-bot", "Gumroad · Pocket Bot", { product: "Pocket Bot" }),
    sale("other", "Gumroad · CSV data pack", { product: "CSV data pack" }),
  ], new Map(), "2026-12-28", "2026-12");
  assert.deepEqual(summary.units, {
    reports: 1,
    ads: 1,
    pocketBots: { carlos: 0, arnold: 1, alan: 1, unknown: 1 },
    other: 1,
  });
  assert.deepEqual(summary.monthView.units, summary.units);

  const { buildMonthlySummaries } = await import(new URL("lib/monthly.ts", dashboard));
  const monthly = buildMonthlySummaries({
    months: ["2026-11", "2026-12"],
    todayIso: "2026-12-28",
    transactions: [],
    flows: new Map(),
    portfolioSeries: [],
    visitorsByMonth: new Map([["2026-11", 1000]]),
  });
  const december = monthly.find((row) => row.month === "2026-12");
  assert.equal(december.visitors, null);
  assert.deepEqual(december.visitorsDelta, { previous: null, diff: null, pct: null });

  const { masterKeyAccounts } = await import(new URL("lib/master-key.ts", dashboard));
  const devin = masterKeyAccounts.find((row) => row.service === "Devin");
  assert.equal(devin.use, "Runs Carlos, Arnold, Alan and Victor");
  assert.match(devin.note, /Victor is the read-only red-team critic/);
  assert.doesNotMatch(`${devin.use} ${devin.note}`, /Walt/);
  const gumroad = masterKeyAccounts.find((row) => row.service === "Gumroad");
  assert.doesNotMatch(gumroad.use, /ad spots/);
  const signing = masterKeyAccounts.find((row) => row.service === "Pocket Bot release signing");
  assert.match(signing.note, /currently web-app only/);
});
