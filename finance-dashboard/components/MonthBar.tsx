"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@tremor/react";
import type { SelectedMonthMeta } from "@/lib/data";
import { monthFullLabel } from "@/lib/monthly";

export default function MonthBar({ month }: { month: SelectedMonthMeta }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const idx = month.available.indexOf(month.selected);
  const olderMonth = idx >= 0 && idx < month.available.length - 1 ? month.available[idx + 1] : null;
  const newerMonth = idx > 0 ? month.available[idx - 1] : null;

  // Next.js resets scroll to the top on search-param navigation even with scroll: false,
  // so we save and restore it ourselves across a month switch.
  useEffect(() => {
    let y: string | null = null;
    try {
      y = sessionStorage.getItem("vault-month-scroll");
      if (y) sessionStorage.removeItem("vault-month-scroll");
    } catch {}
    if (!y) return;
    const top = parseInt(y, 10);
    // Restore after the new content paints; Next's own scroll handling runs right after navigation.
    const id = window.setTimeout(() => window.scrollTo(0, top), 60);
    return () => window.clearTimeout(id);
  }, [month.selected]);

  function go(m: string) {
    if (pending) return;
    try {
      sessionStorage.setItem("vault-month-scroll", String(window.scrollY));
    } catch {}
    startTransition(() => {
      router.push(m === month.current ? "/" : `/?month=${encodeURIComponent(m)}`, { scroll: false });
    });
  }

  const arrowClass =
    "flex h-9 w-11 items-center justify-center rounded-lg border border-tremor-border bg-white text-base font-medium text-tremor-content-strong transition-colors hover:bg-tremor-background-subtle active:bg-tremor-background disabled:cursor-not-allowed disabled:opacity-30";

  return (
    <Card className="flex items-center justify-between gap-2 p-2 sm:px-3">
      <div className="flex items-center gap-1.5 sm:gap-2" aria-busy={pending}>
        <button
          type="button"
          disabled={!olderMonth}
          onClick={() => olderMonth && go(olderMonth)}
          aria-label="Previous month"
          className={arrowClass}
        >
          ←
        </button>
        <span
          className={`min-w-[7.5rem] text-center text-sm font-semibold text-tremor-content-strong transition-opacity sm:min-w-[9rem] sm:text-base ${
            pending ? "opacity-50" : ""
          }`}
        >
          {monthFullLabel(month.selected)}
        </span>
        <button
          type="button"
          disabled={!newerMonth}
          onClick={() => newerMonth && go(newerMonth)}
          aria-label="Next month"
          className={arrowClass}
        >
          →
        </button>
      </div>

      <div className="flex items-center gap-2 text-xs">
        {month.frozen ? (
          <span className="hidden items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 sm:inline-flex">
            Frozen · {month.rangeLabel}
          </span>
        ) : (
          <span className="hidden items-center rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-medium text-sky-800 sm:inline-flex">
            In progress · {month.rangeLabel}
          </span>
        )}
        {month.selected !== month.current && (
          <button
            type="button"
            onClick={() => go(month.current)}
            className="h-9 rounded-lg border border-sky-200 bg-sky-50/70 px-3 text-xs font-medium text-sky-800 transition-colors hover:bg-sky-100 active:bg-sky-100 disabled:opacity-40"
          >
            Today
          </button>
        )}
      </div>
    </Card>
  );
}
