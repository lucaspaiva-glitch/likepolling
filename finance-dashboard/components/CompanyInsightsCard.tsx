"use client";

import { AreaChart, Card } from "@tremor/react";
import { fmtDate, fmtUsd2, monthLabel } from "@/lib/format";
import type { CompanyInsights } from "@/lib/company-insights";
import { VISITS_SINCE } from "@/lib/visits";

const regions = new Intl.DisplayNames(["en"], { type: "region" });
const countryName = (c: string) => (c === "XX" ? "Unknown" : (() => { try { return regions.of(c) ?? c; } catch { return c; } })());
const n = (x: number) => x.toLocaleString("en-US");

function Stat({ label, value, sub, subTone }: { label: string; value: string; sub?: string; subTone?: "pos" | "neg" }) {
  const subCls = subTone === "pos" ? "text-emerald-600" : subTone === "neg" ? "text-rose-600" : "text-tremor-content-subtle";
  return (
    <div className="rounded-tremor-default border border-tremor-border bg-white/70 p-2 text-center">
      <p className="text-[11px] text-tremor-content">{label}</p>
      <p className="text-base font-semibold tabular-nums text-tremor-content-strong">{value}</p>
      {sub && <p className={`text-[10px] tabular-nums ${subCls}`}>{sub}</p>}
    </div>
  );
}

// Daily visitors and daily running cost of likepolling.com for the selected calendar month.
export default function CompanyInsightsCard({ data }: { data: CompanyInsights }) {
  if (!data.configured) return null;
  const mLabel = data.month ? monthLabel(data.month) : "This month";
  const prevLabel = data.prevMonth ? monthLabel(data.prevMonth.month) : null;

  // For a past (frozen) month, keep every day; for the current month, drop partial today.
  const completed = data.frozen ? data.daily : data.daily.slice(0, -1);
  const first = completed.findIndex((d) => d.visits > 0 || d.cost > 0);
  const days = first < 0 ? [] : completed.slice(first);
  const visitDays = days.filter((d) => d.date >= VISITS_SINCE);
  const visits = visitDays.reduce((s, d) => s + d.visits, 0);
  const cost = days.reduce((s, d) => s + d.cost, 0);
  const clicks = data.countries.reduce((s, c) => s + c.buyClicks, 0);
  const avgVisits = visitDays.length ? visits / visitDays.length : 0;
  const avgCost = days.length ? cost / days.length : 0;
  const visitPoints = visitDays.map((d) => ({ date: fmtDate(d.date), Visitors: d.visits }));
  const costPoints = days.map((d) => ({ date: fmtDate(d.date), Cost: Math.round(d.cost * 100) / 100 }));
  const top = data.countries.filter((c) => c.visits > 0).slice(0, 5);

  const prevAvgVisits = data.prevMonth?.avgVisits ?? null;
  const avgVisitsSub = prevAvgVisits !== null && prevLabel ? `vs ${n(Math.round(prevAvgVisits))}/day in ${prevLabel}` : undefined;
  const avgVisitsTone = prevAvgVisits !== null ? (avgVisits >= prevAvgVisits ? "pos" : "neg") : undefined;

  const prevAvgCost = data.prevMonth?.avgCost ?? null;
  const avgCostSub = prevAvgCost !== null && prevLabel ? `vs ${fmtUsd2(prevAvgCost)}/day in ${prevLabel}` : undefined;
  const avgCostTone = prevAvgCost !== null ? (avgCost <= prevAvgCost ? "pos" : "neg") : undefined;

  return (
    <Card className="p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-tremor-content-strong">Like Polling · visitors &amp; daily cost</h3>
        {data.frozen && (
          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">Frozen</span>
        )}
      </div>
      <p className="text-[11px] text-tremor-content">
        {mLabel} · {days.length ? `${days.length} ${data.frozen ? "days" : "completed days"}` : "no data recorded"}
      </p>
      {data.error && <p className="mt-1 text-[11px] text-rose-600">Couldn&apos;t read Like Polling data: {data.error}</p>}

      {days.length === 0 ? (
        <p className="py-8 text-center text-xs text-tremor-content-subtle">
          No visitor or Gemini cost data recorded for {mLabel}.
        </p>
      ) : (
        <>
          <p className="mt-3 text-xs font-medium text-tremor-content-strong">Visitors per day</p>
          <div className="mt-1 grid grid-cols-2 gap-2">
            <Stat label="Average per day" value={n(Math.round(avgVisits))} sub={avgVisitsSub} subTone={avgVisitsTone} />
            <Stat
              label={`Total, ${visitDays.length} days`}
              value={n(visits)}
              sub={data.prevMonth?.visits != null && prevLabel ? `${n(data.prevMonth.visits)} in ${prevLabel}` : undefined}
            />
          </div>
          <p className="mt-1 text-[11px] text-tremor-content">
            Real visitors only, counted since {fmtDate(VISITS_SINCE)}
            {visitDays.length ? "" : ". No visitor data in this month"}.
          </p>
          {visitPoints.length > 0 && (
            <AreaChart
              className="mt-2 h-44"
              data={visitPoints}
              index="date"
              categories={["Visitors"]}
              colors={["blue"]}
              valueFormatter={n}
              yAxisWidth={40}
              allowDecimals={false}
              showLegend={false}
              showAnimation={false}
            />
          )}
          {top.length > 0 && (
            <p className="mt-1 text-[11px] text-tremor-content">
              Top countries: {top.map((c) => `${countryName(c.country)} ${n(c.visits)}`).join(" · ")}
              {` · ${n(clicks)} Buy clicks`}
            </p>
          )}

          <p className="mt-4 text-xs font-medium text-tremor-content-strong">Website cost per day</p>
          <div className="mt-1 grid grid-cols-2 gap-2">
            <Stat label="Average per day" value={fmtUsd2(avgCost)} sub={avgCostSub} subTone={avgCostTone} />
            <Stat
              label={`Total, ${days.length} days`}
              value={fmtUsd2(cost)}
              sub={data.prevMonth?.cost != null && prevLabel ? `${fmtUsd2(data.prevMonth.cost)} in ${prevLabel}` : undefined}
            />
          </div>
          <AreaChart
            className="mt-2 h-44"
            data={costPoints}
            index="date"
            categories={["Cost"]}
            colors={["emerald"]}
            valueFormatter={fmtUsd2}
            yAxisWidth={48}
            showLegend={false}
            showAnimation={false}
          />
          <p className="mt-1 text-[11px] text-tremor-content">Gemini usage, the cost that changes day to day. Monthly bills (Devin, Vercel, Supabase…) are in the Like Polling card.</p>
        </>
      )}
    </Card>
  );
}
