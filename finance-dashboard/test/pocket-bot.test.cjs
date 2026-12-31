const assert = require("node:assert/strict");
const { registerHooks } = require("node:module");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const dashboard = pathToFileURL(`${__dirname}/../`);

async function loadSummarize(t) {
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier.startsWith("@/")) return next(new URL(`${specifier.slice(2)}.ts`, dashboard).href, context);
      if (specifier === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
      return next(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const { summarizePocketBot } = await import(new URL("lib/pocket-bot.ts", dashboard));
  return summarizePocketBot;
}

const sale = (saleId, date, amount, licenseHash) => ({
  external_id: `gumroad:${saleId}`,
  date,
  payee: "Gumroad · Pocket Bot — Offline Brand Manager",
  amount,
  raw_data: { source: "gumroad", sale_id: saleId, product: "Pocket Bot — Offline Brand Manager", license_key_hash: licenseHash },
});

const license = (edition, hash) => ({
  edition,
  license_key_hash: hash,
  copy_number: 1,
  first_activated_at: "2026-12-20T12:00:00Z",
});

test("Pocket Bot summary matches activated keys, serials, sales, fees and monthly break-even", async (t) => {
  const summarizePocketBot = await loadSummarize(t);
  const rows = [
    sale("sale-1", "2026-12-20", 5, "hash-1"),
    sale("sale-2", "2026-11-20", 5, "hash-2"),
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
    license("alan", "hash-1"),
    license("walt", "hash-2"),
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
  assert.equal(summary.unactivatedSaleKeys, 0);
  assert.equal(summary.unsoldActivationRows, 0);
  assert.equal(summary.saleKeysWithoutHash, 0);
  assert.equal(summary.breakEvenMin, 85);
  assert.equal(summary.breakEvenMax, 100);
});

test("Pocket Bot reconciliation surfaces multi-edition keys and hidden unactivated sales", async (t) => {
  const summarizePocketBot = await loadSummarize(t);
  const rows = [
    sale("sale-1", "2026-12-20", 5, "same-hash"),
    sale("sale-2", "2026-12-20", 5, "unactivated-hash"),
  ];
  const summary = summarizePocketBot(rows, [
    license("carlos", "same-hash"),
    license("arnold", "same-hash"),
  ], [
    { edition: "carlos", last_copy_number: 1 },
    { edition: "arnold", last_copy_number: 1 },
  ], "2026-12-28");

  assert.equal(summary.activeKeys, 2);
  assert.equal(summary.multiEditionKeys, 1);
  assert.equal(summary.unactivatedSaleKeys, 1);
  assert.equal(summary.unsoldActivationRows, 1);
  assert.equal(summary.saleKeysWithoutHash, 0);
});

test("Pocket Bot reconciliation treats legacy edition aliases as canonical editions", async (t) => {
  const summarizePocketBot = await loadSummarize(t);
  const summary = summarizePocketBot([
    sale("sale-1", "2026-12-20", 5, "legacy-hash"),
  ], [
    license("walt", "legacy-hash"),
    license("arnold", "legacy-hash"),
  ], [], "2026-12-28");

  assert.equal(summary.activeKeys, 1);
  assert.equal(summary.multiEditionKeys, 0);
  assert.equal(summary.unactivatedSaleKeys, 0);
  assert.equal(summary.unsoldActivationRows, 0);
});


test("Pocket Bot reconciliation does not call activations unsold when sale key data is missing", async (t) => {
  const summarizePocketBot = await loadSummarize(t);
  const row = sale("sale-1", "2026-12-20", 5, null);
  const summary = summarizePocketBot([row], [license("carlos", "unknown-hash")], [], "2026-12-28");

  assert.equal(summary.saleKeysWithoutHash, 1);
  assert.equal(summary.unsoldActivationRows, null);
});
