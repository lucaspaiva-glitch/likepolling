import { Card } from "@tremor/react";
import { fmtDate, fmtSignedPct, fmtUsd, monthLabel } from "@/lib/format";
import type { DashboardData, SelectedMonthMeta } from "@/lib/data";

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "pos" | "neg" }) {
  const color = tone === "pos" ? "text-emerald-600" : tone === "neg" ? "text-rose-600" : "text-tremor-content-strong";
  return (
    <Card className="h-full min-w-0 p-3">
      <p className="text-[11px] uppercase tracking-wide text-tremor-content">{label}</p>
      <p className={`mt-0.5 truncate text-lg font-semibold tabular-nums sm:text-xl ${color}`}>{value}</p>
      {sub && <p className="text-[11px] text-tremor-content-subtle">{sub}</p>}
    </Card>
  );
}

export default function KpiStrip({ kpis, month }: { kpis: DashboardData["kpis"]; month: SelectedMonthMeta }) {
  const mLabel = monthLabel(month.selected);
  const prevLabel = month.prev ? monthLabel(month.prev) : null;
  const spendDelta = kpis.monthSpendingDelta;
  const spendTone: "pos" | "neg" | undefined =
    spendDelta.diff == null || spendDelta.diff === 0 ? undefined : spendDelta.diff < 0 ? "pos" : "neg";
  const spendSub = (() => {
    if (spendDelta.diff != null && prevLabel) {
      const sign = spendDelta.diff > 0 ? "+" : "−";
      const pctStr = spendDelta.pct != null ? ` (${spendDelta.pct > 0 ? "+" : ""}${Math.round(spendDelta.pct * 100)}%)` : "";
      return `${sign}${fmtUsd(Math.abs(spendDelta.diff))}${pctStr} vs ${prevLabel}`;
    }
    return month.frozen ? `Frozen · ${month.rangeLabel}` : `Personal spending · ${month.rangeLabel}`;
  })();

  const portfolioMissing = month.frozen && kpis.monthPortfolioEnd == null;
  const portfolioValue = month.frozen ? kpis.monthPortfolioEnd : kpis.portfolio;
  const portfolioSub = (() => {
    if (portfolioMissing) return `No snapshots in ${mLabel}`;
    if (kpis.monthPortfolioChangePct != null) {
      return `${fmtSignedPct(kpis.monthPortfolioChangePct)} in ${mLabel}${month.frozen ? " (frozen)" : ""}`;
    }
    return kpis.portfolioStart != null && kpis.portfolioStartDate
      ? `${fmtUsd(kpis.portfolioStart)} on ${fmtDate(kpis.portfolioStartDate, true)}`
      : undefined;
  })();

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
      <Kpi
        label="Checking"
        value={fmtUsd(kpis.checking)}
        sub={month.frozen ? "Live balance" : undefined}
      />
      <Kpi
        label="Credit card owed"
        value={fmtUsd(kpis.cardOwed)}
        tone={kpis.cardOwed > 0 ? "neg" : undefined}
        sub={
          month.frozen
            ? "Live balance"
            : `${fmtUsd(kpis.cardSpentSincePayment)} spent ${kpis.lastCardPayment ? `since ${fmtDate(kpis.lastCardPayment)} payment` : "so far"}${kpis.cardPending ? ` · ${fmtUsd(kpis.cardPending)} pending` : ""}`
        }
      />
      <Kpi
        label="Money to Spend"
        value={fmtUsd(kpis.moneyToSpend)}
        tone={kpis.moneyToSpend < 0 ? "neg" : "pos"}
        sub={month.frozen ? `Live · after ${fmtUsd(kpis.estimatedTaxes)} est. taxes` : `after ${fmtUsd(kpis.estimatedTaxes)} est. taxes`}
      />
      <Kpi
        label="Net worth"
        value={fmtUsd(kpis.netWorth)}
        sub={month.frozen ? "Live · investments + checking − card" : "investments + checking − card"}
      />
      <Kpi
        label={month.frozen ? `Portfolio (${mLabel})` : "Portfolio value"}
        value={portfolioValue != null ? fmtUsd(portfolioValue) : "—"}
        sub={portfolioSub}
      />
      <Kpi
        label={`Spent in ${mLabel}`}
        value={fmtUsd(kpis.monthSpending)}
        tone={spendTone}
        sub={spendSub}
      />
    </div>
  );
}
