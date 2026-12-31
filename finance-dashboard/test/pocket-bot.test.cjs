const assert = require("node:assert/strict");
const { registerHooks } = require("node:module");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const dashboard = pathToFileURL(`${__dirname}/../`);

test("Pocket Bot summary matches activated keys, serials, sales, fees and monthly break-even", async (t) => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.ts`, dashboard).href, context);
      if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());

  const { summarizePocketBot } = await import(new URL("lib/pocket-bot.ts", dashboard));
  const sale = (saleId, date, amount) => ({
    external_id: `gumroad:${saleId}`,
    date,
    payee: "Gumroad · Pocket Bot — Offline Brand Manager",
    amount,
    raw_data: { source: "gumroad", sale_id: saleId, product: "Pocket Bot — Offline Brand Manager" },
  });
  const rows = [
    sale("sale-1", "2026-12-20", 5),
    sale("sale-2", "2026-11-20", 5),
    {
      external_id: "gumroad:sale-1:fee",
      date: "2026-12-20",
      payee: "Gumroad fee",
      amount: -0.93,
      raw_data: { source: "gumroad", of: "sale-1" },
    },
    {
      external_id: "gumroad:other-sale",
      date: "2026-12-20",
      payee: "Gumroad · Extended Artist Report",
      amount: 7,
      raw_data: { source: "gumroad", sale_id: "other-sale", product: "Extended Artist Report" },
    },
  ];

  const summary = summarizePocketBot(rows, [
    { edition: "alan", license_key_hash: "hash-1", copy_number: 1, first_activated_at: "2026-12-20T12:00:00Z" },
    { edition: "walt", license_key_hash: "hash-2", copy_number: 1, first_activated_at: "2026-12-21T12:00:00Z" },
  ], [
    { edition: "alan", last_copy_number: 1 },
    { edition: "walt", last_copy_number: 1 },
  ], "2026-12-28");

  assert.equal(summary.activeKeys, 2);
  assert.equal(summary.multiEditionKeys, 0);
  assert.equal(summary.licenseRows, 2);
  assert.equal(summary.serialCopies, 2);
  assert.equal(summary.serialDelta, 0);
  assert.equal(summary.sales, 2);
  assert.equal(summary.grossSales, 10);
  assert.equal(summary.fees, 0.93);
  assert.equal(summary.netPayout, 9.07);
  assert.equal(summary.monthSales, 1);
  assert.equal(summary.monthNetPayout, 4.07);
  assert.equal(summary.activationDelta, 0);
  assert.equal(summary.breakEvenMin, 85);
  assert.equal(summary.breakEvenMax, 100);
});

test("Pocket Bot reconciliation counts hash-edition rows and surfaces multi-edition keys", async (t) => {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.ts`, dashboard).href, context);
      if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());

  const { summarizePocketBot } = await import(new URL("lib/pocket-bot.ts", dashboard));
  const rows = [{
    external_id: "gumroad:sale-1",
    date: "2026-12-20",
    payee: "Gumroad · Pocket Bot",
    amount: 5,
    raw_data: { source: "gumroad", sale_id: "sale-1", product: "Pocket Bot" },
  }];
  const summary = summarizePocketBot(rows, [
    { edition: "carlos", license_key_hash: "same-hash", copy_number: 1, first_activated_at: "2026-12-20T12:00:00Z" },
    { edition: "arnold", license_key_hash: "same-hash", copy_number: 1, first_activated_at: "2026-12-20T12:05:00Z" },
  ], [
    { edition: "carlos", last_copy_number: 1 },
    { edition: "arnold", last_copy_number: 1 },
  ], "2026-12-28");

  assert.equal(summary.activeKeys, 2);
  assert.equal(summary.multiEditionKeys, 1);
  assert.equal(summary.activationDelta, -1);
});
