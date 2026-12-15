"use client";

import { useRouter } from "next/navigation";
import { Card } from "@tremor/react";
import type { SelectedMonthMeta } from "@/lib/data";
import { monthFullLabel } from "@/lib/monthly";

export default function MonthBar({ month }: { month: SelectedMonthMeta }) {
  const router = useRouter();
  const idx = month.available.indexOf(month.selected);
  const olderMonth = idx >= 0 && idx < month.available.length - 1 ? month.available[idx + 1] : null;
  const newerMonth = idx > 0 ? month.available[idx - 1] : null;

  function go(m: string) {
    router.push(m === month.current ? "/" : `/?month=${encodeURIComponent(m)}`);
  }

  return (
    <Card className="flex flex-wrap items-center justify-between gap-2 p-2.5 sm:px-3">
      <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-tremor-content">Month</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!olderMonth}
            onClick={() => olderMonth && go(olderMonth)}
            aria-label="Previous month"
            className="rounded border border-tremor-border bg-white px-2 py-1 text-xs font-medium text-tremor-content-strong hover:bg-tremor-background-subtle disabled:cursor-not-allowed disabled:opacity-40"
          >
            ←
          </button>
          <select
            aria-label="Select month"
            value={month.selected}
            onChange={(e) => go(e.target.value)}
            className="rounded border border-tremor-border bg-white py-1 pl-2.5 pr-7 text-xs font-medium text-tremor-content-strong focus:border-blue-500 focus:outline-none focus:ring-0"
          >
            {month.available.map((m) => (
              <option key={m} value={m}>
                {monthFullLabel(m)}{m < month.current ? " (Frozen)" : " (Current)"}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!newerMonth}
            onClick={() => newerMonth && go(newerMonth)}
            aria-label="Next month"
            className="rounded border border-tremor-border bg-white px-2 py-1 text-xs font-medium text-tremor-content-strong hover:bg-tremor-background-subtle disabled:cursor-not-allowed disabled:opacity-40"
          >
            →
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {month.frozen ? (
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
            Frozen · {month.rangeLabel}
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-800">
            In progress · {month.rangeLabel}
          </span>
        )}
        {month.selected !== month.current && (
          <button
            type="button"
            onClick={() => go(month.current)}
            className="rounded border border-sky-200 bg-sky-50/70 px-2 py-0.5 text-[11px] font-medium text-sky-800 hover:bg-sky-100"
          >
            Current month
          </button>
        )}
      </div>
    </Card>
  );
}
