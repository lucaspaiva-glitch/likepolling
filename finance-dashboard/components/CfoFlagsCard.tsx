import type { CfoFlag, CfoFlagReport, FlagInput, FlagTransaction } from "@/lib/cfo-flags";
import { fmtDate, fmtPct, fmtUsd2 } from "@/lib/format";

const inputLabels: Record<FlagInput, string> = {
  transactions: "transactions",
  "spending history": "three months of spending history",
  cash: "Money to Spend",
  card: "card balance",
  gemini: "Gemini credit",
  bofa: "Bank of America sync",
  merrill: "Merrill update",
};

const euro = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const merchant = (charge: FlagTransaction) => charge.vendor ?? (charge.payee?.trim() || "Unknown payee");
const chargeText = (charge: FlagTransaction) => `${fmtUsd2(charge.spend)} on ${fmtDate(charge.date, true)}`;

function describeFlag(flag: CfoFlag, monthLabel: string): [string, string] {
  switch (flag.kind) {
    case "canceled":
      return [`${flag.vendor} charged after cancellation`, `${chargeText(flag.charge)} · canceled ${fmtDate(flag.since, true)}`];
    case "repeat": {
      const first = flag.charges[0];
      const last = flag.charges[flag.charges.length - 1];
      const dates = first.date === last.date ? fmtDate(first.date) : `${fmtDate(first.date)}–${fmtDate(last.date)}`;
      return [`Possible repeat charge: ${merchant(first)}`, `${flag.charges.length} charges of ${fmtUsd2(first.spend)} · ${dates}`];
    }
    case "spike":
      return [
        `${flag.scope === "business" ? "Like Polling" : "Personal"} spending spike: ${flag.bucket}`,
        `${fmtUsd2(flag.total)} in ${monthLabel} · ${fmtPct(flag.total / flag.average - 1)} above the 3-month average of ${fmtUsd2(flag.average)}`,
      ];
    case "unusual": {
      const reasons = [
        flag.large ? "over $300" : null,
        flag.newPayee ? "no charge in the prior 3 months" : null,
        flag.median !== null ? `over 2.5× this payee’s median of ${fmtUsd2(flag.median)}` : null,
      ].filter(Boolean);
      return [`Unusual charge: ${merchant(flag.charge)}`, [chargeText(flag.charge), ...reasons].join(" · ")];
    }
    case "runway":
      if (flag.check === "cash") return ["Money to Spend is low", `${fmtUsd2(flag.value)} available · below $5,000`];
      if (flag.check === "card") return ["Credit card owed is high", `${fmtUsd2(flag.value)} owed · above $4,000`];
      return ["Like Polling Gemini credit is low", `${euro.format(flag.value)} left (Vault estimate) · below €5`];
    case "gemini-out":
      return ["Like Polling Gemini is out of credit", "Vault recorded a no-credit alert."];
    case "stale": {
      const label = flag.check === "bofa" ? "Bank of America sync" : "Merrill update";
      const limit = flag.check === "bofa" ? 3 : 35;
      return [`${label} is overdue`, `Last recorded ${fmtDate(flag.updatedAt, true)} · more than ${limit} days ago`];
    }
  }
}

const priority: Record<CfoFlag["kind"], number> = {
  "gemini-out": 0, runway: 1, stale: 2, canceled: 3, repeat: 4, spike: 5, unusual: 6,
};

export default function CfoFlagsCard({ report, monthLabel, isCurrent }: {
  report: CfoFlagReport | null;
  monthLabel: string;
  isCurrent: boolean;
}) {
  const flags = [...(report?.flags ?? [])].sort((a, b) => priority[a.kind] - priority[b.kind]);
  return (
    <section aria-labelledby="cfo-flags-title" className="rounded-tremor-default bg-white p-3 shadow-tremor-card ring-1 ring-tremor-ring">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h2 id="cfo-flags-title" className="text-sm font-semibold text-tremor-content-strong">Financial flags</h2>
        {flags.length > 0 && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">
            {flags.length} to review
          </span>
        )}
      </div>
      <p className="mt-0.5 text-xs text-tremor-content">
        Posted transactions for {monthLabel}. {isCurrent
          ? "Includes live balances, Gemini credit, and sync checks."
          : "Balance, Gemini credit, and sync checks are available for the current month only."}
      </p>
      {flags.length > 0 && (
        <ul className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {flags.map((flag, index) => {
            const [title, detail] = describeFlag(flag, monthLabel);
            return (
              <li key={index} className="min-w-0 break-words rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5">
                <p className="text-xs font-medium text-amber-950">{title}</p>
                <p className="text-xs text-amber-900">{detail}</p>
              </li>
            );
          })}
        </ul>
      )}
      {!report && <p className="mt-2 text-xs font-medium text-tremor-content">Checks unavailable: Vault data couldn’t be loaded.</p>}
      {report && flags.length === 0 && (
        <p className="mt-2 text-xs font-medium text-emerald-800">
          {report.unknown.length ? "No flags from the checks with data." : "No flags to review."}
        </p>
      )}
      {!!report?.unknown.length && (
        <p className="mt-2 text-xs text-tremor-content">
          Not enough data to check: {report.unknown.map((key) => inputLabels[key]).join(", ")}.
        </p>
      )}
    </section>
  );
}
