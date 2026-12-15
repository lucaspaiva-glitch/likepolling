"use client";

import { useState } from "react";
import { Card, DonutChart } from "@tremor/react";
import { fmtCompact, fmtDate, fmtUsd, monthLabel } from "@/lib/format";
import type { CategoryComparisonPoint, DashboardData, SelectedMonthMeta } from "@/lib/data";

const COLORS = ["blue", "emerald", "sky", "teal", "indigo", "green", "cyan", "lime", "slate", "zinc"];
const BAR: Record<string, string> = {
  blue: "from-blue-500 to-sky-400",
  emerald: "from-emerald-500 to-teal-300",
  sky: "from-sky-500 to-cyan-300",
  teal: "from-teal-500 to-emerald-300",
  indigo: "from-indigo-500 to-blue-300",
  green: "from-green-500 to-lime-300",
  cyan: "from-cyan-500 to-sky-300",
  lime: "from-lime-500 to-green-300",
  slate: "from-slate-500 to-slate-300",
  zinc: "from-zinc-500 to-zinc-300",
};

function RowDelta({ c, prevLabel }: { c: CategoryComparisonPoint; prevLabel: string | null }) {
  if (!prevLabel || c.diff === null) return null;
  if (c.prevValue === 0) {
    return (
      <span className="text-[10px] text-tremor-content-subtle" title={`$0 in ${prevLabel}`}>
        new
      </span>
    );
  }
  if (c.diff === 0) {
    return <span className="text-[10px] text-tremor-content-subtle">same</span>;
  }
  const less = c.diff < 0;
  const sign = less ? "−" : "+";
  const pct = c.pct !== null ? ` (${less ? "" : "+"}${Math.round(c.pct * 100)}%)` : "";
  return (
    <span
      className={`text-[10px] tabular-nums ${less ? "text-emerald-600" : "text-rose-600"}`}
      title={`${fmtUsd(c.prevValue)} in ${prevLabel}${pct}`}
    >
      {sign}
      {fmtUsd(Math.abs(c.diff))}
    </span>
  );
}

export default function CategoryBreakdown({
  categories,
  month,
}: {
  categories: DashboardData["categories"];
  month: SelectedMonthMeta;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const all = categories.current;
  const top = all.slice(0, 10);
  const rest = all.slice(10).reduce((s, c) => s + c.value, 0);
  const rows: CategoryComparisonPoint[] =
    rest > 0 ? [...top, { name: "Other", value: rest, prevValue: 0, diff: null, pct: null }] : top;
  const total = categories.total;
  const max = rows.reduce((m, c) => Math.max(m, c.value), 0);
  const prevLabel = categories.prevMonth ? monthLabel(categories.prevMonth) : null;
  const td = categories.totalDelta;

  return (
    <Card className="relative h-full p-3">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-0.5 rounded-t-tremor-default bg-gradient-to-r from-sky-400 via-blue-500 to-emerald-400" />
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.2em] text-tremor-content">
              Spending by category · {monthLabel(month.selected)}
            </h3>
            {month.frozen && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">Frozen</span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-2">
            <p className="bg-gradient-to-r from-blue-600 to-emerald-500 bg-clip-text font-mono text-2xl font-semibold tabular-nums text-transparent">
              {fmtUsd(total)}
            </p>
            {td.diff !== null && prevLabel && (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                  td.diff < 0
                    ? "bg-emerald-50 text-emerald-700"
                    : td.diff > 0
                      ? "bg-rose-50 text-rose-700"
                      : "bg-slate-100 text-slate-600"
                }`}
              >
                {td.diff < 0 ? "↓ " : td.diff > 0 ? "↑ " : ""}
                {fmtUsd(Math.abs(td.diff))}
                {td.pct !== null ? ` (${td.pct > 0 ? "+" : ""}${Math.round(td.pct * 100)}%)` : ""} vs {prevLabel}
              </span>
            )}
          </div>
          <p className="text-[11px] text-tremor-content">
            {month.rangeLabel} · excludes transfers, trades and Like Polling
            {prevLabel ? ` · green = less than ${prevLabel}` : ""}
          </p>
        </div>
      </div>
      {all.length === 0 ? (
        <p className="py-16 text-center text-xs text-tremor-content-subtle">No personal spending in {month.fullLabel}</p>
      ) : (
        <div className="mt-4 grid grid-cols-1 items-center gap-4 md:grid-cols-5">
          <ul className="space-y-1 md:col-span-3">
            {rows.map((c, i) => {
              const color = COLORS[i % COLORS.length];
              return (
                <li key={c.name} className="group relative">
                  <button
                    type="button"
                    onClick={() => setOpen(open === c.name ? null : c.name)}
                    className="grid w-full grid-cols-[1.25rem_minmax(0,6.5rem)_1fr_auto] items-center gap-2 rounded-md px-1 py-0.5 text-left text-xs transition-colors hover:bg-sky-50/80"
                  >
                    <span className="font-mono text-[10px] text-tremor-content-subtle">{String(i + 1).padStart(2, "0")}</span>
                    <span className="truncate text-tremor-content-emphasis">{c.name}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <span
                        className={`block h-full rounded-full bg-gradient-to-r ${BAR[color]} shadow-[0_0_8px_rgba(56,189,248,0.45)]`}
                        style={{ width: `${max ? Math.max(2, (c.value / max) * 100) : 0}%` }}
                      />
                    </span>
                    <span className="flex items-baseline justify-end gap-1.5 whitespace-nowrap text-right font-mono tabular-nums text-tremor-content-strong">
                      <span>{fmtUsd(c.value)}</span>
                      <span className="text-[11px] text-tremor-content-subtle">{total ? Math.round((c.value / total) * 100) : 0}%</span>
                      <RowDelta c={c} prevLabel={prevLabel} />
                    </span>
                  </button>
                  {c.items && c.items.length > 0 && (
                    <div
                      className={`${open === c.name ? "block" : "hidden"} z-20 mt-1 rounded-lg border border-sky-200 bg-white/95 p-2 shadow-[0_8px_24px_rgba(14,165,233,0.18)] backdrop-blur md:absolute md:left-8 md:right-0 md:top-full md:mt-0.5 md:group-hover:block`}
                    >
                      <p className="mb-1 font-mono text-[10px] uppercase tracking-widest text-sky-600">
                        Top {c.items.length} of {c.count} · {c.name}
                        {prevLabel ? ` · ${fmtUsd(c.prevValue)} in ${prevLabel}` : ""}
                      </p>
                      <ul className="space-y-0.5">
                        {c.items.map((t, j) => (
                          <li key={j} className="grid grid-cols-[3.5rem_1fr_auto] gap-2 text-[11px]">
                            <span className="font-mono text-tremor-content-subtle">{fmtDate(t.date)}</span>
                            <span className="truncate text-tremor-content-emphasis">{t.payee}</span>
                            <span className="font-mono tabular-nums text-tremor-content-strong">{fmtUsd(t.amount)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <DonutChart
            className="hidden md:col-span-2 md:block md:h-64"
            data={rows}
            index="name"
            category="value"
            colors={COLORS}
            valueFormatter={fmtUsd}
            label={fmtCompact(total)}
            showAnimation={false}
          />
        </div>
      )}
    </Card>
  );
}
