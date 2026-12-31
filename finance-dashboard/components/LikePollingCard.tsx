"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { AreaChart, Card, DonutChart } from "@tremor/react";
import { fmtDate, fmtUsd, monthLabel } from "@/lib/format";
import { monthBounds } from "@/lib/monthly";
import type { LikePollingSummary } from "@/lib/like-polling";
import type { GeminiCredit } from "@/lib/gemini-credit";
import GeminiCreditBox from "@/components/GeminiCreditBox";

const COLORS = ["emerald", "blue", "cyan", "indigo", "lime", "sky", "teal", "green"];
const DOT: Record<string, string> = {
  emerald: "bg-emerald-500",
  blue: "bg-blue-500",
  teal: "bg-teal-500",
  sky: "bg-sky-500",
  green: "bg-green-500",
  cyan: "bg-cyan-500",
  indigo: "bg-indigo-500",
  lime: "bg-lime-500",
};

const iso = (d: Date) => d.toISOString().slice(0, 10);

function DeltaLine({ current, prev, prevLabel, invert = false }: { current: number; prev: number | null; prevLabel: string | null; invert?: boolean }) {
  if (prev === null || !prevLabel) return null;
  const diff = Math.round((current - prev) * 100) / 100;
  if (diff === 0) return <p className="text-[10px] text-tremor-content-subtle">same vs {prevLabel}</p>;
  const good = invert ? diff < 0 : diff > 0;
  const sign = diff > 0 ? "+" : "−";
  return (
    <p className={`text-[10px] tabular-nums ${good ? "text-emerald-600" : "text-rose-600"}`}>
      {sign}{fmtUsd(Math.abs(diff))} vs {prevLabel}
    </p>
  );
}

export default function LikePollingCard({
  data,
  gemini,
  currentMonth,
}: {
  data: LikePollingSummary;
  gemini: GeminiCredit;
  currentMonth: string;
}) {
  const router = useRouter();
  const mv = data.monthView;
  const mLabel = monthLabel(mv.month);
  const prevLabel = mv.prevMonth ? monthLabel(mv.prevMonth) : null;

  // Starts at $0 on day 1 of the selected month and stops at month-end (frozen) or today.
  const points = useMemo(() => {
    const { start, end } = monthBounds(mv.month);
    const stop = mv.frozen ? end : data.today < end ? data.today : end;
    if (stop < start) return [];
    const byDay = new Map(mv.daily.map((p) => [p.date, p.spent]));
    const out: Array<{ date: string; Spent: number }> = [];
    let total = 0;
    const d = new Date(`${start}T00:00:00Z`);
    for (let k = iso(d); k <= stop; d.setUTCDate(d.getUTCDate() + 1), k = iso(d)) {
      total += byDay.get(k) ?? 0;
      out.push({ date: fmtDate(k), Spent: Math.round(total * 100) / 100 });
    }
    return out;
  }, [mv, data.today]);

  function selectMonth(m: string) {
    router.push(m === currentMonth ? "/" : `/?month=${encodeURIComponent(m)}`);
  }

  return (
    <Card className="p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5">
            <h3 className="text-sm font-medium text-tremor-content-strong">Like Polling · {mLabel}</h3>
            {mv.frozen && (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">Frozen</span>
            )}
          </div>
          <p className="text-[11px] text-tremor-content">
            {mv.frozen ? `Final totals for ${mLabel}` : `Starts at $0 each month · ${mLabel} so far`}
          </p>
        </div>
        <p className="text-lg font-semibold tabular-nums text-tremor-content-strong">{fmtUsd(mv.costs)}</p>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 text-center">
        <div className="rounded border border-tremor-border px-1 py-1">
          <p className="text-[11px] text-tremor-content">Costs</p>
          <p className="text-sm font-semibold tabular-nums text-tremor-content-strong">{fmtUsd(mv.costs)}</p>
          <DeltaLine current={mv.costs} prev={mv.prevCosts} prevLabel={prevLabel} invert />
        </div>
        <div className="rounded border border-tremor-border px-1 py-1">
          <p className="text-[11px] text-tremor-content">Revenue</p>
          <p className="text-sm font-semibold tabular-nums text-blue-600">{fmtUsd(mv.revenue)}</p>
          <DeltaLine current={mv.revenue} prev={mv.prevRevenue} prevLabel={prevLabel} />
        </div>
        <div className="rounded border border-tremor-border px-1 py-1">
          <p className="text-[11px] text-tremor-content">Profit</p>
          <p className={`text-sm font-semibold tabular-nums ${mv.profit < 0 ? "text-rose-600" : "text-emerald-600"}`}>{fmtUsd(mv.profit)}</p>
          <DeltaLine current={mv.profit} prev={mv.prevProfit} prevLabel={prevLabel} />
        </div>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-center">
        {[
          ["Reports sold", mv.units.reports],
          ["Ad spots sold", mv.units.ads],
        ].map(([label, value]) => (
          <div key={label} className="rounded border border-tremor-border px-1 py-1">
            <p className="text-[11px] text-tremor-content">{label}</p>
            <p className="text-sm font-semibold tabular-nums text-tremor-content-strong">{value}</p>
          </div>
        ))}
        <div className="col-span-2 rounded border border-tremor-border px-1 py-1">
          <p className="text-[11px] text-tremor-content">Pocket Bots sold</p>
          <p className="text-sm font-semibold tabular-nums text-tremor-content-strong">
            {mv.units.pocketBots.carlos + mv.units.pocketBots.arnold + mv.units.pocketBots.alan + mv.units.pocketBots.unknown}
          </p>
          <p className="text-[10px] tabular-nums text-tremor-content-subtle">
            Carlos {mv.units.pocketBots.carlos} · Arnold {mv.units.pocketBots.arnold} · Alan {mv.units.pocketBots.alan}
            {mv.units.pocketBots.unknown > 0 ? ` · Unspecified ${mv.units.pocketBots.unknown}` : ""}
          </p>
        </div>
        {mv.units.other > 0 && (
          <div className="col-span-2 rounded border border-tremor-border px-1 py-1">
            <p className="text-[11px] text-tremor-content">Other Gumroad sales</p>
            <p className="text-sm font-semibold tabular-nums text-tremor-content-strong">{mv.units.other}</p>
          </div>
        )}
      </div>
      {data.cash != null && (
        <div className="mt-2 flex items-center justify-between rounded border border-tremor-border px-2 py-1.5 text-xs">
          <span className="text-tremor-content-emphasis">PayPal balance{mv.frozen ? " (live)" : ""}</span>
          <span className="font-semibold tabular-nums text-emerald-600">{fmtUsd(data.cash)}</span>
        </div>
      )}
      <GeminiCreditBox data={gemini} />
      {mv.vendors.length === 0 ? (
        <p className="py-6 text-center text-xs text-tremor-content-subtle">No Like Polling charges in {mLabel}</p>
      ) : (
        <>
          <div className="mt-2 flex items-center gap-3">
            <DonutChart
              className="h-24 w-24 shrink-0"
              data={mv.vendors}
              category="total"
              index="name"
              variant="pie"
              colors={COLORS}
              valueFormatter={fmtUsd}
              showAnimation={false}
            />
            <ul className="min-w-0 flex-1 divide-y divide-tremor-border text-xs">
              {mv.vendors.map((v, i) => {
                const vDiff = v.prevTotal !== null ? Math.round((v.total - v.prevTotal) * 100) / 100 : null;
                return (
                  <li key={v.name} className="flex items-center justify-between gap-2 py-1">
                    <span className="flex min-w-0 items-center gap-1.5 text-tremor-content-emphasis">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[COLORS[i % COLORS.length]]}`} />
                      <span className="truncate">{v.name}</span>
                    </span>
                    <span className="whitespace-nowrap tabular-nums text-tremor-content-strong">
                      {fmtUsd(v.total)}
                      <span className="ml-1 text-tremor-content">{mv.costs > 0 ? Math.round((v.total / mv.costs) * 100) : 0}%</span>
                      {vDiff !== null && vDiff !== 0 && (
                        <span className={`ml-1 text-[10px] ${vDiff < 0 ? "text-emerald-600" : "text-rose-600"}`}>
                          {vDiff > 0 ? "+" : "−"}{fmtUsd(Math.abs(vDiff))}
                        </span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="mt-3 text-[11px] text-tremor-content">Spent in {mLabel} (starts at $0)</p>
          <AreaChart
            className="mt-1 h-48"
            data={points}
            index="date"
            categories={["Spent"]}
            colors={["emerald"]}
            valueFormatter={fmtUsd}
            yAxisWidth={52}
            showLegend={false}
            showAnimation={false}
          />
        </>
      )}
      {data.months.length > 0 && (
        <table className="mt-3 w-full text-xs tabular-nums">
          <thead className="text-[11px] text-tremor-content">
            <tr>
              <th className="py-1 text-left font-normal">Month</th>
              <th className="py-1 text-right font-normal">Costs</th>
              <th className="py-1 text-right font-normal">Revenue</th>
              <th className="py-1 text-right font-normal">Profit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-tremor-border text-tremor-content-emphasis">
            {data.months.map((m) => (
              <tr
                key={m.month}
                onClick={() => selectMonth(m.month)}
                className={`cursor-pointer transition-colors ${
                  m.month === mv.month ? "bg-sky-50/90 font-medium text-tremor-content-strong" : "hover:bg-tremor-background-subtle/60"
                }`}
              >
                <td className="py-1">{monthLabel(m.month)}</td>
                <td className="py-1 text-right">{fmtUsd(m.costs)}</td>
                <td className="py-1 text-right">{fmtUsd(m.revenue)}</td>
                <td className={`py-1 text-right ${m.revenue - m.costs < 0 ? "text-rose-600" : "text-emerald-600"}`}>{fmtUsd(m.revenue - m.costs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data.plan.vendors.length > 0 && (
        <div className="mt-3">
          <p className="text-[11px] text-tremor-content">Fixed monthly charges</p>
          <table className="mt-1 w-full text-xs tabular-nums">
            <tbody className="divide-y divide-tremor-border text-tremor-content-emphasis">
              {data.plan.vendors.map((v) => (
                <tr key={v.name}>
                  <td className="py-1">{v.name}</td>
                  <td className="py-1 text-right">{fmtUsd(v.monthly)}/mo</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
