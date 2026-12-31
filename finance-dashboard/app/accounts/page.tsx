import type { Metadata } from "next";
import VaultNav from "@/components/VaultNav";
import { getDashboardData } from "@/lib/data";
import { fmtUsd2 } from "@/lib/format";
import { ONE_OFF, type LikePollingSummary } from "@/lib/like-polling";
import { NOT_RECORDED, OWNER_LABEL, masterKeyAccounts, type MasterKeyAccount } from "@/lib/master-key";
import { loadPocketBotReconciliation, type PocketBotReconciliation } from "@/lib/pocket-bot";

export const metadata: Metadata = { title: "Accounts | Vault" };
export const dynamic = "force-dynamic";

interface Cost {
  main: string;
  detail: string;
  verified: boolean;
}

const find = (list: Array<{ name: string }>, vendor: string) => list.find((v) => v.name.startsWith(vendor));

function costOf(a: MasterKeyAccount, lp: LikePollingSummary): Cost {
  if (a.canceled) {
    const paid = a.vaultVendor ? (find(lp.vendors, a.vaultVendor) as { total: number } | undefined)?.total : undefined;
    return { main: "Canceled", detail: `Lucas stopped paying in ${a.canceled}${paid ? ` · ${fmtUsd2(paid)} in Vault's last 12 months` : ""}`, verified: true };
  }
  if (!a.vaultVendor) return {
    main: a.costNote?.startsWith("No monthly") ? "No monthly bill" : "Unknown",
    detail: a.costNote?.replace(/^No monthly bill;\s*/i, "") ?? "Not in Vault.",
    verified: false,
  };
  const last12 = find(lp.vendors, a.vaultVendor) as { total: number } | undefined;
  const month = (find(lp.thisMonth, a.vaultVendor) as { total: number } | undefined)?.total ?? 0;
  const plan = find(lp.plan.vendors, a.vaultVendor) as { monthly: number } | undefined;
  if (plan) return { main: `${fmtUsd2(plan.monthly)}/mo`, detail: `Vault monthly plan · ${fmtUsd2(month)} billed this month`, verified: true };
  if (!last12) return { main: "Unknown", detail: "No charges in Vault's last 12 months.", verified: false };
  if (ONE_OFF.has(a.vaultVendor)) return { main: "Not monthly", detail: `One-off or yearly · ${fmtUsd2(last12.total)} in Vault's last 12 months`, verified: true };
  return { main: fmtUsd2(month), detail: "Billed this month in Vault · no fixed plan", verified: true };
}

const pill = (ok: boolean) =>
  `inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${ok ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function reconciliationLine(data: PocketBotReconciliation) {
  if (data.activeKeys === null) return "License data is unavailable; Gumroad sales cannot be matched to active buyer keys.";
  const multiEdition = data.multiEditionKeys
    ? ` · Multi-edition anomaly: ${data.multiEditionKeys} license ${data.multiEditionKeys === 1 ? "key unlocks" : "keys unlock"} multiple editions`
    : "";
  if (data.error) return `Pocket Bot sales data is incomplete; these counts are not reliable yet${multiEdition}`;
  if (data.sales === 0 && data.activeKeys === 0 && data.serialDelta === 0) return "No Pocket Bot sales or activations yet · serial counters match";
  const activationParts: string[] = [];
  if ((data.unactivatedSaleKeys ?? 0) > 0) activationParts.push(`${plural(data.unactivatedSaleKeys!, "sold key")} not activated yet`);
  if ((data.unsoldActivationRows ?? 0) > 0) activationParts.push(`${plural(data.unsoldActivationRows!, "active edition row")} without a matching Gumroad sale key`);
  if (data.saleKeysWithoutHash > 0) activationParts.push(`${plural(data.saleKeysWithoutHash, "Gumroad sale")} missing synced license key data`);
  const activation = activationParts.length ? activationParts.join(" · ") : "Sales and active keys match";
  if (data.serialDelta === null) return `${activation} · serial counters unavailable${multiEdition}`;
  const serials = data.serialDelta === 0
    ? "serial counters match"
    : data.serialDelta > 0
      ? `${plural(data.serialDelta, "serial number")} missing a license row`
      : `${plural(-data.serialDelta, "license row")} missing a serial number`;
  return `${activation} · ${serials}${multiEdition}`;
}

function PocketBotCard({ data }: { data: PocketBotReconciliation }) {
  const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" })
    .format(new Date(`${data.month}-02T00:00:00Z`));
  const keys = data.activeKeys === null ? "licenses unavailable" : plural(data.activeKeys, "active edition activation");
  const noActivity = data.sales === 0 && data.activeKeys === 0 && data.serialDelta === 0;
  const reconciled = !data.error && !noActivity && data.unactivatedSaleKeys === 0 && data.unsoldActivationRows === 0 && data.saleKeysWithoutHash === 0 && data.serialDelta === 0 && !data.multiEditionKeys;
  const status = data.error ? "Check" : noActivity ? "No sales yet" : reconciled ? "Reconciled" : "Check";
  return (
    <section aria-labelledby="pocket-bot-check" className="mb-6 rounded-xl border border-emerald-100 bg-white px-4 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="pocket-bot-check" className="text-base font-semibold text-slate-900">Pocket Bot license &amp; payout check</h2>
        <span className={pill(reconciled)}>{status}</span>
      </div>
      <p className="mt-2 text-lg font-semibold leading-snug text-slate-900">
        {keys} · {data.salesLoaded
          ? `${plural(data.sales, "Gumroad sale")} · ${fmtUsd2(data.netPayout)} net payout`
          : "Gumroad sales unavailable"}
      </p>
      <p className="mt-1 text-sm text-slate-600">{reconciliationLine(data)}</p>
      {data.error && <p className="mt-2 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">Some Pocket Bot data did not load: {data.error}</p>}

      <div className="mt-4 rounded-lg bg-emerald-50/70 px-3 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
          <p className="font-medium text-slate-900">{monthLabel} break-even</p>
          <p className="tabular-nums text-slate-700">
            {data.salesLoaded
              ? `${data.monthSales} of ${data.breakEvenMin}–${data.breakEvenMax} sales · ${fmtUsd2(data.monthNetPayout)} net`
              : "Monthly sales unavailable"}
          </p>
        </div>
        {data.salesLoaded && (
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-white" role="progressbar"
            aria-valuemin={0} aria-valuemax={data.breakEvenMax} aria-valuenow={data.monthSales}
            aria-label={`${data.monthSales} of ${data.breakEvenMin} to ${data.breakEvenMax} monthly break-even sales`}>
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${data.breakEvenProgress}%` }} />
          </div>
        )}
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          Net payout is synced Pocket Bot sales minus Gumroad fees; bank deposit timing is not matched here.
        </p>
      </div>
    </section>
  );
}

export default async function AccountsPage() {
  const [{ likePolling }, pocketBot] = await Promise.all([getDashboardData(), loadPocketBotReconciliation()]);
  const rows = masterKeyAccounts
    .map((a) => ({ ...a, cost: costOf(a, likePolling) }))
    .sort((a, b) => Number(!!a.canceled) - Number(!!b.canceled));
  const active = rows.filter((r) => !r.canceled);
  const n = active.length;
  const done = [
    ["On company email", active.filter((r) => r.owner === "company").length],
    ["Team accounts", active.filter((r) => r.type === "Team").length],
    ["2FA location recorded", active.filter((r) => r.recovery !== NOT_RECORDED).length],
    ["Handover doc ready", active.filter((r) => r.handover === "Ready").length],
  ] as const;

  return (
    <main className="mx-auto max-w-6xl px-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-6">
      <VaultNav current="/accounts" />
      <header className="my-6 space-y-1">
        <p className="text-sm text-emerald-800">Like Polling</p>
        <h1 className="text-3xl font-semibold text-slate-900">Accounts &amp; Master Key</h1>
        <p className="text-base text-slate-600">Every account a buyer would take over, and what is still missing before a sale.</p>
      </header>

      <p className="mb-4 rounded-md bg-sky-50 px-3 py-2 text-sm leading-relaxed text-sky-900">
        Status only. Passwords, API keys, tokens and 2FA or recovery codes are never stored in Vault; this page only says where they are kept.
      </p>

      <PocketBotCard data={pocketBot} />

      <ul className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {done.map(([label, count]) => (
          <li key={label} className="rounded-xl border border-emerald-100 bg-white px-3 py-3">
            <p className="text-2xl font-semibold tabular-nums text-slate-900">
              {count}<span className="text-base font-normal text-slate-500"> of {n}</span>
            </p>
            <p className="text-sm text-slate-600">{label}</p>
          </li>
        ))}
      </ul>

      <ol className="space-y-3 md:hidden">
        {rows.map((r) => (
          <li key={r.service} className={`rounded-xl border px-4 py-4 ${r.canceled ? "border-slate-200 bg-slate-50" : "border-emerald-100 bg-white"}`}>
            <h2 className="text-base font-bold text-slate-900">{r.service}{r.canceled && <span className="ml-2 align-middle text-xs font-medium text-slate-500">Canceled</span>}</h2>
            <p className="text-sm text-slate-600">{r.use}</p>
            {r.note && <p className="mt-1 break-words text-sm text-slate-500">{r.note}</p>}
            <dl className="mt-3 grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-2 text-sm">
              <dt className="text-slate-500">Owner email</dt>
              <dd><span className={pill(r.owner === "company")}>{OWNER_LABEL[r.owner]}</span></dd>
              <dt className="text-slate-500">Account type</dt>
              <dd className="text-slate-800">{r.type}</dd>
              <dt className="text-slate-500">Monthly cost</dt>
              <dd>
                <span className="font-medium tabular-nums text-slate-900">{r.cost.main}</span>
                <span className="block text-xs text-slate-500">{r.cost.detail}</span>
                <span className={`mt-1 ${pill(r.cost.verified)}`}>{r.cost.verified ? "Matched to Vault" : "Not in Vault"}</span>
              </dd>
              <dt className="text-slate-500">2FA / recovery</dt>
              <dd>{r.canceled ? <span className="text-slate-500">Not needed</span> : <span className={pill(r.recovery !== NOT_RECORDED)}>{r.recovery}</span>}</dd>
              <dt className="text-slate-500">Handover doc</dt>
              <dd>{r.canceled ? <span className="text-slate-500">Not needed</span> : <span className={pill(r.handover === "Ready")}>{r.handover}</span>}</dd>
            </dl>
          </li>
        ))}
      </ol>

      <div className="hidden overflow-hidden rounded-xl border border-emerald-100 bg-white md:block">
        <table className="w-full text-left text-sm">
          <thead className="bg-emerald-50/60 text-xs text-slate-600">
            <tr>
              <th className="px-4 py-3 font-medium">Account</th>
              <th className="px-3 py-3 font-medium">Owner email</th>
              <th className="px-3 py-3 font-medium">Type</th>
              <th className="px-3 py-3 font-medium">Monthly cost</th>
              <th className="px-3 py-3 font-medium">2FA / recovery codes</th>
              <th className="px-3 py-3 font-medium">Handover doc</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-emerald-50 align-top">
            {rows.map((r) => (
              <tr key={r.service} className={r.canceled ? "bg-slate-50" : undefined}>
                <td className="px-4 py-3">
                  <p className="font-semibold text-slate-900">{r.service}{r.canceled && <span className="ml-2 text-xs font-medium text-slate-500">Canceled</span>}</p>
                  <p className="text-slate-600">{r.use}</p>
                  {r.note && <p className="break-words text-xs text-slate-500">{r.note}</p>}
                </td>
                <td className="px-3 py-3"><span className={pill(r.owner === "company")}>{OWNER_LABEL[r.owner]}</span></td>
                <td className="px-3 py-3 text-slate-800">{r.type}</td>
                <td className="px-3 py-3">
                  <p className="font-medium tabular-nums text-slate-900">{r.cost.main}</p>
                  <p className="text-xs text-slate-500">{r.cost.detail}</p>
                  <span className={`mt-1 ${pill(r.cost.verified)}`}>{r.cost.verified ? "Matched to Vault" : "Not in Vault"}</span>
                </td>
                <td className="px-3 py-3">{r.canceled ? <span className="text-slate-500">Not needed</span> : <span className={pill(r.recovery !== NOT_RECORDED)}>{r.recovery}</span>}</td>
                <td className="px-3 py-3">{r.canceled ? <span className="text-slate-500">Not needed</span> : <span className={pill(r.handover === "Ready")}>{r.handover}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        Costs come from Vault’s Like Polling charges; “Unknown” means Vault has no matching charge. “Not verified” means the account’s owner or type still needs checking by Lucas.
      </p>
    </main>
  );
}
