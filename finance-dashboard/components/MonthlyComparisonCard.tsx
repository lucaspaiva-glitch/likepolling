"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart, Card } from "@tremor/react";
import { fmtCompact, fmtMillions, fmtSignedPct, fmtUsd, monthLabel } from "@/lib/format";
import type { MonthDelta, MonthlySummaryRow } from "@/lib/data";

type BuiltinMetric = "spending" | "income" | "lpCosts" | "lpProfit" | "portfolio" | "visitors";
type MetricKey = BuiltinMetric | `cat:${string}`;

function DeltaBadge({ delta, invert = false }: { delta: MonthDelta; invert?: boolean }) {
  if (delta.diff === null) return null;
  if (delta.diff === 0) return <span className="ml-1 text-[10px] text-tremor-content-subtle">0%</span>;
  const good = invert ? delta.diff < 0 : delta.diff > 0;
  const cls = good ? "text-emerald-600" : "text-rose-600";
  const label = delta.pct !== null ? `${delta.pct > 0 ? "+" : ""}${Math.round(delta.pct * 100)}%` : `${delta.diff > 0 ? "+" : ""}${fmtCompact(delta.diff)}`;
  return <span className={`ml-1 text-[10px] ${cls}`}>{label}</span>;
}

export default function MonthlyComparisonCard({
  rows,
  selectedMonth,
  currentMonth,
}: {
  rows: MonthlySummaryRow[];
  selectedMonth: string;
  currentMonth: string;
}) {
  const router = useRouter();
  const [metric, setMetric] = useState<MetricKey>("spending");

  const hasVisitors = useMemo(() => rows.some((r) => r.visitors !== null && r.visitors > 0), [rows]);

  // Top 4 recurring personal spending categories across all loaded months so Lucas can compare usual habits.
  const topCategories = useMemo(() => {
    const totals = new Map<string, number>();
    for (const r of rows) {
      for (const [name, val] of Object.entries(r.topCategories)) {
        totals.set(name, (totals.get(name) ?? 0) + val);
      }
    }
    return Array.from(totals, ([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 4)
      .map((c) => c.name);
  }, [rows]);

  const metricOptions = useMemo(() => {
    const base: Array<{ key: MetricKey; label: string; color: string }> = [
      { key: "spending", label: "Spending", color: "blue" },
      { key: "income", label: "Income", color: "emerald" },
      { key: "lpCosts", label: "LP Costs", color: "indigo" },
      { key: "lpProfit", label: "LP Profit", color: "teal" },
      { key: "portfolio", label: "Portfolio", color: "emerald" },
    ];
    if (hasVisitors) base.push({ key: "visitors", label: "Visitors", color: "sky" });
    for (const cat of topCategories) {
      base.push({ key: `cat:${cat}`, label: cat, color: "cyan" });
    }
    return base;
  }, [hasVisitors, topCategories]);

  const activeOption = metricOptions.find((o) => o.key === metric) ?? metricOptions[0];

  const chartData = useMemo(() => {
    const chrono = [...rows].reverse(); // oldest -> newest
    return chrono.map((r) => {
      let value = 0;
      if (metric === "spending") value = r.spending;
      else if (metric === "income") value = r.income;
      else if (metric === "lpCosts") value = r.likePollingCosts;
      else if (metric === "lpProfit") value = r.likePollingProfit;
      else if (metric === "portfolio") value = r.portfolioEnd ?? 0;
      else if (metric === "visitors") value = r.visitors ?? 0;
      else if (metric.startsWith("cat:")) value = r.topCategories[metric.slice(4)] ?? 0;
      return { month: monthLabel(r.month), [activeOption.label]: Math.round(value * 100) / 100 };
    });
  }, [rows, metric, activeOption.label]);

  const valueFormatter = (v: number) => {
    if (metric === "visitors") return Math.round(v).toLocaleString("en-US");
    if (metric === "portfolio") return fmtMillions(v);
    return fmtUsd(v);
  };

  function selectMonth(m: string) {
    router.push(m === currentMonth ? "/" : `/?month=${encodeURIComponent(m)}`);
  }

  if (rows.length === 0) return null;

  return (
    <Card className="p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-medium text-tremor-content-strong">Month-to-month comparison</h3>
          <p className="text-[11px] text-tremor-content">
            Each month starts fresh · past months are frozen · click any month row to inspect it
          </p>
        </div>
        <div className="flex flex-wrap gap-1">
          {metricOptions.map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setMetric(opt.key)}
              className={
                opt.key === activeOption.key
                  ? "rounded-full bg-sky-600 px-2.5 py-0.5 text-[11px] font-medium text-white"
                  : "rounded-full border border-tremor-border bg-white px-2.5 py-0.5 text-[11px] text-tremor-content-emphasis hover:bg-tremor-background-subtle"
              }
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <BarChart
        className="mt-3 h-44"
        data={chartData}
        index="month"
        categories={[activeOption.label]}
        colors={[activeOption.color]}
        valueFormatter={valueFormatter}
        yAxisWidth={metric === "portfolio" ? 60 : 52}
        showLegend={false}
        showAnimation={false}
      />

      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[600px] text-xs tabular-nums">
          <thead className="border-b border-tremor-border text-[11px] text-tremor-content">
            <tr>
              <th className="py-1.5 pr-2 text-left font-normal">Month</th>
              <th className="px-2 py-1.5 text-right font-normal">Spending</th>
              <th className="px-2 py-1.5 text-right font-normal">Income</th>
              <th className="px-2 py-1.5 text-right font-normal">LP Costs</th>
              <th className="px-2 py-1.5 text-right font-normal">LP Revenue</th>
              <th className="px-2 py-1.5 text-right font-normal">LP Profit</th>
              <th className="px-2 py-1.5 text-right font-normal">Portfolio</th>
              {hasVisitors && <th className="py-1.5 pl-2 text-right font-normal">Visitors</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-tremor-border text-tremor-content-emphasis">
            {rows.map((r) => {
              const active = r.month === selectedMonth;
              return (
                <tr
                  key={r.month}
                  onClick={() => selectMonth(r.month)}
                  className={`cursor-pointer transition-colors ${
                    active ? "bg-sky-50/90 font-medium text-tremor-content-strong" : "hover:bg-tremor-background-subtle/60"
                  }`}
                >
                  <td className="whitespace-nowrap py-1.5 pr-2">
                    <span>{monthLabel(r.month)}</span>
                    <span
                      className={`ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-normal ${
                        r.frozen ? "bg-slate-100 text-slate-600" : "bg-sky-100 text-sky-800"
                      }`}
                    >
                      {r.frozen ? "Frozen" : "Live"}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right">
                    {fmtUsd(r.spending)}
                    <DeltaBadge delta={r.spendingDelta} invert />
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right text-emerald-700">
                    {fmtUsd(r.income)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right">
                    {fmtUsd(r.likePollingCosts)}
                    <DeltaBadge delta={r.likePollingCostsDelta} invert />
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right text-blue-600">
                    {fmtUsd(r.likePollingRevenue)}
                  </td>
                  <td className={`whitespace-nowrap px-2 py-1.5 text-right ${r.likePollingProfit < 0 ? "text-rose-600" : "text-emerald-600"}`}>
                    {fmtUsd(r.likePollingProfit)}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right">
                    {r.portfolioEnd !== null ? fmtCompact(r.portfolioEnd) : "—"}
                    {r.portfolioChangePct !== null && (
                      <span className={`ml-1 text-[10px] ${r.portfolioChangePct >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                        {fmtSignedPct(r.portfolioChangePct)}
                      </span>
                    )}
                  </td>
                  {hasVisitors && (
                    <td className="whitespace-nowrap py-1.5 pl-2 text-right">
                      {r.visitors !== null ? r.visitors.toLocaleString("en-US") : "—"}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
