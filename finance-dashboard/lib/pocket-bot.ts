import "server-only";
import { getServerSupabase, isSupabaseConfigured } from "@/lib/db/server";

// Pocket Bot's break-even band Lucas approved for the launch dashboard.
export const POCKET_BOT_BREAK_EVEN_MIN = 85;
export const POCKET_BOT_BREAK_EVEN_MAX = 100;

const PRODUCT = /pocket bot/i;
const PAGE = 1000;

export interface PocketBotGumroadRow {
  external_id: string | null;
  date: string;
  payee: string | null;
  amount: number;
  raw_data?: unknown;
}

export interface PocketBotLicenseRow {
  edition: string;
  license_key_hash: string;
  copy_number: number;
  first_activated_at: string;
}

export interface PocketBotCounterRow {
  edition: string;
  last_copy_number: number;
}

export interface PocketBotReconciliation {
  configured: boolean;
  licensesConfigured: boolean;
  salesLoaded: boolean;
  error: string | null;
  month: string;
  activeKeys: number | null;
  multiEditionKeys: number | null;
  licenseRows: number | null;
  serialCopies: number | null;
  serialDelta: number | null;
  sales: number;
  grossSales: number;
  fees: number;
  netPayout: number;
  monthSales: number;
  monthGrossSales: number;
  monthFees: number;
  monthNetPayout: number;
  unactivatedSaleKeys: number | null;
  unsoldActivationRows: number | null;
  saleKeysWithoutHash: number;
  breakEvenMin: number;
  breakEvenMax: number;
  breakEvenProgress: number;
}

type Metrics = Omit<PocketBotReconciliation, "configured" | "licensesConfigured" | "salesLoaded" | "error">;

const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = (rows: Array<{ amount: number }>) => rows.reduce((total, row) => total + row.amount, 0);

function raw(row: PocketBotGumroadRow): Record<string, unknown> {
  return row.raw_data && typeof row.raw_data === "object" ? row.raw_data as Record<string, unknown> : {};
}

function saleId(row: PocketBotGumroadRow): string | null {
  const data = raw(row);
  if (typeof data.sale_id === "string" && data.sale_id) return data.sale_id;
  if (row.external_id?.startsWith("gumroad:")) return row.external_id.slice("gumroad:".length).split(":")[0] || null;
  return null;
}

function productName(row: PocketBotGumroadRow): string {
  const data = raw(row);
  if (typeof data.product === "string") return data.product;
  return (row.payee ?? "").replace(/^gumroad\s*·\s*/i, "");
}

function saleLicenseKeyHash(row: PocketBotGumroadRow): string | null {
  const hash = raw(row).license_key_hash;
  return typeof hash === "string" && hash ? hash : null;
}

const LEGACY_EDITIONS: Record<string, string> = { lucas: "carlos", walt: "arnold" };
const canonicalEdition = (edition: string) => LEGACY_EDITIONS[edition] ?? edition;

export function summarizePocketBot(
  gumroadRows: PocketBotGumroadRow[],
  licenses: PocketBotLicenseRow[] | null,
  counters: PocketBotCounterRow[] | null,
  today: string,
): Metrics {
  const month = today.slice(0, 7);
  const salesById = new Map<string, PocketBotGumroadRow>();
  for (const row of gumroadRows) {
    const id = saleId(row);
    if (id && raw(row).source === "gumroad" && row.amount > 0 && PRODUCT.test(productName(row))) salesById.set(id, row);
  }
  const saleIds = new Set(salesById.keys());
  const saleRows = Array.from(salesById.values());
  const feeRows = gumroadRows.filter((row) => {
    const data = raw(row);
    return data.source === "gumroad" && typeof data.of === "string" && saleIds.has(data.of) && row.amount < 0;
  });
  const inMonth = <T extends { date: string }>(rows: T[]) => rows.filter((row) => row.date.startsWith(month));
  const monthSaleRows = inMonth(saleRows);
  const monthFeeRows = inMonth(feeRows);

  const activeKeys = licenses ? new Set(licenses.map((row) => `${row.license_key_hash}\0${canonicalEdition(row.edition)}`)).size : null;
  const editionsByHash = new Map<string, Set<string>>();
  for (const row of licenses ?? []) {
    const editions = editionsByHash.get(row.license_key_hash) ?? new Set<string>();
    editions.add(canonicalEdition(row.edition));
    editionsByHash.set(row.license_key_hash, editions);
  }
  const multiEditionKeys = licenses
    ? Array.from(editionsByHash.values()).filter((editions) => editions.size > 1).length
    : null;
  const licenseRows = licenses?.length ?? null;
  const saleHashes = saleRows.map(saleLicenseKeyHash);
  const soldHashes = new Set(saleHashes.filter((hash): hash is string => !!hash));
  const saleKeysWithoutHash = saleHashes.filter((hash) => !hash).length;
  const activatedSaleKeys = licenses === null
    ? null
    : Array.from(soldHashes).filter((hash) => editionsByHash.has(hash)).length;
  const unactivatedSaleKeys = activatedSaleKeys === null ? null : soldHashes.size - activatedSaleKeys;
  const matchedActivationRows = activatedSaleKeys ?? 0;
  const unsoldActivationRows = activeKeys === null || saleKeysWithoutHash > 0 ? null : activeKeys - matchedActivationRows;
  const serialCopies = counters ? counters.reduce((total, row) => total + row.last_copy_number, 0) : null;
  const sales = saleRows.length;
  const grossSales = r2(sum(saleRows));
  const fees = r2(-sum(feeRows));
  const monthGrossSales = r2(sum(monthSaleRows));
  const monthFees = r2(-sum(monthFeeRows));

  return {
    month,
    activeKeys,
    multiEditionKeys,
    licenseRows,
    serialCopies,
    serialDelta: serialCopies === null || licenseRows === null ? null : serialCopies - licenseRows,
    sales,
    grossSales,
    fees,
    netPayout: r2(grossSales - fees),
    monthSales: monthSaleRows.length,
    monthGrossSales,
    monthFees,
    monthNetPayout: r2(monthGrossSales - monthFees),
    unactivatedSaleKeys,
    unsoldActivationRows,
    saleKeysWithoutHash,
    breakEvenMin: POCKET_BOT_BREAK_EVEN_MIN,
    breakEvenMax: POCKET_BOT_BREAK_EVEN_MAX,
    breakEvenProgress: Math.min(100, Math.round((monthSaleRows.length / POCKET_BOT_BREAK_EVEN_MAX) * 100)),
  };
}

const emptyMetrics = (today: string): Metrics => summarizePocketBot([], null, null, today);

async function lp<T>(query: string): Promise<T> {
  const url = (process.env.LP_SUPABASE_URL ?? "").trim().replace(/\/$/, "");
  const key = (process.env.LP_SUPABASE_KEY ?? "").trim();
  const res = await fetch(`${url}/rest/v1/${query}`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`Like Polling licenses: HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

async function loadLicenseData(): Promise<{ licenses: PocketBotLicenseRow[]; counters: PocketBotCounterRow[] }> {
  const licenses: PocketBotLicenseRow[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const rows = await lp<PocketBotLicenseRow[]>(
      `pocket_bot_licenses?select=edition,license_key_hash,copy_number,first_activated_at&order=edition.asc,copy_number.asc&offset=${offset}&limit=${PAGE}`,
    );
    licenses.push(...rows);
    if (rows.length < PAGE) break;
  }
  const counters = await lp<PocketBotCounterRow[]>("pocket_bot_serial_counters?select=edition,last_copy_number&order=edition.asc");
  return { licenses, counters };
}

async function loadGumroadRows(): Promise<PocketBotGumroadRow[]> {
  const db = getServerSupabase();
  const { data: account, error: accountError } = await db.from("accounts")
    .select("id").eq("external_id", "gumroad:sales").maybeSingle();
  if (accountError) throw new Error(accountError.message);
  if (!account) throw new Error("Gumroad sales have not synced yet");

  const rows: PocketBotGumroadRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db.from("transactions")
      .select("external_id, date, payee, amount, raw_data")
      .eq("account_id", account.id)
      .order("date", { ascending: true })
      .order("external_id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as PocketBotGumroadRow[]).map((row) => ({ ...row, amount: Number(row.amount) })));
    if (!data || data.length < PAGE) return rows;
  }
}

export async function loadPocketBotReconciliation(today = new Date().toISOString().slice(0, 10)): Promise<PocketBotReconciliation> {
  const licensesConfigured = !!(process.env.LP_SUPABASE_URL && process.env.LP_SUPABASE_KEY);
  if (!isSupabaseConfigured()) {
    return { ...emptyMetrics(today), configured: false, licensesConfigured, salesLoaded: false, error: null };
  }

  const message = (err: unknown) => err instanceof Error ? err.message : String(err);
  interface LicenseDataResult {
    licenses: PocketBotLicenseRow[] | null;
    counters: PocketBotCounterRow[] | null;
    error: string | null;
  }
  const licenseDataPromise: Promise<LicenseDataResult> = licensesConfigured
    ? loadLicenseData()
      .then(({ licenses, counters }) => ({ licenses, counters, error: null }))
      .catch((err) => ({ licenses: null, counters: null, error: message(err) }))
    : Promise.resolve({ licenses: null, counters: null, error: null });
  const [gumroad, licenseData] = await Promise.all([
    loadGumroadRows()
      .then((rows) => ({ rows, error: null as string | null }))
      .catch((err) => ({ rows: [] as PocketBotGumroadRow[], error: message(err) })),
    licenseDataPromise,
  ]);
  const metrics = summarizePocketBot(gumroad.rows, licenseData.licenses, licenseData.counters, today);
  const error = [gumroad.error, licenseData.error].filter(Boolean).join("; ") || null;
  return { ...metrics, configured: true, licensesConfigured, salesLoaded: !gumroad.error, error };
}
